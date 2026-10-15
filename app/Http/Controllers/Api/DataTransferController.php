<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\BorderNode;
use App\Models\Block;
use App\Models\CemeteryMap;
use App\Models\Ordinance;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\PlotConnection;
use App\Models\ReferenceImage;
use App\Support\BlockAssignment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Full map-data backup / restore for the engineer workspace.
 *
 * Export produces a single JSON bundle of every GIS + inventory record.
 * Import performs an idempotent upsert-by-id merge: existing records are
 * updated, missing ones created; connection sets are replaced wholesale
 * since they are derived collections. Contract/burial references to plot
 * ids are never broken because plots are upserted, never deleted.
 */
class DataTransferController extends Controller
{
    private const EXPORT_VERSION = 2;

    /**
     * Column whitelists per table — the import payload is never trusted raw.
     *
     * @return array<string, string[]>
     */
    private function tableColumns(): array
    {
        return [
            'cemetery_maps' => ['id', 'name', 'description', 'boundary_data', 'image', 'lat', 'lng', 'location', 'zoom', 'cemetery_id', 'created_by'],
            'path_nodes' => ['id', 'lat', 'lng', 'node_label', 'is_accessible', 'cemetery_id', 'node_type', 'rotation', 'width', 'height', 'color'],
            'border_nodes' => ['id', 'cemetery_id', 'section', 'border_type', 'label', 'sequence', 'lat', 'lng', 'width', 'height', 'rotation', 'color'],
            'blocks' => ['id', 'cemetery_id', 'border_id', 'label', 'section', 'lat', 'lng', 'polygon_vertices', 'color', 'capacity', 'notes'],
            'plots' => ['id', 'plot_number', 'name', 'section', 'lat', 'lng', 'lot_type', 'lot_kind', 'lot_view', 'stacks_count', 'actual_width_m', 'actual_length_m', 'actual_area_sqm', 'ordinance_price', 'ordinance_reference', 'ordinance_id', 'capacity', 'status', 'price', 'nearest_path_node_id', 'notes', 'width', 'height', 'rotation', 'color', 'cemetery_id', 'block_id', 'lease_started_at', 'lease_expires_at', 'last_renewed_at'],
            'ordinances' => ['id', 'name', 'start_year', 'end_year', 'new_lot_fee', 'individual_rate_per_year', 'individual_decade_rate', 'family_rate_per_sqm', 'is_active'],
            'apartment_stacks' => ['id', 'plot_id', 'stack_number', 'space_number', 'capacity', 'status', 'deceased_name', 'deceased_names', 'burial_date', 'ordinance_price', 'ordinance_id'],
            'path_connections' => ['id', 'cemetery_id', 'from_node_id', 'to_node_id', 'distance_weight', 'pathway_name'],
            'plot_connections' => ['id', 'cemetery_id', 'from_plot_id', 'to_plot_id'],
            'reference_images' => ['id', 'cemetery_id', 'name', 'image_path', 'center_lat', 'center_lng', 'width_m', 'height_m', 'rotation', 'opacity', 'locked', 'visible', 'z_index', 'flip_horizontal', 'flip_vertical'],
        ];
    }

    public function export(Request $request): JsonResponse
    {
        $referenceImages = ReferenceImage::all()->map(function ($img) {
            $row = $this->filterColumns($img, 'reference_images');
            $diskPath = storage_path('app/public/' . $img->image_path);
            if ($img->image_path && file_exists($diskPath)) {
                $row['image_data'] = base64_encode(file_get_contents($diskPath));
                $row['image_mime'] = mime_content_type($diskPath);
            }
            return $row;
        })->values();

        ActivityLog::record('EXPORT_MAP_DATA', 'Map', 'Exported a full GIS backup bundle.', $request);

        return response()->json([
            'success' => true,
                'data' => [
                    'version' => self::EXPORT_VERSION,
                    'exported_at' => now()->toIso8601String(),
                    'ordinances' => Ordinance::all()->map(fn ($o) => $this->filterColumns($o, 'ordinances'))->values(),
                    'cemetery_maps' => CemeteryMap::all()->map(fn ($m) => $this->filterColumns($m, 'cemetery_maps'))->values(),
                'path_nodes' => PathNode::all()->map(fn ($n) => $this->filterColumns($n, 'path_nodes'))->values(),
                'border_nodes' => BorderNode::all()->map(fn ($n) => $this->filterColumns($n, 'border_nodes'))->values(),
                'blocks' => Block::all()->map(fn ($b) => $this->filterColumns($b, 'blocks'))->values(),
                'plots' => Plot::all()->map(fn ($p) => $this->filterColumns($p, 'plots'))->values(),
                'path_connections' => PathConnection::all()->map(fn ($e) => $this->filterColumns($e, 'path_connections'))->values(),
                'plot_connections' => PlotConnection::all()->map(fn ($c) => $this->filterColumns($c, 'plot_connections'))->values(),
                'reference_images' => $referenceImages,
            ],
        ]);
    }

