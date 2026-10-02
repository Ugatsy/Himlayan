# Himlayan Cemetery Management System — Full System Feature Context

> **Purpose:** This document is a complete feature reference for the Himlayan Cemetery Management System (CMS). It is intended to be uploaded into DeepSeek (or any coding assistant) to provide full context for working on the codebase.
>
> **Live repo:** `https://github.com/Aeshi-Nero/himlayan-cemetery-management` (branch `master`)
> **Working copy:** `/home/aeshinero/Himlayan2/Himlayan`
> **Local app:** `http://localhost:8090` (health check `/up` → 200)

---

## 1. System Overview

Himlayan is the digital management platform for **Himlayan Memorial Park, Solano, Nueva Vizcaya** (an LGU-run municipal cemetery). It replaces paper ledgers and manual processes with:

- A **GIS memorial map** where every grave plot, block, pathway, and entrance is digitally drawn and managed.
- **Public-facing services**: browse lots, search for deceased loved ones, get turn-by-turn walking directions from the cemetery entrance to a grave, inquire, reserve, and submit pre-need plans.
- **Admin back office**: deceased records ledger, public inquiries, contract deeds with a treasurer→mayor approval workflow, payment collection with official receipts (OR) and AF-51 forms, burial scheduling, ordinance fee-rate management, reports, audit logs, user management, and a control panel of feature toggles.
- **Engineer GIS workspace**: collaborative real-time map editing with a 9-tool toolkit, block/section management, cemetery creation via address search + draggable map pin, and GeoJSON export.

### Tech Stack

| Layer | Technology |
|---|---|
| Backend | Laravel 13 (PHP 8.4), Eloquent ORM |
| Frontend | React 19 + TypeScript (strict), Tailwind CSS, Inertia.js (`@inertiajs/react`) |
| GIS | Leaflet + react-leaflet (maps), Nominatim (address search/geocoding) |
| Charts | recharts |
| Animation | motion/react |
| Icons | lucide-react |
| Database | PostgreSQL 15 (primary), SQLite fallback (`:memory:` for tests) |
| Cache/Queue | Redis |
| Scheduling | Laravel scheduler (`schedule:work`) |
| Runtime | Docker Compose (Postgres, Redis, Mailpit, multi-stage web image); Render (production, Docker-based) |

### Codebase Map

```
app/
  Console/Commands/          # ImportCemeteryLedger, SendBurialReminders, SendInstallmentReminders, SendLeaseRenewalReminders
  Http/Controllers/Api/      # REST JSON controllers (session-auth)
  Http/Controllers/Auth/     # Auth controllers (Breeze-scaffolded heritage)
  Http/Middleware/           # EnsureUserRole, EnsureFeatureEnabled, EnsureFeatureForRole, HandleInertiaRequests
  Models/                    # 20 Eloquent models
  Notifications/             # 5 client notifications via SentClientNotificationChannel
  Services/                  # FeatureService, PathfindingService, RentalComputationService, UserNotifier
  Support/Migrations/        # RebuildsEnumCheck (Postgres-safe enum swaps)
database/
  migrations/                # ~50 chronological migrations
  seeders/                   # DatabaseSeeder, SettingSeeder, reference seeders
resources/js/
  Pages/                     # Inertia React pages (Public/Admin/Engineer/Auth)
  Components/                # Shared + role-scoped UI
  Layouts/                   # AdminLayout, AuthenticatedLayout, GuestLayout
  constants/geo.ts           # map geometry constants (single source of truth)
  types/index.ts             # shared TS types + enums
  utils/mapUsageTracker.ts   # public map usage counter helper
routes/
  web.php                    # web + Inertia + API routes
  auth.php                   # auth routes
  console.php                # scheduler definitions
docs/
  system-context.md          # this document
```

---

## 2. Architecture

### 2.1 Inertia Hybrid

- Server renders a root view (`app`) and shares data via `HandleInertiaRequests` (shares `auth.user`, `features`, `mapVisibility`).
- Pages are React components in `resources/js/Pages/` and are mounted per-route via `Inertia::render('Public/MemorialMapPage')`, etc.
- Navigation uses `router.visit(...)` / `Link`; forms often use `useForm` from `@inertiajs/react`.

### 2.2 JSON API

- All API routes live in `routes/web.php` under `prefix('api')->middleware('web')` — **session-authenticated + CSRF-protected**, same origin as the Inertia app. **Session auth only** (no `routes/api.php`).
- Frontend calls via `window.axios` (Axios instance bound to the session).
- **Response envelope convention (success):** `{ success: true, data: <payload> }`, with optional companions (`message`, `pagination`, `unread_count`, `count`, `link`, `suggestions`, `deleted`, `cemetery`, `inviter`, `cemetery_id`).
- **Errors:** `{ success: false, error: '...' }` + HTTP 400/401/403/404/410/422/502.
- `bootstrap/app.php` sets `shouldRenderJsonWhen(fn ($request) => $request->is('api/*'))` so uncaught exceptions on API routes render as JSON.

### 2.3 Authentication

- Default guard: `web`, driver `session`, provider `users` (Eloquent `User`); sessions live in the **`sessions` table** (DB driver), which is what makes bulk revocation a single `DELETE`.
- **There is no public registration.** Accounts are created only by a super admin at `/admin/users` (`POST /api/users`, `role:super_admin`) with an `auth_method` of `google`, `password`, or `both`. The API never accepts a password (`UserController::store` hardcodes `password => null`; `update()` rejects password payloads) — passwords are always chosen by the user afterwards. Full model: [`../SECURITY.md`](../SECURITY.md).
- Login → session regenerate → Engineers redirect to `/engineer`, everyone else to `/admin/dashboard`. Logout invalidates session + regenerates token.
- Two sign-in methods: **email + password** (`POST /login`, `login` limiter 5/min per email|IP plus a 5-failure lockout) and **Sign in with Google** (Socialite — authentication only: the Google email must match a pre-created, `email_verified` Google identity, otherwise the login is refused and audited as `SSO_REJECTED_UNAUTHORIZED`; no account is ever created).
- Password write paths: invite redemption (`/invite/{token}` — 24 h expiry, 1 h for super admins, single use, locks after 5 failed attempts), forgot/reset (throttled 5/min per email|IP), profile change (all users confirm with a **6-digit confirmation PIN** emailed to them — showing requester IP + device, 10-min expiry, max 10 attempts/10 min per user — then other sessions are logged out; first-time password sets skip the PIN), and `PUT /password`. Every change stamps `password_changed_at`.
- Scaffolded auth routes (from Breeze — package since removed): login, forgot/reset password, email-verification routes (signed + throttled), confirm-password, password update. **`/register` was removed** (no route, no page), and **`User` does not implement `MustVerifyEmail`** — email verification routes exist but are not enforced at login.
- Auth events are written to the activity log (`LOGIN_SUCCESS/LOGIN_FAILED`, `LOGOUT`, `GOOGLE_LOGIN_*`, `SSO_REJECTED_UNAUTHORIZED`, `PASSWORD_*`, `ACCOUNT_SECURED`, `ACCOUNT_SUSPENDED/DELETED`, …) and displayed at `/admin/audit`.

