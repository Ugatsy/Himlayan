<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\PlotConnection;
use App\Services\CemeteryBoundaryService;
use App\Services\PathfindingService;
use App\Support\RequiresCemeteryScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Walkway network CRUD.
 *
 * A "path" in this system is not a table row: it is a graph over `path_nodes`
 * joined by `path_connections`. Nodes are independent objects — a node may exist
 * on its own, be moved, be joined to any other node, or be deleted — and the
 * `bulk*` endpoints additionally create, rewrite and delete a whole chain in one
 * transaction so a half-saved walkway can never reach the database.
 *
 * An edge stores no geometry of its own: it is a pair of node ids and is always
 * drawn between those nodes' current coordinates. That is why moving a node only
 * has to write that one row, and why `distance_weight` is a cache that is
 * recomputed from the endpoints rather than a source of truth (PathfindingService
 * always measures live coordinates).
 */
class PathNodeController extends Controller
{
    use RequiresCemeteryScope;
    /**
     * Coordinate bounds. Rejecting out-of-range values here is what keeps a
     * malformed click from becoming a node that A* can never route through.
     */
    private const LATITUDE = ['required', 'numeric', 'between:-90,90'];

    private const LONGITUDE = ['required', 'numeric', 'between:-180,180'];

    /** Shortest legal walkway segment, in meters. */
    private const MIN_SEGMENT_METERS = 0.5;

    public function index(Request $request): JsonResponse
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

    public function store(Request $request, CemeteryBoundaryService $boundary): JsonResponse
    {
        try {
            $data = $request->validate($this->rulesForStore());

            $this->assertInsideBoundary($boundary, $data['cemetery_id'], (float) $data['lat'], (float) $data['lng']);

            $node = PathNode::create([
                'id' => 'pn-'.Str::uuid(),
                'cemetery_id' => $data['cemetery_id'],
                'lat' => $data['lat'],
                'lng' => $data['lng'],
                'node_label' => $data['node_label'] ?? null,
                'is_accessible' => $data['is_accessible'] ?? true,
                'node_type' => $data['node_type'] ?? 'path',
                'rotation' => $data['rotation'] ?? null,
                'width' => $data['width'] ?? null,
                'height' => $data['height'] ?? null,
                'color' => $data['color'] ?? null,
            ]);

            ActivityLog::record('CREATE_PATH_NODE', 'Map', "Created path node {$node->id}.".($node->node_label ? " Label: {$node->node_label}." : ''), $request);
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to create path node', $e);
        }

        return response()->json(['success' => true, 'data' => $node]);
    }

    public function update(Request $request, string $id, PathfindingService $pathfinding, CemeteryBoundaryService $boundary): JsonResponse
    {
        $node = PathNode::find($id);

        if (! $node) {
            return response()->json(['success' => false, 'error' => 'Path node not found'], 404);
        }

        try {
            $data = $request->validate($this->rulesForUpdate());

            // A node may not be silently reassigned to another cemetery: that
            // would move an edge across the cemetery boundary.
            if (isset($data['cemetery_id']) && $data['cemetery_id'] !== $node->cemetery_id) {
                throw ValidationException::withMessages([
                    'cemetery_id' => ['A path node cannot be moved to a different cemetery.'],
                ]);
            }
            unset($data['cemetery_id']);

            // A drag is the most likely way to end up outside the park, so the
            // resulting position is checked before it is written.
            if (isset($data['lat'], $data['lng'])) {
                $this->assertInsideBoundary(
                    $boundary,
                    (string) $node->cemetery_id,
                    (float) $data['lat'],
                    (float) $data['lng'],
                );
            }

            $node->fill($data);
            $node->save();

            // Edge weights are derived from live geometry, so refresh them.
            $this->refreshEdgeWeights($node->id, $pathfinding);
            $pathfinding->forget($node->cemetery_id);

            ActivityLog::record('UPDATE_PATH_NODE', 'Map', "Updated path node {$node->id}.", $request);
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to update path node', $e);
        }

        return response()->json(['success' => true, 'data' => $node->refresh()]);
    }

