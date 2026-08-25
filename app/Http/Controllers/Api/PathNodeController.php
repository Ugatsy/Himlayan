<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Services\PathfindingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class PathNodeController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = PathNode::query();

        if ($cemeteryId = $request->query('cemetery_id')) {
            $query->where('cemetery_id', $cemeteryId);
        }
        if ($nodeType = $request->query('node_type')) {
            $query->where('node_type', $nodeType);
        }

        return response()->json(['success' => true, 'data' => $query->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        try {
            $data = $request->validate([
                'lat' => ['required', 'numeric'],
                'lng' => ['required', 'numeric'],
                'node_label' => ['nullable', 'string'],
                'is_accessible' => ['nullable', 'boolean'],
                'node_type' => ['nullable', 'string', 'in:path,entrance'],
                'rotation' => ['nullable', 'numeric'],
                'width' => ['nullable', 'numeric'],
                'height' => ['nullable', 'numeric'],
                'color' => ['nullable', 'string'],
                'cemetery_id' => ['nullable', 'string'],
            ]);

            $node = PathNode::create([
                'id' => 'pn-'.Str::uuid(),
                'lat' => $data['lat'],
                'lng' => $data['lng'],
                'node_label' => $data['node_label'] ?? null,
                'is_accessible' => $data['is_accessible'] ?? true,
                'node_type' => $data['node_type'] ?? 'path',
                'rotation' => $data['rotation'] ?? null,
                'width' => $data['width'] ?? null,
                'height' => $data['height'] ?? null,
                'color' => $data['color'] ?? null,
                'cemetery_id' => $data['cemetery_id'] ?? null,
            ]);

            return response()->json(['success' => true, 'data' => $node]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'success' => false,
                'error' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'success' => false,
                'error' => 'Failed to create path node: '.$e->getMessage(),
            ], 500);
        }
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $node = PathNode::find($id);

        if (! $node) {
            return response()->json(['success' => false, 'error' => 'Path node not found'], 404);
        }

        try {
            $data = $request->validate([
                'lat' => ['sometimes', 'numeric'],
                'lng' => ['sometimes', 'numeric'],
                'node_label' => ['sometimes', 'nullable', 'string'],
                'is_accessible' => ['sometimes', 'boolean'],
                'node_type' => ['sometimes', 'string', 'in:path,entrance'],
                'rotation' => ['sometimes', 'nullable', 'numeric'],
                'width' => ['sometimes', 'nullable', 'numeric'],
                'height' => ['sometimes', 'nullable', 'numeric'],
                'color' => ['sometimes', 'nullable', 'string'],
                'cemetery_id' => ['sometimes', 'nullable', 'string'],
            ]);

            $node->fill($data);
            $node->save();

            return response()->json(['success' => true, 'data' => $node->refresh()]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'success' => false,
                'error' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'success' => false,
                'error' => 'Failed to update path node: '.$e->getMessage(),
            ], 500);
        }
    }

    public function destroy(string $id): JsonResponse
    {
        $node = PathNode::find($id);

        if (! $node) {
            return response()->json(['success' => false, 'error' => 'Path node not found'], 404);
        }

        // Routing edges cascade via FK; drop adjacency rows too.
        PathConnection::query()
            ->where(function ($query) use ($node) {
                $query->where('from_node_id', $node->id)
                    ->orWhere('to_node_id', $node->id);
            })
            ->delete();

        $node->delete();

        return response()->json(['success' => true, 'data' => $node]);
    }

    public function connections(Request $request): JsonResponse
    {
        $query = PathConnection::query();

        if ($cemeteryId = $request->query('cemetery_id')) {
            // Scope to connections whose endpoints live in this cemetery.
            $nodeIds = PathNode::query()->where('cemetery_id', $cemeteryId)->pluck('id');
            $query->whereIn('from_node_id', $nodeIds)->whereIn('to_node_id', $nodeIds);
        }

        return response()->json(['success' => true, 'data' => $query->get()]);
    }

    /**
     * Replace the routing-graph edge set for a cemetery. Mirrors the contract
     * of PlotConnectionController@sync so the map editor can persist both
     * graphs with the same replace-all strategy.
     */
    public function syncConnections(Request $request, PathfindingService $pathfinding): JsonResponse
    {
        $data = $request->validate([
            'cemetery_id' => ['nullable', 'string'],
            'connections' => ['required', 'array'],
            'connections.*.fromId' => ['required', 'string'],
            'connections.*.toId' => ['required', 'string'],
        ]);

        $cemeteryId = $data['cemetery_id'] ?? null;

        // path_connections has no cemetery column; scope through endpoint nodes.
        $scopedIds = PathNode::query()
            ->when($cemeteryId !== null, fn ($query) => $query->where('cemetery_id', $cemeteryId))
            ->pluck('id');

        PathConnection::query()
            ->where(function ($query) use ($scopedIds) {
                $query->whereIn('from_node_id', $scopedIds)
                    ->orWhereIn('to_node_id', $scopedIds);
            })
            ->delete();

        $nodes = PathNode::query()->whereIn('id', $scopedIds)->get()->keyBy('id');
        $created = [];

        foreach ($data['connections'] as $conn) {
            $from = $nodes->get($conn['fromId']);
            $to = $nodes->get($conn['toId']);

            if (! $from || ! $to || $from->id === $to->id) {
                continue;
            }

            $created[] = PathConnection::create([
                'id' => 'pcon-'.Str::uuid(),
                'from_node_id' => $from->id,
                'to_node_id' => $to->id,
                'distance_weight' => $pathfinding->haversine(
                    (float) $from->lat,
                    (float) $from->lng,
                    (float) $to->lat,
                    (float) $to->lng
                ),
            ]);
        }

        return response()->json(['success' => true, 'data' => $created]);
    }
}
