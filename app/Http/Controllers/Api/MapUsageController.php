<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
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

        return response()->json(['success' => true, 'count' => $count]);
    }
}
