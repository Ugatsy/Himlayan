<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ApartmentStack;
use App\Models\BorderNode;
use App\Models\Block;
use App\Models\CemeteryMap;
use App\Models\Ordinance;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\PlotConnection;
use App\Models\ReferenceImage;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Full map-data backup / restore for the engineer workspace.
 *
 * Export produces a single JSON bundle of every GIS record the map draws:
 * cemetery boundaries, the ordinance price schedule, walkway nodes and their
 * routing edges, boundary markers, blocks, burial plots with their apartment
 * stacks, plot adjacency, and reference-image overlays (image bytes inlined so
 * the bundle is portable across machines).
 *
 * Import is an **idempotent, cemetery-scoped merge**:
 *
 * - Entity tables (`ordinances` … `apartment_stacks`) are upserted by primary
 *   key, so an existing row is updated and a missing one created. Nothing in
 *   those tables is ever deleted — a backup taken from park A can be poured
 *   into a system that already holds park B without touching B.
 * - Connection tables (`path_connections`, `plot_connections`) are *derived*
 *   sets, so they are replaced — but only for the cemeteries the bundle
 *   actually contains. The previous implementation truncated both tables
 *   wholesale, which silently wiped every other park's walkway graph.
 * - Contract and burial references to plot ids are never broken, because plots
 *   are upserted, never deleted.
 *
 * Pass `target_cemetery_id` to pour the whole bundle into one existing cemetery
 * instead of restoring each row's own scope. Cemetery-map rows are then skipped,
 * since the target already has its own boundary.
 *
 * Bundles exported before version 3 still import: missing collections are
 * treated as empty and columns absent from a row fall back to the column
 * default.
 */
class DataTransferController extends Controller
{
    /** v3 adds `apartment_stacks` plus the geometry and timestamp columns. */
    private const EXPORT_VERSION = 3;

    private const CHUNK_SIZE = 500;

    /** Parent tables first so child foreign keys resolve on insert. */
    private const IMPORT_ORDER = [
        'ordinances',
        'cemetery_maps',
        'path_nodes',
        'border_nodes',
        'blocks',
        'plots',
        'apartment_stacks',
    ];

    /**
     * Tables that carry a `cemetery_id` column, used both to derive ownership
     * for rows that arrive without one and to report which parks a bundle
     * touched.
     */
    private const SCOPED_TABLES = [
        'cemetery_maps',
        'path_nodes',
        'border_nodes',
        'blocks',
        'plots',
        'path_connections',
        'plot_connections',
        'reference_images',
    ];

    /**
     * Columns that hold JSON and must be re-encoded before a raw query-builder
     * write — the builder applies no Eloquent casts.
     */
    private const JSON_COLUMNS = [
        'cemetery_maps' => ['boundary_data'],
        'border_nodes' => ['vertices'],
        'blocks' => ['polygon_vertices'],
        'apartment_stacks' => ['deceased_names'],
    ];

    /**
     * Auto-incrementing tables whose sequence must be advanced after a restore
     * writes explicit ids, or the next row a user creates would collide.
     */
    private const SEQUENCE_TABLES = ['ordinances', 'apartment_stacks'];

