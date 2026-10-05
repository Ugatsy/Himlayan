<?php

namespace App\Services;

use App\Models\PathConnection;
use App\Models\PathNode;
use Illuminate\Support\Collection;

/**
 * Builds and queries the walkable routing graph for a cemetery.
 *
 * The graph is derived exclusively from the persisted `path_nodes` and
 * `path_connections` rows — the same rows the Engineer Workspace draws on the
 * map. There is no synthetic geometry and no straight-line fallback: when the
 * network cannot connect two points the caller gets an explicit "no route"
 * result instead of a fabricated line.
 *
 * Coordinate convention (single normalization point for this layer):
 *   - Database: dedicated `lat` / `lng` columns — no ordering ambiguity.
 *   - GeoJSON boundary ring: [lng, lat] (see CemeteryMap::boundary_data).
 *   - Every array this service emits or accepts is [lat, lng], matching Leaflet.
 */
class PathfindingService
{
    /**
     * Earth radius in meters.
     */
    private const EARTH_RADIUS = 6371000;

    /**
     * Per-request graph memo, keyed by cemetery id (or '*' for unscoped).
     *
     * @var array<string, array{nodes: array<string, array{id: string, lat: float, lng: float, label: string|null, nodeType: string}>, adjacency: array<string, array<string, int>>}>
     */
    private array $graphs = [];

    /**
     * Haversine distance between two lat/lng points in meters.
     */
    public function haversine(float $lat1, float $lon1, float $lat2, float $lon2): int
    {
        $dLat = deg2rad($lat2 - $lat1);
        $dLon = deg2rad($lon2 - $lon1);

        $a = sin($dLat / 2) ** 2
            + cos(deg2rad($lat1))
            * cos(deg2rad($lat2))
            * sin($dLon / 2) ** 2;

        $c = 2 * atan2(sqrt($a), sqrt(1 - $a));

        return (int) round(self::EARTH_RADIUS * $c);
    }

    /**
     * Drop the memoized graph. Called after any mutation so the next route
     * reflects the new network instead of a stale snapshot.
     */
    public function forget(?string $cemeteryId = null): void
    {
        if ($cemeteryId === null) {
            $this->graphs = [];

            return;
        }

        unset($this->graphs[$this->cacheKey($cemeteryId)]);
    }

    /**
     * The point on segment a→b closest to `point`, in `[lat, lng]`.
     *
     * Mirrors the client-side projection in `resources/js/lib/pathNetwork.ts` so
     * a node inserted into a walkway lands on the walkway itself rather than
     * wherever the engineer happened to click. The parameter `t` is clamped to
     * `[0, 1]`, so a click past an endpoint snaps to that endpoint instead of
     * running off the end of an infinite line.
     *
     * Uses a local equirectangular projection: accurate at the few-hundred-meter
     * scale a cemetery occupies, with no geometry dependency.
     *
     * @param  array{lat: float, lng: float}  $point
     * @param  array{lat: float, lng: float}  $a
     * @param  array{lat: float, lng: float}  $b
     * @return array{lat: float, lng: float, t: float}
     */
    public function projectOntoSegment(array $point, array $a, array $b): array
    {
        $meanLatRad = deg2rad(($a['lat'] + $b['lat']) / 2);
        $metersPerLatDeg = 111320.0;
        $metersPerLngDeg = 111320.0 * cos($meanLatRad);

        $px = ($point['lng'] - $a['lng']) * $metersPerLngDeg;
        $py = ($point['lat'] - $a['lat']) * $metersPerLatDeg;
        $bx = ($b['lng'] - $a['lng']) * $metersPerLngDeg;
        $by = ($b['lat'] - $a['lat']) * $metersPerLatDeg;

        $lengthSq = $bx * $bx + $by * $by;
        $t = $lengthSq === 0.0 ? 0.0 : max(0.0, min(1.0, ($px * $bx + $py * $by) / $lengthSq));

        return [
            'lat' => $a['lat'] + ($b['lat'] - $a['lat']) * $t,
            'lng' => $a['lng'] + ($b['lng'] - $a['lng']) * $t,
            't' => $t,
        ];
    }