    /**
     * Delete one node and every edge attached to it, in one transaction.
     *
     * `cemetery_id` is required rather than defaulted: a node id alone must never
     * be enough to remove a row from a park the caller did not name. This is the
     * editor's "Delete Node" action, and it deliberately does NOT bridge the
     * node's former neighbours — reconnecting them is a separate, explicit edit.
     */
    public function destroy(Request $request, string $id, PathfindingService $pathfinding): JsonResponse
    {
        $cemeteryId = $request->query('cemetery_id');

        if (! is_string($cemeteryId) || $cemeteryId === '') {
            return $this->validationFailed(ValidationException::withMessages([
                'cemetery_id' => ['A cemetery_id is required to delete a path node.'],
            ]));
        }

        $node = PathNode::query()->where('id', $id)->where('cemetery_id', $cemeteryId)->first();

        if (! $node) {
            return response()->json(['success' => false, 'error' => 'Path node not found'], 404);
        }

        DB::transaction(function () use ($node) {
            $this->detachNodeEdges($node->id);
            $node->delete();
        });

        $pathfinding->forget($cemeteryId);

        ActivityLog::record('DELETE_PATH_NODE', 'Map', "Deleted path node {$id} and its attached edges.", $request, 'high');

        return response()->json(['success' => true, 'data' => $node]);
    }

    /**
     * A cemetery's routing edges. Scoped by cemetery_id, with a defensive
     * fallback to endpoint-node membership for rows that predate the column.
     */
    public function connections(Request $request): JsonResponse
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
     * Join two existing nodes with a real routing edge.
     *
     * This is the editor's "connect these two nodes" action, and the edge it
     * creates is an ordinary `path_connections` row, so A* traverses it with no
     * special casing. Everything that would make the graph invalid is rejected
     * here rather than silently repaired:
     *   - a node connected to itself;
     *   - a pair that is already joined, in either direction (the graph is
     *     undirected, so A→B and B→A are the same physical walkway);
     *   - an endpoint that does not exist or belongs to another cemetery.
     */
    public function connect(Request $request, PathfindingService $pathfinding): JsonResponse
    {
        try {
            $data = $request->validate([
                'cemetery_id' => ['required', 'string', 'max:191'],
                'from_node_id' => ['required', 'string'],
                'to_node_id' => ['required', 'string'],
                'pathway_name' => ['nullable', 'string', 'max:120'],
            ]);
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        }

        $cemeteryId = $data['cemetery_id'];
        $fromId = $data['from_node_id'];
        $toId = $data['to_node_id'];

        try {
            if ($fromId === $toId) {
                throw ValidationException::withMessages([
                    'to_node_id' => ['A node cannot connect to itself.'],
                ]);
            }

            $endpoints = $this->nodesWithinCemetery($cemeteryId, [$fromId, $toId]);

            if (PathConnection::query()
                ->where(function ($query) use ($fromId, $toId) {
                    $query
                        ->where(function ($inner) use ($fromId, $toId) {
                            $inner->where('from_node_id', $fromId)->where('to_node_id', $toId);
                        })
                        ->orWhere(function ($inner) use ($fromId, $toId) {
                            $inner->where('from_node_id', $toId)->where('to_node_id', $fromId);
                        });
                })
                ->exists()
            ) {
                throw ValidationException::withMessages([
                    'to_node_id' => ['Those two nodes are already connected.'],
                ]);
            }

            $edge = $this->makeEdge(
                $endpoints[$fromId],
                $endpoints[$toId],
                $cemeteryId,
                $data['pathway_name'] ?? null,
                $pathfinding,
            );
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to connect path nodes', $e);
        }

        $pathfinding->forget($cemeteryId);

        ActivityLog::record('CONNECT_PATH_NODES', 'Map', "Connected path nodes {$fromId} and {$toId}.".($edge->pathway_name ? " Pathway: {$edge->pathway_name}." : ''), $request);

        return response()->json(['success' => true, 'data' => $edge], 201);
    }

    /**
     * Remove one routing edge, either by id or by its endpoint pair.
     *
     * The inverse of `connect`, and the only way a pathway stops being walkable
     * between two nodes: after it succeeds the edge is gone from the database,
     * not merely hidden in the editor.
     */
    public function disconnect(Request $request, PathfindingService $pathfinding): JsonResponse
    {
        try {
            $data = $request->validate([
                'cemetery_id' => ['required', 'string', 'max:191'],
                'edge_id' => ['nullable', 'string'],
                'from_node_id' => ['nullable', 'string'],
                'to_node_id' => ['nullable', 'string'],
            ]);
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        }

        $cemeteryId = $data['cemetery_id'];
        $edgeId = $data['edge_id'] ?? null;
        $fromId = $data['from_node_id'] ?? null;
        $toId = $data['to_node_id'] ?? null;

        if ($edgeId === null && ($fromId === null || $toId === null)) {
            return $this->validationFailed(ValidationException::withMessages([
                'edge_id' => ['Provide either edge_id or both from_node_id and to_node_id.'],
            ]));
        }

        $query = PathConnection::query()->where(function ($scope) use ($cemeteryId, $edgeId) {
            $scope->where('cemetery_id', $cemeteryId)->orWhereNull('cemetery_id');
        });

        if ($edgeId !== null) {
            $query->where('id', $edgeId);
        } else {
            // Undirected: matching either direction removes the one walkway.
            $query->where(function ($inner) use ($fromId, $toId) {
                $inner
                    ->where(function ($pair) use ($fromId, $toId) {
                        $pair->where('from_node_id', $fromId)->where('to_node_id', $toId);
                    })
                    ->orWhere(function ($pair) use ($fromId, $toId) {
                        $pair->where('from_node_id', $toId)->where('to_node_id', $fromId);
                    });
            });
        }

        $deleted = (int) $query->delete();

        $pathfinding->forget($cemeteryId);

        ActivityLog::record('DISCONNECT_PATH_NODES', 'Map', 'Disconnected '.$deleted.' path connection(s).'.($edgeId !== null ? " Edge: {$edgeId}." : " Nodes: {$fromId} / {$toId}."), $request);

        return response()->json(['success' => true, 'data' => ['deleted' => $deleted]]);
    }