```
  Super admin (/admin/users, role:super_admin)
        │  creates user  auth_method = google | password | both   (no password accepted)
        ▼
  ┌─────────────┐   invite email (password/both)   ┌──────────────────┐
  │ users table │ ───────────────────────────────▶ │ /invite/{token}  │ → set own password
  └──────┬──────┘   24h (1h super admin), 1 use,  └──────────────────┘
         │           locks after 5 attempts
         ├── google ──▶ Sign in with Google ── matching pre-created row? ── yes ──▶ session
         │                          │                    no
         │                          └──────────────────▶ REJECT + SSO_REJECTED_UNAUTHORIZED
         │                                               (no account is ever created)
         ├── password ─▶ email + password on /login (5/min + lockout) ──▶ session
         └── both ─────▶ either path; Google can also be linked later from /profile
```

---

## 3. Roles & Access Control

### 3.1 Roles

| Role | Description |
|---|---|
| `super_admin` | Full access; bypasses the role-feature matrix; manages users, settings, control panel |
| `rcc` | "Records, Contracts & Payments officer" — main admin operator for the registry workflow |
| `engineer` | GIS workspace & cemetery mapping (route `role:engineer,super_admin`) |

### 3.2 Middleware

| Alias | Behavior |
|---|---|
| `role:{roles}` | **403** if no user or user's role not in list (`EnsureUserRole`) |
| `feature:{name}` | **404** if the `feature.{name}` flag is disabled (`EnsureFeatureEnabled`) |
| `feature_for_role:{module}` | **403** if no user or `!FeatureService::roleCan(role, module)` (`EnsureFeatureForRole`) |

> **Gotcha:** A 404 from `feature:*` means the flag is OFF. A 403 from `role:`/`feature_for_role:` means insufficient role/flag. These differ from the classic 401.

### 3.3 Feature Flag Matrix (all from `app/Services/FeatureService.php`)

- **Public tools** (`feature.{key}`, default ON): `map`, `lots`, `plans`, `columbarium`, `reserve`, `inquiry`, `inquirer_form`, `gallery`, `stay_updated`.
- **Map visibility** (`map.show_{key}`, default ON): `prices`, `deceased_names`, `dates`, `burial_schedule`, `available`, `reserved`, `occupied`.
- **Engineer tools** (`tool.engineer.{key}`, default ON): `standard`, `apartment`, `ground`, `block`, `entrance`, `point`, `border`, `select`, `pan`.
- **Admin modules** (`role.{role}.{module}`, default ON): `dashboard`, `records`, `inquiries`, `contracts`, `payments`, `burials`, `reports`, `map` (RCC view-only map), `map_editor`, `plots`, `pathways`, `audit`, `ordinance`. Matrix roles: `rcc` (`super_admin` is implicit-all).
- Values cached under `features.config` for 1 hour; cleared by `FeatureService::forget()` / `setFlag()`.
- Full config resolved by `FeatureService::all()` → `{ tools, map_visibility, roles, engineer_tools, admin_modules }`, shared to every page via Inertia.

---

## 4. Public Features

Shared: `Components/Public/Navbar.tsx` (LGU seal + logo, scroll-aware, feature-gated links: Home / Interactive Map / Memorial Lots / Inquirer Form, right-side Login or Dashboard CTA).

### 4.1 Landing Page (`/`, `Public/LandingPage.tsx`)
- **API:** `GET /api/stats/map-usage`, `GET /api/plots?limit=1000`, `GET /api/burials`.
- **Sections:** HERO (full-screen image, BlurText headline, hero search with auto-suggest of deceased/lots, quick-nav pills), live stat cards (Total Map Users Worldwide counter, Current Available Plots, 24/7 Access), **Gallery** (feature-flagged; photo grid with category filter chips + lightbox modal), Features, How It Works, Amenities, Testimonials, FAQ accordion, Why-Himlayan CTA, **Stay Updated** newsletter (feature-flagged; client-side only), Footer.
- Hero search navigates to `/map?search=<name>`. Listens for `himlayan_map_usage_updated`, `himlayan_plots_updated`, `storage` events to live-refresh.

### 4.2 Memorial Map (`/map`, `Public/MemorialMapPage.tsx`) — flagship GIS page
- **API:** `GET /api/plots?limit=10000`, `GET /api/burials`, `GET /api/plot-connections`, `GET /api/path-nodes`, `GET /api/path-connections`, `GET /api/pathfinding/find-path`, `POST /api/stats/map-usage/increment` (fired on each deceased search).
- Leaflet map default center **Solano Public Cemetery** `[16.52559, 121.18897]`, initial **zoom 19**, maxZoom 24, OSM/CARTO tiles.
- Color-coded plot markers: available `#00c853` (green), reserved `#f59e0b` (amber), occupied/full `#ff1744` (red); visibility of each color plus prices/deceased names/dates/burial schedules gated by `mapVisibility` flags.
- Cemetery boundary polygons (grouped by `cemetery_id`), persisted plot-connection lines.
- **Deceased search** (bottom pill) with auto-suggest dropdown; selecting a result flies to the plot and computes a **walking route from the entrance to the grave** by calling the server's `/api/pathfinding/find-path`, which runs A* over the saved walkway network (`path_nodes` + `path_connections`). Lot coordinates are snapped onto the nearest walkway node server-side; when the network cannot reach the lot the page reports "Walking Directions Unavailable" instead of drawing a straight line.
- Plot popup with details, **offline map download** via `/map?download=1` (generates a self-contained HTML+Leaflet map blob), QR-code driven.
- Zoom-sensitive marker scaling (`Math.pow(1.22, zoom - 16)`).

