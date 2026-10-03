<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\DashboardMetrics\RccMetrics;
use Illuminate\Http\JsonResponse;

/**
 * RCC (Records & Cemetery Clerk) dashboard payload.
 *
 * Route-gated with role:rcc. Deliberately contains no account, audit-volume
 * or configuration data — those live behind AdminDashboardController and
 * must not be reachable from an RCC session.
 */
class RccDashboardController extends Controller
{
    public function __construct(
        private readonly RccMetrics $metrics,
    ) {}

    public function show(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => [
                'summary' => $this->metrics->summary(),
                'queues' => $this->metrics->queues(),
                'mostUrgent' => $this->metrics->mostUrgentContracts(),
                'upcomingInterments' => $this->metrics->upcomingInterments(),
                'pendingInquiries' => $this->metrics->pendingInquiries(),
                'recentActivity' => $this->metrics->recentActivity(),
            ],
        ]);
    }
}
