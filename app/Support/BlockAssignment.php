<?php

namespace App\Support;

use App\Models\Block;
use App\Models\Plot;

/**
 * Re-derives `plots.block_id` from the block polygons.
 *
 * A plot belongs to whichever block polygon contains its point — that is the
 * only definition the system has, and nothing in the UI lets an engineer say
 * otherwise. Historically the column was written in exactly one place: the
 * `POST /api/plots` call that creates the lot. So a block drawn, reshaped,
 * dragged or deleted *after* its plots already existed never reached the
 * database, and the association lived only in the engineer's browser until the
 * next reload wiped it. "Draw the block first, then the plots" was the only
 * order that stuck.
 *
 * Rather than have the client PUT every affected plot (which it cannot do
 * reliably — it does not know which rows the server has already written, and a
 * block still waiting on its own POST has no id to send), the recompute lives
 * here and runs on the server whenever a block's geometry or lifetime changes.
 * That makes the outcome order-independent: block-then-plot and
 * plot-then-block converge on the same rows.
 *
 * The point-in-polygon test is the same ray cast as `isPointInPolygon` in
 * `EngineerWorkspacePage.tsx`, over the same `[lat, lng]` vertex pairs, so the
 * editor's optimistic reassignment and the stored value never disagree.
 */
class BlockAssignment
{
    /**
     * Lot types that never belong to a block. A block and a border *are* the
     * geometry; a lot is what the geometry contains. Mirrored in
     * `reassignPlotBlockIds` on the client.
     */
    private const NON_PLOT_LOT_TYPES = ['block', 'border'];

    /**
     * Recompute the owning block for every plot in one cemetery.
     *
     * A plot that is inside no block is cleared, so deleting a block — or
     * dragging it off its lots — releases those plots instead of leaving a
     * dangling id behind.
     *
     * @param  string|null  $cemeteryId  Null targets the unscoped ("Unassigned
     *                                   plots") bucket, matching the sentinel
     *                                   the editor uses client-side.
     * @return int Number of plot rows actually written.
     */
    public static function syncForCemetery(?string $cemeteryId): int
    {
        $blocks = self::usableBlocks($cemeteryId);
        $changed = 0;

        foreach (self::plotsIn($cemeteryId) as $plot) {
            $blockId = self::owningBlock($blocks, (float) $plot->lat, (float) $plot->lng);

            if ($plot->block_id === $blockId) {
                continue;
            }

            Plot::query()->whereKey($plot->id)->update(['block_id' => $blockId]);
            $changed++;
        }

        return $changed;
    }

    /**
     * Recompute the owning block for one plot.
     *
     * Used when a lot is moved. The cemetery-wide pass would also be correct
     * but would rewrite unrelated rows, and a single drag can touch dozens of
     * plots — so each moved lot resolves against its own park's blocks.
     */
    public static function syncPlot(Plot $plot): void
    {
        if ($plot->lot_type === null || in_array($plot->lot_type, self::NON_PLOT_LOT_TYPES, true)) {
            return;
        }

        if ($plot->lat === null || $plot->lng === null) {
            return;
        }

        $blockId = self::owningBlock(
            self::usableBlocks($plot->cemetery_id),
            (float) $plot->lat,
            (float) $plot->lng,
        );

        if ($plot->block_id !== $blockId) {
            $plot->forceFill(['block_id' => $blockId])->saveQuietly();
        }
    }

    /**
     * Recompute across every cemetery that owns a block.
     *
     * Used by the import path and the backfill command, where the geometry of
     * every block may have changed at once.
     *
     * @return int Number of plot rows actually written.
     */
    public static function syncAll(): int
    {
        $changed = 0;

        foreach (Block::query()->distinct()->orderBy('cemetery_id')->pluck('cemetery_id') as $cemeteryId) {
            $changed += self::syncForCemetery($cemeteryId === null ? null : (string) $cemeteryId);
        }

        return $changed;
    }

    /**
     * Lot-shaped rows in one cemetery, carrying only what the test needs.
     *
     * @return \Illuminate\Support\Collection<int, Plot>
     */
    private static function plotsIn(?string $cemeteryId)
    {
        $query = Plot::query()
            ->select(['id', 'lat', 'lng', 'block_id'])
            ->whereNotNull('lat')
            ->whereNotNull('lng')
            ->whereNotIn('lot_type', self::NON_PLOT_LOT_TYPES);

        return ($cemeteryId === null
            ? $query->whereNull('cemetery_id')
            : $query->where('cemetery_id', $cemeteryId)
        )->get();
    }

