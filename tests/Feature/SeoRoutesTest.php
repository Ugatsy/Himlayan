<?php

namespace Tests\Feature;

use App\Models\Setting;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The server-rendered `<head>`, and the two generated crawler endpoints.
 *
 * These exist because the public pages are an Inertia SPA: anything a React
 * `<Head>` component renders only reaches the browser after hydration, so the
 * crawlers and link unfurlers that decide how the site appears in a search
 * result or a WhatsApp preview never see it. The tags therefore have to be in
 * the HTML the server sends, which is what these tests assert.
 */
class SeoRoutesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\SettingSeeder::class);
    }

    /**
     * The JSON-LD graph the page published, decoded.
     *
     * @return array<string, mixed>
     */
    private function jsonLd(string $uri): array
    {
        $html = $this->get($uri)->assertOk()->getContent();

        $this->assertMatchesRegularExpression(
            '/<script type="application\/ld\+json">(.*?)<\/script>/s',
            $html,
            "no JSON-LD block on {$uri}",
        );

        preg_match('/<script type="application\/ld\+json">(.*?)<\/script>/s', $html, $matches);

        return json_decode(str_replace('\u003c', '<', $matches[1]), true, 512, JSON_THROW_ON_ERROR);
    }

    public function test_the_landing_page_publishes_its_metadata_in_the_html(): void
    {
        $html = $this->get('/')->assertOk()->getContent();

        $this->assertStringContainsString(
            '<title>Cemetery in Solano, Nueva Vizcaya | Himlayan Memorial Park</title>',
            $html,
        );
        $this->assertStringContainsString('name="description"', $html);
        $this->assertStringContainsString('name="robots" content="index, follow', $html);
        $this->assertStringContainsString('rel="canonical" href="'.url('/').'"', $html);
        $this->assertStringContainsString('property="og:title"', $html);
        $this->assertStringContainsString('property="og:image"', $html);
        $this->assertStringContainsString('name="twitter:card"', $html);
    }

    /**
     * Two `<title>` elements means the Blade layout and a React `<Head>` both
     * claim the head, and the document has an ambiguous title. Inertia's
     * renderer only removes elements carrying its own `inertia` attribute, so
     * it would not clean up after a Blade one — it would sit beside it.
     */
    public function test_the_document_has_exactly_one_title(): void
    {
        foreach (['/', '/map', '/login'] as $uri) {
            $this->assertSame(
                1,
                substr_count($this->get($uri)->assertOk()->getContent(), '<title'),
                "expected exactly one <title> on {$uri}",
            );
        }
    }

    public function test_the_landing_page_publishes_a_cemetery_web_site_and_faq_graph(): void
    {
        $graph = $this->jsonLd('/');

        $this->assertSame('https://schema.org', $graph['@context']);

        $types = array_map(
            static fn (array $node): string => implode('+', (array) $node['@type']),
            $graph['@graph'],
        );

        $this->assertContains('Cemetery+CivicStructure', $types);
        $this->assertContains('WebSite', $types);
        $this->assertContains('WebPage', $types);
        $this->assertContains('FAQPage', $types);
    }

    public function test_the_cemetery_node_carries_the_office_facts(): void
    {
        Setting::set('address', 'Barangay 4, Solano');
        Setting::set('office_contact', '078-123-4567');
        Setting::set('visiting_hours', 'Mo-Fr 08:00-17:00');

        $graph = $this->jsonLd('/');

        $cemetery = collect($graph['@graph'])->firstWhere('@type', ['Cemetery', 'CivicStructure']);

        $this->assertNotNull($cemetery);
        $this->assertTrue($cemetery['publicAccess']);
        $this->assertSame('078-123-4567', $cemetery['telephone']);
        $this->assertSame('Mo-Fr 08:00-17:00', $cemetery['openingHours']);
        $this->assertSame('Barangay 4, Solano', $cemetery['address']['streetAddress']);
        $this->assertSame('Solano', $cemetery['address']['addressLocality']);
    }

    /**
     * The `Cemetery` node must never publish a blank telephone or opening
     * hours: an empty string is a stated fact, and it is worse than none.
     */
    public function test_unconfigured_office_facts_are_omitted_rather_than_blank(): void
    {
        $cemetery = collect($this->jsonLd('/')['@graph'])
            ->firstWhere('@type', ['Cemetery', 'CivicStructure']);

        $this->assertArrayNotHasKey('telephone', $cemetery);
        $this->assertArrayNotHasKey('openingHours', $cemetery);
        $this->assertArrayNotHasKey('streetAddress', $cemetery['address']);
    }

    public function test_the_configured_cemetery_name_reaches_the_metadata(): void
    {
        Setting::set('cemetery_name', 'Solano Public Cemetery');

        $html = $this->get('/')->assertOk()->getContent();
        $graph = $this->jsonLd('/');

        $this->assertStringContainsString(
            '<title>Cemetery in Solano, Nueva Vizcaya | Solano Public Cemetery</title>',
            $html,
        );

        $cemetery = collect($graph['@graph'])->firstWhere('@type', ['Cemetery', 'CivicStructure']);
        $this->assertSame('Solano Public Cemetery', $cemetery['name']);
    }

    /**
     * The FAQ is rendered by React from `resources/content/landing-faq.json`
     * and marked up here from the same file. A second hand-written copy would
     * let the two drift, and Google's policy requires the marked-up Q&A to be
     * visible on the page.
     */
    public function test_the_faq_markup_is_built_from_the_file_the_page_renders(): void
    {
        $source = json_decode(
            (string) file_get_contents(resource_path('content/landing-faq.json')),
            true,
            512,
            JSON_THROW_ON_ERROR,
        );

        $faq = collect($this->jsonLd('/')['@graph'])->firstWhere('@type', 'FAQPage');

        $this->assertCount(count($source), $faq['mainEntity']);

        foreach ($source as $index => $row) {
            $this->assertSame($row['question'], $faq['mainEntity'][$index]['name']);
            $this->assertSame($row['answer'], $faq['mainEntity'][$index]['acceptedAnswer']['text']);
        }
    }

    /**
     * `cemetery_name` is free text an admin types. A `</script>` in it must not
     * be able to close the JSON-LD tag and inject markup.
     */
    public function test_the_json_ld_block_cannot_be_broken_out_of(): void
    {
        Setting::set('cemetery_name', 'Cemetery </script><script>alert(1)</script>');

        $html = $this->get('/')->assertOk()->getContent();

        $this->assertSame(
            1,
            substr_count($html, '<script type="application/ld+json">'),
            'the injected </script> terminated the JSON-LD block',
        );

        $graph = $this->jsonLd('/');
        $cemetery = collect($graph['@graph'])->firstWhere('@type', ['Cemetery', 'CivicStructure']);

        $this->assertSame('Cemetery </script><script>alert(1)</script>', $cemetery['name']);
    }

    public function test_the_auth_screens_are_not_indexable(): void
    {
        foreach (['/login', '/forgot-password'] as $uri) {
            $html = $this->get($uri)->assertOk()->getContent();

            $this->assertStringContainsString('name="robots" content="noindex, nofollow"', $html, $uri);
            $this->assertStringNotContainsString('application/ld+json', $html, $uri);
            $this->assertStringNotContainsString('name="description"', $html, $uri);
        }
    }

    /**
     * A 404 throws during route resolution, so the `web` middleware group —
     * where the Inertia middleware lives — never runs. The root view's metadata
     * therefore has to arrive by a route-independent route (a view composer),
     * or the error page itself 500s.
     */
    public function test_a_missing_page_still_renders_a_noindex_head(): void
    {
        $response = $this->get('/no-such-page-here');

        $response->assertNotFound();

        $html = $response->getContent();

        $this->assertSame(1, substr_count($html, '<title'));
        $this->assertStringContainsString('name="robots" content="noindex, nofollow"', $html);
        $this->assertStringNotContainsString('application/ld+json', $html);
    }

    public function test_the_client_receives_the_document_title_for_client_side_navigation(): void
    {
        // An Inertia visit swaps only #app, so the tab title would otherwise
        // keep describing the page we arrived on. `app.tsx` applies this prop
        // with `document.title =`; it must be the full title, brand included.
        $props = $this->get('/map')->assertOk()->viewData('page')['props'];

        $this->assertSame('Interactive Memorial Map | Himlayan Memorial Park', $props['pageTitle']);
    }

    public function test_robots_txt_disallows_the_private_areas_and_advertises_the_sitemap(): void
    {
        $response = $this->get('/robots.txt');

        $response->assertOk();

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
        // current when it was written.
        $this->assertFileDoesNotExist(public_path('robots.txt'));
    }

    public function test_sitemap_lists_the_public_pages(): void
    {
        $response = $this->get('/sitemap.xml');

        $response->assertOk();

        $body = $response->getContent();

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
}