### 4.3 Memorial Lots Catalog (`/lots`, `Public/MemorialLotsPage.tsx`) — `feature:lots`
- **API:** `GET /api/cemetery-map`, `GET /api/plots`.
- Searchable/filterable grid of lots; each card shows a cemetery image (or section-based fallback image) + section-based styling; links to the lot detail page.

### 4.4 Lot Detail (`/lots/{plot}`, `Public/LotDetailPage.tsx`) — `feature:lots`
- **API:** `GET /api/plots/{id}` (plus `/api/plots` for simulated/similar-lots context).
- Shows a mini Leaflet map at the plot location, deceased info, status, pricing, and a CTA to reserve/inquire.

### 4.5 Pre-Need Plans (`/plans`, `Public/PlansPage.tsx`; `/plans/{slug}`, `Public/PlanDetailPage.tsx`) — `feature:plans`
- Public catalog of pre-need plans (`burial` / `funeral` / `memorial` types) and a detail page.

### 4.6 Columbarium (`/columbarium`, `Public/ColumbariumPage.tsx`) — `feature:columbarium`
- Public page for columbary niches.

### 4.7 Reservation (`/reserve`, `Public/ReservePage.tsx`; `/reserve/confirmation`, `Public/ReserveConfirmationPage.tsx`) — `feature:reserve`
- **API:** `GET /api/reserve/plans`, `GET /api/reserve/columbarium`, `GET /api/reserve/lots`, `POST /api/reserve`.
- Multi-step reservation flow for a lot / columbary niche / plan, ending at a confirmation page.

### 4.8 Inquiry Form (`/inquiry`, `Public/InquiryPage.tsx`) — `feature:inquiry`
- **API:** `POST /api/inquiries`.
- Simple contact/inquiry form; admin resolves it in the Inquiries module.

### 4.9 Inquirer Form (`/inquirer-form`, `Public/InquirerFormPage.tsx`) — `feature:inquirer_form`
- **API:** `GET /api/inquirer/cemeteries`, `POST /api/inquirer-inquiries`.
- Structured intake: visitor searches/selects a cemetery, fills personal + deceased details, attaches the **Certificate of Death**, submits for admin review.

---

## 5. Admin Features (all use `AdminLayout`)

Shared shell `Layouts/AdminLayout.tsx`: off-canvas sidebar (role/module-filtered nav), collapsible sidebar, top header with notifications bell (poll `GET /api/user-notifications?unread_only=true` every 60s, mark-read / mark-all-read), and a profile modal (`PUT /api/profile`, avatar upload).

### 5.1 Dashboard (`/admin/dashboard`, `Admin/DashboardPage.tsx`)
- **API:** `GET /api/dashboard`; plus `GET /api/inquiries` + `GET /api/burials` **only when role === `rcc`** (avoids the one-404-breaks-all Promise.all trap).
- KPI cards (Scheduled Burials, Pending Inquiries, Active Deeds, Total Collections), recharts charts, tabbed action panels (Upcoming Burials / Client Inquiries / Activity), and an **Audit Logs** table.
- Dashboard stats payload (`GET /api/dashboard`): totalPlots, available/reserved/occupied, occupancyRate, totalRevenue, pendingInquiries, activeContracts, completedBurials, scheduledBurials, recentActivity.

### 5.2 Deceased Records (retired route — CRUD now renders inside `Admin/ContractsPage` via `DeceasedRecordsContent`; former `Admin/DeceasedRecordsPage.tsx` removed, `/rcc/records` redirects to the Reports Center)
- **API:** `GET /api/burials`, `GET /api/plots`, `GET /api/cemetery-sections`; `POST/PUT/DELETE /api/burials`; `POST /api/burials/{id}/approve`.
- Full municipal ledger CRUD with a wide 22-column table (desktop) / stacked cards (mobile), search + filters, pagination.
- Fields include ledger_number, deceased_name(+new), dates (born/died/new), section code, tomb/lot no + letter, tomb size, date applied/paid, OR receipt no, amount paid, term begin/end, informant (name + address parts), remarks, death certificate no, AF no/date.
- **CSV import modal** (≤5 MB, previews parsed rows) for bulk ledger ingestion.
- **AF-58 Burial Permit printing** via `Components/Admin/Af58BurialPermit.tsx` (removed in cleanup — it had no live importer; the template was a printable "City/Municipal Burial Permit and Fee Receipt" with serial, addressee, permission checkbox, deceased/informant fields, ₱ grid, signature lines).

### 5.3 Inquiries (`/admin/inquiries`, `Admin/InquiriesPage.tsx`) — `feature_for_role:inquiries`
- **API:** `GET /api/inquiries`, `PUT|PATCH /api/inquiries/{id}`, `DELETE /api/inquiries/{id}`, `GET /api/plots`.
- Manage public + inquirer-form submissions: search, status filter chips, approve/reject, view full details, edit, delete, and a **Deed** button linking to contracts. Statuses: `pending | contacted | approved | rejected | completed | closed`.

### 5.4 Contracts (`/admin/contracts`, `Admin/ContractsPage.tsx`) — `feature_for_role:contracts`
- **API:** `GET/POST /api/contracts`, `PUT/DELETE /api/contracts/{id}`, `POST .../approve-treasurer`, `POST .../approve-mayor`, `POST .../generate`, `POST .../release`, `GET /api/clients`.
- Contract deed lifecycle with status badges for the full workflow (see §7.1).
- Form fields: client, plot, contract type (`new`/`renewal`), lot type (`individual`/`family`), lot area, dimension, total amount, payment type.
- Actions: print deed (client-side `window.print()`), edit specs, delete, approve (treasurer → mayor), generate (submits for approval), release.
- Client-side CSV import/export of deeds.

### 5.5 Payments (`/admin/payments`, `Admin/PaymentsPage.tsx`) — `feature_for_role:payments`
- **API:** `GET/POST /api/payments`, `PUT/DELETE /api/payments/{id}`, `GET /api/contracts`.
- Payment collection ledger with **OR number / receipt** and **AF-51 number** fields, method (`cash`/`installment`), amount, date, notes; print receipt copy; edit/delete. Import modal present.
- Payments auto-allocate to a contract's installment schedules (oldest unpaid/partial first).