    /**
     * Insert a node into an existing edge, replacing that edge with two.
     *
     * The whole split happens in one transaction — create the vertex, drop the
     * original edge, create the two replacements — so a failure rolls back to the
     * original single edge rather than leaving a graph with one dangling half.
     *
     * The vertex is placed at the closest point ON the segment (not the raw click
     * position), so `A ──── B` becomes `A ─── C ─── B` with C sitting exactly on
     * the old line. It is then a completely free vertex: moving it later must not
     * touch A or B, nor leave the old A→B edge behind — which is why nothing here
     * stores a straight-line geometry for the split to fall back to.
     */
    public function split(Request $request, PathfindingService $pathfinding, CemeteryBoundaryService $boundary): JsonResponse
    {
        try {
            $data = $request->validate([
                'cemetery_id' => ['required', 'string', 'max:191'],
                // Either locator works. `edge_id` is preferred, but the endpoint
                // pair is the stable identity of a walkway — an edge row id can
                // change under a caller that has not re-read the network, and a
                // split must not fail just because of that.
                'edge_id' => ['nullable', 'string'],
                'from_node_id' => ['nullable', 'string'],
                'to_node_id' => ['nullable', 'string'],
                'lat' => self::LATITUDE,
                'lng' => self::LONGITUDE,
                'node_label' => ['nullable', 'string', 'max:120'],
                'node_type' => ['nullable', 'string', Rule::in(['path', 'entrance'])],
            ]);
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        }

        $cemeteryId = $data['cemetery_id'];
        $edgeId = $data['edge_id'] ?? null;
        $fromNodeId = $data['from_node_id'] ?? null;
        $toNodeId = $data['to_node_id'] ?? null;

        if ($edgeId === null && ($fromNodeId === null || $toNodeId === null)) {
            return $this->validationFailed(ValidationException::withMessages([
                'edge_id' => ['Provide either edge_id or both from_node_id and to_node_id.'],
            ]));
        }

        try {
            $inScope = fn ($query) => $query->where(function ($inner) use ($cemeteryId) {
                $inner->where('cemetery_id', $cemeteryId)->orWhereNull('cemetery_id');
            });

            $edge = $edgeId !== null
                ? PathConnection::query()->where('id', $edgeId)->where($inScope)->first()
                : null;

            // Fall back to the endpoint pair when the id did not resolve.
            if (! $edge) {
                $edge = PathConnection::query()
                    ->where($inScope)
                    ->where(function ($query) use ($fromNodeId, $toNodeId) {
                        $query
                            ->where(function ($inner) use ($fromNodeId, $toNodeId) {
                                $inner->where('from_node_id', $fromNodeId)->where('to_node_id', $toNodeId);
                            })
                            ->orWhere(function ($inner) use ($fromNodeId, $toNodeId) {
                                $inner->where('from_node_id', $toNodeId)->where('to_node_id', $fromNodeId);
                            });
                    })
                    ->first();
            }

            if (! $edge) {
                throw ValidationException::withMessages([
                    'edge_id' => ['That pathway segment no longer exists. Refresh the map and try again.'],
                ]);
            }

            if ($edge->from_node_id === $edge->to_node_id) {
                throw ValidationException::withMessages([
                    'edge_id' => ['That pathway segment has no length and cannot be split.'],
                ]);
            }

            $endpoints = $this->nodesWithinCemetery($cemeteryId, [$edge->from_node_id, $edge->to_node_id]);
            $from = $endpoints[$edge->from_node_id];
            $to = $endpoints[$edge->to_node_id];

            // Snap onto the segment itself rather than trusting the click point.
            $point = $pathfinding->projectOntoSegment(
                ['lat' => (float) $data['lat'], 'lng' => (float) $data['lng']],
                ['lat' => (float) $from->lat, 'lng' => (float) $from->lng],
                ['lat' => (float) $to->lat, 'lng' => (float) $to->lng],
            );

            foreach ([[$from, 'from'], [$to, 'to']] as [$endpoint, $which]) {
                $leg = $pathfinding->haversine($point['lat'], $point['lng'], (float) $endpoint->lat, (float) $endpoint->lng);
                if ($leg < self::MIN_SEGMENT_METERS) {
                    throw ValidationException::withMessages([
                        'lat' => ['Click further from the '.$which.' end of the segment — the new node would make a '
                            .self::MIN_SEGMENT_METERS.'m walkway segment.'],
                    ]);
                }
            }

            // The new vertex lands on an existing segment, so it is inside the
            // boundary whenever that segment is. Checked anyway because a legacy
            // edge may predate boundary validation.
            $this->assertInsideBoundary($boundary, $cemeteryId, $point['lat'], $point['lng']);

            $pathwayName = $edge->pathway_name;

            [$node, $edges] = DB::transaction(function () use ($from, $to, $point, $cemeteryId, $pathwayName, $data, $pathfinding) {
                $node = PathNode::create([
                    'id' => 'pn-'.Str::uuid(),
                    'cemetery_id' => $cemeteryId,
                    'lat' => $point['lat'],
                    'lng' => $point['lng'],
                    'node_label' => $data['node_label'] ?? null,
                    'is_accessible' => true,
                    'node_type' => $data['node_type'] ?? 'path',
                ]);

                // Replace, never overlay: the original edge is gone once the two
                // replacements exist, so it can never render underneath them.
                PathConnection::query()
                    ->where('from_node_id', $from->id)
                    ->where('to_node_id', $to->id)
                    ->delete();

                $edges = [
                    $this->makeEdge($from, $node, $cemeteryId, $pathwayName, $pathfinding),
                    $this->makeEdge($node, $to, $cemeteryId, $pathwayName, $pathfinding),
                ];

                return [$node, $edges];
            });
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to insert path node', $e);
        }

        $pathfinding->forget($cemeteryId);

        ActivityLog::record('SPLIT_PATH_NODE', 'Map', "Split a path connection to insert node {$node->id}.", $request);

        return response()->json([
            'success' => true,
            'data' => ['node' => $node, 'connections' => $edges],
        ], 201);
    }

