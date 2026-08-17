<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Setting;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

class SettingsController extends Controller
{
    private const CACHE_KEY = 'settings.public';

    private const CACHE_TTL_SECONDS = 3600;

    public function index(): JsonResponse
    {
        $settings = Cache::remember(self::CACHE_KEY, self::CACHE_TTL_SECONDS, function () {
            return [
                'cemetery_name' => Setting::get('cemetery_name', 'Himlayan Memorial Park'),
                'address' => Setting::get('address', ''),
                'office_contact' => Setting::get('office_contact', '+63 2 8922 4500'),
                'visiting_hours' => Setting::get('visiting_hours', 'Monday to Sunday: 6:00 AM - 6:00 PM'),
                'default_department' => Setting::get('default_department', 'Himlayan Admin'),
            ];
        });

        return response()->json([
            'success' => true,
            'data' => $settings,
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'cemetery_name' => ['nullable', 'string'],
            'address' => ['nullable', 'string'],
            'office_contact' => ['nullable', 'string'],
            'visiting_hours' => ['nullable', 'string'],
            'default_department' => ['nullable', 'string'],
        ]);

        foreach (['cemetery_name', 'address', 'office_contact', 'visiting_hours', 'default_department'] as $key) {
            if ($request->filled($key)) {
                Setting::set($key, $request->input($key));
            }
        }

        Cache::forget(self::CACHE_KEY);

        ActivityLog::record('UPDATE_SETTINGS', 'Settings', 'System administrative settings updated', $request);

        $settings = Cache::remember(self::CACHE_KEY, self::CACHE_TTL_SECONDS, function () {
            return [
                'cemetery_name' => Setting::get('cemetery_name'),
                'address' => Setting::get('address'),
                'office_contact' => Setting::get('office_contact'),
                'visiting_hours' => Setting::get('visiting_hours'),
                'default_department' => Setting::get('default_department'),
            ];
        });

        return response()->json([
            'success' => true,
            'data' => $settings,
        ]);
    }

    public function geocode(Request $request): JsonResponse
    {
        $data = $request->validate([
            'q' => ['required', 'string', 'max:255'],
        ]);

        $query = trim($data['q']);

        if ($query === '') {
            return response()->json(['success' => true, 'data' => []]);
        }

        try {
            $response = Http::timeout(8)
                ->withHeaders([
                    'User-Agent' => 'HimlayanCemeteryManagement/1.0 (cemetery management system)',
                    'Accept' => 'application/json',
                ])
                ->get('https://nominatim.openstreetmap.org/search', [
                    'q' => $query,
                    'format' => 'jsonv2',
                    'addressdetails' => 1,
                    'limit' => 6,
                    'countrycodes' => 'ph',
                ]);

            if (! $response->ok()) {
                return response()->json(['success' => false, 'error' => 'Geocoding service unavailable'], 502);
            }

            $results = collect($response->json())
                ->map(fn (array $item) => [
                    'display_name' => $item['display_name'] ?? '',
                    'lat' => $item['lat'] ?? null,
                    'lon' => $item['lon'] ?? null,
                    'type' => $item['addresstype'] ?? $item['type'] ?? null,
                ])
                ->filter(fn (array $item) => $item['display_name'] !== '')
                ->values()
                ->all();

            return response()->json(['success' => true, 'data' => $results]);
        } catch (ConnectionException) {
            return response()->json(['success' => false, 'error' => 'Could not reach the geocoding service'], 502);
        }
    }
}
