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
     * The full saved boundary for visitor geofencing: every polygon, each as
     * `[outer, ...holes]` rings of `[lat, lng]`, with the same source precedence
     * as `ring()` (border nodes, then `boundary_data`).
     *
     * Stricter than `ring()`: GeoJSON rings are never re-ordered, and any ring
     * that is not one simple loop makes the whole boundary invalid (null), so a
     * visitor is never geofenced against a shape nobody actually drew.
     *
     * @return array{source: string, polygons: array<int, array<int, array<int, array{0: float, 1: float}>>>}|null
     */
    public function polygons(?string $cemeteryId): ?array
    {
        if ($cemeteryId === null || trim($cemeteryId) === '') {
            return null;
        }

        $fromBorderNodes = $this->ringFromBorderNodes($cemeteryId);
        if ($fromBorderNodes !== null) {
            return $this->isSimpleRing($fromBorderNodes)
                ? ['source' => 'border_nodes', 'polygons' => [[$fromBorderNodes]]]
                : null;
        }

        $map = CemeteryMap::query()
            ->where('cemetery_id', $cemeteryId)
            ->orWhere('id', $cemeteryId)
            ->first();

        $polygons = [];
        foreach (($map?->boundary_data['features'] ?? []) as $feature) {
            $geometry = is_array($feature) ? ($feature['geometry'] ?? null) : null;
            $type = $geometry['type'] ?? null;
            $coordinates = $geometry['coordinates'] ?? null;
            if (! is_array($coordinates)) {
                continue;
            }
            $parts = match ($type) {
                'Polygon' => [$coordinates],
                'MultiPolygon' => $coordinates,
                default => [],
            };
            foreach ($parts as $part) {
                $rings = [];
                foreach (is_array($part) ? $part : [] as $geoRing) {
                    $ring = $this->geoJsonRing($geoRing);
                    if ($ring === null) {
                        return null;
                    }
                    $rings[] = $ring;
                }
                if ($rings !== []) {
                    $polygons[] = $rings;
                }
            }
        }

        return $polygons === [] ? null : ['source' => 'boundary_data', 'polygons' => $polygons];
    }

    /**
     * One GeoJSON ring (`[lng, lat]`, closing point repeated) as an open
     * `[lat, lng]` ring, or null when it is not a usable simple loop.
     *
     * @return array<int, array{0: float, 1: float}>|null
     */
    private function geoJsonRing(mixed $geoRing): ?array
    {
        if (! is_array($geoRing)) {
            return null;
        }
        $points = [];
        foreach ($geoRing as $pair) {
            if (! is_array($pair) || count($pair) < 2 || ! is_numeric($pair[0]) || ! is_numeric($pair[1])) {
                return null;
            }
            $points[] = [(float) $pair[1], (float) $pair[0]];
        }
        if (count($points) > 1 && $points[0] === $points[count($points) - 1]) {
            array_pop($points);
        }
        $clean = $this->finalize($points);

        return $clean !== null && count($clean) === count($points) && $this->isSimpleRing($clean) ? $clean : null;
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
     * Border markers in the order the boundary must be walked.
     *
     * `sequence` is the intended order, but it is only trustworthy while it
     * actually describes a loop. The marker editor does not always supply one —
     * a node created without a placement number is stored as `sequence = 0` —
     * so every node can tie at zero and the `id` tiebreak then orders them by
     * UUID, i.e. arbitrarily. Feeding a scrambled point list to an even-odd ray
     * cast does not fail loudly: it builds a *self-intersecting* ring, whose
     * "interior" is two small lobes rather than the park. Every legitimate node
     * then reads as outside the boundary and `assertInsideBoundary()` rejects it,
     * so path nodes, chains and splits all fail to save while looking correct on
     * screen.
     *
     * A cemetery outline is a simple closed loop, so whenever the stored order
     * does not produce one the points are re-walked around their centroid. That
     * is the same ordering the editor applies to border markers, and it is
     * order-independent, so it repairs the data instead of hiding it.
     *
     * @param  array<int, array{0: float, 1: float}>  $points
     * @return array<int, array{0: float, 1: float}>
     */
    private function orderIntoSimpleRing(array $points): array
    {
        if ($this->isSimpleRing($points)) {
            return $points;
        }

        $centerLat = array_sum(array_column($points, 0)) / count($points);
        $centerLng = array_sum(array_column($points, 1)) / count($points);

        $ordered = $points;
        usort($ordered, fn (array $a, array $b): int => $this->bearingFrom($a, $centerLat, $centerLng)
            <=> $this->bearingFrom($b, $centerLat, $centerLng));

        return $ordered;
    }

    /**
     * Angle of a point relative to the ring's centre, used only as a sort key.
     *
     * @param  array{0: float, 1: float}  $point
     */
    private function bearingFrom(array $point, float $centerLat, float $centerLng): float
    {
        return atan2($point[0] - $centerLat, $point[1] - $centerLng);
    }

    /**
     * Does this ring describe one simple (non self-intersecting) loop?
     *
     * Only proper crossings count: two edges that merely share an endpoint are
     * adjacent sides of the loop and always "touch", which is not a defect.
     *
     * @param  array<int, array{0: float, 1: float}>  $ring
     */
    private function isSimpleRing(array $ring): bool
    {
        $count = count($ring);
        if ($count < 3) {
            return true;
        }

        for ($i = 0; $i < $count; $i++) {
            $next = ($i + 1) % $count;

            for ($j = $i + 1; $j < $count; $j++) {
                $otherNext = ($j + 1) % $count;

                // Skip the edges that legitimately touch this one.
                if ($j === $i || $otherNext === $i || $next === $j) {
                    continue;
                }

                if ($this->edgesProperlyCross($ring[$i], $ring[$next], $ring[$j], $ring[$otherNext])) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * Do segments AB and CD cross somewhere other than a shared endpoint?
     *
     * @param  array{0: float, 1: float}  $a
     * @param  array{0: float, 1: float}  $b
     * @param  array{0: float, 1: float}  $c
     * @param  array{0: float, 1: float}  $d
     */
    private function edgesProperlyCross(array $a, array $b, array $c, array $d): bool
    {
        $d1 = $this->orientation($c, $d, $a);
        $d2 = $this->orientation($c, $d, $b);
        $d3 = $this->orientation($a, $b, $c);
        $d4 = $this->orientation($a, $b, $d);

        return (($d1 > 0 && $d2 < 0) || ($d1 < 0 && $d2 > 0))
            && (($d3 > 0 && $d4 < 0) || ($d3 < 0 && $d4 > 0));
    }

    /**
     * Twice the signed area of the triangle PQR — its sign says which side of
     * PQ the point R falls on.
     *
     * @param  array{0: float, 1: float}  $p
     * @param  array{0: float, 1: float}  $q
     * @param  array{0: float, 1: float}  $r
     */
    private function orientation(array $p, array $q, array $r): float
    {
        return ($q[0] - $p[0]) * ($r[1] - $p[1]) - ($q[1] - $p[1]) * ($r[0] - $p[0]);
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

        $points = $this->finalize($points);

        return $points === null ? null : $this->orderIntoSimpleRing($points);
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

        $points = $this->finalize($points);

        return $points === null ? null : $this->orderIntoSimpleRing($points);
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