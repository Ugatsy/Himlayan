<?php

namespace App\Http\Middleware;

use App\Services\FeatureService;
use App\Support\Seo\PageMeta;
use Illuminate\Http\Request;
use Inertia\Middleware;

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
            // An Inertia client-side navigation swaps only #app, never the Blade
            // layout, so the <head> rendered for the URL we *arrived* at would
            // otherwise stay on screen — including the browser tab title. This
            // is the one value the client needs; app.tsx applies it with
            // `document.title =`, which mutates the existing element instead of
            // adding a second <title>. It is not a second source of the
            // metadata: the tags themselves are server-rendered by the root
            // view's composer (AppServiceProvider), and a crawler fetching a URL
            // directly never sees this prop at all.
            'pageTitle' => PageMeta::forRequest($request)['title'] ?? '',
        ];
    }
}
