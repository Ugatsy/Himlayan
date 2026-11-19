<?php

namespace App\Services\DashboardMetrics;

use App\Models\ActivityLog;
use App\Models\Burial;
use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Inquiry;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\Setting;
use App\Models\User;
use App\Models\UserInvite;
use App\Services\FeatureService;
use Illuminate\Support\Carbon;

/**
 * Super Admin dashboard metrics.
 *
 * Every figure here is a live aggregate over a real table. Nothing is
 * hardcoded, defaulted to a non-zero placeholder, or estimated — a genuine
 * zero is returned and rendered as `0`.
 *
 * Occupancy is derived from live contract relationships via
 * {@see Plot::scopeWherePlotStatus}, never from the denormalised
 * `plots.status` cache column.
 *
 * Collection history is grouped PHP-side rather than in SQL: the project
 * runs against sqlite (CI, Render), MySQL 8 (CI, local .env) and PostgreSQL
 * (Docker dev), and month bucketing would need three different SQL dialects
 * for a window that is small by construction.
 */
class AdminMetrics
{
    /**
     * Months of collection history to chart.
     */
    public const CHART_MONTHS = 12;

    /**
     * @return array<string, mixed>
     */
    public function summary(): array
    {
        $totalPlots = Plot::count();

        $availablePlots = Plot::whereAvailable()->count();
        $occupiedPlots = Plot::whereOccupied()->count();
        $fullPlots = Plot::whereFull()->count();

        return [
            // ── Plot inventory ────────────────────────────────────────────
            'totalPlots' => $totalPlots,
            'availablePlots' => $availablePlots,
            'occupiedPlots' => $occupiedPlots,
            'fullPlots' => $fullPlots,

            // Plot-level utilisation: occupied + full as a share of mapped
            // plots. This is a plot count, not a burial-slot count — an
            // apartment lot with capacity 8 is one plot here.
            'occupancyRate' => $totalPlots > 0
                ? (int) round((($occupiedPlots + $fullPlots) / $totalPlots) * 100)
                : 0,

            // ── Contracts ────────────────────────────────────────────────
            'totalContracts' => Contract::count(),
            // "In progress": everything that still needs the clerk, i.e. the
            // complement of the terminal statuses. draft and for_plot_
            // assignment are included — both are genuine open work.
            'activeContracts' => Contract::whereNotIn('status', [
                Contract::STATUS_RELEASED,
                Contract::STATUS_CANCELLED,
            ])->count(),
            'releasedContracts' => Contract::where('status', Contract::STATUS_RELEASED)->count(),
            'cancelledContracts' => Contract::where('status', Contract::STATUS_CANCELLED)->count(),

            // ── Money ────────────────────────────────────────────────────
            // Lifetime gross: all payments ever recorded, including renewals
            // and payments attached to contracts later cancelled. Deliberately
            // labelled as lifetime on the dashboard.
            'totalRevenue' => (float) Payment::sum('amount'),
            'totalPayments' => Payment::count(),
            'outstandingBalance' => (float) Contract::where('balance_remaining', '>', 0)
                ->whereNotIn('status', [Contract::STATUS_CANCELLED])
                ->sum('balance_remaining'),

            // ── Public pipeline ──────────────────────────────────────────
            // NOTE: the Cemetery Admin queue deliberately does NOT use this number — the
            // Cemetery Admin inquiry list excludes already-converted inquiries
            // (InquiryController::index), so this figure is the broader
            // "unanswered" count and the two are not interchangeable.
            'pendingInquiries' => Inquiry::where('status', 'pending')->count(),
            'totalInquiries' => Inquiry::count(),

            // ── Interments ───────────────────────────────────────────────
            'scheduledBurials' => Burial::where('burial_status', 'scheduled')->count(),
            'completedBurials' => Burial::where('burial_status', 'completed')->count(),
            'totalBurials' => Burial::count(),

            // ── Directory volume (context for the audit trail) ───────────
            'totalClients' => Client::count(),
            'totalDeceasedRecords' => DeceasedRecord::count(),
        ];
    }

    /**
     * Account and access health.
     *
     * Returned ONLY to super_admin — see AdminDashboardController. Never
     * expose this to Cemetery Admin.
     *
     * @return array<string, mixed>
     */
    public function users(): array
    {
        return [
            'totalUsers' => User::count(),
            // Strict comparisons, mirroring UserController::cemeteryAdminStaff().
            // Legacy NULL is_active rows are treated as ACTIVE at every
            // enforcement site (EnsureUserIsActive, LoginRequest,
            // GoogleAuthController), so a truthy filter here would disagree
            // with what actually happens at login.
            'activeUsers' => User::where('is_active', true)->count(),
            'suspendedUsers' => User::where('is_active', false)->count(),

            'usersByRole' => User::query()
                ->selectRaw('role, COUNT(*) as total')
                ->groupBy('role')
                ->pluck('total', 'role')
                ->all(),

            // Authorized but has never completed a sign-in. Same predicate as
            // the "Pending first login" badge in UsersPage.
            'pendingFirstLogin' => User::whereNull('email_verified_at')->count(),
            'neverSignedIn' => User::whereNull('last_login_at')->count(),

            // Live, unexpired invites. scopeValid() is the ready-made query;
            // revocation is recorded as used_at = now(), so there is no
            // separate revoked flag to reconcile.
            'outstandingInvites' => UserInvite::valid()->count(),
            // Complement of scopeValid(): an invite that was sent and never
            // accepted before it lapsed.
            'expiredInvites' => UserInvite::whereNull('used_at')
                ->where('expires_at', '<', Carbon::now())
                ->count(),
        ];
    }

