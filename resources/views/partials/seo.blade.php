{{--
    The <head> for every server-rendered page response.

    Rendered on the server, so the tags are in the first byte of HTML that a
    crawler, a link unfurler or a social scraper receives. This is the whole
    point: the public pages are an Inertia SPA, and anything a React `<Head>`
    component renders only exists after hydration — invisible to every consumer
    that does not run JavaScript.

    Because of that, no React component may also render these tags. Inertia's
    `Renderer.update()` only removes head elements carrying its own `inertia`
    attribute, so a Blade `<title>` and an Inertia `<title>` would both survive
    and the document would carry two of them. See App\Support\Seo\PageMeta.

    @var array<string, mixed> $seoMeta
--}}
<title>{{ $seoMeta['title'] }}</title>

@if ($seoMeta['description'] !== '')
    <meta name="description" content="{{ $seoMeta['description'] }}">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="{{ config('app.name') }}">
    <meta property="og:title" content="{{ $seoMeta['title'] }}">
    <meta property="og:description" content="{{ $seoMeta['description'] }}">
    <meta property="og:url" content="{{ $seoMeta['canonical'] }}">
    <meta property="og:locale" content="en_PH">
    <meta property="og:image" content="{{ $seoMeta['ogImage'] }}">
    <meta property="og:image:alt" content="{{ $seoMeta['title'] }}">
    <meta property="og:image:width" content="{{ \App\Support\Seo\PageMeta::OG_IMAGE_WIDTH }}">
    <meta property="og:image:height" content="{{ \App\Support\Seo\PageMeta::OG_IMAGE_HEIGHT }}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="{{ $seoMeta['title'] }}">
    <meta name="twitter:description" content="{{ $seoMeta['description'] }}">
    <meta name="twitter:image" content="{{ $seoMeta['ogImage'] }}">
    <meta name="geo.placename" content="{{ \App\Support\Seo\PageMeta::SITE_LGU }}">
@endif

{{-- Stated on every page, not left to the default: a noindex route must say so
     explicitly, and an indexable one should not have its indexability implied by
     the absence of a directive. --}}
<meta name="robots" content="{{ $seoMeta['robots'] }}">
<link rel="canonical" href="{{ $seoMeta['canonical'] }}">

@if ($seoMeta['jsonLd'] !== null)
    {{--
        JSON is emitted raw rather than through `Js::from()`/`@json`: that wraps
        the value in quotes, which is correct inside a JS string but not inside
        a <script> body. `<` is escaped to < so a stray "</script>" in an
        admin-edited setting (the cemetery name is free text) cannot break out of
        the tag.
    --}}
    <script type="application/ld+json">{!! str_replace('<', '\u003c', json_encode($seoMeta['jsonLd'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) !!}</script>
@endif
