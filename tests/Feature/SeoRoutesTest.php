<?php

namespace Tests\Feature;

use App\Models\Setting;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The two generated crawler endpoints.
 *
 * Both exist because the URLs inside them must be absolute and must match the
 * host the app is actually served on, which a static file in `public/` cannot
 * do (see SeoController).
 */
class SeoRoutesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_robots_txt_disallows_the_private_areas_and_advertises_the_sitemap(): void
    {
        $response = $this->get('/robots.txt');

        $response->assertOk();
        $response->assertHeader('Content-Type', 'text/plain; charset=UTF-8');

        $body = $response->getContent();

        $this->assertStringContainsString('User-agent: *', $body);
        $this->assertStringContainsString('Disallow: /admin', $body);
        $this->assertStringContainsString('Disallow: /rcc', $body);
        $this->assertStringContainsString('Disallow: /engineer', $body);
        $this->assertStringContainsString('Disallow: /api/', $body);

        // A `Sitemap:` line must be absolute — crawlers ignore a relative one.
        $this->assertStringContainsString('Sitemap: '.url('/sitemap.xml'), $body);
    }

    public function test_no_static_robots_txt_would_shadow_the_route(): void
    {
        // A file at the docroot is served before the front controller ever runs,
        // so its `Sitemap:` line would keep pointing at whichever host was
        // current when it was written. Assert the file is actually gone rather
        // than trusting that nobody re-adds it.
        $this->assertFileDoesNotExist(public_path('robots.txt'));
    }

    public function test_sitemap_lists_the_public_pages(): void
    {
        $response = $this->get('/sitemap.xml');

        $response->assertOk();
        $response->assertHeader('Content-Type', 'application/xml; charset=UTF-8');

        $body = $response->getContent();

        $this->assertStringContainsString('<urlset', $body);
        $this->assertStringContainsString('<loc>'.url('/').'</loc>', $body);
        $this->assertStringContainsString('<loc>'.url('/map').'</loc>', $body);
        $this->assertStringContainsString('<loc>'.url('/inquirer-form').'</loc>', $body);
        $this->assertStringContainsString('<loc>'.url('/inquiry').'</loc>', $body);

        // Authenticated surfaces never belong in a sitemap.
        $this->assertStringNotContainsString('/admin', $body);
        $this->assertStringNotContainsString('/login', $body);
    }

    public function test_sitemap_is_valid_xml(): void
    {
        $xml = simplexml_load_string($this->get('/sitemap.xml')->getContent());

        $this->assertNotFalse($xml, 'sitemap.xml did not parse as XML');
        $this->assertSame('urlset', $xml->getName());

        $locations = [];
        foreach ($xml->url as $url) {
            $locations[] = (string) $url->loc;
        }

        $this->assertContains(url('/'), $locations);
    }

    public function test_sitemap_drops_a_page_whose_feature_flag_is_off(): void
    {
        // A URL in a sitemap that 404s is a soft 404, so disabling the map tool
        // must remove /map from the sitemap in the same deploy that stops
        // serving it.
        Setting::set('feature.map', '0');

        $this->assertStringNotContainsString('<loc>'.url('/map').'</loc>', $this->get('/sitemap.xml')->getContent());
        $this->assertStringContainsString('<loc>'.url('/').'</loc>', $this->get('/sitemap.xml')->getContent());
    }

    public function test_public_pages_share_the_public_system_configuration(): void
    {
        Setting::set('cemetery_name', 'Solano Public Cemetery');

        // The SEO structured data is written client-side from this prop, so it
        // has to be present on a guest visit — and must never carry the
        // staff-facing default_department.
        $props = $this->get('/')->assertOk()->viewData('page')['props'];

        $this->assertSame('Solano Public Cemetery', $props['site']['cemetery_name']);
        $this->assertArrayNotHasKey('default_department', $props['site']);
    }
}