    /**
     * Create a whole walkway chain in one transaction: N nodes joined by N-1
     * edges. Rejects malformed geometry (fewer than two points, duplicate
     * consecutive points, out-of-range coordinates) instead of persisting it.
     *
     * There is deliberately no upper bound on the number of points. The only
     * limits are real ones — coordinate range, minimum segment length, endpoint
     * ownership — so a long or highly branched walkway is never rejected for
     * being "too big". Request size is bounded by the web server instead.
     */
    public function bulkStore(Request $request, PathfindingService $pathfinding, CemeteryBoundaryService $boundary): JsonResponse
    {
        try {
            $data = $request->validate([
                'cemetery_id' => ['required', 'string'],
                'node_type' => ['nullable', 'string', Rule::in(['path', 'entrance'])],
                'pathway_name' => ['nullable', 'string', 'max:120'],
                'nodes' => ['required', 'array', 'min:2'],
                'nodes.*.lat' => self::LATITUDE,
                'nodes.*.lng' => self::LONGITUDE,
                'nodes.*.node_label' => ['nullable', 'string', 'max:120'],
            ]);

            $this->assertChainIsWalkable($data['nodes'], $pathfinding);
            $this->assertChainInsideBoundary($boundary, $data['cemetery_id'], $data['nodes']);
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to create pathway', $e);
        }

        $cemeteryId = $data['cemetery_id'];
        $nodeType = $data['node_type'] ?? 'path';
        $pathwayName = $data['pathway_name'] ?? null;

        try {
            [$nodes, $connections] = DB::transaction(function () use ($data, $cemeteryId, $nodeType, $pathwayName, $pathfinding) {
                $nodes = [];
                foreach ($data['nodes'] as $point) {
                    $nodes[] = PathNode::create([
                        'id' => 'pn-'.Str::uuid(),
                        'cemetery_id' => $cemeteryId,
                        'lat' => $point['lat'],
                        'lng' => $point['lng'],
                        'node_label' => $point['node_label'] ?? null,
                        'is_accessible' => true,
                        'node_type' => $nodeType,
                    ]);
                }

                $connections = [];
                for ($i = 0, $last = count($nodes) - 1; $i < $last; $i++) {
                    $connections[] = $this->makeEdge($nodes[$i], $nodes[$i + 1], $cemeteryId, $pathwayName, $pathfinding);
                }

                return [$nodes, $connections];
            });
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to create pathway', $e);
        }

        $pathfinding->forget($cemeteryId);

        ActivityLog::record('CREATE_PATHWAY', 'Map', 'Created a pathway of '.count($nodes).' nodes and '.count($connections).' connection(s).'.($pathwayName ? " Pathway: {$pathwayName}." : ''), $request);

        return response()->json([
            'success' => true,
            'data' => ['nodes' => $nodes, 'connections' => $connections],
        ], 201);
    }

