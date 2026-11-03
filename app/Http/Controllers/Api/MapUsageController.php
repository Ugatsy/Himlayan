<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Setting;
use App\Models\Plot;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MapUsageController extends Controller
{
    public function show(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'count' => (int) Setting::get('map_usage_count', 0),
            'website_visits' => (int) Setting::get('website_visit_count', 0),
            'available_plots' => Plot::whereAvailable()->count(),
        ]);
    }

    public function increment(Request $request): JsonResponse
    {
        $count = Setting::incrementCounter('map_usage_count');

        // Fired only when the visitor actually lands on a grave (see
        // mapUsageTracker.ts) — never from autocomplete-as-typed searches —
        // so this is where the "located a loved one" audit trail belongs.
        $name = trim((string) $request->input('name', ''));
        if ($name !== '') {
            ActivityLog::record('PUBLIC_SEARCH', 'Map', 'Located deceased name: "'.$name.'".', $request);
        }

        return response()->json(['success' => true, 'count' => $count]);
    }
}
