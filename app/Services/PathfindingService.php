<?php

namespace App\Services;

use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\PlotConnection;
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
     * @param  ?string  $cemeteryId  null skips cemetery isolation and merges every
     *                               park into one graph — intended for internal/admin
     *                               inspection only, never for guest routing.
     * @return array{nodes: array<string, array{id: string, lat: float, lng: float, label: string|null, nodeType: string}>, adjacency: array<string, array<string, int>>}
     */
    public function graph(?string $cemeteryId = null): array
    {
        $key = $this->cacheKey($cemeteryId);
        if (isset($this->graphs[$key])) {
            return $this->graphs[$key];
        }

        /** @var array<string, array{id: string, lat: float, lng: float, label: string|null, nodeType: string}> $nodes */
        $nodes = [];

        // Walkway vertices (path + entrance nodes).
        $nodeQuery = PathNode::query()->where('is_accessible', true);
        if ($cemeteryId !== null) {
            $nodeQuery->where('cemetery_id', $cemeteryId);
        }
        foreach ($nodeQuery->get(['id', 'lat', 'lng', 'node_label', 'node_type']) as $node) {
            $nodeType = $node->node_type === 'entrance' ? 'entrance' : 'path';
            $vertexId = 'node:' . $node->id;
            $nodes[$vertexId] = [
                'id' => $node->id,
                'lat' => (float) $node->lat,
                'lng' => (float) $node->lng,
                'label' => $node->node_label ?: ($nodeType === 'entrance' ? 'Entrance' : null),
                'nodeType' => $nodeType,
            ];
        }

        // Plot vertices: every lot with coordinates is a potential endpoint,
        // regardless of whether it has been wired into the walkway network.
        $plotQuery = Plot::query()->whereNotNull('lat')->whereNotNull('lng');
        if ($cemeteryId !== null) {
            $plotQuery->where('cemetery_id', $cemeteryId);
        }
        foreach ($plotQuery->get(['id', 'plot_number', 'name', 'lat', 'lng']) as $plot) {
            $vertexId = 'plot:' . $plot->id;
            $label = $plot->plot_number;
            if ($label === null || $label === '') {
                $label = $plot->name;
            }
            if ($label === null || $label === '') {
                $label = null;
            }
            $nodes[$vertexId] = [
                'id' => $plot->id,
                'lat' => (float) $plot->lat,
                'lng' => (float) $plot->lng,
                'label' => $label,
                'nodeType' => 'plot',
            ];
        }

        /** @var array<string, array<string, int>> $adjacency */
        $adjacency = [];
        foreach (array_keys($nodes) as $id) {
            $adjacency[$id] = [];
        }

        // Path connections (walkway graph).
        $edgeQuery = PathConnection::query();
        if ($cemeteryId !== null) {
            $edgeQuery->where(function ($query) use ($cemeteryId) {
                $query->where('cemetery_id', $cemeteryId)->orWhereNull('cemetery_id');
            });
        }
        foreach ($edgeQuery->get(['from_node_id', 'to_node_id']) as $edge) {
            $from = 'node:' . $edge->from_node_id;
            $to = 'node:' . $edge->to_node_id;

            if ($from === $to) {
                continue;
            }
            if (! isset($nodes[$from], $nodes[$to])) {
                continue;
            }

            $weight = max(1, $this->haversine(
                $nodes[$from]['lat'],
                $nodes[$from]['lng'],
                $nodes[$to]['lat'],
                $nodes[$to]['lng'],
            ));

            $adjacency[$from][$to] = min($adjacency[$from][$to] ?? $weight, $weight);
            $adjacency[$to][$from] = min($adjacency[$to][$from] ?? $weight, $weight);
        }

        // Plot connections (lot adjacency, including plot<->walkway edges).
        // Cost note: vertexForRawId() issues up to two indexed PK lookups per
        // row here; if plot_connections ever grows large, prefetch id→kind
        // maps once per graph() build instead.
        $plotEdgeQuery = PlotConnection::query();
        if ($cemeteryId !== null) {
            $plotEdgeQuery->where(function ($query) use ($cemeteryId) {
                $query->where('cemetery_id', $cemeteryId)->orWhereNull('cemetery_id');
            });
        }
        foreach ($plotEdgeQuery->get(['from_plot_id', 'to_plot_id']) as $edge) {
            $from = $this->vertexForRawId((string) $edge->from_plot_id, $nodes, $cemeteryId);
            $to = $this->vertexForRawId((string) $edge->to_plot_id, $nodes, $cemeteryId);

            if ($from === null || $to === null || $from === $to) {
                continue;
            }
            if (! isset($nodes[$from], $nodes[$to])) {
                continue;
            }

            $weight = max(1, $this->haversine(
                $nodes[$from]['lat'],
                $nodes[$from]['lng'],
                $nodes[$to]['lat'],
                $nodes[$to]['lng'],
            ));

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

        $fromNodeId = $this->resolveVertexId($fromNodeId, $nodes, $cemeteryId);
        $toNodeId = $this->resolveVertexId($toNodeId, $nodes, $cemeteryId);

        if ($fromNodeId === null) {
            return $this->unreachable('Start node not found in this cemetery');
        }
        if ($toNodeId === null) {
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
     *
     * Returns a namespaced graph vertex id (node:{id}). Callers must not
     * persist or return this value directly; unwrap to a raw id at the
     * boundary (see PathfindingController::resolveEndpoint()).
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
            if ($node['nodeType'] === 'plot') {
                continue;
            }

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
                'nodeId' => $this->rawVertexId($id),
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

    /**
     * Map a persisted id (plot or path node) to its namespaced graph vertex.
     *
     * Bare ids resolve PATH NODES FIRST: the HTTP layer validates endpoint
     * ids against `path_nodes`, so a bare id that reaches the graph from a
     * request is a path node by construction — and a raw id shared by a plot
     * and a walkway node must never silently resolve to the plot. A plot
     * endpoint is addressed explicitly as `plot:{id}`.
     *
     * An id that is already an exact graph key (`plot:{id}` / `node:{id}`)
     * and exists in the vertex set passes through unchanged. Otherwise the
     * database decides: the node lookup is scoped to the cemetery and only
     * accepts walkable nodes, and the plot lookup is scoped to the cemetery
     * too. An id with no matching row in this cemetery resolves to null and
     * the caller drops the edge — a route can never leak across a cemetery
     * boundary through a stale or hand-edited row.
     *
     * @param  array<string, array{id: string, lat: float, lng: float, label: string|null, nodeType: string}>  $nodes
     */
    private function vertexForRawId(string $rawId, array $nodes, ?string $cemeteryId): ?string
    {
        // An already-namespaced id is authoritative when the vertex exists.
        if ((str_starts_with($rawId, 'plot:') || str_starts_with($rawId, 'node:'))
            && isset($nodes[$rawId])) {
            return $rawId;
        }

        $nodeQuery = PathNode::query()
            ->where('id', $rawId)
            ->where('is_accessible', true);
        if ($cemeteryId !== null) {
            $nodeQuery->where('cemetery_id', $cemeteryId);
        }
        if ($nodeQuery->exists()) {
            return 'node:' . $rawId;
        }

        $plotQuery = Plot::query()->where('id', $rawId);
        if ($cemeteryId !== null) {
            $plotQuery->where('cemetery_id', $cemeteryId);
        }
        if ($plotQuery->exists()) {
            return 'plot:' . $rawId;
        }

        return null;
    }

    /**
     * Normalize an incoming endpoint id (raw or already namespaced) to a
     * vertex present in this graph.
     *
     * Delegates to vertexForRawId() so bare ids get the same node-first
     * ordering everywhere — one rule, one place.
     *
     * @param  array<string, array{id: string, lat: float, lng: float, label: string|null, nodeType: string}>  $nodes
     */
    private function resolveVertexId(string $id, array $nodes, ?string $cemeteryId): ?string
    {
        $vertex = $this->vertexForRawId($id, $nodes, $cemeteryId);

        return $vertex !== null && isset($nodes[$vertex]) ? $vertex : null;
    }

    /**
     * Strip the internal namespace prefix so public responses carry raw ids.
     *
     * Public: PathfindingController::resolveEndpoint() unwraps the
     * namespaced id nearestNodeId() returns before it can flow anywhere else.
     */
    public function rawVertexId(string $vertexId): string
    {
        if (str_starts_with($vertexId, 'plot:') || str_starts_with($vertexId, 'node:')) {
            return substr($vertexId, 5);
        }

        return $vertexId;
    }

    private function cacheKey(?string $cemeteryId): string
    {
        return $cemeteryId ?? '*';
    }
}