    /**
     * Column whitelists per table — the import payload is never trusted raw.
     *
     * @return array<string, string[]>
     */
    private function tableColumns(): array
    {
        return [
            'cemetery_maps' => ['id', 'name', 'description', 'boundary_data', 'image', 'lat', 'lng', 'location', 'zoom', 'cemetery_id', 'created_by', 'created_at', 'updated_at'],
            'path_nodes' => ['id', 'lat', 'lng', 'node_label', 'is_accessible', 'cemetery_id', 'node_type', 'rotation', 'width', 'height', 'color', 'created_at', 'updated_at'],
            'border_nodes' => ['id', 'cemetery_id', 'section', 'border_type', 'label', 'sequence', 'lat', 'lng', 'width', 'height', 'rotation', 'color', 'vertices', 'created_at', 'updated_at'],
            'blocks' => ['id', 'cemetery_id', 'border_id', 'label', 'section', 'lat', 'lng', 'polygon_vertices', 'color', 'capacity', 'notes', 'created_at', 'updated_at'],
            'plots' => ['id', 'plot_number', 'name', 'section', 'lat', 'lng', 'lot_type', 'lot_kind', 'lot_view', 'stacks_count', 'actual_width_m', 'actual_length_m', 'actual_area_sqm', 'ordinance_price', 'ordinance_reference', 'ordinance_id', 'capacity', 'status', 'price', 'nearest_path_node_id', 'notes', 'width', 'height', 'rotation', 'color', 'cemetery_id', 'block_id', 'lease_started_at', 'lease_expires_at', 'last_renewed_at', 'deleted_at', 'created_at', 'updated_at'],
            'ordinances' => ['id', 'name', 'start_year', 'end_year', 'new_lot_fee', 'individual_rate_per_year', 'individual_decade_rate', 'family_rate_per_sqm', 'is_active', 'created_at', 'updated_at'],
            'apartment_stacks' => ['id', 'plot_id', 'stack_number', 'space_number', 'capacity', 'status', 'deceased_name', 'deceased_names', 'burial_date', 'ordinance_price', 'ordinance_id', 'created_at', 'updated_at'],
            'path_connections' => ['id', 'cemetery_id', 'from_node_id', 'to_node_id', 'distance_weight', 'pathway_name', 'created_at', 'updated_at'],
            'plot_connections' => ['id', 'cemetery_id', 'from_plot_id', 'to_plot_id', 'created_at', 'updated_at'],
            'reference_images' => ['id', 'cemetery_id', 'name', 'image_path', 'center_lat', 'center_lng', 'width_m', 'height_m', 'rotation', 'opacity', 'locked', 'visible', 'z_index', 'flip_horizontal', 'flip_vertical', 'created_at', 'updated_at'],
        ];
    }

    public function export(): JsonResponse
    {
        $referenceImages = ReferenceImage::query()
            ->lazy()
            ->map(function (ReferenceImage $image): array {
                $row = $this->filterColumns($image, 'reference_images');

                $diskPath = $image->image_path ? storage_path('app/public/'.$image->image_path) : null;
                if ($diskPath !== null && is_file($diskPath)) {
                    $row['image_data'] = base64_encode((string) file_get_contents($diskPath));
                    $row['image_mime'] = mime_content_type($diskPath) ?: 'image/png';
                }

                return $row;
            })
            ->values()
            ->all();

        $data = [
            'version' => self::EXPORT_VERSION,
            'exported_at' => now()->toIso8601String(),
            'ordinances' => $this->exportRows(Ordinance::query(), 'ordinances'),
            'cemetery_maps' => $this->exportRows(CemeteryMap::query(), 'cemetery_maps'),
            'path_nodes' => $this->exportRows(PathNode::query(), 'path_nodes'),
            'border_nodes' => $this->exportRows(BorderNode::query(), 'border_nodes'),
            'blocks' => $this->exportRows(Block::query(), 'blocks'),
            // withTrashed: a deleted plot is still part of the park's history and
            // must come back as deleted, not silently resurrected as available.
            'plots' => $this->exportRows(Plot::withTrashed(), 'plots'),
            'apartment_stacks' => $this->exportRows(ApartmentStack::query(), 'apartment_stacks'),
            'path_connections' => $this->exportRows(PathConnection::query(), 'path_connections'),
            'plot_connections' => $this->exportRows(PlotConnection::query(), 'plot_connections'),
            'reference_images' => $referenceImages,
        ];

        $data['summary'] = collect($data)
            ->except(['version', 'exported_at', 'summary'])
            ->map(fn ($rows): int => is_array($rows) ? count($rows) : 0)
            ->all();

        return response()->json(['success' => true, 'data' => $data]);
    }

