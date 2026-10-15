import { createInertiaApp } from '@inertiajs/react';
// `@inertiajs/react/server` has a *default* export only (it re-exports
// `@inertiajs/core/server`'s factory); there is no named `createServer`.
import createServer from '@inertiajs/react/server';
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * Inertia's server-side rendering entry.
 *
 * WHY THIS IS SEPARATE FROM app.tsx
 *
 * The landing page's body copy is invisible to anything that does not execute
 * JavaScript: the response body is only `<div id="app" data-page="{...}"></div>`.
 * Google renders JS, but a plain scraper, a link unfurler (WhatsApp, Facebook,
 * X) or an AI crawler sees an empty div. This process renders the page to
 * markup so Laravel can ship it in the first response.
 *
 * It must not import `app.tsx`: that pulls in the stylesheets and
 * `bootstrap.ts`, which assigns `window.axios` at module scope.
 *
 * WHY THE GLOB IS A WHITELIST
 *
 * `Public/MemorialMapPage` imports Leaflet at module scope, which needs `window`
 * and throws in Node; the form pages read `window.location.origin` while
 * rendering. Rendering one of those would throw, the SSR server would log it,
 * and the request would fall back to client rendering anyway — a wasted Node
 * render per page view, plus the whole Engineer workspace and its Leaflet/recharts
 * dependency tree in the bundle. Excluding them here means the bundle does not
 * contain them at all.
 *
 * `App\Support\Seo\SsrGateway` mirrors this list on the PHP side so a request
 * is never dispatched for a component that cannot be rendered. Keep the two in
 * step — `tests/Feature/InertiaSsrTest.php` fails if they disagree.
 *
 * If the render throws anyway, the SSR server replies with an empty body and
 * the gateway falls back to the client-rendered shell. That is a deliberate
 * degradation, not an outage: the page still works for a human.
 */
const SSR_COMPONENTS = import.meta.glob('./Pages/Public/LandingPage.tsx');

/**
 * `import.meta.glob` keys keep the specifier verbatim (`./Pages/Foo.tsx`),
 * while Inertia's `page.component` is the bare page name
 * (`Public/Foo`). `resolvePageComponent` bridges the two itself; the guard
 * below has to do it by hand.
 */
const ssrComponentKey = (component: string): string => `./Pages/${component}.tsx`;

createServer(
    (page) => {
        if (!(ssrComponentKey(page.component) in SSR_COMPONENTS)) {
            throw new Error(`[ssr] ${page.component} is not server-renderable`);
        }

        return createInertiaApp({
            page,
            render: renderToString,
            resolve: (name: string) =>
                resolvePageComponent(ssrComponentKey(name), SSR_COMPONENTS),
            // `createInertiaApp` calls setup on the server too, with `el: null`,
            // and renders whatever it returns — so this is not optional.
            setup: ({ App, props }) => createElement(App, { ...props }),
        });
    },
    { port: Number(process.env.INERTIA_SSR_PORT ?? 13714) },
);