    /**
     * The walkable graph for a cemetery.
     *
     * Only `is_accessible` nodes are walkable, and an edge only enters the
     * graph when *both* endpoints are walkable nodes of the same cemetery —
     * so a route can never leak across a cemetery boundary even if a stale
     * or hand-edited row says otherwise.
     *
     * `label` is the engineer's own `node_label`, or 'Entrance' for an unlabelled
     * gate. It is null for an unlabelled walkway node: a node id is an internal
     * identifier, never something to hand a visitor, so the graph records that
     * there is no human name instead of inventing one from the primary key.
     *
     * @return array{nodes: array<string, array{id: string, lat: float, lng: float, label: string|null, nodeType: string}>, adjacency: array<string, array<string, int>>}
     */
    public function graph(?string $cemeteryId = null): array
    {
        $key = $this->cacheKey($cemeteryId);
        if (isset($this->graphs[$key])) {
            return $this->graphs[$key];
        }

        $nodeQuery = PathNode::query()->where('is_accessible', true);
        if ($cemeteryId !== null) {
            $nodeQuery->where('cemetery_id', $cemeteryId);
        }

        /** @var array<string, array{id: string, lat: float, lng: float, label: string|null, nodeType: string}> $nodes */
        $nodes = [];
        foreach ($nodeQuery->get(['id', 'lat', 'lng', 'node_label', 'node_type']) as $node) {
            $nodeType = $node->node_type === 'entrance' ? 'entrance' : 'path';
            $nodes[$node->id] = [
                'id' => $node->id,
                'lat' => (float) $node->lat,
                'lng' => (float) $node->lng,
                'label' => $node->node_label ?: ($nodeType === 'entrance' ? 'Entrance' : null),
                'nodeType' => $nodeType,
            ];
        }

        $edgeQuery = PathConnection::query();
        if ($cemeteryId !== null) {
            // Rows that predate the cemetery_id backfill carry NULL here; they
            // are still considered, then filtered by endpoint below.
            $edgeQuery->where(function ($query) use ($cemeteryId) {
                $query->where('cemetery_id', $cemeteryId)->orWhereNull('cemetery_id');
            });
        }

        /** @var array<string, array<string, int>> $adjacency */
        $adjacency = [];
        foreach ($nodes as $id => $_) {
            $adjacency[$id] = [];
        }

        foreach ($edgeQuery->get(['from_node_id', 'to_node_id']) as $edge) {
            $from = $edge->from_node_id;
            $to = $edge->to_node_id;

            if ($from === $to) {
                continue;
            }
            if (! isset($nodes[$from], $nodes[$to])) {
                // Dangling or cross-scope edge — not part of this walkable graph.
                continue;
            }

            $weight = max(1, $this->haversine(
                $nodes[$from]['lat'],
                $nodes[$from]['lng'],
                $nodes[$to]['lat'],
                $nodes[$to]['lng'],
            ));

            // Parallel edges collapse to the cheapest one so A* never walks a
            // duplicated neighbor twice.
            $adjacency[$from][$to] = min($adjacency[$from][$to] ?? $weight, $weight);
            $adjacency[$to][$from] = min($adjacency[$to][$from] ?? $weight, $weight);
        }

        return $this->graphs[$key] = ['nodes' => $nodes, 'adjacency' => $adjacency];
    }

    /**
     * Run A* across the saved walkway network.
     *
     * Returns a reachable=false result (with an empty `path`) when the network
     * has no connecting chain — never a fabricated straight line.
     *
     * @return array{
     *     path: array<int, array{nodeId: string, lat: float, lng: float, label: string|null, distanceFromPrevious: int}>,
     *     totalDistance: int,
     *     nodesVisited: int,
     *     reachable: bool,
     *     reason: string|null
     * }
     */
    public function findPath(string $fromNodeId, string $toNodeId, ?string $cemeteryId = null): array
    {
        $graph = $this->graph($cemeteryId);
        ['nodes' => $nodes, 'adjacency' => $adjacency] = $graph;

        if (! isset($nodes[$fromNodeId])) {
            return $this->unreachable('Start node not found in this cemetery');
        }
        if (! isset($nodes[$toNodeId])) {
            return $this->unreachable('Destination node not found in this cemetery');
        }

        $end = $nodes[$toNodeId];
        $cameFrom = [];
        $gScore = [];
        $closed = [];

        $gScore[$fromNodeId] = 0;
        $openSet = [$fromNodeId];
        $nodesVisited = 0;

        while ($openSet !== []) {
            $currentId = $this->lowestScore($openSet, $gScore, $nodes, $end);
            $openSet = array_values(array_filter($openSet, fn ($id) => $id !== $currentId));

            if ($currentId === $toNodeId) {
                return $this->reconstructPath($nodes, $cameFrom, $fromNodeId, $toNodeId, $nodesVisited);
            }

            // Never expand a node twice: without this a graph with converging
            // edges re-explores the same node and inflates nodesVisited.
            if (isset($closed[$currentId])) {
                continue;
            }
            $closed[$currentId] = true;
            $nodesVisited++;

            foreach ($adjacency[$currentId] ?? [] as $neighborId => $weight) {
                if (isset($closed[$neighborId])) {
                    continue;
                }

                $tentativeG = $gScore[$currentId] + $weight;
                $known = $gScore[$neighborId] ?? INF;

                if ($tentativeG >= $known) {
                    continue;
                }

                $cameFrom[$neighborId] = $currentId;
                $gScore[$neighborId] = $tentativeG;

                if (! in_array($neighborId, $openSet, true)) {
                    $openSet[] = $neighborId;
                }
            }
        }

        return $this->unreachable('No walkway route connects these points', $nodesVisited);
    }