### 5.6 Burial Scheduling (`/admin/burials`, `Admin/BurialSchedulingPage.tsx`) — `feature_for_role:burials`
- **API:** `GET /api/burials`, `GET /api/plots`; `POST/PUT/DELETE /api/burials`, `POST /api/burials/{id}/approve`.
- Month calendar view ↔ list view toggle, month/year navigation, add/edit burial (deceased name, DOB, DOD, datetime-local burial date, plot, notes), approve.

### 5.7 Reports (`/admin/reports`, `Admin/ReportsPage.tsx`) — `feature_for_role:reports`
- **API:** `GET /api/dashboard`.
- Read-only analytics with date-range filter and recharts visualizations; print via `window.print()`.

### 5.8 Map Editor (retired — `/admin/map-editor` returns 404; former `Admin/MapEditorPage.tsx` removed)
- **API:** plots + cemetery-map GETs; `GET /api/path-nodes`, `GET /api/path-connections`, `GET /api/blocks`, `GET /api/border-nodes`, `GET /api/plot-connections` (all accept `?cemetery_id=`); POST/PUT/DELETE `/api/plots`, `/api/blocks`, `/api/border-nodes`, `/api/path-nodes`; **chain CRUD** `POST|PUT|DELETE /api/path-nodes/bulk` (draw / edit / delete a whole pathway transactionally); `POST /api/plot-connections/sync` and `POST /api/path-connections/sync` (both replace-all; an empty list clears the cemetery); POST/DELETE `/api/cemetery-map`.
- Leaflet map with color-coded markers (available/reserved/occupied), path nodes (teal circles) and border divIcons; zoom-scaled markers.

### 5.9 Plots Inventory (retired — `/admin/plots` returns 404; former `Admin/PlotsPage.tsx` removed)
- **API:** `GET /api/plots?limit=10000`; plots CRUD.
- Searchable plot table (desktop) / stacked cards (mobile): number, section, lot type, capacity, occupants, status, price.

### 5.10 Pathways Graph (retired — `/admin/pathways` returns 404; former `Admin/PathwaysPage.tsx` removed)
- **API:** `GET /api/pathfinding/nodes`, `GET /api/pathfinding/edges`, `GET /api/pathfinding/find-path` � all accept `?cemetery_id=`. `find-path` requires `from`/`to` (400 otherwise), each a node id or `<id|>:lat,lng` to snap a coordinate, and returns `reachable:false` with a reason when no walkway route exists.
- Manage the A* graph nodes/edges (lat/lng, label, accessible) and visualize routes.

### 5.11 Users (`/admin/users`, `Admin/UsersPage.tsx`) — `role:super_admin`
- **API:** `GET/POST /api/users`, `PUT/DELETE /api/users/{id}`.
- User CRUD; default role `engineer`, default department; confirmation-keyword gates for destructive edit/delete.

### 5.12 Audit (`/admin/audit`, `Admin/AuditPage.tsx`)
- **API:** `GET /api/audit`.
- Filterable activity-log table (pageSize 10) + client-side login-stats panel (counts `LOGIN_SUCCESS`/`GOOGLE_LOGIN_SUCCESS` vs `LOGIN_FAILED`/`GOOGLE_LOGIN_REJECTED`, admin logins detected via email containing `admin@`).

### 5.13 Settings (`/admin/settings`, `Admin/SettingsPage.tsx`) — `role:super_admin`
- **API:** `GET/PUT /api/settings`, `GET /api/settings/geocode`.
- Institution info (cemetery name, address, province, contact, visiting hours, department), map defaults, debounced geocode autocomplete.

### 5.14 Ordinance (`/admin/ordinance`, `Admin/OrdinancePage.tsx`) — `feature_for_role:ordinance`
- **API:** `GET/PUT /api/ordinance`.
- Fee-rate tables: new-lot fee + individual/family tiers across the 3 ordinance periods (Before 2002 / 2002–2013 / 2013–Present). Saving requires typing keyword `ORDINANCE`.

### 5.15 Control Panel (`/admin/control-panel`, `Admin/ControlPanelPage.tsx`) — `role:super_admin`
- **API:** `GET/PUT /api/features`.
- Toggles for: public tools, admin modules, map visibility (with color swatches), role modules (RCC), engineer tools. `FeatureController::update` whitelists known flags.

### 5.16 Auth Pages (`Pages/Auth/`)
Auth pages that exist today: **Login** (split-screen, show/hide password, **Sign in with Google** button shown only when `GOOGLE_CLIENT_ID` is set; `login` rate limiter), ForgotPassword, ResetPassword, VerifyEmail, ConfirmPassword — plus the invite pages **SetPasswordFromInvite** (`/invite/{token}`) and **InviteInvalid** (used/expired/locked tokens). **There is no Register page** — `/register` was removed (see §2.3); accounts are created by a super admin (§5.11). The signed **Secure Account** email link is handled server-side by `SecureAccountController` (no page — it revokes sessions and redirects to `/login`). Routes in `routes/auth.php` + `routes/web.php`.

---

## 6. Engineer GIS Workspace

Routes: `GET /engineer` and `GET /engineer/workspace?cemeteryId=<id>` — both `role:engineer,super_admin`.

### 6.1 Engineer Home (`/engineer`, `Engineer/EngineerHomeScreen.tsx`)
- **API:** `GET /api/cemetery-map`, `GET /api/plots?limit=10000`.
- Cemetery workspace cards (photo or mini interactive map preview, plot count, location), search filter, add/edit/delete cemetery.
- **Add Cemetery modal:** name, picture upload (FileReader → data URL), **Nominatim address autocomplete** (debounced 350ms), **"Set Target GIS Location Pin"** mini-map (draggable/lockable pin with coord readout), optional CAD/DXF layout preview import, then `POST /api/cemetery-map` (+ `POST /api/plots` per projected shape) and auto-navigate into the workspace.

### 6.2 Workspace (`/engineer/workspace`, `Engineer/EngineerWorkspacePage.tsx`, ~6,200 lines)
- **GIS Toolkit (9 tools, key shortcuts 1–9, drag-drop or click-to-equip):**
  1. **Standard Plot** — `single` lot
  2. **Apartment** — `apartment`, capacity 8
  3. **Ground** — `family` lot, capacity 4
  4. **Block Border** — draws a block via marquee drag
  5. **Entrance Node** — `entrance` node "Main Entrance"
  6. **Path / Point** — `path` node
  7. **Border** — `border` node for the perimeter
  8. **Select** — marquee multi-select
  9. **Pan / Hand** — pan (V/H also)
