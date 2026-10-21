<?php

namespace App\Support\Seo;

use App\Http\Controllers\Api\SettingsController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/**
 * Builds the `<head>` for every server-rendered page response.
 *
 * WHY THIS IS PHP AND NOT A REACT COMPONENT
 *
 * The public pages are an Inertia SPA with no server-side rendering, so the
 * response body is `<div id="app" data-page="{...}"></div>` and nothing else.
 * Anything a `<Head>` component renders is injected by React *after*
 * hydration — which means the crawlers and scrapers that decide how a page
 * looks in a search result or a WhatsApp preview never see it. A `<Head>`
 * component is the right tool for a *hydrated* app and the wrong one for SEO.
 *
 * So the tags are rendered here, into the Blade layout, and are present in the
 * first byte of HTML. Inertia's `<Head>` must therefore NOT also be used for
 * these tags: `Renderer.update()` only ever removes elements carrying the
 * `inertia` attribute, so a Blade-authored `<title>` would survive alongside an
 * Inertia-appended one and the document would end up with two `<title>`
 * elements. One owner, one set of tags.
 *
 * The consequence is that an Inertia *client-side* navigation (which swaps only
 * `#app`, never the layout) leaves a stale head until the next full load. That
 * is acceptable and correct for SEO — a crawler fetches each URL directly and
 * gets that URL's tags — and the browser tab title is kept honest by
 * `document.title` in `resources/js/app.tsx`, which mutates the existing
 * element instead of adding a second one.
 *
 * Indexability defaults to `noindex`. Only the four public pages opt in, so a
 * route added later cannot accidentally become indexable.
 */
final class PageMeta
{
    public const SITE_NAME = 'Himlayan Memorial Park';

    public const SITE_LGU = 'Municipality of Solano';

    public const SITE_REGION = 'Solano, Nueva Vizcaya, Philippines';

    public const OG_IMAGE = '/images/og-cover.jpg';

    public const OG_IMAGE_WIDTH = 1376;

    public const OG_IMAGE_HEIGHT = 768;

    /**
     * The four indexable routes, keyed by route name.
     *
     * `home` is the `/` route. Everything else in the application — the auth
     * screens, the dashboard, `admin`, `rcc`, `engineer` — falls through to the
     * noindex default below.
     *
     * `title` is the page's own name; the site name is appended. `home` is the
     * exception: its title is the query the page should answer, and
     * "Cemetery in Solano, Nueva Vizcaya | Himlayan Memorial Park" is the whole
     * string Google gets to truncate.
     *
     * The descriptions interpolate the configured cemetery name, so an admin
     * renaming the cemetery in System Configuration does not leave the metadata
     * advertising the old one.
     *
     * @var array<string, array{title: string, description: string, path: string, breadcrumb?: array<int, array{name: string, path: string}>}>
     */
    private const INDEXABLE = [
        'home' => [
            'title' => 'Cemetery in Solano, Nueva Vizcaya',
            'path' => '/',
            'description' => '{name} is the public cemetery of {lgu}, {region}. Check memorial lot availability on the interactive map, find an interred loved one and get walking directions to their grave, and submit a burial request to the RCC Memorial Clerks.',
            'breadcrumb' => [],
            'faq' => true,
        ],
        'map' => [
            'title' => 'Interactive Memorial Map',
            'path' => '/map',
            'description' => 'Search every memorial lot in {name} on the interactive map — live availability, section and lot number, and walking directions from the nearest pathway node to a loved one’s grave.',
            'breadcrumb' => [
                ['name' => 'Home', 'path' => '/'],
                ['name' => 'Interactive Memorial Map', 'path' => '/map'],
            ],
        ],
        'inquirer-form' => [
            'title' => 'Inquirer Form',
            'path' => '/inquirer-form',
            'description' => 'Submit a memorial lot burial request to {name}, Solano. State how many lots you need, see the ordinance fee computed live, and bring the certificate of death to the office — the RCC Memorial Clerk assigns your lot.',
            'breadcrumb' => [
                ['name' => 'Home', 'path' => '/'],
                ['name' => 'Inquirer Form', 'path' => '/inquirer-form'],
            ],
        ],
        'inquiry' => [
            'title' => 'Memorial Lot Inquiry',
            'path' => '/inquiry',
            'description' => 'Ask the RCC Memorial Clerks a question about a burial lot, an interred relative, or a contract at {name}, Solano, Nueva Vizcaya.',
            'breadcrumb' => [
                ['name' => 'Home', 'path' => '/'],
                ['name' => 'Inquiry', 'path' => '/inquiry'],
            ],
        ],
    ];