    /**
     * The walkable node closest to a geographic point.
     *
     * Entrances and lot destinations are stored as coordinates, not graph
     * vertices, so routing resolves them to the nearest node on the network
     * instead of inventing a connection.
     */
    public function nearestNodeId(
        float $lat,
        float $lng,
        ?string $cemeteryId = null,
        ?string $nodeType = null,
    ): ?string {
        $nodes = $this->graph($cemeteryId)['nodes'];

        $bestId = null;
        $bestDistance = INF;

        foreach ($nodes as $id => $node) {
            if ($nodeType !== null && $node['nodeType'] !== $nodeType) {
                continue;
            }

            $distance = $this->haversine($lat, $lng, $node['lat'], $node['lng']);
            if ($distance < $bestDistance) {
                $bestDistance = $distance;
                $bestId = $id;
            }
        }

        return $bestId;
    }

    /**
     * The entrance (gate) node closest to a point, if the cemetery has one.
     */
    public function nearestEntranceId(float $lat, float $lng, ?string $cemeteryId = null): ?string
    {
        return $this->nearestNodeId($lat, $lng, $cemeteryId, 'entrance');
    }

    /**
     * Pick the open node with the lowest f-score (g + admissible haversine
     * heuristic). Linear scan — a cemetery graph is small and this keeps the
     * hot path free of allocations.
     *
     * @param  array<int, string>  $openSet
     * @param  array<string, int>  $gScore
     * @param  array<string, array{id: string, lat: float, lng: float, label: string|null, nodeType: string}>  $nodes
     * @param  array{id: string, lat: float, lng: float, label: string|null, nodeType: string}  $end
     */
    private function lowestScore(array $openSet, array $gScore, array $nodes, array $end): string
    {
        $bestId = $openSet[0];
        $bestF = INF;

        foreach ($openSet as $id) {
            $node = $nodes[$id];
            $f = ($gScore[$id] ?? INF)
                + $this->haversine($node['lat'], $node['lng'], $end['lat'], $end['lng']);

            if ($f < $bestF) {
                $bestF = $f;
                $bestId = $id;
            }
        }

        return $bestId;
    }

    /**
     * @param  array<string, array{id: string, lat: float, lng: float, label: string|null, nodeType: string}> $nodes
     * @param  array<string, string> $cameFrom
     * @return array{path: array<int, array{nodeId: string, lat: float, lng: float, label: string|null, distanceFromPrevious: int}>, totalDistance: int, nodesVisited: int, reachable: bool, reason: string|null}
     */
    private function reconstructPath(array $nodes, array $cameFrom, string $fromNodeId, string $toNodeId, int $nodesVisited): array
    {
        $chain = [];
        $cursor = $toNodeId;

        while ($cursor !== null) {
            if (! isset($nodes[$cursor])) {
                break;
            }
            $chain[] = $cursor;
            $cursor = $cameFrom[$cursor] ?? null;
        }

        $chain = array_reverse($chain);

        // A partial chain would mean the goal was reached without a real
        // predecessor walk — treat it as unreachable rather than truncating.
        if ($chain === [] || $chain[0] !== $fromNodeId) {
            return $this->unreachable('No walkway route connects these points', $nodesVisited);
        }

        $steps = [];
        $total = 0;

        foreach ($chain as $index => $id) {
            $node = $nodes[$id];
            $leg = 0;

            if ($index > 0) {
                $previous = $nodes[$chain[$index - 1]];
                $leg = $this->haversine($previous['lat'], $previous['lng'], $node['lat'], $node['lng']);
                $total += $leg;
            }

            $steps[] = [
                'nodeId' => $id,
                'lat' => $node['lat'],
                'lng' => $node['lng'],
                'label' => $node['label'],
                'distanceFromPrevious' => $leg,
            ];
        }

        return [
            'path' => $steps,
            'totalDistance' => $total,
            'nodesVisited' => $nodesVisited,
            'reachable' => true,
            'reason' => null,
        ];
    }

    /**
     * @return array{path: array<int, array{nodeId: string, lat: float, lng: float, label: string|null, distanceFromPrevious: int}>, totalDistance: int, nodesVisited: int, reachable: bool, reason: string|null}
     */
    private function unreachable(string $reason, int $nodesVisited = 0): array
    {
        return [
            'path' => [],
            'totalDistance' => 0,
            'nodesVisited' => $nodesVisited,
            'reachable' => false,
            'reason' => $reason,
        ];
    }

    private function cacheKey(?string $cemeteryId): string
    {
        return $cemeteryId ?? '*';
    }
}