    /**
     * Persist an edited geometry: move existing nodes, add the ones that are
     * new, drop the ones that were removed, and rebuild the chain's edges.
     * Node ids are reused so editing never forks a second walkway.
     */
    public function bulkUpdate(Request $request, PathfindingService $pathfinding, CemeteryBoundaryService $boundary): JsonResponse
    {
        try {
            $data = $request->validate([
                'cemetery_id' => ['required', 'string'],
                'pathway_name' => ['nullable', 'string', 'max:120'],
                'nodes' => ['required', 'array', 'min:2'],
                'nodes.*.id' => ['nullable', 'string'],
                'nodes.*.lat' => self::LATITUDE,
                'nodes.*.lng' => self::LONGITUDE,
                'nodes.*.node_label' => ['nullable', 'string', 'max:120'],
            ]);

            $this->assertChainIsWalkable($data['nodes'], $pathfinding);
            $this->assertChainInsideBoundary($boundary, $data['cemetery_id'], $data['nodes']);

            $reusedIds = array_values(array_filter(array_column($data['nodes'], 'id')));
            if ($reusedIds !== []) {
                $owned = PathNode::query()
                    ->whereIn('id', $reusedIds)
                    ->where('cemetery_id', $data['cemetery_id'])
                    ->pluck('id')
                    ->all();

                $foreign = array_diff($reusedIds, $owned);
                if ($foreign !== []) {
                    throw ValidationException::withMessages([
                        'nodes' => ['These path nodes do not belong to the target cemetery: '.implode(', ', $foreign)],
                    ]);
                }
            }
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to update pathway', $e);
        }

        $cemeteryId = $data['cemetery_id'];
        $pathwayName = $data['pathway_name'] ?? null;

        try {
            [$nodes, $connections] = DB::transaction(function () use ($data, $cemeteryId, $pathwayName, $pathfinding) {
                $nodeIds = [];
                $nodes = [];

                foreach ($data['nodes'] as $point) {
                    $node = ! empty($point['id']) ? PathNode::find($point['id']) : null;

                    if ($node) {
                        $node->fill([
                            'lat' => $point['lat'],
                            'lng' => $point['lng'],
                            'node_label' => $point['node_label'] ?? $node->node_label,
                        ])->save();
                    } else {
                        $node = PathNode::create([
                            'id' => 'pn-'.Str::uuid(),
                            'cemetery_id' => $cemeteryId,
                            'lat' => $point['lat'],
                            'lng' => $point['lng'],
                            'node_label' => $point['node_label'] ?? null,
                            'is_accessible' => true,
                            'node_type' => 'path',
                        ]);
                    }

                    $nodeIds[] = $node->id;
                    $nodes[] = $node;
                }

                // Drop only the chain's *internal* edges — the ones between two
                // vertices of this pathway. Edges leaving the chain (a gate
                // feeding into it, a spur branching off) belong to other
                // pathways and must survive an edit.
                PathConnection::query()
                    ->whereIn('from_node_id', $nodeIds)
                    ->whereIn('to_node_id', $nodeIds)
                    ->delete();

                $connections = [];
                for ($i = 0, $last = count($nodes) - 1; $i < $last; $i++) {
                    $connections[] = $this->makeEdge($nodes[$i], $nodes[$i + 1], $cemeteryId, $pathwayName, $pathfinding);
                }

                return [$nodes, $connections];
            });
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to update pathway', $e);
        }

        $pathfinding->forget($cemeteryId);

        ActivityLog::record('UPDATE_PATHWAY', 'Map', 'Updated a pathway of '.count($nodes).' nodes.'.($pathwayName ? " Pathway: {$pathwayName}." : ''), $request);

        return response()->json([
            'success' => true,
            'data' => ['nodes' => $nodes, 'connections' => $connections],
        ]);
    }

