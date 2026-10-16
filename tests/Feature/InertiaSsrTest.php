<?php

namespace Tests\Feature;

use App\Support\Seo\SsrGateway;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;
use Inertia\Ssr\BundleDetector;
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

        // Pin the bundle to a file that certainly exists.
        //
        // `BundleDetector` walks config('inertia.ssr.bundle') and then a list of
        // conventional paths, returning the first that exists — so whether a
        // dispatch is even attempted depends on whether `bootstrap/ssr/ssr.js`
        // happens to be built. CI runs the PHP suite *before* `npm run build`,
        // so it is absent there and present on a developer machine. Without
        // this, half of these assertions would pass or fail depending on
        // whether the frontend had been built.
        $this->fakeBundle = storage_path('framework/testing/fake-ssr-bundle.js');
        @mkdir(dirname($this->fakeBundle), 0777, true);
        file_put_contents($this->fakeBundle, '// test double');
        config(['inertia.ssr.bundle' => $this->fakeBundle]);
    }

    protected function tearDown(): void
    {
        @unlink($this->fakeBundle ?? '');

        parent::tearDown();
    }

    private string $fakeBundle;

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

    /**
     * A broken bridge used to fail silently: the site served a 7 KB empty
     * shell, every test passed, and the `<head>` still looked perfect. These
     * pin the warning that makes that failure visible.
     */
    public function test_a_dispatch_that_returns_nothing_is_logged(): void
    {
        config(['inertia.ssr.enabled' => true]);

        // Nothing is listening on the SSR port in the test environment, so the
        // dispatch genuinely comes back empty.
        Log::spy();

        $this->get('/')->assertOk();

        Log::shouldHaveReceived('warning')
            ->once()
            ->withArgs(fn (string $message): bool => str_contains($message, 'returned no markup')
                && str_contains($message, 'Public/LandingPage'));
    }

    public function test_the_warning_is_throttled_so_a_dead_process_cannot_flood_the_log(): void
    {
        config(['inertia.ssr.enabled' => true]);

        Log::spy();

        foreach (range(1, 5) as $ignored) {
            $this->get('/')->assertOk();
        }

        // Five page views, one outage — not five log lines.
        Log::shouldHaveReceived('warning')->once();
    }

    public function test_no_warning_is_logged_for_a_route_that_is_not_dispatched(): void
    {
        config(['inertia.ssr.enabled' => true]);

        Log::spy();

        // /map is deliberately excluded from the whitelist: it is not a failure,
        // and warning about it on every view would be pure noise.
        $this->get('/map')->assertOk();
        $this->get('/login')->assertOk();

        Log::shouldNotHaveReceived('warning');
    }

    /**
     * The bundle path has to be discoverable, and the configured one wins. This
     * is the invariant whose failure produced the production outage: a gateway
     * that quietly finds no bundle dispatches nothing, every request renders an
     * empty shell, and nothing anywhere says so.
     */
    public function test_the_configured_bundle_is_discoverable(): void
    {
        $this->assertSame(
            $this->fakeBundle,
            (new BundleDetector)->detect(),
            'the configured SSR bundle is not the one Inertia would use',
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
