# Himlayan Cemetery Management System — opencode Agent Guide

> **Live repo:** `https://github.com/Aeshi-Nero/himlayan-cemetery-management`
> This is a **Laravel + Inertia + React** rewrite of the system. The old Express/TypeScript version is preserved on the `express-legacy` git tag.

## Project Overview

Cemetery management platform for Himlayan Memorial Park, Solano, Nueva Vizcaya. Laravel 13 backend (Elastic ORM, Inertia) with a React 19 + TypeScript + Tailwind frontend. Includes GIS memorial map, A* pathfinding, burial permits and role-based admin.

## Local Dev Loop (Docker) — the real workflow

The app runs in Docker Compose (`docker-compose.yml`): Postgres 15, Redis, Mailpit, and a multi-stage `web` image (Node 22 builds `public/build`, PHP 8.4-FPM + Nginx on port 8080, exposed on **`http://localhost:8090`**).

```bash
# after ANY change (PHP, TSX, TS, Tailwind) rebuild the web image:
docker compose build web && docker compose up -d web
sleep 8 && curl -s -o /dev/null -w "%{http_code}" http://localhost:8090/up   # expect 200
```

- Verify endpoints with `curl http://localhost:8090/api/...`.
- Inspect Postgres directly: `docker compose exec -T database psql -U himlayan -d himlayan -c "..."`.
- Use the `database`/`redis` hostnames *inside* the web container; `127.0.0.1:5432` from the host (ports are published).
- The `feature:`/`feature_for_role:`/`role:` middleware on a route returning **404 (not 403)** means the feature flag is disabled in the `settings` table or the role lacks access.

## PHP binary & tests

