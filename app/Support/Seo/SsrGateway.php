<?php

namespace App\Support\Seo;

use Inertia\Ssr\HttpGateway;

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
 * SSR_COMPONENTS must stay in step with the `SSR_COMPONENTS` glob in
 * `resources/js/ssr.tsx`; `tests/Feature/InertiaSsrTest.php` compares the two
 * so they cannot drift apart silently.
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

    /**
     * @see HttpGateway::shouldDispatch()
     */
    protected function shouldDispatch(): bool
    {
        if (! parent::shouldDispatch()) {
            return false;
        }

        $routeName = request()->route()?->getName();

        return is_string($routeName) && in_array($routeName, self::SSR_ROUTES, true);
    }
}