- **Placement:** click-to-place or drag-from-toolbar; **boundary containment** (point-in-polygon — cannot place outside the border perimeter); auto-numbering `{section}-{n}`, border `E-{n}`; blocks get sequential names (`A-1`, `A-2`, …) with an 8-color palette and adopt contained plots' section; border nodes auto-chain into a perimeter loop; the **Path tool (key 5)** opens a drawing session: clicks append vertices to a draft (snapping to an existing node within 2.5 m, or inserting a vertex that splits an existing segment within 1.5 m), Enter or the HUD's Finish Path button commits the whole chain via one transactional `POST /api/path-nodes/bulk`, Escape cancels; optimistic insert with temp IDs then background `POST /api/plots` sync for single markers.
- **Editing:** per-plot overlay (4 corner + 4 edge resize handles with rotation compensation and per-lot-type size caps, rotate handle, delete handle); marker dragging moves plots (group drag moves all selected); **live boundary clamp** during drag; **section auto-adoption** (dragging into a block sets section to block name; dragging out reverts to lot-type default).
- **Multi-select & group ops:** shift+click, marquee, append; `MultiSelectOverlay` with group rotate around centroid; duplicate single (`duplicatePlot`) and multi (`duplicateMultiplePlots` with re-created connections + border loop); delete single / multi (typed "DELETE" confirm).
- **Undo/Redo:** stacks (max 50), Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, server-reconciled.
- **Sidebar panels:** top-left cemetery selector/tabs (edit name, delete, add new, fly-to); bottom-left legend + tile-layer switcher (OSM / Satellite Esri / Topo); bottom-center drawing toolbar.
- **Right-click inspector** (context menu variants):
  - **Block Settings** — rename block (cascades section rename to contained plots), color picker, plot count, duplicate/delete.
  - **Node** — entrance Gate Name editor, Drag-Connect (`connectingNodeId`, border↔border only), disconnect, delete.
  - **Lot Details** — status pulse, scheduled burial info (burial_date/inquirer/deceased), **Deceased Names stack editor** (up to `MAX_STACKS = 5`), section/lot type/capacity/price, Quick Status (Available/Reserved/Occupied), Quick Type (Single/Family), Duplicate / Edit Details / Delete.
- **Enter Lot Details modal:** plot number, section, gate name (entrance), **lot price (disabled when ordinance fee is set — new lots adopt `new_lot_fee` from `GET /api/ordinance`)**, capacity (**locked to 1 for single lots**), current occupants, lot type (Single/Family/Apartment), status (Available/Reserved/Occupied→Full), deceased names per stack, notes. Save via `PUT /api/plots/{id}`.
- **Add Cemetery modal (in-workspace):** same Nominatim autocomplete + Set-Target-Pin mini-map flow; create geocodes via Nominatim fallback, flies to center, sets tool to border, `POST /api/cemetery-map` then `POST /api/plots` for CAD shapes.
- **Edit/Delete Cemetery:** edit name modal ("type UPDATE"), delete modal ("type DELETE" → deletes all plots then `DELETE /api/cemetery-map`).
- **Map constraints (`MapViewConstraints`):** `setMinZoom(19)`, `maxBoundsViscosity = 0.8`, `setMaxBounds` from border-polygon / saved polygon / ±0.005 fallback box; **dragging disabled at zoom ≤ 19, re-enabled above** (dynamic via `map.dragging.disable()/enable()` on `zoomend`). MapContainer: minZoom 19, maxZoom 24, custom ZoomControl, crosshair cursor in select/block mode, live lat/lng/zoom readout.
- **Download GeoJSON (`handleDownloadCemetery`):** exports `cemetery_boundary` polygon + per-plot rotated-box polygons (full property dump incl. `deceased_names`, `inquirer_name`, `cemetery_id`) + `plot_connection` lines as `<name>-status.geojson`.
- **CAD import (`handleCadImport`):** parses `.dxf/.cad/.txt` client-side, projects boxes to map center, optimistic `single` plots (section `IMPORT`).
- **Save Placed Assets (`handleSaveAllAssets`):** saves boundary then `POST /api/plot-connections/sync`, dispatches `himlayan_plots_updated` event + localStorage timestamp.
- **Collaborative editing:** live-sync polling every 8s (cemetery-scoped `GET /api/plots`, `/api/plot-connections`, `/api/path-nodes`, `/api/path-connections`) merging remote data while preserving local in-flight edits and never clobbering an unsynced local connection change; `himlayan_plots_updated` custom event + `storage` listeners; drag/resize/rotate guards prevent overwrites.

### 6.3 Engineer Navbar (`Components/Engineer/Navbar.tsx`)
- Undo/Redo, notification bell (poll + mark read), **Download Cemetery Status dropdown** (per-cemetery GeoJSON export via `onDownloadCemetery`), avatar stack with online co-editors, invite popover, profile dropdown (avatar upload, edit name/email — client-side only, change password — client-side only), Save Placed Assets, Logout.
- **Invites/Collaborators:** `GET /api/invites?cemetery_id=`, `POST /api/invites` (link or email+role), `DELETE /api/invites/{id}`, **presence heartbeat `POST /api/invites/presence` every 45s**. Roles `editor`/`viewer`; statuses `pending|accepted|revoked`; online/offline dots. Invite TTL 7 days, online window 90s.

### 6.4 Invite Accept (`/engineer/invite/{token}`, `Engineer/InviteAcceptPage.tsx`)
- **API:** `GET /api/invites/{token}/preview`, `POST /api/invites/{token}/accept`.
- Preview card (cemetery, inviter, role) → accept → redirect to `/engineer/workspace?cemeteryId=<id>`. Anonymous visitors get a single **"Log In to Accept"** button (→ `/login`) with the note "Accounts are created by the system administrator" — there is no create-account path (§2.3).

---

## 7. Business Logic

### 7.1 Contract Lifecycle State Machine

Statuses: `draft → permit_issued → rental_computed → paid → pending_approval → approved → released → active/completed (legacy) → cancelled`.

