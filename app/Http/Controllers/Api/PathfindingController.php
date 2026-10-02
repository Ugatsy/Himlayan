<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Services\PathfindingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Read-only routing API over the saved walkway network.
 *
 * Every response is scoped to a cemetery so a route is never computed across
 * two different parks, and an unreachable destination is reported as such
 * instead of being papered over with a straight line.
 */
class PathfindingController extends Controller
{
    public function nodes(Request $request): JsonResponse
    {
        $cemeteryId = $request->query('cemetery_id');

        $nodes = PathNode::query()
            ->when($cemeteryId, fn ($query) => $query->where('cemetery_id', $cemeteryId))
            ->orderBy('id')
            ->get();

        return response()->json(['success' => true, 'data' => $nodes]);
    }

    public function edges(Request $request): JsonResponse
    {
        $cemeteryId = $request->query('cemetery_id');

        $edges = PathConnection::query()
            ->when($cemeteryId, fn ($query) => $query->where('cemetery_id', $cemeteryId))
            ->orderBy('id')
            ->get()
            ->filter(fn (PathConnection $edge) => $edge->isScopedTo($cemeteryId))
            ->values();

        return response()->json(['success' => true, 'data' => $edges]);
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

        $cemeteryId = $request->query('cemetery_id');
        $cemeteryId = $cemeteryId !== null ? (string) $cemeteryId : null;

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
     * Resolve an endpoint to a path node id, snapping `<id|>:lat,lng` onto
     * the nearest walkable node of this cemetery.
     */
    private function resolveEndpoint(PathfindingService $service, string $endpoint, ?string $cemeteryId): ?string
    {
        if (! str_contains($endpoint, ':')) {
            return $endpoint;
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
                ->when($cemeteryId, fn ($query) => $query->where('cemetery_id', $cemeteryId))
                ->exists();

            if ($exists) {
                return $hint;
            }
        }

        return $service->nearestNodeId($lat, $lng, $cemeteryId);
    }
}
