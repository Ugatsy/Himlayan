<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Block;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\ReferenceImage;
use App\Support\BlockAssignment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Portable map entities; cemetery context always comes from the request. */
class DataTransferController extends Controller
{
    private const ENTITY_TABLES = ['blocks', 'path_nodes', 'plots', 'reference_images'];

    private function tableColumns(): array
    {
        return [
            'path_nodes' => ['id', 'lat', 'lng', 'node_label', 'is_accessible', 'node_type', 'rotation', 'width', 'height', 'color'],
            'blocks' => ['id', 'label', 'section', 'lat', 'lng', 'polygon_vertices', 'color', 'capacity', 'notes'],
            'plots' => ['id', 'plot_number', 'name', 'section', 'lat', 'lng', 'lot_type', 'lot_kind', 'lot_view', 'stacks_count', 'actual_width_m', 'actual_length_m', 'actual_area_sqm', 'ordinance_price', 'ordinance_reference', 'capacity', 'status', 'price', 'nearest_path_node_id', 'notes', 'width', 'height', 'rotation', 'color', 'block_id', 'lease_started_at', 'lease_expires_at', 'last_renewed_at'],
            'path_connections' => ['id', 'from_node_id', 'to_node_id', 'distance_weight', 'pathway_name'],
            'plot_connections' => ['id', 'from_plot_id', 'to_plot_id'],
            'reference_images' => ['id', 'name', 'image_path', 'center_lat', 'center_lng', 'width_m', 'height_m', 'rotation', 'opacity', 'locked', 'visible', 'public_visible', 'z_index', 'flip_horizontal', 'flip_vertical'],
        ];
    }

    public function export(Request $request): JsonResponse
    {
        $input = $request->validate([
            'cemetery_id' => ['required', 'string', 'max:191'],
            'block_ids' => ['sometimes', 'array'],
            'block_ids.*' => ['required', 'string', 'distinct'],
        ]);
        $cemetery = $this->cemeteryScope($input['cemetery_id']);
        $blocks = Block::where('cemetery_id', $cemetery)->orderBy('created_at')->get();
        if (array_key_exists('block_ids', $input)) {
            if (array_diff($input['block_ids'], $blocks->pluck('id')->all())) {
                throw ValidationException::withMessages(['block_ids' => 'Select blocks from the current cemetery.']);
            }
            $blocks = $blocks->whereIn('id', $input['block_ids'])->values();
        }
        $selected = array_key_exists('block_ids', $input);
        $contains = fn ($lat, $lng) => $lat !== null && $lng !== null
            && $blocks->contains(fn ($block) => BlockAssignment::containsPoint($block->polygon_vertices, (float) $lat, (float) $lng));
        $plots = Plot::where('cemetery_id', $cemetery)->get()
            ->filter(fn ($plot) => ! $selected || $contains($plot->lat, $plot->lng))->values();
        $nodes = PathNode::where('cemetery_id', $cemetery)->get()
            ->filter(fn ($node) => ! $selected || $contains($node->lat, $node->lng))->values();
        $nodeIds = $nodes->pluck('id')->all();
        $entityIds = array_merge($plots->pluck('id')->all(), $nodeIds);
        $blockIds = $blocks->pluck('id')->all();
        $pathEdges = DB::table('path_connections')->whereIn('from_node_id', $nodeIds)->whereIn('to_node_id', $nodeIds)->get();
        $plotEdges = DB::table('plot_connections')->whereIn('from_plot_id', $entityIds)->whereIn('to_plot_id', $entityIds)->get();
        $bundle = ['version' => 3, 'exported_at' => now()->toIso8601String()];
        $bundle['blocks'] = $blocks->map(fn ($row) => $this->filterColumns($row, 'blocks'))->all();
        $bundle['path_nodes'] = $nodes->map(function ($node) use ($pathEdges, $plotEdges) {
            $row = $this->filterColumns($node, 'path_nodes');
            $row['connections'] = $pathEdges->where('from_node_id', $node->id)->map(fn ($edge) => $this->filterColumns((array) $edge, 'path_connections'))->values()->all();
            $row['plot_connections'] = $plotEdges->where('from_plot_id', $node->id)->map(fn ($edge) => $this->filterColumns((array) $edge, 'plot_connections'))->values()->all();
            return $row;
        })->all();
        $bundle['plots'] = $plots->map(function ($plot) use ($nodeIds, $blockIds, $plotEdges) {
            $row = $this->filterColumns($plot, 'plots');
            $row['nearest_path_node_id'] = in_array($plot->nearest_path_node_id, $nodeIds, true) ? $plot->nearest_path_node_id : null;
            $row['block_id'] = in_array($plot->block_id, $blockIds, true) ? $plot->block_id : null;
            $row['connections'] = $plotEdges->where('from_plot_id', $plot->id)->map(fn ($edge) => $this->filterColumns((array) $edge, 'plot_connections'))->values()->all();
            return $row;
        })->all();
        $bundle['reference_images'] = ReferenceImage::where('cemetery_id', $cemetery)->get()
            ->filter(fn ($image) => ! $selected || $contains($image->center_lat, $image->center_lng))
            ->map(function ($image) {
                $row = $this->filterColumns($image, 'reference_images');
                if ($image->image_path && Storage::disk('public')->exists($image->image_path)) {
                    $row['image_data'] = base64_encode(Storage::disk('public')->get($image->image_path));
                    $row['image_mime'] = Storage::disk('public')->mimeType($image->image_path);
                }
                unset($row['image_path']);
                return $row;
            })->values()->all();
        ActivityLog::record('EXPORT_MAP_DATA', 'Map', 'Exported portable map entities.', $request);
        return response()->json(['success' => true, 'data' => $bundle]);
    }