Valid transitions (`Contract::TRANSITIONS`):
```
permit_issued   ← [draft]
rental_computed ← [draft, permit_issued]
paid            ← [permit_issued, rental_computed]
pending_approval← [rental_computed, paid]
approved        ← [pending_approval]
released        ← [approved]
```

Auto-transitions in controllers:
- `draft → rental_computed` when `lot_type` + `ordinance_period` + `total_amount` present.
- `→ paid` when `amount_paid >= total_amount` (payment recorded).
- `→ pending_approval` via the `generate` endpoint (requires `paid`; backfills `af_51_number/date` from latest payment).
- Treasurer approval → sets `approved_by_treasurer_at` (requires `pending_approval`); Mayor approval → requires treasurer first, sets `approved_by_mayor_at` + `markApproved()`. Release → `markReleased()` (RCC or super_admin only; notifies client).
- Contract numbers: `HMC-2026-{1000+idx}` (index backfill) or `HMC-2026-{random}` (creation). Installment contracts generate 2–60 monthly schedules; contract creation sets the plot to `reserved`.

### 7.2 Rental Computation (`app/Services/RentalComputationService.php`)

Ordinance periods: `pre_2002` (≤2001), `2002_2013` (2002–2013), `2013_present`.

| Period | Individual (flat /yr) | Family (per sqm /yr) |
|---|---|---|
| pre-2002 | ₱20 | ₱8 |
| 2002–2013 | ₱70 | ₱28 |
| 2013–present | ₱200 | ₱80 |

- **New lot fee:** reads `fees.new_lot_fee` setting (fallback ₱2,000).
- `computeBackRent(yearEstablished, lotType, area)`: if established this year → new-lot fee; else sums the rate brackets year-by-year.
- `computeRenewalByOrdinance(...)`: family = `area × annual_rate × termYears`; individual = `annual × termYears`.
- `computeForwardRenewal(...)` uses the current bracket; `computeDecadeRenewal(...)` for the 10-year renewal reminder.
- Individual = flat rate; family = area-based (`lot_area` sqm). `dimension` is stored but **not** used in fee math. In renewal reminders, family area falls back to plot `capacity`.

### 7.3 Pathfinding (`app/Services/PathfindingService.php`)

- Cemetery-scoped A* over the saved walkway network (`path_nodes` vertices + `path_connections` undirected edges), heuristic = **haversine** distance to target (Earth radius 6371 km). Edge weights are measured from live node coordinates, so moving a node immediately changes the optimal route.
- Only `is_accessible` nodes are walkable, and an edge joins the graph only when **both** endpoints are walkable nodes of the same cemetery — a route can never cross a cemetery boundary or a closed spur.
- Each node is expanded at most once (closed set), parallel/reversed duplicate edges collapse to the cheapest.
- Returns `{ path: [...steps with distanceFromPrevious], totalDistance, nodesVisited, reachable, reason }`. When the network cannot connect two points the result is `reachable: false` with an **empty path** and a reason — there is deliberately **no straight-line fallback**.
- Endpoints accept a node id, or `<id|>:lat,lng` to snap a raw coordinate onto the nearest walkable node (this is how a visitor is routed "from the gate" without knowing which node the gate is).
- The graph is memoized per cemetery for the request and invalidated by `forget()` after any network mutation.
- **One implementation for both editor and public map**: the Engineer Workspace draws the same rows and the public map routes over them via this endpoint.
- `projectOntoSegment(point, a, b)` returns the closest point on a segment as `[lat, lng, t]`, using a local equirectangular projection with `t` clamped to `[0, 1]`. It mirrors `resources/js/lib/pathNetwork.ts` so a node inserted into a walkway lands **on** the walkway rather than wherever the engineer clicked, and it is the geometric primitive behind `POST /api/path-connections/split`.
- An edge stores **no geometry** — only a pair of node ids. `distance_weight` is a display cache recomputed on move; routing always measures live coordinates. That is why moving a node writes exactly one row and every incident edge follows automatically.

### 7.4 Plot Auto-Occupancy (`Plot::syncReservedToOccupied()`)

Runs at the top of `PlotController::index/show/nextAvailable`, `DashboardController::show`, and `InquiryController::index/update`: reserved plots whose `burial_date` has passed flip to `occupied`, and Engineers get a `UserNotification` (type `occupation`).

### 7.5 Installment Allocation (`PaymentController::allocateToInstallmentSchedules`)

Applies each payment to the oldest unpaid/partial schedules first (marks `paid`/`partial` + `paid_at`).

### 7.6 Notifications & Reminders

- **Client notifications** (5 queueable classes: BurialScheduled, ContractApproved, ContractReleased, InstallmentReminder, PaymentReceived) via `SentClientNotificationChannel` (persists to `sent_client_notifications`, channel `database`) + `mail` when the client has an email.
- **In-app staff notifications** (`UserNotification`, table `notifications`): bell in Admin + Engineer layouts; poll-based.
- **Scheduled commands** (`routes/console.php`):
  - `reminders:burial` — daily 08:00; burials scheduled tomorrow → notifies scheduler.
  - `reminders:installment` — daily 08:00; unpaid schedules due in 3 days → notifies all active rcc + super_admin, plus the client.
  - `reminders:renewal --days=60` — monthly 1st 08:30; plots with `lease_expires_at` within window → computes decade renewal fee, notifies staff + queues a client notification.

### 7.7 Activity Logging (`ActivityLog::record`)

Records `user_id/user_email/action/module/description/ip_address` as `act-{ts}-{rand}`; prunes beyond 500 records.

---

## 8. API Endpoint Reference

All under `/api`, `web` middleware (session + CSRF). Public reads are unauthenticated; mutations require auth; module gating per row.

