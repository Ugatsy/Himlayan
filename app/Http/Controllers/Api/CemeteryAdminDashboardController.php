<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\DashboardMetrics\CemeteryAdminMetrics;
use Illuminate\Http\JsonResponse;

/**
 * Cemetery Admin dashboard payload.
 *
 * Route-gated with role:cemetery_admin. Deliberately contains no account, audit-volume
 * or configuration data — those live behind AdminDashboardController and
 * must not be reachable from a Cemetery Admin session.
 */
class CemeteryAdminDashboardController extends Controller
{
    public function __construct(
        private readonly CemeteryAdminMetrics $metrics,
    ) {}

    public function show(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => [
                'summary' => $this->metrics->summary(),
                'queues' => $this->metrics->queues(),
                'mostUrgent' => $this->metrics->mostUrgentContracts(),
                'recentActivity' => $this->metrics->recentActivity(),
            ],
        ]);
    }
}