    public function import(Request $request): JsonResponse
    {
        $rules = [
            'cemetery_id' => ['required', 'string', 'max:191'],
            'data' => ['required', 'array'],
            'data.version' => ['required', 'integer', 'between:1,3'],
            'data.plots' => ['present', 'array'],
        ];
        foreach (self::ENTITY_TABLES as $table) {
            $rules['data.'.$table] = [$table === 'plots' ? 'present' : 'sometimes', 'array'];
            $rules['data.'.$table.'.*.id'] = ['required', 'string', 'max:191', 'distinct'];
            $rules['data.'.$table.'.*'] = ['array'];
        }
        foreach (['blocks', 'path_nodes'] as $table) {
            foreach (['lat', 'lng'] as $coordinate) {
                $rules['data.'.$table.'.*.'.$coordinate] = ['required', 'numeric'];
            }
        }
        $rules['data.plots.*.plot_number'] = ['required', 'string'];
        $rules['data.plots.*.section'] = ['required', 'string', 'max:50'];
        $rules['data.plots.*.lot_type'] = ['required', 'in:single,family,apartment'];
        $rules['data.plots.*.lot_kind'] = ['sometimes', 'in:individual,family'];
        $rules['data.plots.*.lot_view'] = ['sometimes', 'in:single,ground,apartment'];
        $rules['data.path_nodes.*.node_type'] = ['sometimes', 'in:path,entrance'];
        foreach (self::ENTITY_TABLES as $table) {
            foreach (['lat', 'lng', 'width', 'height', 'rotation', 'center_lat', 'center_lng', 'width_m', 'height_m', 'opacity', 'actual_width_m', 'actual_length_m', 'actual_area_sqm', 'ordinance_price', 'price'] as $field) {
                if (! isset($rules['data.'.$table.'.*.'.$field])) {
                    $rules['data.'.$table.'.*.'.$field] = ['sometimes', 'nullable', 'numeric'];
                }
            }
            foreach (['image_data', 'image_mime', 'name', 'label', 'section', 'node_label', 'notes', 'color', 'block_id', 'nearest_path_node_id'] as $field) {
                if (! isset($rules['data.'.$table.'.*.'.$field])) {
                    $rules['data.'.$table.'.*.'.$field] = ['sometimes', 'nullable', 'string'];
                }
            }
        }
        foreach (['data.path_connections', 'data.plot_connections', 'data.path_nodes.*.connections', 'data.path_nodes.*.plot_connections', 'data.plots.*.connections'] as $path) {
            $rules[$path] = ['sometimes', 'array'];
            $rules[$path.'.*'] = ['array'];
            $isPath = in_array($path, ['data.path_connections', 'data.path_nodes.*.connections'], true);
            foreach ($isPath ? ['from_node_id', 'to_node_id'] : ['from_plot_id', 'to_plot_id'] as $field) {
                $rules[$path.'.*.'.$field] = ['required', 'string'];
            }
            $rules[$path.'.*.distance_weight'] = ['sometimes', 'integer', 'min:0'];
            $rules[$path.'.*.pathway_name'] = ['sometimes', 'nullable', 'string'];
        }
        $input = $request->validate($rules);
        // Read nested relationship/image fields too; all persisted attributes are whitelisted below.
        $bundle = $request->input('data');
        $cemetery = $this->cemeteryScope($input['cemetery_id']);
        $rows = [];
        foreach (self::ENTITY_TABLES as $table) {
            $rows[$table] = $bundle[$table] ?? [];
        }
        $nodeIds = array_column($rows['path_nodes'], 'id');
        $plotIds = array_column($rows['plots'], 'id');
        $entityIds = array_merge($nodeIds, $plotIds);
        $blockIds = array_column($rows['blocks'], 'id');
        $pathEdges = $bundle['path_connections'] ?? [];
        $plotEdges = $bundle['plot_connections'] ?? [];
        foreach ($rows['path_nodes'] as $row) {
            $pathEdges = array_merge($pathEdges, $row['connections'] ?? []);
            $plotEdges = array_merge($plotEdges, $row['plot_connections'] ?? []);
        }
        foreach ($rows['plots'] as $row) {
            $plotEdges = array_merge($plotEdges, $row['connections'] ?? []);
        }
        foreach ([[$pathEdges, 'from_node_id', 'to_node_id', $nodeIds], [$plotEdges, 'from_plot_id', 'to_plot_id', $entityIds]] as [$edges, $from, $to, $ids]) {
            foreach ($edges as $edge) {
                if (! is_array($edge) || ! in_array($edge[$from] ?? null, $ids, true) || ! in_array($edge[$to] ?? null, $ids, true)) {
                    throw ValidationException::withMessages(['data' => 'Connections must reference entities in the file.']);
                }
            }
        }
        DB::transaction(function () use ($rows, $cemetery, $nodeIds, $entityIds, $blockIds, $pathEdges, $plotEdges): void {
            foreach (self::ENTITY_TABLES as $table) {
                $conflict = DB::table($table)->whereIn('id', array_column($rows[$table], 'id'))
                    ->where(function ($query) use ($cemetery): void {
                        if ($cemetery === null) {
                            $query->whereNotNull('cemetery_id');
                        } else {
                            $query->whereNull('cemetery_id')->orWhere('cemetery_id', '!=', $cemetery);
                        }
                    })->exists();
                if ($conflict) {
                    throw ValidationException::withMessages(['data' => 'An imported ID belongs to another cemetery.']);
                }
            }
            foreach (self::ENTITY_TABLES as $table) {
                foreach ($rows[$table] as $source) {
                    $row = $this->filterColumns($source, $table);
                    $row['cemetery_id'] = $cemetery;
                    if ($table === 'plots') {
                        $row['block_id'] = in_array($row['block_id'] ?? null, $blockIds, true) ? $row['block_id'] : null;
                        $row['nearest_path_node_id'] = in_array($row['nearest_path_node_id'] ?? null, $nodeIds, true) ? $row['nearest_path_node_id'] : null;
                    }
                    if ($table === 'reference_images') {
                        unset($row['image_path']); // Never use a path supplied by a file.
                        if (! empty($source['image_data'])) {
                            $decoded = base64_decode($source['image_data'], true);
                            if ($decoded === false) {
                                throw ValidationException::withMessages(['data' => 'Invalid reference image data.']);
                            }
                            $extension = match ($source['image_mime'] ?? '') {
                                'image/jpeg' => 'jpg', 'image/webp' => 'webp', default => 'png',
                            };
                            $row['image_path'] = 'reference-images/'.hash('sha256', $decoded).'.'.$extension;
                            Storage::disk('public')->put($row['image_path'], $decoded);
                        } elseif (! DB::table($table)->where('id', $row['id'])->exists()) {
                            throw ValidationException::withMessages(['data' => 'New reference images require image_data.']);
                        }
                    }
                    foreach ($row as $key => $value) {
                        if (is_array($value)) {
                            $row[$key] = json_encode($value, JSON_THROW_ON_ERROR);
                        }
                    }
                    DB::table($table)->updateOrInsert(['id' => $row['id']], $row);
                }
            }
            foreach ([['path_connections', $pathEdges, 'from_node_id', $nodeIds], ['plot_connections', $plotEdges, 'from_plot_id', $entityIds]] as [$table, $edges, $from, $ids]) {
                DB::table($table)->where('cemetery_id', $cemetery)->whereIn($from, $ids)->delete();
                foreach ($edges as $edge) {
                    $row = $this->filterColumns($edge, $table);
                    // Edge IDs are local implementation details; don't overwrite another map's edge.
                    $row['id'] = (string) Str::uuid();
                    $row['cemetery_id'] = $cemetery;
                    DB::table($table)->insert($row);
                }
            }
            BlockAssignment::syncForCemetery($cemetery);
        });
        ActivityLog::record('IMPORT_MAP_DATA', 'Map', 'Imported portable map entities.', $request, 'high');
        return response()->json(['success' => true, 'data' => array_map('count', $rows)]);
    }

    private function cemeteryScope(string $cemeteryId): ?string
    {
        return $cemeteryId === 'default-himlayan' ? null : $cemeteryId;
    }

    private function filterColumns(mixed $row, string $table): array
    {
        $attributes = $row instanceof \Illuminate\Database\Eloquent\Model ? $row->getAttributes() : $row;
        if ($row instanceof Block) {
            $attributes['polygon_vertices'] = $row->polygon_vertices;
        }

        return array_intersect_key($attributes, array_flip($this->tableColumns()[$table]));
    }
}
