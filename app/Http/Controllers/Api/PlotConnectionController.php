<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\PathNode;
use App\Models\PlotConnection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Lot adjacency ("this lot is reachable from that lot").
 *
 * Deliberately separate from path_connections, which is the walkable routing
 * graph. `cemetery_id` is required rather than defaulted so a caller can never
 * accidentally wipe the baseline cemetery's adjacency by omitting the scope.
 */
class PlotConnectionController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = PlotConnection::query();

        if ($cemeteryId = $request->query('cemetery_id')) {
            $query->where('cemetery_id', $cemeteryId);
        }

        return response()->json(['success' => true, 'data' => $query->get()]);
    }

    public function sync(Request $request): JsonResponse
    {
        $data = $request->validate([
            'cemetery_id' => ['required', 'string', 'max:191'],
            // `present` rather than `required`: an empty array clears this
            // cemetery's adjacency, and `required` rejects empty arrays.
            'connections' => ['present', 'array'],
            'connections.*.fromId' => ['required', 'string'],
            'connections.*.toId' => ['required', 'string'],
        ]);

        $cemeteryId = $data['cemetery_id'];

        // Adjacency rows have no foreign keys, so guard the one endpoint type
        // that points at a cemetery-owned table. Only ids that actually *are*
        // path nodes are checked: plot ids are ordinary rows and are validated
        // by PlotController. A path node belonging to a different park is a
        // scoping bug and is rejected; nodes with a NULL cemetery_id predate
        // per-park scoping and stay connectable.
        $referenced = [];
        foreach ($data['connections'] as $conn) {
            $referenced[$conn['fromId']] = true;
            $referenced[$conn['toId']] = true;
        }

        $outOfScope = PathNode::query()
            ->whereIn('id', array_keys($referenced))
            ->whereNotNull('cemetery_id')
            ->where('cemetery_id', '!=', $cemeteryId)
            ->pluck('id')
            ->all();

        if ($outOfScope !== []) {
            return response()->json([
                'success' => false,
                'error' => 'These path nodes do not belong to cemetery "'.$cemeteryId.'": '.implode(', ', $outOfScope),
                'errors' => ['connections' => ['Out-of-scope node ids.']],
            ], 422);
        }

        $created = DB::transaction(function () use ($data, $cemeteryId) {
            PlotConnection::where('cemetery_id', $cemeteryId)->delete();

            $created = [];
            $seen = [];

            foreach ($data['connections'] as $conn) {
                if ($conn['fromId'] === $conn['toId']) {
                    continue;
                }

                // Undirected adjacency: a reversed duplicate is not a new edge.
                $pairKey = $conn['fromId'] < $conn['toId']
                    ? $conn['fromId'].'|'.$conn['toId']
                    : $conn['toId'].'|'.$conn['fromId'];

                if (isset($seen[$pairKey])) {
                    continue;
                }
                $seen[$pairKey] = true;

                $created[] = PlotConnection::create([
                    'id' => 'pc-'.Str::uuid(),
                    'cemetery_id' => $cemeteryId,
                    'from_plot_id' => $conn['fromId'],
                    'to_plot_id' => $conn['toId'],
                ]);
            }

            return $created;
        });

        ActivityLog::record('SYNC_PLOT_CONNECTIONS', 'Map', 'Synced '.count($created).' plot adjacency connection(s) for cemetery '.$cemeteryId.'.', $request);

        return response()->json(['success' => true, 'data' => $created]);
    }
}