    public function import(Request $request): JsonResponse
    {
        $data = $request->validate([
            'data' => ['required', 'array'],
            'data.version' => ['required', 'integer'],
            'data.plots' => ['required', 'array'],
            'data.cemetery_maps' => ['nullable', 'array'],
            'data.ordinances' => ['nullable', 'array'],
            'data.apartment_stacks' => ['nullable', 'array'],
            'data.path_nodes' => ['nullable', 'array'],
            'data.border_nodes' => ['nullable', 'array'],
            'data.blocks' => ['nullable', 'array'],
            'data.path_connections' => ['nullable', 'array'],
            'data.plot_connections' => ['nullable', 'array'],
            'data.reference_images' => ['nullable', 'array'],
        ]);

        $bundle = $data['data'];

        try {
            DB::transaction(function () use ($bundle): void {
                // Insert parents before children so FKs resolve:
                // ordinances -> maps -> path_nodes -> border_nodes -> blocks -> plots -> connections.
                foreach (['ordinances', 'cemetery_maps', 'path_nodes', 'border_nodes', 'blocks', 'plots', 'apartment_stacks'] as $table) {
                    foreach ($this->rowsFor($bundle, $table) as $row) {
                        DB::table($table)->updateOrInsert(
                            ['id' => $row['id']],
                            $row
                        );
                    }
                }

                // Restore reference images — decode base64 image data and write files to disk.
                foreach ($this->rowsFor($bundle, 'reference_images') as $row) {
                    $imageData = $row['image_data'] ?? null;
                    $imageMime = $row['image_mime'] ?? 'image/png';
                    unset($row['image_data'], $row['image_mime']);

                    if ($imageData && !empty($row['id'])) {
                        $ext = match (true) {
                            str_contains($imageMime, 'jpeg') => 'jpg',
                            str_contains($imageMime, 'png')  => 'png',
                            str_contains($imageMime, 'webp') => 'webp',
                            default => 'png',
                        };
                        $filename = $row['id'] . '.' . $ext;
                        $dir = storage_path('app/public/reference-images');
                        if (!is_dir($dir)) {
                            mkdir($dir, 0755, true);
                        }
                        file_put_contents($dir . '/' . $filename, base64_decode($imageData));
                        $row['image_path'] = 'reference-images/' . $filename;
                    }

                    if (!empty($row['id'])) {
                        DB::table('reference_images')->updateOrInsert(
                            ['id' => $row['id']],
                            $row
                        );
                    }
                }

                // Connections are derived sets — replace them wholesale.
                DB::table('path_connections')->delete();
                foreach ($this->rowsFor($bundle, 'path_connections') as $row) {
                    DB::table('path_connections')->insert($row);
                }

                // Re-derive edge ownership from the endpoints. A bundle
                // exported before `path_connections.cemetery_id` existed has a
                // NULL there, which would make the restored network invisible
                // to every cemetery-scoped read.
                $nodeCemeteries = DB::table('path_nodes')
                    ->whereNotNull('cemetery_id')
                    ->pluck('cemetery_id', 'id');

                DB::table('path_connections')
                    ->whereNull('cemetery_id')
                    ->orderBy('id')
                    ->each(function ($edge) use ($nodeCemeteries) {
                        $from = $nodeCemeteries[$edge->from_node_id] ?? null;
                        $to = $nodeCemeteries[$edge->to_node_id] ?? null;

                        if ($from === null || $to === null || $from !== $to) {
                            return;
                        }

                        DB::table('path_connections')
                            ->where('id', $edge->id)
                            ->update(['cemetery_id' => $from]);
                    });

                DB::table('plot_connections')->delete();
                foreach ($this->rowsFor($bundle, 'plot_connections') as $row) {
                    DB::table('plot_connections')->insert($row);
                }

                // `block_id` is the other derived set. The bundle carries
                // whatever the exporting database happened to hold, which is
                // stale for any plot whose block was drawn after it — so the
                // authoritative value is recomputed from the polygons that were
                // just restored.
                BlockAssignment::syncAll();
            });
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'success' => false,
                'error' => 'Failed to import data: '.$e->getMessage(),
            ], 500);
        }

        ActivityLog::record(
            'IMPORT_MAP_DATA',
            'Map',
            'Imported a GIS backup bundle (plots: '.count($this->rowsFor($bundle, 'plots'))
                .', blocks: '.count($this->rowsFor($bundle, 'blocks'))
                .', path_nodes: '.count($this->rowsFor($bundle, 'path_nodes')).').',
            $request,
            'high',
        );

        return response()->json([
            'success' => true,
            'data' => [
                'plots' => count($this->rowsFor($bundle, 'plots')),
                'blocks' => count($this->rowsFor($bundle, 'blocks')),
                'border_nodes' => count($this->rowsFor($bundle, 'border_nodes')),
                'path_nodes' => count($this->rowsFor($bundle, 'path_nodes')),
                'path_connections' => count($this->rowsFor($bundle, 'path_connections')),
                'plot_connections' => count($this->rowsFor($bundle, 'plot_connections')),
                'cemetery_maps' => count($this->rowsFor($bundle, 'cemetery_maps')),
                'reference_images' => count($this->rowsFor($bundle, 'reference_images')),
            ],
        ]);
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function rowsFor(array $bundle, string $table): array
    {
        $rows = $bundle[$table] ?? [];

        return collect($rows)
            ->filter(fn ($row) => is_array($row) && ! empty($row['id']))
            ->map(fn ($row) => $this->filterColumns($row, $table))
            ->values()
            ->all();
    }

    /**
     * Keep only whitelisted columns from a model or raw row.
     */
    private function filterColumns($row, string $table): array
    {
        $allowed = $this->tableColumns()[$table];
        $attributes = $row instanceof \Illuminate\Database\Eloquent\Model ? $row->getAttributes() : $row;

        return collect($attributes)
            ->intersectByKeys(array_flip($allowed))
            ->all();
    }
}