    /** Human-facing page names for the routes that are not indexable. */
    private const NON_INDEXABLE_TITLES = [
        'login' => 'Staff Login',
        'logout' => 'Sign Out',
        'register' => 'Register',
        'forgot-password' => 'Forgot Password',
        'reset-password' => 'Reset Password',
        'confirm-password' => 'Confirm Password',
        'verify-email' => 'Email Verification',
        'dashboard' => 'Dashboard',
        'guide' => 'User Guide',
        'profile.edit' => 'Profile',
        'invite.show' => 'Set Your Password',
    ];

    private const FAQ_CACHE_KEY = 'seo.faq.entries';

    /**
     * The full `<head>` payload for a request.
     *
     * @return array<string, mixed>
     */
    public static function forRequest(Request $request): array
    {
        $routeName = $request->route()?->getName();
        $settings = SettingsController::publicSettings();

        $siteName = self::siteName($settings);
        $definition = is_string($routeName) ? (self::INDEXABLE[$routeName] ?? null) : null;

        if ($definition === null) {
            return self::nonIndexable($request, $routeName, $siteName);
        }

        $path = $definition['path'];
        $title = $definition['title'];
        $description = self::interpolate($definition['description'], $siteName);

        // Every indexable title gets the brand suffix; `home`'s constant is
        // chosen so the concatenation lands inside Google's ~60-character
        // truncation ("Cemetery in Solano, Nueva Vizcaya | Himlayan Memorial
        // Park" is the string Google actually renders).
        $documentTitle = $title.' | '.$siteName;

        $url = url($path);

        return [
            'title' => $documentTitle,
            'description' => $description,
            'canonical' => $url,
            'robots' => 'index, follow, max-image-preview:large',
            'ogImage' => url(self::OG_IMAGE),
            'jsonLd' => self::jsonLd($definition, $siteName, $settings, $documentTitle, $description, $url),
        ];
    }

    /**
     * @param  array<string, string>  $settings
     * @param  array<string, mixed>  $definition
     * @return array<string, mixed>
     */
    private static function nonIndexable(Request $request, ?string $routeName, string $siteName): array
    {
        $segment = trim($request->path(), '/');

        // The 404 page and anything unrouted must never be indexable, and
        // neither should a page that happens to sit under /admin or /rcc.
        $label = is_string($routeName) && isset(self::NON_INDEXABLE_TITLES[$routeName])
            ? self::NON_INDEXABLE_TITLES[$routeName]
            : self::humanize($segment !== '' ? $segment : 'Home');

        return [
            'title' => $label.' | '.$siteName,
            'description' => '',
            'canonical' => url('/'.$segment),
            'robots' => 'noindex, nofollow',
            'ogImage' => url(self::OG_IMAGE),
            'jsonLd' => null,
        ];
    }