### Public (unauthenticated)
| Method | Path | Gating | Purpose |
|---|---|---|---|
| GET | `/plots` | — | List plots (`limit`, filters) |
| GET | `/plots/next-available` | — | Next available plot |
| GET | `/plots/{plot}` | — | Plot detail |
| GET | `/burials` | — | List burials |
| GET | `/pathfinding/nodes` | `feature:map` | Path nodes |
| GET | `/pathfinding/edges` | `feature:map` | Path edges |
| GET | `/pathfinding/find-path` | `feature:map` | A* route |
| GET | `/path-nodes` | `feature:map` | Walkway nodes (`cemetery_id` filter) |
| GET | `/path-connections` | `feature:map` | Walkway routing edges (both endpoints must be in scope) |
| POST | `/path-nodes` | `feature_for_role:map_editor` | Create one standalone node |
| PUT | `/path-nodes/{id}` | `feature_for_role:map_editor` | Move/edit a node (`cemetery_id` may not change); edge weights recomputed from the new geometry |
| DELETE | `/path-nodes/{id}?cemetery_id=` | `feature_for_role:map_editor` | Delete a node and every edge attached to it (scope required) |
| POST/PUT/DELETE | `/path-nodes/bulk` | `feature_for_role:map_editor` | Create / rewrite / delete a whole chain, each in one transaction |
| POST | `/path-connections` | `feature_for_role:map_editor` | Join two existing nodes; rejects self, undirected duplicate, foreign/missing node |
| DELETE | `/path-connections` | `feature_for_role:map_editor` | Remove one edge by `edge_id` or by endpoint pair |
| POST | `/path-connections/split` | `feature_for_role:map_editor` | Insert a node into an edge, replacing it with two, in one transaction |
| POST | `/path-connections/sync` | `feature_for_role:map_editor` | Replace-all write used by the editor's reconciliation pass |
| GET | `/plot-connections` | `feature:map` | Plot connections |
| GET | `/cemetery-map` | `feature:map` | Cemetery maps (list) |
| GET | `/stats/map-usage` | `feature:map` | Map usage count |
| POST | `/stats/map-usage/increment` | `feature:map` | Increment usage count |
| POST | `/inquiries` | `feature:inquiry` | Submit inquiry |
| POST | `/inquirer-inquiries` | `feature:inquirer_form` | Submit inquirer form |
| GET | `/inquirer/cemeteries` | `feature:inquirer_form` | Cemetery options |
| GET | `/reserve/plans` | `feature:reserve` | Reserve plans |
| GET | `/reserve/columbarium` | `feature:reserve` | Reserve niches |
| GET | `/reserve/lots` | `feature:reserve` | Reserve lots |
| POST | `/reserve` | `feature:reserve` | Create reservation |
| GET | `/invites/{token}/preview` | — | Invite preview |

### Authenticated (staff)
| Method | Path | Gating | Purpose |
|---|---|---|---|
| GET | `/dashboard` | `feature_for_role:dashboard` | Dashboard stats |
| GET | `/audit` | `feature_for_role:audit` | Activity logs |
| GET | `/cemetery-sections` | `feature_for_role:records` | Cemetery sections |
| GET/POST | `/users`, GET/PUT/DELETE `/users/{user}` | `role:super_admin` | User management |
| GET/PUT | `/settings`; GET `/settings/geocode` | `role:super_admin` | Settings + geocode |
| GET/PUT | `/ordinance` | `feature_for_role:ordinance` | Fee rates |
| GET/PUT | `/features` | `role:super_admin` | Feature flags |
| GET/POST | `/clients` | `feature_for_role:contracts` | Client registry |
| GET/POST | `/contracts`; PUT/DELETE `/contracts/{id}` | `feature_for_role:contracts` | Contracts CRUD |
| POST | `/contracts/{id}/approve-treasurer` | `feature_for_role:contracts` | Treasurer approval |
| POST | `/contracts/{id}/approve-mayor` | `feature_for_role:contracts` | Mayor approval |
| POST | `/contracts/{id}/generate` | `feature_for_role:contracts` | Submit for approval |
| POST | `/contracts/{id}/release` | `feature_for_role:contracts` | Release deed |
| GET/POST | `/payments`; PUT/DELETE `/payments/{id}` | `feature_for_role:payments` | Payments ledger |
| POST | `/burials`; PUT/DELETE `/burials/{id}`; POST `/burials/{id}/approve` | `feature_for_role:burials` | Burial records |
| GET | `/user-notifications`; POST `/.../read`; POST `/read-all` | auth | In-app notifications |
| GET/PUT | `/profile` | auth | Profile |
| GET | `/inquiries`; PUT/PATCH/DELETE `/inquiries/{id}` | `feature_for_role:inquiries` | Inquiry management |
| POST/PUT/DELETE | `/plots` | `feature_for_role:map_editor` | Plot mutations (map editor) |
| POST | `/plot-connections/sync` | `feature_for_role:map_editor` | Sync connections |
| POST/DELETE | `/cemetery-map` | `feature_for_role:map_editor` | Create/delete cemetery map |
| GET/POST/DELETE | `/invites`; POST `/invites/{token}/accept`; POST `/invites/presence` | auth | Collaboration |

---

## 9. Data Model (all models use string ULID/UUID keys)