    /**
     * Delete a walkway chain (its nodes, its routing edges and any
     * lot-adjacency rows that referenced its nodes) in one transaction.
     */
    public function bulkDestroy(Request $request, PathfindingService $pathfinding): JsonResponse
    {
        try {
            $data = $request->validate([
                'cemetery_id' => ['required', 'string'],
                'node_ids' => ['required', 'array', 'min:1'],
                'node_ids.*' => ['string'],
            ]);
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        }

        $cemeteryId = $data['cemetery_id'];
        $nodeIds = array_values(array_unique($data['node_ids']));

        $owned = PathNode::query()
            ->whereIn('id', $nodeIds)
            ->where('cemetery_id', $cemeteryId)
            ->pluck('id')
            ->all();

        if ($owned === []) {
            return response()->json(['success' => true, 'data' => ['deleted' => 0]]);
        }

        try {
            $deleted = DB::transaction(function () use ($owned) {
                foreach ($owned as $nodeId) {
                    $this->detachNodeEdges($nodeId);
                }

                $count = PathNode::query()->whereIn('id', $owned)->delete();

                return $count;
            });
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to delete pathway', $e);
        }

        $pathfinding->forget($cemeteryId);

        ActivityLog::record('DELETE_PATHWAY', 'Map', 'Deleted a pathway of '.$deleted.' node(s).', $request, 'high');

        return response()->json(['success' => true, 'data' => ['deleted' => $deleted]]);
    }

    /**
     * Replace the routing-graph edge set for a cemetery.
     *
     * Mirrors the contract of PlotConnectionController@sync so the map editor
     * can persist both graphs with the same replace-all strategy. Passing an
     * empty `connections` array is meaningful — it clears the cemetery's edge
     * set, which is how a deleted walkway disappears from the database.
     */
    public function syncConnections(Request $request, PathfindingService $pathfinding): JsonResponse
    {
try {
            $data = $request->validate([
                'cemetery_id' => ['required', 'string', 'max:191'],
                // `present` rather than `required`: an empty array is a
                // meaningful instruction (clear this cemetery's edge set), and
                // Laravel's `required` rejects empty arrays outright.
                'connections' => ['present', 'array'],
                'connections.*.fromId' => ['required', 'string'],
                'connections.*.toId' => ['required', 'string'],
                'connections.*.pathway_name' => ['nullable', 'string', 'max:120'],
            ]);
        } catch (ValidationException $e) {
            return $this->validationFailed($e);
        }

        $cemeteryId = $data['cemetery_id'];
        $scopedIds = PathNode::query()->where('cemetery_id', $cemeteryId)->pluck('id');

        // Reject rather than silently skip: an edge naming a node from another
        // cemetery is a scoping bug, not something to paper over.
        $referenced = [];
        foreach ($data['connections'] as $conn) {
            $referenced[$conn['fromId']] = true;
            $referenced[$conn['toId']] = true;
        }

        $foreign = array_values(array_diff(array_keys($referenced), $scopedIds->all()));
        if ($foreign !== []) {
            return $this->validationFailed(ValidationException::withMessages([
                'connections' => ['These path nodes do not belong to cemetery "'.$cemeteryId.'": '.implode(', ', $foreign)],
            ]));
        }

        $nodes = $scopedIds->flip();

        try {
            $created = DB::transaction(function () use ($data, $cemeteryId, $nodes, $pathfinding) {
                $scopedNodeIds = $nodes->keys()->all();

                // Existing in-scope edges, indexed by their undirected endpoint pair.
                //
                // The sync used to delete every edge and recreate it, handing the
                // whole network a brand-new id each time. Callers hold those ids,
                // so an edge they had not re-read yet became unaddressable — an
                // "insert a node into this segment" click would 422 on a walkway
                // that was plainly still drawn on the map. Preserving the row for
                // an unchanged pair makes the sync idempotent and ids stable.
                $existing = [];
                foreach (PathConnection::query()
                    ->where(function ($query) use ($cemeteryId) {
                        $query->where('cemetery_id', $cemeteryId)->orWhereNull('cemetery_id');
                    })
                    ->whereIn('from_node_id', $scopedNodeIds)
                    ->whereIn('to_node_id', $scopedNodeIds)
                    ->get() as $row
                ) {
                    $existing[$this->pairKey($row->from_node_id, $row->to_node_id)] ??= $row;
                }

                $created = [];
                // Every row that must survive this transaction — both the reused
                // ones and the ones created below. The stale-delete excludes
                // exactly this list.
                $survivingIds = [];
                $seen = [];

                foreach ($data['connections'] as $conn) {
                    $fromId = $conn['fromId'];
                    $toId = $conn['toId'];

                    if ($fromId === $toId) {
                        continue;
                    }

                    // Undirected graph: a reversed duplicate is not a second edge.
                    $pairKey = $this->pairKey($fromId, $toId);
                    if (isset($seen[$pairKey])) {
                        continue;
                    }
                    $seen[$pairKey] = true;

                    $from = PathNode::find($fromId);
                    $to = PathNode::find($toId);

                    if (! $from || ! $to) {
                        continue;
                    }

                    $row = $existing[$pairKey] ?? null;

                    if ($row !== null) {
                        // The same walkway as before: keep the row — and therefore
                        // its id — and only refresh the cached geometry.
                        $row->pathway_name = $conn['pathway_name'] ?? $row->pathway_name;
                        $row->distance_weight = $this->measure($from, $to, $pathfinding);
                        $row->save();
                    } else {
                        $row = $this->makeEdge(
                            $from,
                            $to,
                            $cemeteryId,
                            $conn['pathway_name'] ?? null,
                            $pathfinding,
                        );
                    }

                    $survivingIds[] = $row->id;
                    $created[] = $row;
                }

                // Delete only the edges that are genuinely gone, so an edge
                // belonging to another cemetery is never collateral damage — and
                // so the rows written above are not deleted with them.
                $stale = PathConnection::query()
                    ->where(function ($query) use ($cemeteryId) {
                        $query->where('cemetery_id', $cemeteryId)->orWhereNull('cemetery_id');
                    })
                    ->whereIn('from_node_id', $scopedNodeIds)
                    ->whereIn('to_node_id', $scopedNodeIds);

                if ($survivingIds !== []) {
                    $stale->whereNotIn('id', $survivingIds);
                }

                $stale->delete();

                return $created;
            });
        } catch (\Throwable $e) {
            report($e);

            return $this->serverError('Failed to sync path connections', $e);
        }

        $pathfinding->forget($cemeteryId);

        ActivityLog::record('SYNC_PATH_CONNECTIONS', 'Map', 'Synced '.count($created).' path connection(s) for cemetery '.$cemeteryId.'.', $request);

        return response()->json(['success' => true, 'data' => $created]);
    }

