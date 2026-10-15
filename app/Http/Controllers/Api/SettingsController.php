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

    /**
     * Every System Configuration key with its shipped default.
     *
     * All defaults are empty strings on purpose. The system must not invent a
     * cemetery identity: `cemetery_name` used to fall back to "Himlayan
     * Memorial Park", which meant an unconfigured install rendered a plausible
     * - but entirely fictional - cemetery name in the public footer and the
     * admin metrics. The public pages now show nothing until an administrator
     * fills in Admin -> System Configuration.
     *
     * `default_department` is staff-facing only — it pre-fills the Institution
     * field when an administrator adds a staff account — so it is kept out of
     * PUBLIC_KEYS below.
     */
    private const DEFAULTS = [
        'cemetery_name' => '',
        'address' => '',
        'office_contact' => '',
        'visiting_hours' => '',
        'default_department' => '',
    ];

    /**
     * The subset safe to serve to an anonymous visitor. The admin Settings page
     * documents the cemetery name, address, office contact and visiting hours as
     * printed on public pages (see FIELD_IMPACT there), which is what the public
     * footer renders.
     */
    private const PUBLIC_KEYS = [
        'cemetery_name',
        'address',
        'office_contact',
        'visiting_hours',
    ];

    /** Read-through cache shared by the admin and public readers. */
    private static function cachedSettings(): array
    {
        return Cache::remember(self::CACHE_KEY, self::CACHE_TTL_SECONDS, function () {
            $settings = [];
            foreach (self::DEFAULTS as $key => $default) {
                $settings[$key] = Setting::get($key, $default);
            }

            return $settings;
        });
    }

    /**
     * The anonymous-safe subset, for callers that are not the API (the SEO
     * structured data and the sitemap read the office identity off the server
     * rather than round-tripping `/api/settings/public` on the client).
     *
     * Static so HandleInertiaRequests can share it with every Inertia page; the
     * cache means it is one read, not one per page view.
     *
     * @return array<string, string>
     */
    public static function publicSettings(): array
    {
        return array_intersect_key(self::cachedSettings(), array_flip(self::PUBLIC_KEYS));
    }

    public function index(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => self::cachedSettings(),
        ]);
    }

    /**
     * Public, unauthenticated reader for the public pages.
     *
     * Separate from index() rather than relaxing the role middleware on it:
     * index() also returns `default_department`, which has no business being
     * readable by a guest.
     */
    public function publicInfo(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => self::publicSettings(),
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        $rules = [];
        foreach (array_keys(self::DEFAULTS) as $key) {
            $rules[$key] = ['nullable', 'string'];
        }
        $data = $request->validate($rules);

        foreach (array_keys(self::DEFAULTS) as $key) {
            if ($request->filled($key)) {
                Setting::set($key, $request->input($key));
            }
        }

        Cache::forget(self::CACHE_KEY);

        ActivityLog::record('UPDATE_SETTINGS', 'Settings', 'System administrative settings updated', $request);

        return response()->json([
            'success' => true,
            'data' => self::cachedSettings(),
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
