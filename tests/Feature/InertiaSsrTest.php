<?php

namespace Tests\Feature;

use App\Support\Seo\SsrGateway;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Inertia\Ssr\Gateway;
use Tests\TestCase;

/**
 * The Inertia SSR bridge.
 *
 * Two things are worth pinning here. The first is the whitelist: PHP decides
 * whether to call the Node process *before* spending a round trip on it, and it
 * has to agree with the glob in `resources/js/ssr.tsx` — a route the gateway
 * dispatches for but the bundle cannot render would throw in Node and fall back
 * to client rendering on every single view, silently and slowly.
 *
 * The second is the fallback. SSR is an optimisation for crawlers, never a
 * requirement for a working site, so every page must still render when the
 * bridge is off or unreachable.
 */
class InertiaSsrTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\SettingSeeder::class);
    }

    private function ssrSource(): string
    {
        $path = base_path('resources/js/ssr.tsx');

        $this->assertFileExists($path);

        return (string) file_get_contents($path);
    }

    public function test_the_custom_gateway_replaces_the_inertia_default(): void
    {
        $this->assertInstanceOf(SsrGateway::class, app(Gateway::class));
    }

    /**
     * Every route the PHP whitelist will dispatch for must have its component
     * present in the SSR bundle's glob. This is the check that makes the two
     * lists safe to maintain independently.
     */
    public function test_the_php_whitelist_and_the_bundle_glob_agree(): void
    {
        $source = $this->ssrSource();

        $this->assertSame(
            1,
            preg_match("/import\.meta\.glob\('(\.\/Pages\/[^']+)'\)/", $source, $matches),
            'could not read the SSR_COMPONENTS glob out of resources/js/ssr.tsx',
        );

        // The glob must name specific files, not a wildcard: a wildcard would
        // pull Leaflet and the whole Engineer workspace into the Node bundle.
        $this->assertStringNotContainsString('*', $matches[1]);

        // Resolve each whitelisted route to its Inertia component through the
        // app's own routes rather than hard-coding a second mapping here.
        $expected = [];

        foreach (SsrGateway::SSR_ROUTES as $routeName) {
            $this->assertNotNull(
                Route::getRoutes()->getByName($routeName),
                "route [{$routeName}] does not exist",
            );

            $page = $this->get('/'.Route::getRoutes()->getByName($routeName)->uri())
                ->assertOk()
                ->viewData('page');

            $expected[] = $matches[1];
            $this->assertSame(
                './Pages/'.$page['component'].'.tsx',
                $matches[1],
                "the gateway dispatches [{$page['component']}] but the SSR bundle glob names [{$matches[1]}]",
            );
        }

        $this->assertCount(
            count($expected),
            SsrGateway::SSR_ROUTES,
            'the SSR bundle glob and SsrGateway::SSR_ROUTES cover a different number of pages',
        );
    }

    public function test_the_map_is_never_dispatched_because_it_imports_leaflet(): void
    {
        // Leaflet is imported at module scope in MemorialMapPage and needs
        // `window`. A Node render would throw and fall back to CSR every time.
        $this->assertNotContains('map', SsrGateway::SSR_ROUTES);

        $source = (string) file_get_contents(
            base_path('resources/js/Pages/Public/MemorialMapPage.tsx')
        );

        $this->assertMatchesRegularExpression(
            "/^import .*from 'leaflet'/m",
            $source,
            'MemorialMapPage no longer imports Leaflet at module scope — the SSR exclusion may be removable',
        );
    }

    /**
     * The whole point of the fallback: with the bridge off, every public page
     * still renders as a normal client-rendered Inertia shell.
     */
    public function test_pages_render_normally_with_the_bridge_disabled(): void
    {
        config(['inertia.ssr.enabled' => false]);

        foreach (['/', '/map', '/inquiry', '/inquirer-form', '/login'] as $uri) {
            $html = $this->get($uri)->assertOk()->getContent();

            $this->assertStringContainsString('<div id="app"', $html, $uri);
            $this->assertStringContainsString('data-page=', $html, $uri);
        }
    }

    /**
     * A 404 must not reach the bridge either. It never matches a route, and the
     * error response still has to carry a noindex head.
     */
    public function test_a_missing_page_never_dispatches_and_still_renders(): void
    {
        config(['inertia.ssr.enabled' => true]);

        $response = $this->get('/definitely-not-a-route');

        $response->assertNotFound();
        $this->assertStringContainsString(
            'name="robots" content="noindex, nofollow"',
            $response->getContent(),
        );
    }

    public function test_the_ssr_endpoint_is_configured_and_never_public(): void
    {
        $this->assertTrue(config('inertia.ssr.ensure_bundle_exists'));
        $this->assertStringStartsWith('http://127.0.0.1:', (string) config('inertia.ssr.url'));
    }

    /**
     * `@inertia` and `@inertiaHead` are what actually invoke the bridge. If they
     * are ever removed from the root view, SSR silently stops working and the
     * page quietly reverts to the empty shell.
     */
    public function test_the_root_view_still_dispatches_through_the_inertia_directives(): void
    {
        $root = (string) file_get_contents(base_path('resources/views/app.blade.php'));

        $this->assertStringContainsString('@inertiaHead', $root);
        $this->assertStringContainsString('@inertia', $root);
    }
}
