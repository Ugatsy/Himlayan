<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
    <head>
        <meta charset="utf-8">
        {{-- viewport-fit=cover lets the fixed bottom nav reach the iPhone home
             bar; the bar itself pads by env(safe-area-inset-bottom). --}}
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">

        {{-- Favicon: the main Himlayan logo. public/favicon.ico is generated from
             resources/js/assets/images/himlayan.png as a 6-size ICO (16/32/48/64/
             128/256) with TRANSPARENT padding — the source is 805x310 (2.6:1), so a
             naive square conversion pads it with an opaque white box. Both files are
             served from the docroot at stable, unhashed paths so the favicon URL does
             not churn when Vite rebuilds. --}}
        <link rel="icon" href="/favicon.ico?v=2" sizes="any">
        <link rel="icon" type="image/png" sizes="180x180" href="/favicon.png?v=2">
        <link rel="apple-touch-icon" sizes="180x180" href="/favicon.png?v=2">
        <meta name="theme-color" content="#16233d">

        {{-- Deliberately NO <meta name="description">, og:* or robots tag here.
             Every one of those is emitted per page by Components/Public/Seo.tsx
             (indexable pages) or Components/Public/NoIndex.tsx (auth screens),
             through Inertia's Head. Inertia only de-duplicates the tags it
             manages itself, so a static twin authored in blade would survive
             alongside the per-page value as a second, conflicting description.
             Only tags no page overrides — icons, theme colour — belong here. --}}
        <title inertia>{{ config('app.name', 'Laravel') }}</title>

        <!-- Google Fonts
             Inter + Playfair Display: public pages and non-dashboard screens (unchanged).
             Manrope + Sora: authenticated dashboards, sidebars and headers only. -->
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,400;1,600&family=Manrope:wght@400;500;600;700;800&family=Sora:wght@500;600;700&display=swap" rel="stylesheet">

        <!-- Scripts -->
        @routes
        @viteReactRefresh
        @vite(['resources/js/app.tsx', "resources/js/Pages/{$page['component']}.tsx"])
        @inertiaHead
    </head>
    <body class="font-sans antialiased">
        @inertia
    </body>
</html>
