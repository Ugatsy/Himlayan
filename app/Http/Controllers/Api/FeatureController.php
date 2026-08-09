<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Services\FeatureService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

class FeatureController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => FeatureService::all(),
        ]);
    }

    /**
     * Accepts flat key/value pairs (keys like `feature.map`,
     * `map.show_prices`, `role.engineer.contracts`) and persists each.
     */
    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'flags' => ['required', 'array'],
            'flags.*' => ['boolean'],
        ]);

        foreach ($data['flags'] as $key => $value) {
            if (! is_string($key) || ! $this->isKnownFlag($key)) {
                continue;
            }

            FeatureService::setFlag($key, (bool) $value);
        }

        Cache::forget(FeatureService::CACHE_KEY);

        ActivityLog::record('UPDATE_FEATURES', 'Control Panel', 'Feature flags updated', $request);

        return response()->json([
            'success' => true,
            'data' => FeatureService::all(),
        ]);
    }

    /**
     * Whitelist a flag key against the registered feature/map/matrix keys so
     * arbitrary settings cannot be written through this endpoint.
     */
    private function isKnownFlag(string $key): bool
    {
        foreach (FeatureService::PUBLIC_TOOLS as $tool => $meta) {
            if ($key === "feature.{$tool}") {
                return true;
            }
        }

        foreach (FeatureService::MAP_VISIBILITY as $item => $meta) {
            if ($key === "map.show_{$item}") {
                return true;
            }
        }

        foreach (FeatureService::MATRIX_ROLES as $role) {
            foreach (FeatureService::ADMIN_MODULES as $module => $meta) {
                if ($key === "role.{$role}.{$module}") {
                    return true;
                }
            }
        }

        foreach (FeatureService::ENGINEER_TOOLS as $tool => $meta) {
            if ($key === "tool.engineer.{$tool}") {
                return true;
            }
        }

        return false;
    }
}
