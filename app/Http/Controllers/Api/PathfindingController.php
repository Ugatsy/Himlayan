<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Services\CemeteryBoundaryService;
use App\Services\PathfindingService;
use App\Support\RequiresCemeteryScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Read-only routing API over the saved walkway network.
 *
 * Every response is scoped to one cemetery so a route is never computed across
 * two different parks, and an unreachable destination is reported as such
 * instead of being papered over with a straight line.
 *
 * The scope is mandatory rather than optional. With no `cemetery_id`,
 * PathfindingService::graph(null) merges every cemetery into one adjacency map
 * and nearestNodeId() snaps to the nearest node anywhere — so an unscoped
 * request could both expose other parks' networks and route across a cemetery
 * boundary. Failing loudly is the only safe reading of a missing scope.
 */
class PathfindingController extends Controller
{
    use RequiresCemeteryScope;
    public function nodes(Request $request): JsonResponse
    {
        $cemeteryId = $this->cemeteryIdOrFail($request);
        if ($cemeteryId instanceof JsonResponse) {
            return $cemeteryId;
        }

        $query = PathNode::query()->where('cemetery_id', $cemeteryId);

        if ($nodeType = $request->query('node_type')) {
            $query->where('node_type', $nodeType);
        }

        return response()->json(['success' => true, 'data' => $query->orderBy('id')->get()]);
    }

    public function edges(Request $request): JsonResponse
    {
        $cemeteryId = $this->cemeteryIdOrFail($request);
        if ($cemeteryId instanceof JsonResponse) {
            return $cemeteryId;
        }

        $connections = PathConnection::query()
            ->where('cemetery_id', $cemeteryId)
            ->orderBy('id')
            ->get()
            ->filter(fn (PathConnection $edge) => $edge->isScopedTo($cemeteryId))
            ->values();

        return response()->json(['success' => true, 'data' => $connections]);
    }

    /**
     * The cemetery's saved boundary polygons, for the public map's
     * "navigate from my location" geofence. The visitor's position is checked in
     * the browser and never sent here.
     */
    public function boundary(Request $request, CemeteryBoundaryService $boundary): JsonResponse
    {
        $cemeteryId = $this->cemeteryIdOrFail($request);
        if ($cemeteryId instanceof JsonResponse) {
            return $cemeteryId;
        }

        return response()->json(['success' => true, 'data' => $boundary->polygons($cemeteryId)]);
    }

    /**
     * A* route between two walkway endpoints.
     *
     * `from` / `to` accept either a path node id or `<id|>:lat,lng` to snap a
     * raw coordinate onto the nearest walkable node — which is what lets a
     * visitor be routed "from the gate" without the caller knowing which node
     * the gate happens to be.
     *
     * A missing endpoint is a 400 (the documented contract for this endpoint);
     * an endpoint that cannot be snapped, or a pair with no connecting chain,
     * comes back as a 200 with `reachable: false` and an empty path.
     */
    public function findPath(Request $request, PathfindingService $service): JsonResponse
    {
        $from = $request->query('from');
        $to = $request->query('to');

        if (! $from || ! $to) {
            return response()->json([
                'success' => false,
                'error' => '`from` and `to` node IDs required',
            ], 400);
        }

        $cemeteryId = $this->cemeteryIdOrFail($request);
        if ($cemeteryId instanceof JsonResponse) {
            return $cemeteryId;
        }

        $fromId = $this->resolveEndpoint($service, (string) $from, $cemeteryId);
        $toId = $this->resolveEndpoint($service, (string) $to, $cemeteryId);

        if ($fromId === null || $toId === null) {
            return response()->json([
                'success' => false,
                'error' => 'Could not snap the route endpoints onto the walkway network',
            ], 422);
        }

        return response()->json([
            'success' => true,
            'data' => $service->findPath($fromId, $toId, $cemeteryId),
        ]);
    }

/**
     * Resolve an endpoint to a path node id, snapping `<id|>:lat,lng` onto the
     * nearest walkable node of this cemetery.
     *
     * `$cemeteryId` is always a real string here — the caller rejects an absent
     * scope — so an explicit node id belonging to another park can never be
     * accepted, and nearestNodeId() only ever considers this cemetery's nodes.
     */
    private function resolveEndpoint(PathfindingService $service, string $endpoint, string $cemeteryId): ?string
    {
        if (! str_contains($endpoint, ':')) {
            // A bare node id must belong to this cemetery. Returning it
            // unchecked would let a caller route from another park's node.
            return PathNode::query()
                ->where('id', $endpoint)
                ->where('cemetery_id', $cemeteryId)
                ->exists()
                ? $endpoint
                : null;
        }

        [$hint, $coordinates] = explode(':', $endpoint, 2);

        if (! preg_match('/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/', $coordinates, $matches)) {
            return null;
        }

        $lat = (float) $matches[1];
        $lng = (float) $matches[2];

        if ($lat < -90 || $lat > 90 || $lng < -180 || $lng > 180) {
            return null;
        }

        // An explicit node id still wins when it belongs to this cemetery.
        if ($hint !== '') {
            $exists = PathNode::query()
                ->where('id', $hint)
                ->where('cemetery_id', $cemeteryId)
                ->exists();

            if ($exists) {
                return $hint;
            }
        }

        // nearestNodeId() answers with a namespaced graph vertex id; unwrap
        // to the raw id at this boundary so the namespace can never leak into
        // findPath()'s callers or a response. findPath() re-resolves the raw
        // id through the same node-first rule, so behaviour is unchanged.
        $nearest = $service->nearestNodeId($lat, $lng, $cemeteryId);

        return $nearest === null ? null : $service->rawVertexId($nearest);
    }
}