    /**
     * Resolve node ids to rows that genuinely belong to `$cemeteryId`.
     *
     * Throws a ValidationException naming the offending ids, so a connection
     * naming a foreign or deleted node is refused outright. Cemetery scoping is
     * enforced here on the server rather than trusted from the client.
     *
     * @param  array<int, string>  $ids
     * @return array<string, PathNode>
     */
    private function nodesWithinCemetery(string $cemeteryId, array $ids): array
    {
        $found = PathNode::query()
            ->whereIn('id', $ids)
            ->where('cemetery_id', $cemeteryId)
            ->get()
            ->keyBy('id');

        $missing = array_values(array_diff($ids, $found->keys()->all()));
        if ($missing !== []) {
            throw ValidationException::withMessages([
                'nodes' => ['These path nodes do not belong to cemetery "'.$cemeteryId.'": '.implode(', ', $missing)],
            ]);
        }

        return $found->all();
    }

    /**
     * Stable key for an undirected edge: the same pair of node ids always maps to
     * the same key, whichever way round it is written.
     */
    private function pairKey(string $a, string $b): string
    {
        return $a < $b ? $a.'|'.$b : $b.'|'.$a;
    }

    /**
     * Real-world distance between two nodes, in meters.
     */
    private function measure(PathNode $from, PathNode $to, PathfindingService $pathfinding): int
    {
        return $pathfinding->haversine(
            (float) $from->lat,
            (float) $from->lng,
            (float) $to->lat,
            (float) $to->lng,
        );
    }

    /**
     * Refuse a walkway node that falls outside the cemetery claiming it.
     *
     * `cemetery_id` is the node's ownership; this is the separate geographic
     * check, and it only fires when the cemetery actually has a boundary
     * recorded. A cemetery with no boundary returns "unknown" and is allowed,
     * so a new map can be laid out before its outline is finished.
     *
     * This catches a node dropped into another park's area by an import, a
     * hand-crafted request, or a stale client — not a legitimate edit.
     */
    private function assertInsideBoundary(
        CemeteryBoundaryService $boundary,
        string $cemeteryId,
        float $lat,
        float $lng,
        string $field = 'lat',
    ): void {
        if ($boundary->contains($cemeteryId, $lat, $lng) === false) {
            throw ValidationException::withMessages([
                $field => ['This position is outside the cemetery boundary. Place the node inside the map.'],
            ]);
        }
    }

    /**
     * Boundary check for a whole chain, naming the offending point.
     *
     * @param  array<int, array{lat: mixed, lng: mixed}>  $points
     */
    private function assertChainInsideBoundary(
        CemeteryBoundaryService $boundary,
        string $cemeteryId,
        array $points,
    ): void {
        if ($boundary->ring($cemeteryId) === null) {
            return;
        }

        foreach ($points as $index => $point) {
            $this->assertInsideBoundary(
                $boundary,
                $cemeteryId,
                (float) $point['lat'],
                (float) $point['lng'],
                'nodes.'.$index.'.lat',
            );
        }
    }