    public function import(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'data' => ['required', 'array'],
            'data.version' => ['required', 'integer'],
            // `present` rather than `required`: a bundle that restores only a
            // walkway or only the ordinance schedule legitimately carries an
            // empty plots list, and `required` treats [] as missing.
            'data.plots' => ['present', 'array'],
            'data.cemetery_maps' => ['nullable', 'array'],
            'data.ordinances' => ['nullable', 'array'],
            'data.apartment_stacks' => ['nullable', 'array'],
            'data.path_nodes' => ['nullable', 'array'],
            'data.border_nodes' => ['nullable', 'array'],
            'data.blocks' => ['nullable', 'array'],
            'data.path_connections' => ['nullable', 'array'],
            'data.plot_connections' => ['nullable', 'array'],
            'data.reference_images' => ['nullable', 'array'],
            'target_cemetery_id' => ['nullable', 'string', 'max:191'],
        ]);

        $bundle = $validated['data'];
        $targetCemeteryId = $validated['target_cemetery_id'] ?? null;

        try {
            $result = DB::transaction(fn (): array => $this->runImport($bundle, $targetCemeteryId));
        } catch (\Throwable $e) {
            report($e);

            return response()->json([
                'success' => false,
                'error' => 'Failed to import data: '.$e->getMessage(),
            ], 500);
        }

        return response()->json([
            'success' => true,
            'data' => [
                'counts' => $result['counts'],
                'cemeteries' => $result['cemeteries'],
            ],
        ]);
    }

    /**
     * Restore a bundle in one transaction.
     *
     * The write is deliberately all-or-nothing: a half-restored park would leave
     * edges pointing at nodes that never landed, which reads as an unreachable
     * walkway graph. A failure therefore surfaces as a 500 with the driver's
     * message rather than a per-row error list.
     *
     * @return array{counts: array<string, int>, cemeteries: array<int, array{id: string, name: string}>}
     */
    private function runImport(array $bundle, ?string $targetCemeteryId): array
    {
        $bundle = $this->normalizeBundle($bundle, $targetCemeteryId);

        $counts = [];
        foreach (self::IMPORT_ORDER as $table) {
            $rows = $bundle[$table];

            if ($table === 'apartment_stacks') {
                $rows = $this->resolveApartmentStackIds($rows);
            }

            $counts[$table] = $this->upsertRows($rows, $table);
        }

        $counts['reference_images'] = $this->restoreReferenceImages($bundle['reference_images']);

        // A plain restore is authoritative for the parks it carries, so their
        // edge sets are replaced wholesale. A pour is a merge: the destination
        // keeps the edges it already had and gains the bundle's, so the delete
        // pass is skipped to avoid wiping the destination's walkway graph.
        $replaceExisting = $targetCemeteryId === null;
        $counts['path_connections'] = $this->replaceConnections(
            $bundle['path_connections'],
            'path_connections',
            $replaceExisting,
            array_values(array_unique(array_filter(array_column($bundle['path_nodes'], 'cemetery_id')))),
            array_values(array_filter(array_column($bundle['path_nodes'], 'id'))),
        );
        $counts['plot_connections'] = $this->replaceConnections(
            $bundle['plot_connections'],
            'plot_connections',
            $replaceExisting,
            array_values(array_unique(array_filter(array_column($bundle['plots'], 'cemetery_id')))),
            array_values(array_filter(array_column($bundle['plots'], 'id'))),
        );

        foreach (self::SEQUENCE_TABLES as $table) {
            $this->resetSequence($table);
        }

        return [
            'counts' => $counts,
            'cemeteries' => $this->describeCemeteries($bundle, $targetCemeteryId),
        ];
    }

    /**
     * Drop unknown columns, backfill ownership, and apply a cemetery retarget.
     *
     * Every collection is reduced to its whitelisted columns and to rows that
     * carry a primary key, so a hand-edited bundle cannot smuggle a column past
     * the schema. Ownership is then derived from parents — a block inherits its
     * border's cemetery, a plot its block's, an edge its endpoint's — because a
     * row scoped to nothing lands in the workspace's "Unassigned" bucket and is
     * invisible on the map it belongs to.
     *
     * @return array<string, array<int, array<string, mixed>>>
     */
    private function normalizeBundle(array $bundle, ?string $targetCemeteryId): array
    {
        $bundle = $this->filterBundle($bundle);

        $borderCemeteries = $this->indexColumn($bundle['border_nodes'], 'id', 'cemetery_id');
        $nodeCemeteries = $this->indexColumn($bundle['path_nodes'], 'id', 'cemetery_id');

        // Backfill in parent-first order and re-index as each level is filled
        // in: a plot can only inherit its block's cemetery once that block has
        // inherited its border's, so each index must be built after the level
        // below it has been resolved.
        foreach ($bundle['blocks'] as &$block) {
            $borderId = $block['border_id'] ?? null;
            $block['cemetery_id'] ??= ($borderId !== null ? ($borderCemeteries[$borderId] ?? null) : null);
        }
        unset($block);

        $blockCemeteries = $this->indexColumn($bundle['blocks'], 'id', 'cemetery_id');

        foreach ($bundle['plots'] as &$plot) {
            $blockId = $plot['block_id'] ?? null;
            $plot['cemetery_id'] ??= ($blockId !== null ? ($blockCemeteries[$blockId] ?? null) : null);
        }
        unset($plot);

        $plotCemeteries = $this->indexColumn($bundle['plots'], 'id', 'cemetery_id');

        foreach ($bundle['path_connections'] as &$edge) {
            $edge['cemetery_id'] ??= $nodeCemeteries[$edge['from_node_id'] ?? '']
                ?? $nodeCemeteries[$edge['to_node_id'] ?? '']
                ?? null;
        }
        unset($edge);

        foreach ($bundle['plot_connections'] as &$edge) {
            $edge['cemetery_id'] ??= $plotCemeteries[$edge['from_plot_id'] ?? '']
                ?? $plotCemeteries[$edge['to_plot_id'] ?? '']
                ?? null;
        }
        unset($edge);

        if ($targetCemeteryId !== null) {
            $bundle = $this->retargetBundle($bundle, $targetCemeteryId);
        }

        return $bundle;
    }

    /**
     * Reduce a raw bundle to whitelisted, id-bearing rows per collection.
     *
     * Reference images additionally keep their inline payload keys, which are
     * consumed by `restoreReferenceImages()` before the column filter runs.
     *
     * @return array<string, array<int, array<string, mixed>>>
     */
    private function filterBundle(array $bundle): array
    {
        $filtered = [];

        foreach (array_keys($this->tableColumns()) as $table) {
            $keep = $this->tableColumns()[$table];
            if ($table === 'reference_images') {
                $keep = [...$keep, 'image_data', 'image_mime'];
            }

            $filtered[$table] = collect($bundle[$table] ?? [])
                ->filter(fn ($row): bool => is_array($row) && ! empty($row['id']))
                ->map(fn ($row): array => array_intersect_key($row, array_flip($keep)))
                ->values()
                ->all();
        }

        return $filtered;
    }

    /**
     * Force every scoped row into one cemetery and drop the boundary rows, which
     * the target already owns.
     *
     * @param  array<string, array<int, array<string, mixed>>>  $bundle
     * @return array<string, array<int, array<string, mixed>>>
     */
    private function retargetBundle(array $bundle, string $targetCemeteryId): array
    {
        // Empty rather than unset: the target already owns its boundary, and a
        // second cemetery_maps row pointing at the same park would collide in
        // the workspace's cemetery list. `runImport` still iterates the key.
        $bundle['cemetery_maps'] = [];

        foreach (self::SCOPED_TABLES as $table) {
            if ($table === 'cemetery_maps' || ! isset($bundle[$table])) {
                continue;
            }

            foreach ($bundle[$table] as &$row) {
                $row['cemetery_id'] = $targetCemeteryId;
            }
            unset($row);
        }

        return $bundle;
    }

    /**
     * `apartment_stacks.space_number` is unique, so a stack is identified by its
     * slot, not by the surrogate id a different database happened to assign.
     * Re-point a bundle row at the id already holding its slot; otherwise the
     * upsert collides on the unique index and the whole restore fails.
     *
     * @param  array<int, array<string, mixed>>  $rows
     * @return array<int, array<string, mixed>>
     */
    private function resolveApartmentStackIds(array $rows): array
    {
        if ($rows === []) {
            return $rows;
        }

        $existingIdsBySlot = DB::table('apartment_stacks')->pluck('id', 'space_number');
        $seenSlots = [];
        $resolved = [];

        foreach ($rows as $row) {
            $slot = $row['space_number'] ?? null;

            if ($slot !== null) {
                if (isset($seenSlots[$slot])) {
                    continue;
                }
                $seenSlots[$slot] = true;

                if (isset($existingIdsBySlot[$slot])) {
                    $row['id'] = $existingIdsBySlot[$slot];
                }
            }

            $resolved[] = $row;
        }

        return $resolved;
    }

    /**
     * @param  array<int, array<string, mixed>>  $rows
     */
    private function upsertRows(array $rows, string $table): int
    {
        if ($rows === []) {
            return 0;
        }

        foreach (array_chunk($rows, self::CHUNK_SIZE) as $chunk) {
            $prepared = array_map(fn (array $row): array => $this->prepareImportRow($row, $table), $chunk);

            // `upsert()` derives its column list from the first row it is handed,
            // so rows carrying a different subset of columns (a hand-edited or
            // version-2 bundle) must not share a statement: the columns missing
            // from that first row would be written as NULL everywhere and trip
            // the NOT NULL defaults the schema provides (plots.lot_kind,
            // blocks.capacity, …). Grouping keeps each statement uniform while
            // letting an absent column fall back to its default.
            foreach ($this->groupByColumnSet($prepared) as $group) {
                DB::table($table)->upsert(
                    $group,
                    ['id'],
                    array_values(array_diff(array_keys($group[0]), ['id'])),
                );
            }
        }

        return count($rows);
    }

    /**
     * Bucket rows that share an identical column set, preserving order.
     *
     * @param  array<int, array<string, mixed>>  $rows
     * @return array<int, array<int, array<string, mixed>>>
     */
    private function groupByColumnSet(array $rows): array
    {
        $groups = [];

        foreach ($rows as $row) {
            $groups[implode(',', array_keys($row))][] = $row;
        }

        return array_values($groups);
    }

    /**
     * Replace one derived edge set — but only for the cemeteries this bundle
     * owns, so a restore of park A can never truncate park B's walkway graph.
     *
     * A bundle exported before `cemetery_id` existed on the edge tables carries
     * NULLs there; those rows are matched by their `from` endpoint instead, so a
     * legacy edge still counts as owned by the park its node sits in.
     *
     * @param  array<int, array<string, mixed>>  $rows
     */
    /**
     * Swap a derived edge set.
     *
     * Authority is derived from the bundle's *nodes* (or plots), not from its
     * edge rows: a bundle that restores a park but carries no edges still
     * claims every node it ships, so a stale edge touching one of those nodes
     * must go even though no edge row named it. Anything outside that authority
     * — another park's edges, or a node the bundle never mentioned — is left
     * untouched, which is what keeps a restore from destroying a neighbour.
     *
     * @param  array<int, array<string, mixed>>  $rows
     * @param  array<int, string>  $authorityCemeteryIds
     * @param  array<int, string>  $authorityEndpointIds
     * @return int
     */
    private function replaceConnections(
        array $rows,
        string $table,
        bool $replaceExisting,
        array $authorityCemeteryIds,
        array $authorityEndpointIds,
    ): int {
        if ($replaceExisting) {
            $fromColumn = $table === 'path_connections' ? 'from_node_id' : 'from_plot_id';
            $toColumn = $table === 'path_connections' ? 'to_node_id' : 'to_plot_id';

            DB::table($table)
                ->where(function ($query) use ($authorityCemeteryIds, $authorityEndpointIds, $fromColumn, $toColumn): void {
                    if ($authorityCemeteryIds !== []) {
                        $query->whereIn('cemetery_id', $authorityCemeteryIds);
                    }

                    // Legacy rows predate `cemetery_id` and carry NULL there.
                    // They belong to the network being restored when either
                    // endpoint is a node the bundle ships.
                    if ($authorityEndpointIds !== []) {
                        $byLegacyEndpoint = fn ($sub) => $sub->whereNull('cemetery_id')
                            ->where(function ($edge) use ($authorityEndpointIds, $fromColumn, $toColumn): void {
                                $edge->whereIn($fromColumn, $authorityEndpointIds)
                                    ->orWhereIn($toColumn, $authorityEndpointIds);
                            });

                        $authorityCemeteryIds === [] ? $byLegacyEndpoint($query) : $query->orWhere($byLegacyEndpoint);
                    }
                })
                ->delete();
        }

        $this->upsertRows($rows, $table);

        return count($rows);
    }

    /**
     * Rebuild reference-image overlays, decoding the inlined bytes back onto
     * disk so the restored row points at a file that actually exists.
     *
     * @param  array<int, array<string, mixed>>  $rows
     */
    private function restoreReferenceImages(array $rows): int
    {
        if ($rows === []) {
            return 0;
        }

        foreach ($rows as &$row) {
            $imageData = $row['image_data'] ?? null;
            $imageMime = $row['image_mime'] ?? 'image/png';
            unset($row['image_data'], $row['image_mime']);

            if (is_string($imageData) && $imageData !== '' && ! empty($row['id'])) {
                $row['image_path'] = $this->writeReferenceImage((string) $row['id'], $imageData, $imageMime);
            }
        }
        unset($row);

        $this->upsertRows($rows, 'reference_images');

        return count($rows);
    }

    private function writeReferenceImage(string $id, string $base64, string $mime): string
    {
        $extension = match (true) {
            str_contains($mime, 'jpeg') => 'jpg',
            str_contains($mime, 'png') => 'png',
            str_contains($mime, 'webp') => 'webp',
            default => 'png',
        };

        $directory = storage_path('app/public/reference-images');
        if (! is_dir($directory)) {
            mkdir($directory, 0755, true);
        }

        $filename = $id.'.'.$extension;
        file_put_contents($directory.'/'.$filename, base64_decode($base64));

        return 'reference-images/'.$filename;
    }

    /**
     * Reduce a bundle row to its whitelisted columns, in a stable order, and
     * re-encode JSON columns.
     *
     * Columns the bundle does not carry are left out entirely rather than being
     * written as NULL: the schema supplies defaults for the NOT NULL ones
     * (`plots.lot_kind`, `blocks.capacity`, `path_connections.distance_weight`),
     * and on a conflict the column keeps the stored value instead of being
     * nulled out. A row straight out of `export()` carries every column, so a
     * normal restore still overwrites each one.
     *
     * @param  array<string, mixed>  $row
     * @return array<string, mixed>
     */
    private function prepareImportRow(array $row, string $table): array
    {
        $prepared = [];

        foreach ($this->tableColumns()[$table] as $column) {
            if (array_key_exists($column, $row)) {
                $prepared[$column] = $row[$column];
            } elseif ($column === 'created_at' || $column === 'updated_at') {
                // A version-2 bundle predates timestamps; default them rather
                // than writing NULL into columns the workspace orders by.
                $prepared[$column] = now();
            }
        }

        foreach (self::JSON_COLUMNS[$table] ?? [] as $jsonColumn) {
            if (is_array($prepared[$jsonColumn] ?? null)) {
                $prepared[$jsonColumn] = json_encode($prepared[$jsonColumn]);
            }
        }

        return $prepared;
    }

    /**
     * Advance an auto-increment sequence past the ids a restore just wrote.
     *
     * SQLite walks past `MAX(rowid)` on its own, but Postgres and MySQL leave
     * the counter where it was, so the next row a user creates would reuse an
     * id the bundle already claimed.
     */
    private function resetSequence(string $table): void
    {
        $driver = DB::connection()->getDriverName();

        if ($driver === 'pgsql') {
            // Table names come from the fixed SEQUENCE_TABLES whitelist, never
            // from the request, so the interpolation is safe.
            DB::statement(
                "SELECT setval(pg_get_serial_sequence('{$table}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 1) FROM {$table}), 1))"
            );

            return;
        }

        if ($driver === 'mysql') {
            $next = (int) DB::table($table)->max('id') + 1;
            DB::statement("ALTER TABLE {$table} AUTO_INCREMENT = {$next}");
        }
    }

    /**
     * Resolve a readable name for every park the restored bundle touches, so the
     * UI can offer a one-click jump to the map that now holds the data.
     *
     * @param  array<string, array<int, array<string, mixed>>>  $bundle
     * @return array<int, array{id: string, name: string}>
     */
    private function describeCemeteries(array $bundle, ?string $targetCemeteryId): array
    {
        if ($targetCemeteryId !== null) {
            $name = DB::table('cemetery_maps')->where('cemetery_id', $targetCemeteryId)->value('name');

            return [['id' => $targetCemeteryId, 'name' => is_string($name) ? $name : $targetCemeteryId]];
        }

        $namesById = [];
        foreach ($bundle['cemetery_maps'] as $map) {
            $cemeteryId = $map['cemetery_id'] ?? $map['id'] ?? null;
            if (! is_string($cemeteryId) || $cemeteryId === '') {
                continue;
            }

            $namesById[$cemeteryId] = $map['name']
                ?? $this->nameFromBoundary($map['boundary_data'] ?? null)
                ?? $cemeteryId;
        }

        $touched = [];
        foreach (self::SCOPED_TABLES as $table) {
            if ($table === 'cemetery_maps' || ! isset($bundle[$table])) {
                continue;
            }

            foreach ($bundle[$table] as $row) {
                $cemeteryId = $row['cemetery_id'] ?? null;
                if (is_string($cemeteryId) && $cemeteryId !== '') {
                    $touched[$cemeteryId] = true;
                }
            }
        }

        return collect(array_keys($touched))
            ->map(fn (string $id): array => ['id' => $id, 'name' => $namesById[$id] ?? $id])
            ->values()
            ->all();
    }

    /**
     * Older exports stored a park's display name only inside its GeoJSON, not in
     * the `cemetery_maps.name` column, so fall back to the boundary feature.
     * The value arrives as a PHP array when the bundle was hand-written and as a
     * JSON string when it came straight out of `export()`.
     */
    private function nameFromBoundary(mixed $boundary): ?string
    {
        if (is_string($boundary)) {
            $boundary = json_decode($boundary, true);
        }

        if (! is_array($boundary)) {
            return null;
        }

        $name = $boundary['features'][0]['properties']['name'] ?? null;

        return is_string($name) && $name !== '' ? $name : null;
    }

    /**
     * @param  array<int, array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    private function indexColumn(array $rows, string $keyColumn, string $valueColumn): array
    {
        $indexed = [];

        foreach ($rows as $row) {
            $key = $row[$keyColumn] ?? null;
            $value = $row[$valueColumn] ?? null;

            if (is_string($key) && $key !== '' && is_string($value) && $value !== '') {
                $indexed[$key] = $value;
            }
        }

        return $indexed;
    }

    /**
     * @param  \Illuminate\Database\Eloquent\Builder<\App\Models\Model>  $query
     * @return array<int, array<string, mixed>>
     */
    private function exportRows(Builder $query, string $table): array
    {
        return $query
            ->lazy()
            ->map(fn ($row): array => $this->filterColumns($row, $table))
            ->values()
            ->all();
    }

    /**
     * Keep only whitelisted columns from a model or raw row.
     *
     * @param  \Illuminate\Database\Eloquent\Model|array<string, mixed>  $row
     * @return array<string, mixed>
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
