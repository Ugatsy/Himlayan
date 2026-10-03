<?php

namespace App\Services;

use App\Models\BorderNode;
use App\Models\CemeteryMap;

/**
 * Geographic boundary of a cemetery, resolved from the geometry the system
 * already stores.
 *
 * A walkway node's ownership is decided by its `cemetery_id` string — it has no
 * foreign key to a border, block or map, and deliberately needs none. This
 * service is the separate, second line of defence: it answers "does this
 * coordinate actually sit inside the park that claims it?", which catches a node
 * dropped into another cemetery's area by an import, a hand-crafted API call, or
 * a stale client.
 *
 * Resolution order mirrors the editor's `getActiveBoundaryPolygon`:
 *   1. `border_nodes` for the cemetery, which is what an engineer actually draws
 *      and edits, ordered by its `sequence` so the ring closes correctly;
 *   2. `cemetery_maps.boundary_data`, the GeoJSON the map is initialised from,
 *      used when a map has a boundary but no placed border nodes yet.
 *
 * `contains()` is deliberately tri-state. A cemetery with no recorded boundary
 * returns null — unknown, not invalid — so a brand-new map can still be built
 * before its outline is finished. Treating "no boundary" as "outside" would
 * deadlock the editor's own border-first workflow.
 */
class CemeteryBoundaryService
{
    /** Minimum points before a set of coordinates is treated as a polygon. */
    private const MIN_POLYGON_POINTS = 3;

    /** @var array<string, array<int, array{0: float, 1: float}>|null> */
    private array $rings = [];

    public function forget(?string $cemeteryId = null): void
    {
        if ($cemeteryId === null) {
            $this->rings = [];

            return;
        }

        unset($this->rings[$cemeteryId]);
    }

    /**
     * The cemetery outline as `[lat, lng]` pairs, or null when none is recorded.
     *
     * @return array<int, array{0: float, 1: float}>|null
     */
    public function ring(?string $cemeteryId): ?array
    {
        if ($cemeteryId === null || trim($cemeteryId) === '') {
            return null;
        }

        if (array_key_exists($cemeteryId, $this->rings)) {
            return $this->rings[$cemeteryId];
        }

        return $this->rings[$cemeteryId] = $this->resolveRing($cemeteryId);
    }

    /**
     * Is this coordinate inside the cemetery?
     *
     * @return bool|null null when the cemetery has no recorded boundary
     */
    public function contains(?string $cemeteryId, float $lat, float $lng): ?bool
    {
        $ring = $this->ring($cemeteryId);

        if ($ring === null || count($ring) < self::MIN_POLYGON_POINTS) {
            return null;
        }

        return $this->pointInRing($lat, $lng, $ring);
    }

    /**
     * @return array<int, array{0: float, 1: float}>|null
     */
    private function resolveRing(string $cemeteryId): ?array
    {
        $fromBorderNodes = $this->ringFromBorderNodes($cemeteryId);

        if ($fromBorderNodes !== null) {
            return $fromBorderNodes;
        }

        return $this->ringFromBoundaryData($cemeteryId);
    }

    /**
     * @param  iterable<BorderNode>  $rows
     * @return array<int, array{0: float, 1: float}>|null
     */
    private function ringFromBorderNodes(string $cemeteryId): ?array
    {
        $nodes = BorderNode::query()
            ->where('cemetery_id', $cemeteryId)
            ->orderBy('sequence')
            ->orderBy('id')
            ->get(['lat', 'lng']);

        $points = [];
        foreach ($nodes as $node) {
            $points[] = [(float) $node->lat, (float) $node->lng];
        }

        return $this->finalize($points);
    }

    /**
     * Fall back to the map's GeoJSON outline.
     *
     * `boundary_data` stores GeoJSON, whose rings are `[lng, lat]` — the single
     * place in the codebase where that ordering appears, converted here so every
     * other layer can stay in `[lat, lng]`.
     *
     * @return array<int, array{0: float, 1: float}>|null
     */
    private function ringFromBoundaryData(string $cemeteryId): ?array
    {
        $map = CemeteryMap::query()
            ->where('cemetery_id', $cemeteryId)
            ->orWhere('id', $cemeteryId)
            ->first();

        if (! $map) {
            return null;
        }

        $geometry = $map->boundary_data['features'][0]['geometry'] ?? null;
        $coordinates = $geometry['coordinates'][0] ?? null;

        if (! is_array($coordinates)) {
            return null;
        }

        $points = [];
        foreach ($coordinates as $pair) {
            if (! is_array($pair) || count($pair) < 2) {
                continue;
            }
            // GeoJSON is [lng, lat].
            $points[] = [(float) $pair[1], (float) $pair[0]];
        }

        return $this->finalize($points);
    }

    /**
     * Drop unusable coordinates and require a real polygon before returning.
     *
     * @param  array<int, array{0: float, 1: float}>  $points
     * @return array<int, array{0: float, 1: float}>|null
     */
    private function finalize(array $points): ?array
    {
        $clean = [];
        foreach ($points as [$lat, $lng]) {
            if (! is_finite($lat) || ! is_finite($lng)) {
                continue;
            }
            if ($lat < -90 || $lat > 90 || $lng < -180 || $lng > 180) {
                continue;
            }
            $clean[] = [$lat, $lng];
        }

        return count($clean) >= self::MIN_POLYGON_POINTS ? $clean : null;
    }

    /**
     * Even-odd ray casting, identical to the editor's `isPointInPolygon` so the
     * client and server agree on where a boundary is.
     *
     * @param  array<int, array{0: float, 1: float}>  $ring
     */
    private function pointInRing(float $lat, float $lng, array $ring): bool
    {
        $inside = false;
        $count = count($ring);

        for ($i = 0, $j = $count - 1; $i < $count; $j = $i++) {
            [$latI, $lngI] = $ring[$i];
            [$latJ, $lngJ] = $ring[$j];

            if ((($latI > $lat) !== ($latJ > $lat))
                && ($lng < ($lngJ - $lngI) * ($lat - $latI) / ($latJ - $latI) + $lngI)) {
                $inside = ! $inside;
            }
        }

        return $inside;
    }
}