    /**
     * Build one routing edge from live node geometry.
     */
    private function makeEdge(
        PathNode $from,
        PathNode $to,
        string $cemeteryId,
        ?string $pathwayName,
        PathfindingService $pathfinding,
    ): PathConnection {
        return PathConnection::create([
            'id' => 'pcon-'.Str::uuid(),
            'cemetery_id' => $cemeteryId,
            'from_node_id' => $from->id,
            'to_node_id' => $to->id,
            'distance_weight' => $this->measure($from, $to, $pathfinding),
            'pathway_name' => $pathwayName,
        ]);
    }

    /**
     * A chain must have two or more distinct points, and consecutive points
     * must be far enough apart to be a real walkway segment.
     *
     * @param  array<int, array{lat: float, lng: float}>  $points
     */
    private function assertChainIsWalkable(array $points, PathfindingService $pathfinding): void
    {
        for ($i = 1, $last = count($points) - 1; $i <= $last; $i++) {
            $previous = $points[$i - 1];
            $current = $points[$i];

            $segment = $pathfinding->haversine(
                (float) $previous['lat'],
                (float) $previous['lng'],
                (float) $current['lat'],
                (float) $current['lng'],
            );

            if ($segment < self::MIN_SEGMENT_METERS) {
                throw ValidationException::withMessages([
                    'nodes' => [
                        'Points '.($i).' and '.($i + 1).' are only '.$segment.'m apart — a pathway segment must be at least '
                        .self::MIN_SEGMENT_METERS.'m long.',
                    ],
                ]);
            }
        }
    }

    /**
     * Remove every edge touching a node, including lot-adjacency rows that
     * have no foreign key and would otherwise be orphaned.
     */
    private function detachNodeEdges(string $nodeId): void
    {
        PathConnection::query()
            ->where('from_node_id', $nodeId)
            ->orWhere('to_node_id', $nodeId)
            ->delete();

        PlotConnection::query()
            ->where('from_plot_id', $nodeId)
            ->orWhere('to_plot_id', $nodeId)
            ->delete();
    }

    /**
     * Recompute the stored (display) weight of every edge touching a node
     * after its geometry changed. Routing itself always measures live
     * coordinates, so this keeps persisted data honest rather than load-bearing.
     */
    private function refreshEdgeWeights(string $nodeId, ?PathfindingService $pathfinding = null): void
    {
        $pathfinding ??= app(PathfindingService::class);

        $edges = PathConnection::query()
            ->where('from_node_id', $nodeId)
            ->orWhere('to_node_id', $nodeId)
            ->get();

        foreach ($edges as $edge) {
            $from = $edge->fromNode;
            $to = $edge->toNode;

            if (! $from || ! $to) {
                continue;
            }

            $edge->distance_weight = $pathfinding->haversine(
                (float) $from->lat,
                (float) $from->lng,
                (float) $to->lat,
                (float) $to->lng,
            );
            $edge->save();
        }
    }

    /**
     * @return array<string, array<int, string>>
     */
    private function rulesForStore(): array
    {
        return [
            'cemetery_id' => ['required', 'string', 'max:191'],
            'lat' => self::LATITUDE,
            'lng' => self::LONGITUDE,
            'node_label' => ['nullable', 'string', 'max:120'],
            'is_accessible' => ['nullable', 'boolean'],
            'node_type' => ['nullable', 'string', Rule::in(['path', 'entrance'])],
            'rotation' => ['nullable', 'numeric'],
            'width' => ['nullable', 'numeric'],
            'height' => ['nullable', 'numeric'],
            'color' => ['nullable', 'string'],
        ];
    }

    /**
     * @return array<string, array<int, string>>
     */
    private function rulesForUpdate(): array
    {
        return [
            'cemetery_id' => ['sometimes', 'nullable', 'string', 'max:191'],
            'lat' => ['sometimes', 'numeric', 'between:-90,90'],
            'lng' => ['sometimes', 'numeric', 'between:-180,180'],
            'node_label' => ['sometimes', 'nullable', 'string', 'max:120'],
            'is_accessible' => ['sometimes', 'boolean'],
            'node_type' => ['sometimes', 'string', Rule::in(['path', 'entrance'])],
            'rotation' => ['sometimes', 'nullable', 'numeric'],
            'width' => ['sometimes', 'nullable', 'numeric'],
            'height' => ['sometimes', 'nullable', 'numeric'],
            'color' => ['sometimes', 'nullable', 'string'],
        ];
    }

    private function validationFailed(ValidationException $e): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => 'Validation failed',
            'errors' => $e->errors(),
        ], 422);
    }

    private function serverError(string $message, \Throwable $e): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => $message.': '.$e->getMessage(),
        ], 500);
    }
}
