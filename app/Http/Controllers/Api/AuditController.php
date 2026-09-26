<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuditController extends Controller
{
    /**
     * Audit trail listing. Records are persistent (never auto-pruned);
     * consumers filter by action/date/search and may paginate.
     *
     * Query params (all optional):
     * - action: exact action match (e.g. LOGIN_SUCCESS)
     * - from/to: created_at bounds (Y-m-d or Y-m-d H:i:s)
     * - q: free-text match on email, action, module, or description
     * - page/per_page: server-side pagination (default: full listing)
     */
    public function index(Request $request): JsonResponse
    {
        $query = ActivityLog::query()->orderByDesc('created_at');

        if ($action = trim((string) $request->query('action', ''))) {
            $query->where('action', $action);
        }

        if ($from = trim((string) $request->query('from', ''))) {
            $query->where('created_at', '>=', $from);
        }

        if ($to = trim((string) $request->query('to', ''))) {
            $query->where('created_at', '<=', $to);
        }

        if ($search = trim((string) $request->query('q', ''))) {
            $like = '%'.$search.'%';
            $query->where(function ($q) use ($like) {
                $q->where('user_email', 'like', $like)
                    ->orWhere('action', 'like', $like)
                    ->orWhere('module', 'like', $like)
                    ->orWhere('description', 'like', $like);
            });
        }

        if ($request->filled('page')) {
            $perPage = max(1, min(200, (int) $request->query('per_page', 50)));
            $logs = $query->paginate($perPage)->withQueryString();

            return response()->json([
                'success' => true,
                'data' => $logs->items(),
                'pagination' => [
                    'page' => $logs->currentPage(),
                    'perPage' => $logs->perPage(),
                    'total' => $logs->total(),
                    'totalPages' => $logs->lastPage(),
                ],
            ]);
        }

        return response()->json([
            'success' => true,
            'data' => $query->get(),
        ]);
    }
}