| Model | Table / Key notes | Relationships |
|---|---|---|
| `User` | role (`super_admin`/`rcc`/`engineer`), name/email/password, is_active, department, phone, address, avatar | hasMany ActivityLog |
| `Client` | full_name, contact_number, email, address, id_number/id_type | hasMany contracts, inquiries |
| `Plot` | plot_number, name, section, lat/lng, lot_type (`single/family/apartment/path/border/entrance/block`), capacity, current_occupants, status (`available/reserved/occupied/full`), price, width/height/rotation, color, cemetery_id, deceased_names[], burial_date/time, inquirer_name, notes, lease fields | belongsTo nearestPathNode; hasMany contracts/inquiries/burials |
| `Contract` | contract_number, client_id, plot_id, contract_type (`new/renewal`), lot_type (`individual/family`), lot_area, dimension, ordinance_period, payment_type, total_amount, status (lifecycle), approval timestamps, af_51_number/date, death_certificate_number, inquiry_id | belongsTo client/plot/preNeedPlan/columbaryNiche; hasMany payments/burials/installmentSchedules; lifecycle state machine |
| `Inquiry` | client_id, full_name, contact_number, additional contacts/emails[], plot_id, cemetery_id/name, certificate_of_death, deceased_name, requested_burial_date, message, status, processed_by/at | belongsTo client/plot; hasOne contract |
| `Burial` | plot_id, contract_id, deceased_name(+new), dates (born/died/new), burial_date/status, ledger_number, tomb_lot_no/letter, tomb_size, date_paid, receipt_number, amount_paid, term_begin/end, informant name + address parts, remarks, section, death_certificate_number, af_number/date | belongsTo plot/contract |
| `Payment` | contract_id, amount, payment_date, payment_method (`cash/installment`), receipt_number (OR), af_51_number, collected_by, notes | belongsTo contract |
| `InstallmentSchedule` | contract_id, due_date, amount_due, amount_paid, status (`unpaid/partial/paid/overdue`), paid_at | belongsTo contract |
| `PreNeedPlan` | name, slug, type (`burial/funeral/memorial`), features[], price, image, is_active | hasMany contracts |
| `ColumbaryNiche` | niche_number, section/row/tier, status (`available/reserved/occupied`), price, map_x/y | hasMany contracts |
| `CemeteryMap` | cemetery_id, name, description, boundary_data (GeoJSON array), image, lat/lng, location, zoom, created_by | — |
| `CemeterySection` | code, label, layout_type, sort_order (`toArray` adds `name`) | — |
| `PathNode` | lat/lng, node_label, is_accessible, **cemetery_id**, node_type (`path`/`entrance`) | cemetery, outgoingConnections, incomingConnections |
| `PathConnection` | **cemetery_id**, from_node_id, to_node_id, distance_weight, pathway_name | belongsTo fromNode/toNode/cemetery; `isScopedTo()` |
| `PlotConnection` | cemetery_id, from_plot_id, to_plot_id | belongsTo fromPlot/toPlot |
| `Setting` | **PK = `key` (string)**, `value` text; `get`/`set` helpers | — |
| `ActivityLog` | user_id, user_email, action, module, description, ip_address; MAX_RECORDS 500 | belongsTo user |
| `UserNotification` | **table `notifications`**; user_id, type (`burial_reminder/installment_due/overdue/system/inquiry/occupation`), title, body, link, is_read, scheduled_at | belongsTo user |
| `CemeteryCollaborator` | status (`pending/accepted/revoked`), role (`editor/viewer`), TTL 7 days, online window 90s | belongsTo inviter/user |
| `SentClientNotification` | type, channel (`database/mail`), subject, body, reference_type/id, status, response | belongsTo client |

**Field keys for plots (TS `Plot`):** `plot_number, name, section, lat, lng, lot_type, capacity, current_occupants, status, price, nearest_path_node_id, notes, width, height, rotation, color, cemetery_id, deceased_names[], burial_date, burial_time, inquirer_name, deceased_name`.

---

## 10. Settings & Feature-Flag Keys (`settings` table)

**Institution / public info:**
- `cemetery_name` (default "Himlayan Memorial Park"), `address`, `office_contact` (default `+63 2 8922 4500`), `visiting_hours`, `default_department` (default "Himlayan Admin").

**Ordinance / fees:**
- `fees.new_lot_fee` (fallback ₱2,000)
- `fees.individual_rates` (JSON `[{max_year, annual, decade}]`)
- `fees.family_rates` (JSON `[{max_year, annual}]`)

**Feature flags (all default `'1'`, seeded by `SettingSeeder` via `DatabaseSeeder`):**
- `feature.{map|lots|plans|columbarium|reserve|inquiry|inquirer_form|gallery|stay_updated}`
- `map.show_{prices|deceased_names|dates|burial_schedule|available|reserved|occupied}`
- `tool.engineer.{standard|apartment|ground|block|entrance|point|border|select|pan}`
- `role.rcc.{dashboard|records|inquiries|contracts|payments|burials|reports|map|map_editor|plots|pathways|audit|ordinance}`

**Counters:**
- `map_usage_count`

---

## 11. Known Caveats, Gotchas & Deviations

1. **404 vs 403:** `feature:*` returns **404** when disabled; `role:` / `feature_for_role:` return **403**.
2. **Do NOT re-gate `/api/plots*` or `/api/burials` with `feature:lots`** — they are intentionally ungated (a past bug broke the public map/home when the Lots flag was off).
3. **Postgres enums:** enum column changes MUST go through `app/Support/Migrations/RebuildsEnumCheck` — raw `->enum()->change()` fails on Postgres. Postgres-specific SQL appears (e.g., `nullif(ledger_number,'')::integer`).
4. **Docs drift:** `docs/rcc-client-process.md` references endpoints/features that do not exist (`/api/burial-permits`, `/api/pre-need-plans`, `/api/columbary-niches`, `/api/client-notifications`, `/api/client-feedback`). `BurialPermit` and `ClientFeedback` tables exist but have no models/controllers.
5. **Printing is client-side:** `barryvdh/laravel-dompdf` is installed but unused; all PDF/print (AF-58 permit, contract deed, receipts, reports) is `window.print()`.
6. ~~**Sanctum is installed but unused**~~ **RESOLVED**: `laravel/sanctum` was removed in the cleanup — session auth only, no token flow ever existed.
7. **`Contract` fillable omits `pre_need_plan_id` / `columbary_niche_id`** though columns exist; `ReserveController::store` passes them so they are silently dropped by mass-assignment.
8. **Dev conveniences in code:** Login password prefill `Admin@123` (Login.tsx:19); BurialScheduling default July 2026; Reports default 2026-01-01 → 2026-12-31; AF-58 default serial `7003329 C`.
9. **Feature cache:** `features.config` cached 1h — changes via Control Panel clear it; manual DB edits to `settings` need `Cache::forget` or wait for expiry.
10. **Local Docker build:** `docker compose build web && docker compose up -d web`; a transient TLS error pulling `docker/dockerfile:1` may occur — retry (it usually succeeds on the second attempt).
11. **PHP binary:** host `php` is broken (`/opt/lampp/bin/php`); use `/usr/bin/php`. Tests run on host with SQLite `:memory:`: `/usr/bin/php artisan test` (395 tests).

---

## 12. Local Development Cheat Sheet

```bash
# Frontend checks (project root)
npm run typecheck   # tsc --noEmit (strict)
npm run lint        # eslint --max-warnings 0

# Rebuild + restart + health check
docker compose build web && docker compose up -d web
sleep 8 && curl -s -o /dev/null -w "%{http_code}" http://localhost:8090/up   # 200

# Inspect DB
docker compose exec -T database psql -U himlayan -d himlayan -c "..."

# PHP tests
/usr/bin/php artisan test
```

**Dev login credentials:**
- `admin@himlayan.gov.ph` / `Admin@123` — super_admin
- `RCC@Example.com` / `Admin@123` — rcc
- `Engineer@Example.com` / `Admin@123` — engineer