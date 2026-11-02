<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuditController extends Controller
{
    /** Actions counted as successful sign-ins (UI "login" category). */
    public const LOGIN_ACTIONS = ['LOGIN_SUCCESS', 'GOOGLE_LOGIN_SUCCESS'];

    /** Actions counted as rejected sign-ins (UI "failed" category). */
    public const FAILED_ACTIONS = [
        'LOGIN_FAILED',
        'GOOGLE_LOGIN_REJECTED',
        'GOOGLE_LOGIN_UNKNOWN_USER',
        'SSO_REJECTED_UNAUTHORIZED',
        'GOOGLE_LOGIN_INACTIVE_USER',
    ];

    /** The one blocked-access action (UI "risk" category). */
    public const RISK_ACTION = 'ACCESS_DENIED';

    /**
     * Audit trail listing. Records are persistent (never auto-pruned), so
     * consumers must paginate; filtering and the summary aggregates happen
     * in SQL, never over the full table in the browser.
     *
     * Query params (all optional):
     * - action: exact action match (e.g. LOGIN_SUCCESS)
     * - category: grouped UI filter — login | failed | risk | system
     * - account: `admin` → user_email like 'admin@%'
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

        $category = trim((string) $request->query('category', ''));
        match ($category) {
            'login' => $query->whereIn('action', self::LOGIN_ACTIONS),
            'failed' => $query->whereIn('action', self::FAILED_ACTIONS),
            'risk' => $query->where('action', self::RISK_ACTION),
            'search' => $query->where('action', 'PUBLIC_SEARCH'),
            'system' => $query->whereNotIn(
                'action',
                array_merge(self::LOGIN_ACTIONS, self::FAILED_ACTIONS, [self::RISK_ACTION])
            ),
            default => null,
        };

        if (trim((string) $request->query('account', '')) === 'admin') {
            // Aggregate over BOTH identifiers — a row ->user id maps to a
            // super_admin account today; a row logged before user_id was
            // captured survives on its email. The email-prefix convention has
            // no data contract, so we never filter on it alone.
            $ids = User::query()->where('role', 'super_admin')->pluck('id')->all();
            $emails = User::query()->where('role', 'super_admin')
                ->whereNotNull('email')->pluck('email')->all();
            $query->where(function ($q) use ($ids, $emails) {
                $had = false;
                if ($ids !== []) {
                    $had = true;
                    $q->whereIn('user_id', $ids);
                }
                if ($emails !== []) {
                    $had ? $q->orWhereIn('user_email', $emails)
                        : $q->whereIn('user_email', $emails);
                    $had = true;
                }
                if (! $had) {
                    // No super-admin accounts exist yet — match nothing instead.
                    $q->whereRaw('1 = 0');
                }
            });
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

        $summary = $this->summary();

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
                'summary' => $summary,
            ]);
        }

        return response()->json([
            'success' => true,
            'data' => $query->get(),
            'summary' => $summary,
        ]);
    }

    /**
     * Whole-table card counts (unfiltered — the stat cards describe the
     * archive, not the current filter view). One aggregate query for
     * total / failed / denied; the super-admin login count is computed
     * against the live users table so installs whose admin email is not
     * 'admin@...' still surface a meaningful number. ORDER BY-free so it
     * stays MySQL ONLY_FULL_GROUP_BY-safe.
     *
     * @return array{total: int, admin_logins: int, failed_logins: int, denied: int}
     */
    private function summary(): array
    {
        $loginPlaceholders = implode(',', array_fill(0, count(self::LOGIN_ACTIONS), '?'));
        $failedPlaceholders = implode(',', array_fill(0, count(self::FAILED_ACTIONS), '?'));

        $row = ActivityLog::query()
            ->selectRaw(
                'count(*) as total_rows, '
                ."sum(case when action in ({$failedPlaceholders}) then 1 else 0 end) as failed_logins, "
                .'sum(case when action = ? then 1 else 0 end) as denied',
                array_merge(
                    self::FAILED_ACTIONS,
                    [self::RISK_ACTION],
                )
            )
            ->first();

        $superAdminIds = User::query()->where('role', 'super_admin')->pluck('id')->all();
        $superAdminEmails = User::query()
            ->where('role', 'super_admin')
            ->whereNotNull('email')
            ->pluck('email')
            ->all();

        $adminLoginsQuery = ActivityLog::query()
            ->whereIn('action', self::LOGIN_ACTIONS);

        if ($superAdminIds !== [] || $superAdminEmails !== []) {
            $adminLoginsQuery->where(function ($q) use ($superAdminIds, $superAdminEmails) {
                $had = false;
                if ($superAdminIds !== []) {
                    $had = true;
                    $q->whereIn('user_id', $superAdminIds);
                }
                if ($superAdminEmails !== []) {
                    $had ? $q->orWhereIn('user_email', $superAdminEmails)
                        : $q->whereIn('user_email', $superAdminEmails);
                }
                if (! $had) {
                    // Fall back to the legacy email-prefix heuristic only when
                    // no super-admin rows exist at all.
                    $q->whereRaw("lower(coalesce(user_email, '')) like ?", ['admin@%']);
                }
            });
        } else {
            $adminLoginsQuery->whereRaw("lower(coalesce(user_email, '')) like ?", ['admin@%']);
        }

        return [
            'total' => (int) ($row->total_rows ?? 0),
            'admin_logins' => (int) $adminLoginsQuery->count(),
            'failed_logins' => (int) ($row->failed_logins ?? 0),
            'denied' => (int) ($row->denied ?? 0),
        ];
    }
}
