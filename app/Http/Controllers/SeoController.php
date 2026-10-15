<?php

namespace App\Http\Controllers;

use App\Services\FeatureService;
use Illuminate\Http\Response;

/**
 * `robots.txt` and `sitemap.xml`.
 *
 * Both are generated rather than served from `public/` so the absolute URLs they
 * contain come from `APP_URL` instead of being hard-coded to one host — the
 * sitemap protocol requires absolute URLs, and this app is deployed to more
 * than one host (Render, a dev tunnel, a shared-hosting subdomain).
 *
 * Consequence: there must be NO `public/robots.txt`. Nginx and PHP-FPM serve a
 * real file at the docroot before the front controller ever runs, so a static
 * file would silently shadow the route below and the `Sitemap:` line would keep
 * pointing at whatever host was current when it was written.
 */
class SeoController extends Controller
{
    /**
     * Paths a crawler has no business walking into.
     *
     * `/api/` and the auth/dashboard areas are `Disallow`ed rather than merely
     * being absent from the sitemap: a `Disallow` still lets a crawler read the
     * `robots.txt` line cheaply instead of fetching, following the redirect and
     * spending crawl budget on a login page.
     */
    private const DISALLOWED_PREFIXES = [
        '/api/',
        '/admin',
        '/rcc',
        '/engineer',
        '/dashboard',
        '/profile',
        '/records',
        '/contracts',
        '/documents',
        '/reports',
        '/ordinance',
        '/audit',
        '/users',
        '/settings',
        '/control-panel',
        '/login',
        '/logout',
        '/register',
        '/forgot-password',
        '/reset-password',
        '/verify-email',
        '/confirm-password',
        '/invite',
        '/secure-account',
        '/auth',
        '/storage',
        '/build',
        '/hot',
    ];

    public function robots(): Response
    {
        $lines = [
            '# ' . config('app.name', 'Himlayan') . ' — ' . url('/'),
            'User-agent: *',
        ];

        foreach (self::DISALLOWED_PREFIXES as $prefix) {
            $lines[] = 'Disallow: ' . $prefix;
        }

        $lines[] = '';
        $lines[] = 'Sitemap: ' . url('/sitemap.xml');

        return response(implode(PHP_EOL, $lines).PHP_EOL, 200)
            ->header('Content-Type', 'text/plain; charset=utf-8');
    }

    /**
     * The public pages only, and only the ones whose feature flag is on.
     *
     * A URL in a sitemap that 404s is a soft 404 for a crawler, so the flag
     * check is not optional: turning the map tool off must drop `/map` from the
     * sitemap in the same deploy that starts 404ing it.
     *
     * `lastmod` is omitted rather than faked with `now()` — a `lastmod` that
     * changes on every request tells a crawler the page changed when it did not,
     * and crawlers that believe you stop trusting the field.
     */
    public function sitemap(): Response
    {
        $entries = [
            ['loc' => url('/'), 'priority' => '1.0', 'changefreq' => 'weekly'],
            ['loc' => url('/map'), 'priority' => '0.9', 'changefreq' => 'weekly', 'feature' => 'map'],
            ['loc' => url('/inquirer-form'), 'priority' => '0.8', 'changefreq' => 'monthly', 'feature' => 'inquirer_form'],
            ['loc' => url('/inquiry'), 'priority' => '0.6', 'changefreq' => 'monthly', 'feature' => 'inquiry'],
        ];

        $urls = [];

        foreach ($entries as $entry) {
            if (isset($entry['feature']) && ! FeatureService::isEnabled('feature.'.$entry['feature'])) {
                continue;
            }

            $urls[] = sprintf(
                "  <url>\n    <loc>%s</loc>\n    <changefreq>%s</changefreq>\n    <priority>%s</priority>\n  </url>",
                htmlspecialchars($entry['loc'], ENT_XML1),
                $entry['changefreq'],
                $entry['priority'],
            );
        }

        $xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
            ."<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n"
            .implode("\n", $urls)."\n"
            ."</urlset>\n";

        return response($xml, 200)->header('Content-Type', 'application/xml; charset=utf-8');
    }
}
