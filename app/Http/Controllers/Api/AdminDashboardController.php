<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\DashboardMetrics\AdminMetrics;
use Illuminate\Http\JsonResponse;

/**
 * Super Admin dashboard payload.
 *
 * Route-gated with role:super_admin — authorization is enforced server-side,
 * not by hiding a menu item. Organization-wide figures (revenue, account
 * counts, audit volume, configuration) never leave through here.
 */
class AdminDashboardController extends Controller
{
    public function __construct(
        private readonly AdminMetrics $metrics,
    ) {}

    public function show(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => [
                'summary' => $this->metrics->summary(),
                'users' => $this->metrics->users(),
                'security' => $this->metrics->security(),
                'configuration' => $this->metrics->configuration(),
                'collections' => $this->metrics->collectionsByMonth(),
            ],
        ]);
    }
}