    /**
     * The `@graph` published on an indexable page.
     *
     * `Cemetery` and `WebSite` ride on every public page rather than just the
     * landing page: the office details they describe are printed in the footer,
     * which every public page renders, and the `@id` anchors they declare give
     * the per-page nodes something to reference.
     *
     * @param  array<string, mixed>  $definition
     * @param  array<string, string>  $settings
     * @return array<string, mixed>
     */
    private static function jsonLd(
        array $definition,
        string $siteName,
        array $settings,
        string $documentTitle,
        string $description,
        string $url,
    ): array {
        $home = url('/');

        $address = array_filter([
            '@type' => 'PostalAddress',
            'streetAddress' => trim((string) ($settings['address'] ?? '')),
            'addressLocality' => 'Solano',
            'addressRegion' => 'Nueva Vizcaya',
            'addressCountry' => 'PH',
        ], static fn ($value) => $value !== '');

        $cemetery = [
            '@type' => ['Cemetery', 'CivicStructure'],
            '@id' => $home.'#cemetery',
            'name' => $siteName,
            'description' => $siteName.' is the public cemetery of '.self::SITE_LGU.', '.self::SITE_REGION.'.',
            'url' => $home,
            'image' => url(self::OG_IMAGE),
            'publicAccess' => true,
            'isAccessibleForFree' => true,
            'address' => $address,
            'containedInPlace' => [
                '@type' => 'GovernmentOrganization',
                'name' => self::SITE_LGU,
                'url' => $home,
            ],
        ];

        // An empty `telephone` or `openingHours` is worse than an absent one —
        // it publishes a blank fact about the office.
        if (($telephone = trim((string) ($settings['office_contact'] ?? ''))) !== '') {
            $cemetery['telephone'] = $telephone;
        }
        if (($hours = trim((string) ($settings['visiting_hours'] ?? ''))) !== '') {
            $cemetery['openingHours'] = $hours;
        }

        $graph = [
            $cemetery,
            [
                '@type' => 'WebSite',
                '@id' => $home.'#website',
                'name' => $siteName,
                'url' => $home,
                'inLanguage' => 'en-PH',
                'publisher' => ['@id' => $home.'#cemetery'],
                'potentialAction' => [
                    '@type' => 'SearchAction',
                    'target' => [
                        '@type' => 'EntryPoint',
                        'urlTemplate' => url('/map').'?search={search_term_string}',
                    ],
                    'query-input' => 'required name=search_term_string',
                ],
            ],
            [
                '@type' => 'WebPage',
                '@id' => $url.'#webpage',
                'url' => $url,
                'name' => $documentTitle,
                'description' => $description,
                'inLanguage' => 'en-PH',
                'isPartOf' => ['@id' => $home.'#website'],
                'about' => ['@id' => $home.'#cemetery'],
            ],
        ];

        if (! empty($definition['breadcrumb'])) {
            $graph[] = [
                '@type' => 'BreadcrumbList',
                'itemListElement' => array_map(
                    static fn (array $item, int $index): array => [
                        '@type' => 'ListItem',
                        'position' => $index + 1,
                        'name' => $item['name'],
                        'item' => url($item['path']),
                    ],
                    $definition['breadcrumb'],
                    array_keys($definition['breadcrumb']),
                ),
            ];
        }

        // Google's structured-data policy requires FAQPage Q&A to be visible on
        // the page. It is built from the same JSON the accordion renders, so the
        // two cannot drift.
        if (! empty($definition['faq'])) {
            $entries = self::faq();
            if ($entries !== []) {
                $graph[] = [
                    '@type' => 'FAQPage',
                    'mainEntity' => array_map(static fn (array $row): array => [
                        '@type' => 'Question',
                        'name' => $row['question'],
                        'acceptedAnswer' => ['@type' => 'Answer', 'text' => $row['answer']],
                    ], $entries),
                ];
            }
        }

        return [
            '@context' => 'https://schema.org',
            '@graph' => $graph,
        ];
    }

    /**
     * The landing FAQ, read from the JSON the React accordion also imports.
     *
     * Cached forever: it is a build-time asset, not user data. `composer
     * dump-autoload -o` does not invalidate it, so `php artisan cache:clear`
     * is the reset after editing the file.
     *
     * @return array<int, array{question: string, answer: string}>
     */
    private static function faq(): array
    {
        $rows = Cache::rememberForever(self::FAQ_CACHE_KEY, function (): array {
            $path = resource_path('content/landing-faq.json');

            if (! is_file($path)) {
                return [];
            }

            $decoded = json_decode((string) file_get_contents($path), true);

            return is_array($decoded) ? $decoded : [];
        });

        return array_values(array_filter(
            $rows,
            static fn ($row): bool => is_array($row)
                && isset($row['question'], $row['answer'])
                && is_string($row['question'])
                && is_string($row['answer']),
        ));
    }

    /** @param array<string, string> $settings */
    private static function siteName(array $settings): string
    {
        $configured = trim((string) ($settings['cemetery_name'] ?? ''));

        return $configured !== '' ? $configured : self::SITE_NAME;
    }

    private static function interpolate(string $template, string $siteName): string
    {
        return strtr($template, [
            '{name}' => $siteName,
            '{lgu}' => self::SITE_LGU,
            '{region}' => self::SITE_REGION,
        ]);
    }

    /** `/rcc/contracts` -> `Rcc Contracts`, for a non-indexable page's title. */
    private static function humanize(string $slug): string
    {
        return ucwords(trim(str_replace(['-', '/', '_'], ' ', $slug)));
    }
}