    /**
     * Security signals straight off the audit trail.
     *
     * activity_logs is indexed on risk_level, created_at and (module, action),
     * so these are cheap. Note the trail is not exhaustive: GIS/map mutations
     * and DeceasedRecord writes are not logged at all, so absence of events is
     * not proof of absence of change.
     *
     * @return array<string, mixed>
     */
    public function security(): array
    {
        $sinceDay = Carbon::now()->subDay();
        $sinceWeek = Carbon::now()->subDays(7);

        return [
            'highRiskEvents24h' => ActivityLog::where('risk_level', 'high')
                ->where('created_at', '>=', $sinceDay)->count(),
            'blockedAccess7d' => ActivityLog::where('action', 'ACCESS_DENIED')
                ->where('created_at', '>=', $sinceWeek)->count(),
            'failedLogins24h' => ActivityLog::whereIn('action', [
                'LOGIN_FAILED',
                'GOOGLE_LOGIN_REJECTED',
                'GOOGLE_LOGIN_INACTIVE_USER',
                'SSO_REJECTED_UNAUTHORIZED',
            ])->where('created_at', '>=', $sinceDay)->count(),
            'logins24h' => ActivityLog::whereIn('action', [
                'LOGIN_SUCCESS',
                'GOOGLE_LOGIN_SUCCESS',
            ])->where('created_at', '>=', $sinceDay)->count(),
            'totalAuditEvents' => ActivityLog::count(),

            // Recent administrative activity, highest risk first so a blocked
            // access attempt is never buried under a profile update.
            'recentActivity' => ActivityLog::orderByRaw(
                "CASE WHEN risk_level = 'high' THEN 0 WHEN module = 'RBAC' THEN 1"
                ." WHEN module = 'Users' THEN 2 WHEN module = 'Auth' THEN 3 ELSE 4 END"
            )->orderByDesc('created_at')->limit(10)->get(),
        ];
    }

    /**
     * Configuration state, straight from the settings table.
     *
     * @return array<string, mixed>
     */
    public function configuration(): array
    {
        return [
            'settings' => [
                'cemetery_name' => Setting::get('cemetery_name', ''),
                'address' => Setting::get('address', ''),
                'office_contact' => Setting::get('office_contact', ''),
                'visiting_hours' => Setting::get('visiting_hours', ''),
                'default_department' => Setting::get('default_department', ''),
            ],
            // A blank address is the one genuinely actionable configuration gap.
            'addressConfigured' => trim((string) Setting::get('address', '')) !== '',

            'featureFlags' => FeatureService::all(),
            // Every flag explicitly set to '0'. Missing rows mean enabled
            // (FeatureService::isEnabled defaults to '1'), so only an explicit
            // '0' is worth surfacing.
            'disabledFlags' => Setting::where('value', '0')->pluck('key')->all(),
        ];
    }

    /**
     * Monthly collection history from real payment records.
     *
     * Twelve zero-filled months ending with the current one. Months with no
     * payments are present with 0.0 rather than omitted, so the chart axis is
     * continuous and never implies a gap in the data.
     *
     * Grouping is done PHP-side on purpose — see the class docblock.
     *
     * @return list<array{month: string, label: string, total: float}>
     */
    public function collectionsByMonth(int $months = self::CHART_MONTHS): array
    {
        $months = max(1, $months);
        $cursor = Carbon::now()->startOfMonth()->subMonths($months - 1);

        $from = $cursor->copy()->startOfMonth();
        $to = Carbon::now()->endOfMonth();

        $totals = [];
        $payments = Payment::query()
            ->whereBetween('payment_date', [$from->toDateString(), $to->toDateString()])
            ->get(['payment_date', 'amount']);

        foreach ($payments as $payment) {
            $key = $payment->payment_date?->format('Y-m');
            if ($key === null) {
                continue;
            }
            $totals[$key] = ($totals[$key] ?? 0.0) + (float) $payment->amount;
        }

        $series = [];
        for ($i = 0; $i < $months; $i++) {
            $key = $cursor->format('Y-m');
            $series[] = [
                'month' => $key,
                'label' => $cursor->format('M'),
                'total' => round((float) ($totals[$key] ?? 0.0), 2),
            ];
            $cursor->addMonth();
        }

        return $series;
    }
}
