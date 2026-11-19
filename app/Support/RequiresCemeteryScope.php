<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Cemetery scope for the walkway network.
 *
 * A walkway node belongs to a park through its `cemetery_id`, and that column is
 * a plain string rather than a foreign key. Nothing in the schema stops a row
 * from claiming a park that does not exist, and nothing in a query forces a
 * caller to name one — which historically meant an omitted `cemetery_id`
 * silently widened a read to *every* cemetery, or let A* build one graph out of
 * several unrelated parks.
 *
 * Read endpoints for the walkway network therefore require the scope
 * explicitly. "No scope" must never mean "all cemeteries": a public map that
 * forgets the parameter would otherwise download every park's gate positions
 * and walkway layout, and a pathfinding request would route across a cemetery
 * boundary.
 *
 * Organisation-wide endpoints (`/api/plots`, `/api/blocks`, `/api/border-nodes`,
 * `/api/plot-connections`, `/api/reference-images`) intentionally stay unscoped
 * — admin, reporting and Cemetery Admin screens legitimately need a cross-cemetery view —
 * so this is only applied where the answer would otherwise be ambiguous.
 */
trait RequiresCemeteryScope
{
    /**
     * The requested cemetery scope, or a 400 explaining that it is required.
     *
     * Missing, null and whitespace-only are all treated as absent: an empty
     * `?cemetery_id=` is a caller that forgot the value, not a request for
     * everything.
     */
    protected function cemeteryIdOrFail(Request $request): string|JsonResponse
    {
        $raw = $request->query('cemetery_id');

        if (is_array($raw) || $raw === null || trim((string) $raw) === '') {
            return response()->json([
                'success' => false,
                'error' => 'A cemetery_id is required so results stay scoped to one cemetery.',
                'errors' => ['cemetery_id' => ['The cemetery_id query parameter is required.']],
            ], 400);
        }

        return trim((string) $raw);
    }
}