    /**
     * The first block in creation order whose polygon contains the point.
     *
     * Blocks are validated against each other on write, so two of them cannot
     * overlap; "first match" is only a tiebreak for the legacy rows that
     * predate that rule.
     *
     * @param  array<int, array{id: string, polygon: array<int, array<int, float>>}>  $blocks
     */
    private static function owningBlock(array $blocks, float $lat, float $lng): ?string
    {
        foreach ($blocks as $block) {
            if (self::contains($block['polygon'], $lat, $lng)) {
                return $block['id'];
            }
        }

        return null;
    }

    /**
     * Blocks in one cemetery that can actually contain a point.
     *
     * A block with no usable polygon is skipped rather than treated as
     * "contains everything": the editor only ever draws blocks as polygons, so
     * a vertex-less row is either mid-import or legacy, and must not swallow
     * the whole cemetery's plots.
     *
     * @return array<int, array{id: string, polygon: array<int, array<int, float>>}>
     */
    private static function usableBlocks(?string $cemeteryId): array
    {
        $query = Block::query();

        $query = $cemeteryId === null
            ? $query->whereNull('cemetery_id')
            : $query->where('cemetery_id', $cemeteryId);

        $blocks = [];

        foreach ($query->orderBy('created_at')->get() as $block) {
            $polygon = self::normalizePolygon($block->polygon_vertices);

            if ($polygon !== null) {
                $blocks[] = ['id' => (string) $block->id, 'polygon' => $polygon];
            }
        }

        return $blocks;
    }

    /**
     * Coerce a `polygon_vertices` value into `[lat, lng]` float pairs, or null
     * when it cannot describe an area.
     *
     * @return array<int, array<int, float>>|null
     */
    private static function normalizePolygon(mixed $vertices): ?array
    {
        if (is_string($vertices)) {
            $vertices = json_decode($vertices, true);
        }

        if (! is_array($vertices) || count($vertices) < 3) {
            return null;
        }

        $polygon = [];

        foreach ($vertices as $vertex) {
            if (! is_array($vertex) || ! isset($vertex[0], $vertex[1]) || ! is_numeric($vertex[0]) || ! is_numeric($vertex[1])) {
                return null;
            }

            $polygon[] = [(float) $vertex[0], (float) $vertex[1]];
        }

        return $polygon;
    }

    /** Test block membership with the same polygon normalization as plot assignment. */
    public static function containsPoint(mixed $vertices, float $lat, float $lng): bool
    {
        $polygon = self::normalizePolygon($vertices);

        return $polygon !== null && self::contains($polygon, $lat, $lng);
    }

    /**
     * Ray-casting point-in-polygon over `[lat, lng]` vertices.
     *
     * The ray is cast along the latitude axis from the point being tested, and
     * the half-open `>` comparison on `lng` rejects the edges that lie on the
     * ray. That comparison is also what keeps the division safe: it is false
     * whenever `lngI === lngJ`, so a constant-longitude edge short-circuits
     * before the denominator can be zero.
     *
     * This is the same test as `isPointInPolygon` in
     * `EngineerWorkspacePage.tsx`, term for term, so a plot sitting on a shared
     * edge cannot resolve one way in the editor and the other way here.
     *
     * @param  array<int, array<int, float>>  $polygon
     */
    private static function contains(array $polygon, float $lat, float $lng): bool
    {
        $count = count($polygon);
        $inside = false;

        for ($i = 0, $j = $count - 1; $i < $count; $j = $i++) {
            $latI = $polygon[$i][0];
            $lngI = $polygon[$i][1];
            $latJ = $polygon[$j][0];
            $lngJ = $polygon[$j][1];

            // Written as one short-circuiting expression on purpose: the
            // division must not be evaluated when the edge lies on the ray.
            if (($lngI > $lng) !== ($lngJ > $lng)
                && $lat < $latI + (($latJ - $latI) * ($lng - $lngI) / ($lngJ - $lngI))) {
                $inside = ! $inside;
            }
        }

        return $inside;
    }
}