- **`php` on PATH is broken** (`/opt/lampp/bin/php` → GLIBC error). Always use **`/usr/bin/php`**.
- Run the PHP suite on the **host** (tests use SQLite `:memory:` via `phpunit.xml`, so no DB needed): `/usr/bin/php artisan test` — currently 536 tests pass.
- Do NOT try `artisan test` inside the container (PHPUnit isn't installed there).

## Quick Start (bare-metal, reference only)

```bash
composer install
cp .env.example .env
php artisan key:generate
php artisan migrate --seed   # seeds feature flags (SettingSeeder) only
npm install
npm run dev        # build-only
php artisan serve  # backend + Vite

# one-shot full setup
composer run setup
```

## Architecture

```
app/
  Console/Commands/            # SendInstallmentReminders, SendLeaseRenewalReminders
  Http/Controllers/Api/        # REST controllers (Plot, Contract, Burial, etc.)
  Http/Middleware/EnsureUserRole.php  # RBAC (role:super_admin|cemetery_admin|engineer)
  Models/                      # Eloquent models (Plot, Contract, Payment, ...)
database/
  migrations/                  # schema (chronologically ordered)
  seeders/DatabaseSeeder.php   # feature flags (SettingSeeder) only
resources/js/
  Pages/                       # Inertia React pages (Public/Admin/Engineer/Auth)
  Components/                  # Shared + role-scoped UI
  constants/geo.ts             # map geometry constants
  types/index.ts               # shared TS types
routes/
  web.php                      # web + Inertia + Api routes
  auth.php                     # auth routes
```

## Coding Standards ("NASA-grade")

- **TypeScript strict**: `npm run typecheck` (`tsc --noEmit`) must pass clean. No `any`, no `!` assertions.
- **`npm run lint` runs ESLint with `--max-warnings 0`** over two pages (`Engineer/EngineerWorkspacePage.tsx`, `Public/MemorialMapPage.tsx`), the app entrypoint and its HTTP wrapper (`bootstrap.ts`, `lib/jsonRequest.ts`), the shared libs (`constants/geo.ts`, `lib/pathNetwork.ts`, `lib/gisApi.ts`, `lib/directionsCopy.ts`, `lib/offlineMapHtml.ts`, `lib/workspaceMerge.ts`), the three hooks (`hooks/useMediaQuery.ts`, `hooks/useIsDesktop.ts`, `hooks/useWorkspaceState.ts`) and every file in `Components/Map/` (`MapResizer`, `RouteFitController`, `FocusPointController`, `MapRouteOverlay`, `PathfindingNavigator`, `NavigatorDetailsTab`, `NavigatorDirectionsTab`, `NavigatorOfflineTab`, `LegendChip`, `LovedOneSearch`). The retired `Public/LotDetailPage.tsx` was dropped from that list, and its stale entry was removed from the `files` array in `eslint.config.js` as well: keep both the lint script and that config array in sync with files that actually exist.
- **PHP**: follow Laravel conventions; return types on all methods; type hints on params.
- **RBAC is enforced server-side** via `EnsureUserRole` middleware (`role:`), not just in the UI.
- **Naming**: `handle{Action}` for event handlers; snake_case DB columns; camelCase JS.
- **Keep components < 400 lines**; split early; extract constants (see `resources/js/constants/geo.ts`).

### Before every commit/push
```bash
npm run typecheck
npm run lint
```
The `Engineer/EngineerWorkspacePage.tsx`, `Public/MemorialMapPage.tsx`, and `constants/geo.ts` are runs against `--max-warnings 0` in the lint script. Every file under `resources/js/Components/Map/` and `resources/js/hooks/` is linted there too, so a new map component is not covered until it is added to both the `lint` script and the matching `files` array in `eslint.config.js`.

## Postgres gotchas (the DB is Postgres, not MySQL)

- **No `CAST(x AS unsigned)`** — MySQL-only, hard-500s on Postgres. Use `nullif(col, '')::integer` for numeric-ish text ordering (see `BurialController::index`).
- Enum column changes must go through `app/Support/Migrations/RebuildsEnumCheck` — never use raw `->enum()->change()`, which fails on Postgres.
- Feature flags live in the `settings` table under `feature.*` / `tool.*` / `role.*` keys; `FeatureService` caches them for 1h, cleared by `FeatureService::forget()` / `Setting::set()`. A **missing row defaults to enabled** (`FeatureService::isEnabled` → `Setting::get($key, '1')`), so 404s only come from an explicitly disabled row.

## Feature-flag gotchas (API 404s)

- `feature:*` middleware `abort(404)` when the flag is **disabled** (explicit `'0'` row) in Settings. Missing rows are treated as enabled — see above. A page loading several `/api/*` calls in one `Promise.all` breaks entirely if any one 404s.
- There is no longer a `feature:lots` flag: the public `/lots` catalog is retired and `GET /api/plots*` / `/api/burials` are ungated. Plot data is reachable through the public Memorial Map, Contracts, Admin and the Engineer workspace. Do not reintroduce a flag on those API routes.

## Retired features (do not reintroduce)

These were deliberately removed. Their tables, routes, pages, components and feature flags are gone — `database/migrations/2026_10_01_000038_drop_retired_feature_tables.php` drops the tables and deletes the orphaned settings rows.

| Retired | What went | What survives |
| --- | --- | --- |
| Cemetery Admin Payments page | `Admin/PaymentsPage`, `Components/Ledger/*`, `LotLedgerController`, `/api/lot-ledger`, `role.cemetery_admin.payments` | The **`payments` table** and `/api/payments`, re-gated to `feature_for_role:contracts` — contract renewal, additional fees, instalment schedules and the Admin revenue chart. |
| Cemetery Admin Burial scheduling | `Admin/BurialSchedulingPage`, `Components/Burials/*`, the `POST/PUT/DELETE /api/burials*` + `approve` endpoints, `SendBurialReminders`, the `BurialScheduled` notification, `role.cemetery_admin.burials` | `GET /api/burials` (public map markers + Reports) and the **`burials` table**, written by `ContractController::finalize()`. |
| Cemetery Admin Inquiries page | `Admin/InquiriesPage`, `Components/Inquiries/*`, `InquiryController::update`/`createContract`, `feature_for_role:inquiries` | The **`inquiries` table**, the public `/inquirer-form` page, and the Contracts inquiry picker. `GET`/`DELETE /api/inquiries` + `/by-plot/{plot}` are now `feature_for_role:contracts`. |
| Plot Assignment page | `Admin/PlotAssignmentPage`, `Components/PlotAssignment/*`, the `PlotAssignment` model, the **`plot_assignments` table**, and the `assign-plot` list/stats/verify/history endpoints | `POST /api/assign-plot/{contract}/assign|unassign`, still called by the Contract workspace, writing `contracts.assignment_status` (constants now `Contract::ASSIGNMENT_*`). |
| Public Memorial Lots | `/lots`, `/lots/{plot}`, `MemorialLotsPage`, `LotDetailPage`, and every link into them | The **`plots` table** — the Memorial Map, Contracts, Admin and Engineer all depend on it. |
| Pre-Need Plans / Columbarium / Reservation | `/plans`, `/plans/{slug}`, `/columbarium`, `/reserve`, `/reserve/confirmation`, their pages, `ReserveController`, the `PreNeedPlan` + `ColumbaryNiche` models and factory, and the **`pre_need_plans` / `columbary_niches`** tables | Nothing — `ReserveController` was the only reader of both tables, so `/reserve` went with them. |
| Funeral Service | The "Coming Soon" tab on the old Memorial Lots page, and the LandingPage "Our Services" footer column | Nothing — it was never a real feature (no route, controller, model or table). |
| Lot-type gallery | `Components/Public/landing/Gallery.tsx`, the `GALLERY_ITEMS` / `GALLERY_CATEGORIES` arrays in `Components/Public/landing/content.ts`, and the `feature.gallery` flag (deleted by `database/migrations/2026_10_01_000039_retire_gallery_feature_flag.php`) | Nothing. It was a static photo grid and it framed the three lot types as a visitor choice, which is not how the process works — see "Lots are assigned, not chosen" below. |
| Public Inquiry contact form | `/inquiry`, `Public/InquiryPage`, `POST /api/inquiries` (`InquiryController::store`), the `feature.inquiry` flag (deleted by `2026_11_12_000002_retire_inquiry_feature_flag`), and the landing-page **Submit an Inquiry** button + footer link | The **`inquiries` table** and the **Inquirer Form** (`/inquirer-form`, `POST /api/inquirer-inquiries`) — the one public way to raise an inquiry. |

`feature:map` and `feature:inquirer_form` are the remaining public tools; the Cemetery Admin Control Panel modules are exactly the Cemetery Admin sidebar screens: `dashboard`, `contracts`, `reports`, `map`, `ordinance`. `FeatureService::roleCan()` **denies Cemetery Admin any module not in `ADMIN_MODULES`** (so `feature_for_role:map_editor|audit|records` is engineer/super_admin-only), and engineer tools are the seven placement tools — Select/Pan are always on. `2026_11_12_000001_retire_dead_control_panel_flags` deleted the orphaned `feature.stay_updated`, `role.cemetery_admin.{records,map_editor,plots,pathways,audit}` and `tool.engineer.{select,pan}` rows.

## Lots are assigned, not chosen

The visitor **never** selects or reserves a specific lot. They browse live availability on the Memorial Map, then submit an Inquirer Form / Inquiry stating how many lots they need and which cemetery they prefer; the Cemetery Admin reviews it and **assigns** an available lot against the live contract records. `PlotController::nextAvailable` and the Contract workspace's `assign-plot` endpoints are where a lot actually changes hands.

Landing-page copy used to imply the opposite ("Browse & Select a Memorial Lot", "payment for your chosen lot", the gallery's "next available lot is assigned by the Cemetery Admin" next to cards that read like a menu). All of that was rewritten. If you edit `Components/Public/landing/content.ts`, keep the wording request-shaped — the client states a *need*, the office assigns the *lot*. The Inquirer Form's lot-type / lot-count inputs are a request ("how many"), not a reservation, and `api/inquirer/lot-quote` prices the request.

## Contract renewal (a renewal is a NEW linked contract)

`POST /api/contracts/{id}/renew` does **not** rewrite the contract. It creates a new contract with `renewed_from_contract_id` pointing at its predecessor; the predecessor keeps its Released status, payments, document, approvals and release. All rules and money live in `App\Services\ContractRenewalService` (integer centavos, never floats); `ContractRenewalController` only validates, audits and shapes responses. `tests/Feature/ContractRenewalChainTest.php` pins every rule below.

- **The chain is the predecessor link, never the plot.** Unrelated contracts on the same family plot are not in it. Only the latest non-cancelled cycle can be renewed (`Contract::hasActiveSuccessor()`); an older workspace gets the `open_newer_cycle` next action instead.
- **A renewal cycle is not a second occupant.** `PlotOccupancyService`, `PlotMatchingService::seedOccupyingCounts()` and `Plot::heldContracts()` all skip rows with `renewed_from_contract_id`; the chain's root carries the one allocation unit. Counting a renewal would make every renewed plot look fuller.
- **Renew Only** is allowed anytime after release, in 10-year blocks. Active coverage is extended from the verified paid-through date; lapsed coverage restarts on the effective (payment) date and **the lapsed years are not billed** (assumption — there is no LGU back-billing rule in the repo). It creates no deceased record and no burial: `finalize()` returns early for `renewal_kind = renew_only`.
- **Renew + New Deceased** needs the new interment date to be on or after the 10th anniversary of the last *verified actual* interment in the chain. The term starts on the interment date. The existing capacity rule still applies (`PLOT_FULL` when `remaining_capacity <= 0`), which means **a capacity-1 lot can never take a second deceased** until that rule changes.
- **Prepaid credit**: unused years = paid-through year − interment year (months/days ignored, floored at 0), valued at the rate actually paid for each of those years, capped at the new rental. Fees are never credited. Years prepaid beyond the new term are carried in the new cycle's `coverage_periods` with their source contract. A Renew + New Deceased cycle is the reset point: nothing older can be credited again, and a cancelled cycle drops out of every calculation, so credit is never stranded or reused.
- **Interment ≠ death, contract or payment date.** Only `deceased_records.interment_date`, a completed `burials` row of a non-imported original cycle, or a Cemetery Admin-verified fact counts.
- **Imported cycles are not trusted for money.** `ImportController` derives the term from the payment date (`commencement = date_paid`, `expiration = commencement + 10y`) and an imported OR total may include fees. So paid-through, last interment and the annual rate must be verified through `PUT /api/contracts/{id}/verified-facts` (`contract_verified_facts`: value, evidence, verifier, timestamp) before they are used. The raw import is never edited; the quote names the exact missing fact in `needs_verification`.
- **Idempotency**: the modal sends one `idempotency_key` per open (`contracts.renewal_request_key`, unique) and the `expected_total_due` it showed. A retry replays the first result; a changed total is refused with `QUOTE_CHANGED` and the fresh breakdown.
- **A fully credited renewal** records a ₱0 settlement entry (method `other`, no OR) so the cycle still carries its informants and audit trail; it is not a cash payment.
- Contracts renewed under the old in-place model (`workflow_reset_at` set, no `renewed_from_contract_id`) are left as they are and act as the root of their chain.

## SEO

**Two layers, and both must keep working.**

1. **The `<head>` is server-rendered** by `resources/views/partials/seo.blade.php`, from `App\Support\Seo\PageMeta`. Never put metadata in a React component — see the "why" below.
2. **The `<body>` is server-rendered for the landing page** through Inertia's SSR bridge, so a crawler that does not run JavaScript still gets the copy.

The public pages are an Inertia SPA, so a plain `Inertia::render()` response body is only `<div id="app" data-page="{...}"></div>`. A React `<Head>` component renders into the browser *after hydration*, and a client-side render never reaches the HTML at all — which means every crawler and link unfurler (WhatsApp/Facebook/X previews, most scrapers, many AI crawlers) saw an untitled page with no description and no body. Google renders JS, so it was the only consumer that ever saw anything.

| Concern | Owner |
| --- | --- |
| `<title>`, description, canonical, robots, OG, Twitter, JSON-LD | `resources/views/partials/seo.blade.php`, data from `App\Support\Seo\PageMeta` |
| Which routes are indexable, their titles/descriptions/breadcrumbs | `PageMeta::INDEXABLE` (route name => metadata) |
| Which routes get their body server-rendered | `SsrGateway::SSR_ROUTES` (PHP) **and** the glob in `resources/js/ssr.tsx` |
| The Node process that does the rendering | `bootstrap/ssr/ssr.js`, run by `deploy/supervisord.conf` |
| Browser tab title after a client-side navigation | `document.title =` in `resources/js/app.tsx`, fed by the `pageTitle` prop |
| `robots.txt`, `sitemap.xml` | `App\Http\Controllers\SeoController` |

- **Never reintroduce `<Head>` for metadata.** Inertia's `Renderer.update()` only removes head elements carrying its own `inertia` attribute, so an Inertia-rendered title would be *appended next to* the Blade one and the document would carry two. `SeoRoutesTest::test_the_document_has_exactly_one_title` pins this. The SSR bundle's `head` array is empty for the same reason — keep it that way.
- **Indexability defaults to `noindex`.** Only `home`, `map` and `inquirer-form` opt in, so a route added later cannot become indexable by accident. Auth screens, the dashboard and `admin`/`cemetery_admin`/`engineer` need no special handling — they are noindexed by falling out of that list.
- **The root view gets its data from a view composer** (`AppServiceProvider::sharePageMetaWithTheRootView`), *not* from a `View::share()` in `HandleInertiaRequests`. The Inertia middleware belongs to the `web` group, which only runs once a route has matched; a 404 throws during route resolution, so the middleware never executes and a shared variable would be undefined on precisely the page that still has to render. That was a 500 on every missing URL.
- **`FAQPage` is built from `resources/content/landing-faq.json`**, which `PageMeta` reads server-side and `landing/content.ts` imports client-side (`@content/*` alias, `resolveJsonModule`). Do not hand-write a second copy of the questions in either language — Google's policy requires the marked-up Q&A to be visible, and the accordion *is* the copy. `php artisan cache:clear` after editing the JSON.
- **`BlurText` puts the word gap in the text, not in CSS.** It renders one `<span>` per word, so an `inline marginRight` between them is invisible to anything reading text: the `<h1>` read as `HonoringLives,PreservingMemories` to a screen reader and to Google. That only became visible once the body was server-rendered — which is exactly why it was wrong before.
- **Titles/descriptions interpolate the configured cemetery name** from `SettingsController::publicSettings()`. A blank `telephone`/`openingHours`/`streetAddress` is *omitted* from the `Cemetery` node rather than emitted empty.
- **The SSR bundle must be self-contained (`ssr: { noExternal: true }`, top-level).** A default SSR build externalises bare imports, so `bootstrap/ssr/ssr.js` reaches for `react`, `motion` and `laravel-vite-plugin/inertia-helpers` in `node_modules` at boot — and that last one is a **devDependency**. The Docker assets stage ran `npm prune --omit=dev`, so in production the Node process died with `ERR_MODULE_NOT_FOUND` and every page fell back to the empty shell while the server-rendered `<head>` kept looking healthy. That is why the runtime image no longer copies `node_modules` at all, and why the bundle is 2.5 MB with Node built-ins as its only imports. **If you ever add a bare import to the SSR entry, it must be bundled** — re-introducing an external re-creates the outage.
- **A dead bridge must never be silent.** `SsrGateway` warns when a dispatch returns nothing or the bundle is missing, throttled to once a minute per key via `Cache::add` (atomic, non-blocking) so an outage cannot flood the log, and `entrypoint.sh` prints the bundle + node version at boot. Routes that are deliberately not dispatched log nothing.
- **The production domain is not Render.** `solano-lgu-himlayan.com` answers with `server: hcdn` (Hostinger CDN); `himlayan-cemetery-management.onrender.com` is a second, staler copy. `render.yaml` sets `APP_URL` to the onrender URL, which is misleading. Pushing `master` reaches the live domain through a *Hostinger* pipeline on its own schedule — verify on the domain, not on the Render URL.
- **`Do not create `public/robots.txt`.** Nginx and PHP-FPM serve a docroot file before the front controller, so it would silently shadow the route and pin `Sitemap:` to one host. `SeoRoutesTest` asserts the file stays absent. A stale one *is* currently live on the Hostinger deployment, which is why it has no `Sitemap:` line — remove it from that host's filesystem.
- The sitemap is gated on the same feature flags as the pages — a listed URL that 404s is a soft 404. **A new public page must be added in two places**: `SeoController::sitemap()` and `PageMeta::INDEXABLE`.
- `public/images/og-cover.jpg` is the share image. It lives in `public/` rather than `resources/js/assets` because Vite content-hashes imported assets, so the URL would change on every rebuild. `PageMeta::OG_IMAGE_WIDTH`/`OG_IMAGE_HEIGHT` describe it.

### The SSR bridge

`npm run build` produces two bundles: the hashed client assets, and `bootstrap/ssr/ssr.js` for Node. Laravel posts the page object to that process over `127.0.0.1:13714`, and the `@inertia` directive echoes the returned markup into the layout.

- **It is an optimisation, never a dependency.** `HttpGateway::dispatch()` returns `null` on any failure, so a dead Node process, a missing bundle, or a render error all fall back to the normal client-rendered shell. Every page keeps working. A crashed `inertia-ssr` process is a *SEO* outage, not a site outage.
- **The bundle is a whitelist, and `resources/js/ssr.tsx` must not glob every page.** `Public/MemorialMapPage` imports Leaflet at module scope, which needs `window` and throws in Node; the form pages read `window.location.origin` while rendering. A wildcard glob would also drag the Engineer workspace and its Leaflet/recharts tree into the Node bundle. `SsrGateway::SSR_ROUTES` mirrors the glob so PHP can skip the round trip entirely for pages that cannot render; `InertiaSsrTest` fails if the two disagree.
- **`import.meta.glob` keys keep the specifier verbatim** (`./Pages/Foo.tsx`) while `page.component` is the bare name (`Public/Foo`). `ssrComponentKey()` bridges them — `resolvePageComponent` does it internally, but a guard written by hand does not.
- **`createInertiaApp` calls `setup` on the server too**, with `el: null`, and renders whatever `setup` returns. A client-only `setup` (one that touches `document`) breaks SSR; one that creates a React root does nothing for SSR.
- `phpunit.xml` sets `INERTIA_SSR_ENABLED=false` so the suite never depends on a running Node process, and `vite.config.js` drops the Laravel plugin, Tailwind and vendor chunking for the SSR build (the bundle must stay one file the Node process can require) and sets `publicDir: false` — otherwise Vite copies the whole `public/` directory into `bootstrap/ssr/` next to `ssr.js`.
- **There is deliberately no `config/inertia.php`.** Inertia's service provider calls `mergeConfigFrom`, which is a **shallow** `array_merge`: an app config that defines `ssr`, `testing` or `history` replaces the package's array for that key *entirely*, dropping `testing.page_paths` / `page_extensions` and making every `assertInertia` test throw `TypeError: FileViewFinder::__construct(): Argument #2 ($paths) must be of type array, null given`. The shipped config already reads `INERTIA_SSR_ENABLED`, `INERTIA_SSR_URL` and `INERTIA_SSR_ENSURE_BUNDLE_EXISTS` from the environment with the right defaults, so there is nothing to add. If you ever do publish it, mirror the package's full structure.
- `bootstrap/ssr` is a build artefact — gitignored and dockerignored, copied into the image from the `assets` stage along with a pruned `node_modules` (the SSR bundle externalises its dependencies, so the runtime must resolve them itself).
- **Still not covered:** the map page and the two form pages are still client-rendered. Their metadata is server-rendered, so they rank and unfurl correctly, but their body copy is not in the HTML. Extending SSR to them means making those components browser-free first.

## Engineer Editing Workspace layout

`Pages/Engineer/EngineerWorkspacePage.tsx` fills the named slots of `Components/Engineer/WorkspaceLayout.tsx`; the **shell** owns every overlay offset so the page owns only content. Add a surface by adding a slot — do not reintroduce ad-hoc `absolute top-… left-1/2` banners in the page, that is what made six toasts fight over the same pixels.

The page root is `h-dvh w-full` (`dvh`, not `vh`, so mobile browser chrome cannot crop the map) and the Navbar is `fixed` at a pinned **`h-16` (64px, border-box, border included)**, so the shell carries the matching `mt-16` offset — nothing more, no `sm:` variant. Change one and you get a strip of page background between the header and the map (the old `py-2.5` sizing made the bar 61-65px depending on the logo breakpoint). The Navbar turns **blue** (`bg-primary/95`) whenever `location.pathname.startsWith('/engineer')`, so `/engineer` and `/engineer/workspace` share one header skin; `isWorkspace` now only gates the "Engineer Editing Workspace" wordmark.

| Slot / region | Where it lives | Notes |
| --- | --- | --- |
| Header | `Components/Engineer/Navbar.tsx` | Carries **undo / redo**, the **Download Cemetery Status** GeoJSON menu, notifications, avatar and logout, in addition to navigation. Editing tools live in the bottom toolbar. |
| `map` | inline in the page | The full-bleed `MapContainer`, `absolute inset-0 z-0`, never resized by a slot. `<ZoomControl position="bottomleft" />`; the shell lifts it clear of the palette below `md`. |
| `cemeteries` / `layers` / `images` (top left dock) | inline in the page | Navy (`bg-primary/95`) **tabbed dock** owned by the shell: `w-72` docked and open by default at `lg`+, a scrim-backed drawer opened by the **Panels** button below it. All three bodies stay mounted and are hidden with CSS, so `ReferenceImagesPanel` keeps its local state. |
| `dataMenu` (top right) | inline in the page | A **Data** disclosure holding Export/Import and the hidden import `<input>`. CSS-hidden, never unmounted — the input has to stay live for the button to click it. |
| `inspector` | inline in the page | Stacked under the Data menu in the same flex column at `md`+; a **bottom sheet** above the palette below `md`, where the map controls hide while it is open. |
| `hud` (top centre) | inline in the page | The one stack for the connecting banner, Path HUD, path status, selected-edge bar, border-node hint and CAD import error. The strip is `pointer-events-none`; each banner re-enables it on its own root. |
| `toolbar` (bottom centre) | inline in the page | The `Floating Bottom Center GIS Drawing Toolbar` buttons. **The only** Select/Pan and 1-7 placement tools; each button carries its key in its `title` (e.g. `Shortcut: Key [3]`) and a corner number badge. Standard/Apartment/Ground/Entrance/Border are `draggable`; **Path and Block are click-only** — a drop would strand a vertex with no edges or a block with no `polygon_vertices`. The palette scrolls sideways and its buttons grow via `max-md:p-2.5` on phones. |
| `mapControls` (bottom right) | `Components/Engineer/MapStatusBar.tsx` | Owns the OSM/Satellite/Topo switcher and the **legend chip → popover** (local `useState`). Also exports `TileProvider`, which `TILE_URLS` in the page consumes. Sits at `bottom-20 md:bottom-[4.75rem] right-3 sm:right-8`, clearing the palette. |
| `children` | inline in the page | The right-click plot menu (`fixed z-[9999]`, window coordinates) and every modal (`fixed inset-0`) — rendered last and untouched by the shell. |

- **One control, one place.** Undo/Redo live in the header. *Add Reference Image* is gone from the top-right stack — `ReferenceImagesPanel`'s own **+ Add** is the only reference-image upload (both used to call `handleUploadReferenceImage`); Export/Import live behind the **Data** disclosure.
- **Tool glyphs encode on-map lot semantics** (18×30 outline, 18×30 double-box "2", 18×30 diamond, 24px entrance ring, 24px path ring, 28×22 dashed `A-1`, 24px border ring) and mirror the markers the map draws. Swapping them requires swapping the legend swatches in `MapStatusBar` with them.
- Drag-and-drop placement is bound to the Leaflet container (`MapEventsCapture`'s DOM `dragover`/`drop` listeners), **not** to the palette, so the palette can move anywhere without affecting it. See the comment in `handleDomDrop` for the Block/Path exclusions. The shell spreads the page's `areaProps` (`onDragOver`/`onDrop`) on its own root, which is what makes a drop over an overlay still resolve against the map container rect.
- The map container is `h-full w-full` behind the overlays, so no panel ever resizes it.
- `WorkspaceLayout.tsx` owns the only layout state (dock open/tab, Data disclosure). Nothing layout-shaped belongs in `useWorkspaceState`.


## Rate limiting (auth logins + `/api`)

Two separate mechanisms, deliberately not merged.

- **Credential endpoints are hardcoded, not config-driven.** `login`, `google-auth`, `password-reset`, `password-change` and `password-change-confirm` are literal values in `AppServiceProvider::configureRateLimiting()` so nobody can raise them away with an env edit. On top of the route `throttle:login`, `LoginRequest::ensureIsNotRateLimited()` locks out after 5 failed attempts per `email|ip` and audits the lockout **once per window** (a per-window guard key) so a flood cannot drown `activity_logs`.
- **`/api` uses one named limiter, `throttle:api`,** applied to the whole prefix group in `routes/web.php` — public reads included. Budgets live in `config/rate-limiting.php` (`RATE_LIMIT_API_*`), so a Render deploy can loosen them without a redeploy; `0` disables an individual limit rather than blocking everything. The read/write tier is chosen by `getRealMethod()` inside the limiter, **not** by two per-route middleware strings, which drift.
- **Identity is the account, not the address** — `$request->user()?->getAuthIdentifier()`, falling back to IP only for the guest slice. Guests therefore get a *different* (tighter) pair of budgets, which is the spam guard on `POST /api/inquirer-inquiries`. Every signed-in request is additionally charged against a per-IP ceiling so one address cannot mint a fresh per-account budget per session it holds.
- **The `web` group must precede `throttle:api`** on the prefix. The limiter reads `$request->user()`, which needs `StartSession` to have run; reversing the two silently collapses every per-account budget into the guest one (it does not error, it just throttles everyone as an anonymous caller).
- **A 429 on `/api` is JSON** with `Retry-After`, because `shouldRenderJsonWhen` covers `api/*`. Both HTTP clients deliberately **do not retry it** — the axios response interceptor in `bootstrap.ts` and `jsonRequest()` in `lib/jsonRequest.ts` only retry network failures and 5xx, once, with a short backoff. Retrying a 429 re-sends against an already-exhausted budget and turns a brief overage into a self-sustaining request storm (the Engineer Workspace hit this hard). Keep those two clients in agreement. "Already retried" is held in a `WeakSet` rather than stamped on the axios config.
- **Not covered:** `/broadcasting/auth` and `POST /invite/{token}` are deliberately outside `throttle:api`. The invite route self-limits (`UserInviteController::MAX_ATTEMPTS`, which locks the invite) and a second limiter produced a confusing double lockout on the password form.
- `tests/Feature/ApiRateLimitTest.php` pins the tiering, the account-keying, the per-IP ceiling, the zero-disables semantics and the login lockout.

## AI Help Bot (`POST /api/help-bot`)

The floating chat widget (Cemetery Admin + Admin shells) and the Engineer Navbar's header chat button answer staff questions from `docs/user-guide/USER_GUIDE.md` — and, when a message names a record, from live database rows — through an OpenAI-compatible chat-completions API. Backend: `HelpBotController` + `config/helpbot.php`. Frontend: `resources/js/Components/HelpBot/` — `HelpBotPanel` is the conversation window (self-contained state), `HelpBotWidget` the floating launcher, `HelpBotHeaderButton` the engineer one.

- **No key = off, not broken.** `provider()` resolves `HELP_BOT_PROVIDER=auto` → `OPENAI_API_KEY` first, then `OPENROUTER_API_KEY`; with neither the endpoint answers 503 `not_configured` and the widget shows copy naming the fix. The key is the kill switch — deliberately no feature flag.
- **The role comes from the session, never the request body** (`$request->user()->role`; a client-sent `role` field is ignored), behind the same `role:cemetery_admin,engineer,super_admin` gate as /guide.
- **Stateless**: the client replays its own last turns and the server re-caps to `HELP_BOT_HISTORY_MESSAGES`. Nothing about a chat is stored — no table, no PII at rest.
- **`UserGuide` (`app/Support/UserGuide.php`) owns the guide path** for both /guide and the bot corpus, so they cannot drift apart. `forModel()` strips image/link targets, collapses whitespace and caps at `HELP_BOT_GUIDE_MAX_CHARS`, cached on mtime+cap.
- **Live database results live in `app/Support/HelpBotLiveData.php`.** Contract numbers (`HMC-2026-NNNN`) and lot names (`A-113`-shaped plot numbers) in the message become a `LIVE DATABASE RESULTS:` block appended to the system prompt — injected only when a lookup shape is present, so ordinary how-to questions carry no database section and the "couldn't find the record" rule cannot fire on them. The RBAC decision happens there, server-side, before the provider call: `cemetery_admin`/`super_admin` get full contract (client, status, amounts) and lot records; an `engineer` contract/financial question never touches the database (the prompt gets the pinned sentence `Access Denied. The user is an Engineer and cannot view contract/financial data.`), and an engineer lot lookup returns geometry/status with every money field and contract reference stripped. "How do I …?" phrasing is a guide question even when it mentions money (the how-to gate), and a `cemetery_admin` money question without an identifier gets a "ask for the contract number" line instead of a guess.
- **Aggregate counts ride the same block.** "How many …", "total", "count", "number of", or a status before a subject ("available plots", "pending contracts") trigger PHP-side count queries — the model never authors SQL. **Plot counts use the computed-status scopes (`Plot::wherePlotStatus(...)`), not the raw `plots.status` column** — that column is a denormalized cache and the map/occupancy reports read the computed value, so the bot must agree with those screens. Only what was asked is emitted (a named status → just that line; no status → total + available/occupied for plots, total + per-status breakdown for contracts). Contract counts are contract data: engineers hit the same denial wall, plot counts are open to every role.
- **The denial rule must be keyed to the block *beginning* with `Access Denied`, and allowed-role blocks open with a `Permission:` verdict line.** A live probe against gpt-4o-mini showed the model reciting the denial rule and refusing correct balance answers whenever the prompt merely *mentioned* 'Access Denied' somewhere — small models pattern-match the phrase instead of checking the section. With `HelpBotLiveData::PERMISSION_GRANTED` leading the block and the rule reworded to "begin with the words", the same question answers from the real data deterministically. `HelpBotTest` pins both the verdict line and the ordering (the section's first line after the heading).
- **`throttle:help-bot` is hardcoded** (60 / 5 min per account) in `AppServiceProvider::configureRateLimiting()` — every request spends provider tokens, so it is not env-tunable, like the credential budgets. It stacks on the group's `throttle:api`. Public visitors no longer have access.
- The engineer launcher is header-mounted on purpose: the workspace's bottom-right corner is the map control stack, so a floating button there would sit on live controls.
- The three new frontend files + `lib/helpBot.ts` are in the `lint` script and need no `eslint.config.js` override (they lint strict). `tests/Feature/HelpBotTest.php` pins the role-from-session rule, the history cap, the 503/502 paths, the corpus sanitization, and the live-lookup RBAC (cemetery_admin balance data in the prompt, engineer denial, stripped lot financials, the how-to gate) plus the aggregate counts (cemetery_admin plot counts, engineer contract-count denial, the status breakdown, engineer plot counts).

## Google OAuth gotchas (`redirect_uri_mismatch`)

- Google rejects the request with `Error 400: redirect_uri_mismatch` **before it ever reaches this app** when the `redirect_uri` it receives isn't registered verbatim in the Google Cloud Console OAuth client. Two separate URIs are in play:
  - sign-in → `GOOGLE_REDIRECT_URI` (`/auth/google/callback`)
  - profile "link Google account" → `GOOGLE_LINK_REDIRECT_URI` (`/auth/google/link/callback`)
  Both must be registered. `GOOGLE_LINK_REDIRECT_URI` is optional; when empty the link flow derives the URI from the current request host (`GoogleAuthController::linkRedirectUrl()`).
- Socialite sends `redirect_uri` from `$provider->redirectUrl()` (the `services.google.redirect` config), **not** from `with([...])` — `with()` only merges extra query params (`prompt=select_account`). So a second callback route needs an explicit `->redirectUrl(route(...))` override, which is why `redirectToGoogleForLink()` has one. Without it the code lands on the login `callback()` and signs the user in instead of linking.
- A dev tunnel hands out a **new hostname on every restart** (`*.devtunnels.ms`), which invalidates whatever you registered. Prefer a stable host, or re-register both URIs after each restart. To see the URI the app will actually send, read the `redirect_uri` query param on the `accounts.google.com` Location header in DevTools → Network.
- Google matches `redirect_uri` **character-for-character**. A trailing slash on `APP_URL` is the classic trap: `APP_URL=http://127.0.0.1:8000/` + `/auth/google/callback` yields `http://127.0.0.1:8000//auth/google/callback`. `GoogleRedirectUri::normalize()` collapses repeated slashes (preserving a meaningful trailing slash) — never interpolate the callback path onto `APP_URL` by hand.
- `redirect_uri` must be identical on **both** legs of the flow, and Socialite sends it in two places: the authorization request **and** the token exchange on the callback (`AbstractProvider::getTokenFields()` reads `$this->redirectUrl`, seeded from `services.google.redirect` in the provider constructor — a *different PHP process* from the redirect request, so a `->redirectUrl()` override on `redirect()` does **not** carry over). Normalising only the outbound redirect makes Google reject the exchange with `redirect_uri_mismatch`, which surfaces on the login page as an opaque `provider_error` activity-log reason while the user looks "authorized but rejected". Fix defence is two-fold: `AppServiceProvider::normalizeGoogleRedirectUris()` normalises both config values at boot, and each callback passes `->redirectUrl(GoogleRedirectUri::normalize(...))` explicitly before `->user()`. `tests/Feature/Auth/GoogleRedirectUriTokenExchangeTest.php` pins the token-exchange URI for the sign-in and link flows.
- Google permits plain `http` only for loopback hosts (`localhost`, `127.0.0.1`, `[::1]`); anything else must be `https`.
- Run `php artisan google-oauth:diagnose` (add `--json`) to print both URIs verbatim plus warnings for the usual causes. It exits non-zero only on real problems; ephemeral-tunnel and separate-link-URI findings are informational notes. Google blocks the request before it reaches Laravel, so nothing lands in the log — this command is the diagnostic.
- When the app *does* receive the callback but sign-in still fails, the reason is in `activity_logs`: `SELECT action, description, created_at FROM activity_logs WHERE action LIKE '%GOOGLE%' OR action LIKE '%SSO%' ORDER BY created_at DESC`. `provider_error` = the token exchange threw (check `storage/logs/laravel.log` — the exception is `report()`ed, never shown to the user). `no_matching_user` = email not pre-authorized, `account_inactive` = `is_active = false`, `unverified_email` = Google returned `email_verified: false`, `user_already_linked_to_different_google_identity` = the `social_accounts` row points at another Google `sub`.

## Invite-email gotchas (link host + Gmail Spam)

- **The link host, not the transport, is what breaks invites.** A "user never got the invite email" report is nearly always this: `email_logs` says `USER_INVITE` / `sent` / no error, the message is sitting in the invitee's **Spam folder**, and its link points at `http://127.0.0.1:8000/invite/<token>`. Two failures in one string — the invitee *cannot* open a loopback link, and Gmail weights a raw-IP non-HTTPS link heavily enough to junk an otherwise clean message. Always check `SELECT created_at, recipient, status, error_code FROM email_logs WHERE email_type='USER_INVITE' ORDER BY created_at DESC` before touching SMTP config.
- `InviteLink` (`app/Support/InviteLink.php`) is the single place invite links are built. `INVITE_BASE_URL` (`config/invite.php`) pins the host **independently of `APP_URL`**, so a dev box keeps `APP_URL=…127.0.0.1:8000` (session cookies, Google redirect URIs) while invitees get a link they can open. Use `GoogleRedirectUri::join()` so a trailing slash cannot yield `/invite//token`. `InviteLink::pointsToLoopback()` is the guard — it flags loopback **and** private/LAN hosts, so the admin UI can say "copied, but they can't open this" instead of silently succeeding.
- `GET /api/users/{id}/invite-url` is the manual-delivery escape hatch (surfaces **Copy link** in the admin UI). It is deliberately **read-only** — never mint a token there; a new token invalidates the one already sitting in the invitee's inbox (`issueInvite()` revokes prior unused invites). 409 when the user already has a password, 404 when no valid invite exists, `role:super_admin` only.
- Mail hardening in `UserInviteMail::headers()` — `Precedence: bulk`, plus `List-Unsubscribe` / `List-Unsubscribe-Post: One-Click` when `INVITE_LIST_UNSUBSCRIBE` is set — reduces the spam score but **cannot rescue a raw-IP link**. Fix `INVITE_BASE_URL` first. Note `headers()` must return a `Mailables\Headers` object, not an array, and a private helper named `replyTo()` is a fatal error (collides with `Mailable::replyTo()`); it is `resolveReplyTo()`.
- `store()`/`sendInvite()` both return `invite_url` alongside `invite_sent`. A false `invite_sent` is an honest transport failure (audited as `USER_INVITE_MAIL_FAILED`), not a broken link — the link is still valid.

## Browser verification (optional, used in this repo)

Playwright core (headless, via Chrome) is at `/usr/local/lib/node_modules/n8n/node_modules/playwright-core`; Chrome is `/usr/bin/google-chrome`; throwaway scripts live in `/tmp/opencode/`. Note Playwright `text=` matching is case-insensitive/substring — assert modal presence via unique inputs (e.g. `input[placeholder="..."]`), not title text.

## Git Workflow
- Commit messages: `{type}: {description}` (e.g., `feat: add burial permit PDF export`).
- `master` = stable. Feature branches for work-in-progress.
- Never commit `.env` (gitignored), `vendor/`, or `node_modules/`.

## Feature Map (API)
- Public: `GET /api/plots`, `GET /api/plots/{id}`, `GET /api/burials`, A* pathfinding (`find-path`), ceremony-map, stats, public inquiries.
- Walkway network (`feature_for_role:map_editor`): `POST /api/path-nodes` (standalone node), `PUT/DELETE /api/path-nodes/{id}` (move / delete — delete requires `?cemetery_id=`), `POST/PUT/DELETE /api/path-nodes/bulk` (whole chain, one transaction), `POST|DELETE /api/path-connections` (connect / disconnect), `POST /api/path-connections/split` (insert a node into a line), `POST /api/path-connections/sync` (replace-all reconciliation). An edge is only a pair of node ids — no stored geometry — so A* measures live coordinates and moving a node writes one row. All graph maths for the client lives in `resources/js/lib/pathNetwork.ts`.
- **Blocks (`feature_for_role:map_editor`) — `plots.block_id` is server-derived, never client-written.** `POST|PUT|DELETE /api/blocks` (`BlockController`) and a `lat`/`lng` change on `PUT /api/plots/{id}` all call `App\Support\BlockAssignment`, which re-derives the owning block for each lot by ray-casting its point against the block polygons in the same cemetery. This is the *only* writer, and the rule is that **the order of work must not matter**: a block drawn over lots that already exist claims them exactly as a block drawn first would. Blocks live in the `blocks` table (`label`, `polygon_vertices`), *not* in `plots` — `block_id` is the only thing joining them, and `Block::find()` (not `Plot::find()`) is what resolves it, including for the `A-1` plot-number prefix in `PlotController::store`. The client must not PUT `block_id` — it cannot know what the server has already written, and a block still awaiting its own POST has no id to send. `php artisan blocks:sync-assignments` repairs existing rows; the `2026_10_15_190000` migration runs the same pass once on deploy. `tests/Feature/BlockAssignmentTest.php` pins both orders.
- **Bulk plot writes (`feature_for_role:map_editor`):** `POST /api/plots/bulk` (create many), `PUT /api/plots/bulk` (update many — `plots: [{id, ...fields}]`, one transaction, per-plot audit/broadcast/block-resync through `PlotController::persistPlotUpdate`, which `update()` also uses), `DELETE /api/plots/bulk` (delete many). The Engineer workspace's multi-select drag sends **one** `PUT` for the whole gesture (positions first, then sections) — do not go back to one PUT per marker: twenty markers per drag spent the 240/min write budget in a few gestures. `tests/Feature/PlotBulkUpdateTest.php` pins it.
- **`section` is not independent state — it is the containing block's label.** `syncBlockMembership` in `EngineerWorkspacePage.tsx` derives `block_id` *and* `section` together and returns the lots whose section moved; `persistSectionChanges` PUTs them (a section only needs the block's *label*, which is final the moment the polygon is drawn, so unlike `block_id` the client can write it immediately). Every place block membership changes must go through it — block drawn, block dragged, vertex dragged/deleted, lot moved, block deleted — otherwise the Plot Details panel names a block that does not exist, or reports the wrong block. Two guards: a lot outside every block only reverts to its lot-type default (`A`/`B`/`C`) when its current section *is* some block's name, so a hand-typed section survives a drag; and `SECTIONLESS_LOT_TYPES` (block, border, path, entrance) never takes a name from a block. The **marquee must also skip polygon-layer markers** (`lotTypeToLayer(...) === 'polygon'`) — a block is picked by clicking its interior, which selects it alone; letting the marquee catch one put it in `selectedPlots`, where `MultiSelectOverlay` filters it back out and then bails on `plots.length < 2`, so boxing one lot inside a block rendered as no selection at all. `onPlotsSelected` additionally drops locked-layer hits.
- Auth (session): admin dashboard, contracts, payments, burial-permits, clients, feedback, notifications. `GET /api/payments?contract_id=` (`feature_for_role:contracts`) filters server-side — the ContractWorkspace and ContractEditForm both pass it.
- Audit trail (`feature_for_role:audit`): `GET /api/audit` — server-filtered (`action`, `category=login|failed|risk|system`, `account=admin`, `from`/`to`, `q`) with `page`/`per_page` pagination and a whole-table `summary` (the stat cards describe the archive, not the filtered view). Omitting `page` keeps the legacy full-listing shape (still with `summary`). **Every mutating controller writes a row** via `ActivityLog::record()` — including the GIS/map-editor entities (plots, blocks, border nodes, path nodes/connections, plot adjacency, reference images, cemetery maps, map export/import), contract import batches, and self-service profile/password flows. `tests/Feature/AuditCoverageTest.php` pins representative coverage; new mutation endpoints must add a `record()` call and a matching assertion.
- Reports Center registers (`feature_for_role:reports`): `GET /api/reports/contracts|burials|deceased|occupancy` — server-filtered pagination (`page`/`per_page`/`all`) + SQL summary aggregates; the client re-fetches with `per_page=all` for CSV/Excel. Occupancy rows carry `active_contract_count` from `Plot::activeContractCountSql()` (public) so status/occupancy never touches the per-row accessors (each fires a query); the section dropdown list ships as `sections[]` on every response via `useReportRows`' `extra`. `/api/burials` and `/api/deceased-records` are untouched (public map feed), but the Contracts "Deceased" tab (`DeceasedRecordsContent`) now feeds from `/api/reports/deceased` — that tab couples to `role.cemetery_admin.reports` (user-approved).
- RBAC: `role:super_admin` gates user/settings management; `role:engineer,super_admin` gates the Engineer Workspace.

## Deployment
- Web server: `public/` (Laravel convention) — point docroot here on Render/Forge.
- Env required: `APP_KEY`, `APP_URL`, `DB_*`.
- Commands scheduled via Laravel scheduler (`SendInstallmentReminders`, `SendLeaseRenewalReminders`) — run `php artisan schedule:work`.

## Deployment (Render — Docker)

Deployment is Docker-based via Render. See `Dockerfile`, `render.yaml`, and `deploy/`.

- **Dockerfile** is multi-stage: Node 22 builds `public/build` assets, then PHP 8.4-FPM (Alpine) serves via Nginx (port 8080) managed by supervisord. It compiles **both** `pdo_sqlite` and `pdo_pgsql` extensions so the same image works with either driver.
- **`deploy/entrypoint.sh`** runs on container start: generates `APP_KEY` if missing, waits for PostgreSQL to become ready (for `DB_CONNECTION=pgsql`) or touches the SQLite file (for `DB_CONNECTION=sqlite`), runs `migrate --force` (no seeding — create the first account with `admin:create`), then starts Nginx + PHP-FPM + scheduler (`schedule:work`).
- **Primary DB on Render is SQLite on a persistent disk** (`render.yaml`: `DB_CONNECTION=sqlite`, `DB_DATABASE=/var/lib/laravel/data/database.sqlite` — the config verified to deploy; a managed Render Postgres can be added later by wiring `DB_*`). Migrations support PostgreSQL, MySQL, and SQLite — CI runs the suite against SQLite and MySQL 8.
- **Health check:** `/up` (Laravel's built-in route).
- Deploying requires PHP 8.4 (the Composer lockfile pins packages needing `php >=8.4.1`).
- The enum migrations (`contracts.status`, `plots.lot_type`) are Postgres-aware via `app/Support/Migrations/RebuildsEnumCheck` — do not revert them to raw `->enum()->change()`, which fails on Postgres.
- CI (`.github/workflows/ci.yml`) on push/PR to `master`: PHP 8.4 tests, then Node 22 `npm run lint` → `npm run typecheck` → `npm run build`. Match this locally before pushing.
