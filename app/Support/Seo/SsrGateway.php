<?php

namespace App\Support\Seo;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Inertia\Ssr\HttpGateway;
use Inertia\Ssr\Response;

/**
 * Dispatches to the Inertia SSR engine only for pages that can be rendered.
 *
 * `HttpGateway` dispatches on every non-Inertia request and relies on the Node
 * process failing for anything it cannot render. That works — a render error
 * produces an empty body, `dispatch()` returns null, and the request falls back
 * to the client-rendered shell — but it costs a full HTTP round trip to a Node
 * process that is about to throw, on every map view and every dashboard load.
 *
 * The whitelist here is checked *before* the request leaves PHP, so an
 * unrenderable page never touches the SSR server.
 *
 * SSR_ROUTES must stay in step with the `SSR_COMPONENTS` glob in
 * `resources/js/ssr.tsx`; `tests/Feature/InertiaSsrTest.php` compares the two
 * so they cannot drift apart silently.
 *
 * WHY THIS ALSO LOGS
 *
 * The fallback is silent by design, and that is its worst property: a dead SSR
 * process degrades the site to a 7 KB empty shell while every page still loads,
 * every test still passes, and the `<head>` tags still look perfect. That is
 * exactly how a broken bridge reached production unnoticed. So "we dispatched
 * and got nothing back" is a warning, not a shrug.
 *
 * The warning is throttled to one per minute per key. Without that, a dead
 * process logs on *every* request and turns a diagnosable outage into an
 * unreadable one.
 */
class SsrGateway extends HttpGateway
{
    /**
     * Route names whose React component renders in Node.
     *
     * Only the landing page. The map page is Leaflet (module-scope `window`);
     * the two form pages read `window.location.origin` during render, and
     * neither carries the body copy that makes SSR worth the runtime. Their
     * title, description, canonical and Open Graph tags are already server
     * rendered by PageMeta — which is what actually earns them a search result.
     */
    public const SSR_ROUTES = [
        'home',
    ];

    /** One warning per key per this many seconds. */
    private const WARNING_THROTTLE_SECONDS = 60;

    /** @see HttpGateway::shouldDispatch() */
    protected function shouldDispatch(): bool
    {
        if (config('inertia.ssr.enabled', true) !== true) {
            return false;
        }

        if (! $this->bundleExists()) {
            $this->warnOnce(
                'no-bundle',
                'Inertia SSR skipped: no bundle found. Run `npm run build:ssr`.',
            );

            return false;
        }

        $routeName = request()->route()?->getName();

        if (! is_string($routeName) || ! in_array($routeName, self::SSR_ROUTES, true)) {
            return false;
        }

        return true;
    }

    /**
     * @param  array<string, mixed>  $page
     * @see HttpGateway::dispatch()
     */
    public function dispatch(array $page): ?Response
    {
        // Resolved here rather than letting the parent call it again, so the
        // "skipped" and "tried and failed" paths stay distinguishable.
        if (! $this->shouldDispatch()) {
            return null;
        }

        $response = parent::dispatch($page);

        if ($response === null) {
            $this->warnOnce(
                'no-response',
                sprintf(
                    'Inertia SSR returned no markup for [%s] — served instead as an empty '
                    .'client-rendered shell, so crawlers see no body copy. Check that '
                    .'`node bootstrap/ssr/ssr.js` is running: `php artisan inertia:check-ssr`.',
                    $page['component'] ?? 'unknown',
                ),
            );
        }

        return $response;
    }

    /**
     * Emit a warning at most once per throttle window.
     *
     * `Cache::add` is the atomic, non-blocking way to claim the window: two
     * concurrent requests cannot both win, and neither waits on a lock.
     */
    private function warnOnce(string $key, string $message): void
    {
        $cacheKey = 'seo.ssr.warning.'.$key;

        if (! Cache::add($cacheKey, true, self::WARNING_THROTTLE_SECONDS)) {
            return;
        }

        Log::warning($message);
    }
}
