<?php

namespace App\Http\Middleware;

use Illuminate\Http\Request;
use Inertia\Middleware;
use App\Http\Controllers\Api\SettingsController;
use App\Services\FeatureService;

class HandleInertiaRequests extends Middleware
{
    /**
     * The root template that is loaded on the first page visit.
     *
     * @var string
     */
    protected $rootView = 'app';

    /**
     * Determine the current asset version.
     */
    public function version(Request $request): ?string
    {
        return parent::version($request);
    }

    /**
     * Define the props that are shared by default.
     *
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        $features = FeatureService::all();

        $user = $request->user();

        // Eager-load the linked identities so auth.user can expose the Google
        // profile picture. Done here rather than inside the accessor so bulk
        // user serialisation elsewhere never pays for an extra query.
        if ($user !== null) {
            $user->loadMissing('socialAccounts');
        }

        return [
            ...parent::share($request),
            'auth' => [
                'user' => $user,
            ],
            'flash' => [
                'status' => fn () => $request->session()->get('status'),
                'error' => fn () => $request->session()->get('error'),
            ],
            'features' => $features,
            'mapVisibility' => $features['map_visibility'],
            // The public-safe System Configuration subset. The footer still
            // fetches it client-side (it has to survive an admin edit without a
            // reload of every open tab), but the SEO structured data is written
            // server-side and needs the office identity up front — there is no
            // window in which the crawler's <head> could disagree with the
            // configured cemetery.
            'site' => SettingsController::publicSettings(),
        ];
    }
}
