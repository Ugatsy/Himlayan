# Engineer Realtime Collaboration Audit

> **⚠ Superseded in part.** The cemetery invitation system this audit surveys —
> `cemetery_collaborators`, `Api/InviteController`, every `/api/invites*` route,
> `/engineer/invite/{token}` + `InviteAcceptPage`, the 45s presence heartbeat and
> the Navbar's invite popover — has since been **removed**. The Engineer header is
> presence-only now: it renders whoever is in the realtime channel and nobody
> else, and `WorkspacePresence::canAccess()` accepts engineers and super admins
> only. The audit below is kept as the record of what existed when it was written.
>
> **The "session-level presence" option proposed in §11 ("Proposed additive changes") was
> built and then removed as well.** `workspace_sessions` (create migration
> `2026_10_01_000039`), `WorkspaceSession` + `WorkspaceSessionController`
> (join/keepalive/leave), the three `WorkspaceSession*` events,
> `EnsureWorkspaceAccess`, the `workspace-sessions` rate limiter and the
> every-minute `workspace-sessions:cleanup` schedule are all **gone** — and
> because that migration never shipped to production, the create migration was
> deleted outright rather than paired with a drop. Presence is the Pusher
> channel alone; Laravel only signs `POST /broadcasting/auth`.

> **Scope:** read-only audit of the existing Engineer Workspace, collaborator/invite
> system, presence heartbeat, avatar/profile handling, auth, cemetery authorization,
> Leaflet state, realtime infrastructure and Hostinger deployment — in preparation
> for adding realtime collaboration.
>
> **No code was changed to produce this document.** Every claim below is backed by a
> named file / class / function / table. Where something does **not** exist, that is
> stated explicitly rather than assumed.

---

## 1. Current Architecture

| Layer | What exists | Reference |
| --- | --- | --- |
| Backend | Laravel 13 (`laravel/framework ^13.8`) + Inertia 2 + Socialite + Ziggy | `composer.json` |
| Frontend | React 19, react-leaflet 5, leaflet 1.9, motion, axios, TypeScript strict | `package.json` |
| Engineer entry | `GET /engineer` → `Engineer/EngineerHomeScreen`, `GET /engineer/workspace` → `Engineer/EngineerWorkspacePage`, both behind `['auth','verified','role:engineer,silent']` | `routes/web.php:126-132` |
| Workspace page | `resources/js/Pages/Engineer/EngineerWorkspacePage.tsx` — **9,854 lines**, one component | `EngineerWorkspacePage.tsx:1828` |
| Header | `resources/js/Components/Engineer/Navbar.tsx` — **1,093 lines**, owns invite UI + presence heartbeat + avatar stack | `Navbar.tsx:36` |
| Shell | `resources/js/Components/Engineer/WorkspaceLayout.tsx` — 276 lines, owns all overlay geometry via named slots | `WorkspaceLayout.tsx:49-68` |
| API style | Session-authenticated JSON under `Route::prefix('api')->middleware('web')` (`routes/web.php:177`), CSRF via XSRF cookie (`resources/js/bootstrap.ts:7-18`) | — |
| Realtime today | **None.** Only three pollers + one cross-tab event | see §7 |

**The three timers that currently exist in the workspace:**

| Interval | Where | What it does |
| --- | --- | --- |
| **8 000 ms** `COLLAB_POLL_INTERVAL_MS` | `resources/js/constants/geo.ts:55`, driven by `EngineerWorkspacePage.tsx:5597-5714` | Pulls 6 map endpoints and merges them with `mergeServerPlots` / `replaceCemeteryConnections`. Paused during drag and when `document.hidden`. **This is the data-sync layer — not presence.** |
| **45 000 ms** | `resources/js/Components/Engineer/Navbar.tsx:261-268` | `POST /api/invites/presence` + re-fetches `GET /api/invites`. This is the **presence heartbeat**. |
| **60 000 ms** | `Navbar.tsx:84`, also `AdminLayout.tsx:73`, `CemeteryAdminLayout.tsx:76`, `AuthenticatedLayout.tsx:75` | Unread notification polling. |

Plus same-browser cross-tab sync (not network realtime): `CustomEvent('himlayan_plots_updated')`
+ `localStorage['himlayan_plots_updated_at']` — constant `PLOTS_UPDATED_STORAGE_KEY`
at `resources/js/lib/workspaceMerge.ts:27`, dispatched from
`resources/js/Components/Contracts/ContractForm.tsx:263-264`, listened for in
`EngineerWorkspacePage.tsx:5572-5591`.

---

## 2. Existing Collaborator System

### 2.1 Table and model

- **Table `cemetery_collaborators`** — migration
  `database/migrations/2026_10_01_000011_create_cemetery_collaborators_table.php`:
  `id`, `cemetery_id` (indexed), `token` (unique), `inviter_id`, `email` (nullable),
  `user_id` (nullable), `role` enum(`editor`,`viewer`) default `editor`, `status`
  enum(`pending`,`accepted`,`revoked`) default `pending`, `expires_at`, `accepted_at`,
  **`last_seen_at`** (line 22), timestamps.
- **Model `App\Models\CemeteryCollaborator`** (`app/Models/CemeteryCollaborator.php`):
  - `STATUS_PENDING|STATUS_ACCEPTED|STATUS_REVOKED` (17-21)
  - `ROLE_EDITOR = 'editor'`, `ROLE_VIEWER = 'viewer'` (23-25)
  - `INVITE_TTL_DAYS = 7` (28)
  - **`ONLINE_WINDOW_SECONDS = 90`** (31) — the online/offline threshold
  - `scopeActive()` (66-69), `user()` / `inviter()` relations (56-64)
  - Uses `HasUlids`; **no factory exists** (`database/factories/` has only
    `UserFactory`, `PlotFactory`, `ContractFactory`, `ClientFactory`).

### 2.2 Routes (`routes/web.php`)

| Line | Route | Middleware |
| --- | --- | --- |
| 211 | `GET /api/invites/{token}/preview` | none (public) |
| 373 | `GET /api/invites` | `auth` only |
| 374 | `POST /api/invites` | `auth` only |
| 375 | `DELETE /api/invites/{invite}` | `auth` only |
| 376 | `POST /api/invites/{token}/accept` | `auth` only |
| 377 | `POST /api/invites/presence` | `auth` only |
| 149-156 | `GET /invite/{token}` | public — 301 → `/engineer/invite/{token}` when the token matches a `CemeteryCollaborator` row |
| 160-162 | `GET /engineer/invite/{token}` | public, renders `Engineer/InviteAcceptPage` |

**No `role:` middleware and no `feature:` flag on any `/api/invites*` route.**
(`docs/dashboard-audit-and-specification.md:622` records the same finding.)

### 2.3 Controller — `app/Http/Controllers/Api/InviteController.php` (245 lines)

| Method | Lines | Behaviour |
| --- | --- | --- |
| `index()` | 21-37 | `CemeteryCollaborator::active()` for `cemetery_id`, eager-loads `user:id,name,email,avatar` + `inviter:id,name,email`, serializes each |
| `store()` | 43-77 | Validates `cemetery_id`, `email?`, `role in:editor,viewer`; token `'ENG-'.strtoupper(Str::random(10))`; `expires_at = now()+7 days`; logs `CREATE_INVITE`; **no email is ever sent** — only the row is written |
| `destroy()` | 82-102 | Soft-revokes (`status = revoked`), busts `cemetery_maps.public` cache, logs `REVOKE_INVITE` |
| `accept()` | 108-157 | Requires auth; pending only; `410` if expired; `403` if invite email ≠ user email; sets `user_id`, `status=accepted`, `accepted_at`, **`last_seen_at = now()`**; logs `ACCEPT_INVITE` |
| **`heartbeat()`** | 163-181 | **The presence endpoint.** `UPDATE cemetery_collaborators SET last_seen_at = now() WHERE cemetery_id = ? AND user_id = ? AND status = 'accepted'` |
| `preview()` | 187-215 | Public; pending only; resolves cemetery name from the `cemetery_maps.public` cache |
| `serialize()` | 217-244 | Computes `is_online` and returns the payload |

### 2.4 How online/offline is determined

Two client-driven intervals, no server-side scheduler:

1. **Write side** — `heartbeat()` (`InviteController.php:175-178`) stamps
   `cemetery_collaborators.last_seen_at`. The client calls it every **45 s**
   (`Navbar.tsx:263-266`) together with a collaborator-list refetch.
2. **Read side** — `InviteController::serialize()` lines **221-223**:

   ```php
   $isOnline = $collaborator->status === CemeteryCollaborator::STATUS_ACCEPTED
       && $collaborator->last_seen_at
       && $collaborator->last_seen_at->gt(now()->subSeconds(CemeteryCollaborator::ONLINE_WINDOW_SECONDS)); // 90
   ```

So: **`last_seen_at` + a 90-second window**, refreshed on a 45-second cadence. A
collaborator can therefore appear online for up to ~2 min 15 s after they close the
tab, and the *viewer's* Navbar only learns about the change when its own 45 s timer
fires.

Notably, the heartbeat effect early-returns when `cemeteryId` is falsy
(`Navbar.tsx:262`), and `EngineerHomeScreen.tsx:495` renders `<Navbar />` **without**
`cemeteryId` — so **no presence heartbeat runs on the `/engineer` home screen**.

### 2.5 Where collaborator avatars are rendered

All collaborator-avatar rendering lives in **one file**: `Components/Engineer/Navbar.tsx`.

| Lines | What |
| --- | --- |
| 13-23 | Local (non-exported) `interface Collaborator` — the only collaborator type in the repo |
| 192-209 | `fetchCollaborators()` → `GET /api/invites?cemetery_id=` |
| 261-268 | 45 s heartbeat + refetch |
| 591-608 | Avatar stack item 1: the signed-in user. `currentAvatar = user?.avatar \|\| engineerAvatarImg` (line 284). **Hard-coded emerald pulsing dot** (607) — always rendered, never derived from presence |
| 610-628 | Avatar stack items 2-4: `collaborators.filter(c => c.status === 'accepted' && c.is_online).slice(0, 3)` — image or single initial, static emerald dot |
| 630-654 | "+" invite button (calls `copyInviteLink()`) |
| 656-824 | Invite popover: copy-link box, email+role form, **"Current Workspace Members"** list |
| 763-779 | "You" row — labelled **"Lead Owner"** unconditionally, regardless of who actually created the cemetery |
| 781-813 | Collaborator rows: avatar or `bg-purple-600` initial, `bg-emerald-500` / `bg-amber-400` status dot, role chip, remove button |
| 838-853 | Profile dropdown avatar (`border-emerald-600`), click → file input |

**No other component renders collaborator avatars** (verified: no `avatar` matches in
`resources/js/Components/Admin`, `resources/views`, or any other page).

### 2.6 Existing collaboration-related constants / hooks / services

- `resources/js/` has **no `services/` directory**; `hooks/` contains only
  `useWorkspaceState.ts`, `useMediaQuery.ts`, `useIsDesktop.ts` — none presence-related.
- `constants/` contains only `geo.ts`; its sole collaboration constant is
  `COLLAB_POLL_INTERVAL_MS = 8000` (`geo.ts:55`).
- `lib/workspaceMerge.ts` holds the 8 s poll's merge rules and
  `PLOTS_UPDATED_STORAGE_KEY` — **no presence/invite logic**.
- `types/index.ts` has **no** collaborator / presence / online / avatar-colour type.
  The `Collaborator` interface is module-local to `Navbar.tsx:13-23`.

---

## 3. Existing Avatar/Profile System

### Server side

- **`users.avatar`** — `text` nullable, migration
  `database/migrations/0001_01_01_000000_create_users_table.php:21`.
- **`social_accounts.avatar_url`** — added by
  `2026_10_01_000037_add_avatar_url_to_social_accounts_table.php:22`.
- `App\Models\User`:
  - `$appends = ['full_name', 'google_avatar_url', 'display_avatar_url']` (line 31)
  - `getGoogleAvatarUrlAttribute()` (98-107) — null unless `socialAccounts` is loaded
  - `getDisplayAvatarUrlAttribute()` (113-122) — **uploaded file wins, Google second**
- `App\Http\Middleware\HandleInertiaRequests::share()` loads `socialAccounts` on
  `auth.user` (lines 40-48) so the accessors resolve without N+1.
- Upload paths: `app/Http/Controllers/ProfileController.php:49-59`
  (`PATCH /profile`, stores to `avatars` on the `public` disk) and
  `app/Http/Controllers/Api/ProfileController.php:29-58` (`PUT /api/profile`, accepts a
  plain string). Files are served by `app/Http/Controllers/StorageFileController.php`
  (`GET /storage/{path}`, `routes/web.php:141`).

### Client side

- Canonical resolver is `resources/js/Components/AccountMenu.tsx`:
  - `resolveAvatarUrl()` (55-61) — passes through `data:`/`http`/`/storage/`, otherwise
    prefixes `/storage/`
  - `accountAvatarUrl()` (74-83) — `display_avatar_url ?? google_avatar_url`, then `avatar`
  - `accountInitial()` (85-88) — first letter of `full_name`
- **The Engineer Navbar does not use any of this.** It uses
  `const currentAvatar = user?.avatar || engineerAvatarImg` (`Navbar.tsx:284`) — it
  ignores `display_avatar_url`/`google_avatar_url` entirely, and it passes
  `collab.user.avatar` straight into `<img src>` at lines 619 and 787 **without**
  `resolveAvatarUrl()`, so a stored `avatars/xyz.jpg` path renders as a broken relative
  URL, and Google-sourced pictures never appear for collaborators.
- `InviteController::serialize()` only returns `user.avatar` (line 240) — it does **not**
  include `google_avatar_url` or `display_avatar_url`.
- **`Navbar.tsx:270-282` `handleAvatarChange` is client-only**: it writes a data URL into
  local React state via `updateUser({avatar})` and never calls an API, so the
  "Change" avatar in the Engineer profile dropdown does not persist.

---

## 4. Existing Profile Ring Color System

**There is none.** This was searched exhaustively and the answer is negative:

- `profile_color`, `avatar_color`, `avatarColor`, `avatarColors`, `initialsColor`,
  `AVATAR_*` → **0 matches** repo-wide.
- `hsl(`, `hsla(`, `oklch(` in `resources/js` → **0 matches**.
- No `color`-bearing column on `users` (see migration listing in §11).
- The only named colour-array constant in the whole frontend is
  **`BLOCK_COLORS`** at `EngineerWorkspacePage.tsx:573-582` (8 hex values used for block
  border accents) — unrelated to people.

What exists instead are **hard-coded inline Tailwind classes**:

| Purpose | Class | Location |
| --- | --- | --- |
| Avatar stack ring (engineer header / other) | `bg-primary-fg` / `bg-primary` | `Navbar.tsx:596, 600, 614, 617` |
| Online dot | `bg-emerald-500` | `Navbar.tsx:607, 626, 793` |
| Offline dot | `bg-amber-400` | `Navbar.tsx:793` |
| Profile avatar ring | `border-emerald-600` | `Navbar.tsx:840` |
| Initial circle (member list) | `bg-purple-600` | `Navbar.tsx:789` |
| Role chip | `bg-purple-100 text-purple-700` | `Navbar.tsx:801-803` |
| Account menu ring | `border-2 border-secondary` + `bg-primary` | `AccountMenu.tsx:158, 176, 191` |
| Profile page initial circle | `bg-primary/10 border-primary/25 text-primary` | `UpdateProfileInformationForm.tsx:81` |

**Consequence for realtime:** there is currently no per-user identity colour to key a
cursor, selection halo or presence ring off. Either a persistent colour column must be
added (§11) or a deterministic hash of `user.id`/`email` must be derived client-side —
both options are additive and neither changes the existing UI by itself.

---

## 5. Current Authentication

- **Session auth**, `SESSION_DRIVER=database` in every env
  (`.env.example`, `.env.hostinger.example:43`, `render.yaml`). `sessions` table is
  created in `0001_01_01_000000_create_users_table.php:50-57` and is used **only** as the
  Laravel session store — it is never read for presence.
- **Current user on the client** comes from the shared Inertia prop:
  - `HandleInertiaRequests::share()` → `'auth' => ['user' => $user]`
    (`app/Http/Middleware/HandleInertiaRequests.php:44-48`)
  - Workspace: `const user = usePage().props.auth.user as AuthUser | null`
    (`EngineerWorkspacePage.tsx:1829`)
  - Navbar: `props.auth.user` copied into local state
    (`Navbar.tsx:134-142`), typed by `AuthUser` in `resources/js/types/inertia.d.ts:4-21`
- **RBAC middleware** (`app/Http/Middleware/`):
  - `EnsureUserRole` (`role:…`) — `/engineer` and `/engineer/workspace` use
    `role:engineer,silent` (`routes/web.php:127, 131`); `silent` suppresses the
    activity-log entry for denials (`EnsureUserRole.php:20-42`).
  - `EnsureFeatureEnabled` (`feature:…`) — `abort(404)` when the flag row is `'0'`.
  - `EnsureFeatureForRole` (`feature_for_role:…`) — `FeatureService::roleCan()`.
- **`FeatureService`** (`app/Services/FeatureService.php`) holds the module matrix:
  `map_editor` is the module that gates every map **write** endpoint
  (`routes/web.php:324-370`); `roleCan()` (138-145) resolves `role.{role}.{module}` from
  the `settings` table with **missing row = enabled**.
- **CSRF**: `/api/*` sits inside the `web` middleware group (`routes/web.php:177`) so
  every JSON call carries the XSRF token via axios (`resources/js/bootstrap.ts:12-18`).
  Any new realtime-over-HTTP endpoint inherits this automatically.

---

## 6. Current Engineer Workspace Map Architecture

- Map is a single react-leaflet `<MapContainer>` rendered into the layout's `map` slot
  (`EngineerWorkspacePage.tsx:6802-6826`, closing at `WorkspaceLayout` usage on line
  6391). The shell gives it `absolute inset-0 z-0` and **never resizes it**
  (`WorkspaceLayout.tsx:117-119`).
- The `L.Map` instance is published to page state by
  `MapEventsCapture` → `setMapInstance(map)` in a `useEffect`
  (`EngineerWorkspacePage.tsx:1527-1544`), stored as
  `const [map, setMap] = useState<L.Map | null>(null)` (line 1838).

### Safe observation points for mouse / viewport events

These are **already-attached, cleanly-removed listeners** — the natural attachment
points for cursor/viewport broadcasts, requiring no new event plumbing:

| Signal | Existing listener | Reference |
| --- | --- | --- |
| Cursor position (map) | `map.on('mousemove', handleMouseMove)` inside `MapEventsCapture`, gated per-tool | `EngineerWorkspacePage.tsx:1608-1617` (block preview), `1620-1627` (path preview) |
| Cursor position (readout) | `map.on('mousemove')` + `mouseout` + `moveend` + `zoomend` in `MapCoordsReadout` | `EngineerWorkspacePage.tsx:313-335` |
| Map click | `map.on('click', handleMapClick)` | `EngineerWorkspacePage.tsx:1592-1605` |
| Viewport settle | `map.on('zoomend')` in `useMapZoom` | `EngineerWorkspacePage.tsx:290-302` |
| Viewport settle | `map.on('zoom move zoomend moveend', …)` in `MapCoordsReadout` / `RotatedImageOverlay` / context-menu sync | `EngineerWorkspacePage.tsx:327-334, 827, 2082`; `Components/Engineer/RotatedImageOverlay.tsx:158` |
| Drag lifecycle | `isDraggingRef` / `editorDragRef` — already used to suppress the 8 s poll | `EngineerWorkspacePage.tsx:5601` |

`MapEventsCapture` returns `null` and holds no DOM of its own, so it is a zero-cost place
to mount an additional observer effect. **Recommendation:** add a single new effect
there rather than a new overlay component, so no `WorkspaceLayout` slot is needed.

### Layout slots available without redesign

`WorkspaceLayoutProps` (`WorkspaceLayout.tsx:49-68`) already exposes `map`, `hud`,
`toolbar`, `mapControls`, `inspector`, `dataMenu`, `children`. The `hud` slot is a
`pointer-events-none` column where each banner re-enables pointer events on its own root
(`WorkspaceLayout.tsx:125-127`) — the documented place for banners, per
`AGENTS.md`. Adding a presence banner means supplying content into `hud`, **not**
introducing a new absolute-positioned element.

### Map data flow

- State: `plots`, `connections`, `cemeteries`, `activeCemeteryId` (seeded from
  `?cemeteryId=` — `EngineerWorkspacePage.tsx:1906-1908`; validated at line 5434).
- The 8 s poll writes into `setPlots`/`setConnections` guarded by `dirtyPlotIdsRef`,
  `pendingTempIdsRef`, `connectionsDirtyRef` and `pollOriginRef`
  (`EngineerWorkspacePage.tsx:1910-1936, 5626-5679`).
- **Constraint honoured:** nothing new may be added that rewrites map state on an
  interval. The 8 s poll and its merge guards are the existing data layer and must be
  left untouched by the realtime work.

---

## 7. Existing Realtime/Broadcasting Infrastructure

**None. Verified negatives:**

| Item | Status |
| --- | --- |
| `config/broadcasting.php` | **Does not exist** (`config/` = app, auth, cache, database, dompdf, filesystems, invite, logging, mail, nueva-vizcaya-addresses, officials, queue, services, session) |
| `config/reverb.php`, `config/cors.php`, `config/horizon.php`, `config/octane.php` | **Do not exist** |
| `routes/channels.php` | **Does not exist** (`routes/` = `auth.php`, `console.php`, `web.php`) |
| `Broadcast::routes()`, `->withBroadcasting`, channel definitions in `bootstrap/app.php` | Absent — `bootstrap/app.php:8-13` registers only web/routes, commands and `/up` |
| `laravel/reverb`, `pusher/pusher-php-server`, `soketi`, `beyondcode/laravel-websockets`, `laravel/horizon`, `laravel/octane` | **Not in `composer.json`, not in `composer.lock`, not in `vendor/`** |
| `laravel-echo`, `pusher-js`, `socket.io-client` | **Not in `package.json`** |
| `ShouldBroadcast` / `PrivateChannel` / `PresenceChannel` / `broadcast(...)` in `app/` | **0 matches**; `app/Events/`, `app/Jobs/`, `app/Listeners/` directories do not exist |
| `BROADCAST_CONNECTION` | `log` in `.env.example:50`, `.env.hostinger.example:51`, `.env`, `deploy/entrypoint.sh:33`; absent from `.env.docker`; framework default is `null` (`vendor/laravel/framework/config/broadcasting.php:20`) |
| `EventSource`, `new WebSocket`, `text/event-stream` in `resources/js` | **0 matches** |
| WebSocket upgrade config in `deploy/nginx.conf` | **None** — plain `try_files` + `fastcgi_pass 127.0.0.1:9000` |
| Redis | Provisioned in `docker-compose.yml:54-66` but **wired to nothing** (`docs/CLEANUP_AUDIT.md:396`); absent on Hostinger; not provisioned on Render |

`app/Services/UserNotifier.php:10` uses the word "Broadcasts" only in a docblock — it
writes `UserNotification` rows, it is not Laravel broadcasting.

**What does exist as the realtime layer:** the 8 s poll (§1), the 45 s presence
heartbeat (§2.4), the 60 s notification poll (§1) and cross-tab `CustomEvent`/`localStorage`
sync (§1).

---

## 8. Existing Deployment/Hostinger Configuration

### 8.1 Hostinger shared hosting

- **Documented target:** "Hostinger shared hosting — Apache, **PHP 8.4**, MySQL, SSH,
  cron. **No Docker, no Postgres, no Redis, no persistent workers.**"
  (`docs/HOSTINGER_DEPLOY.md:7-11`).
- Corroborated by `DEPLOYMENT_READINESS.md:343`: *"No Redis, no websockets, no
  long-running Node process, no Horizon/Telescope (absent from `composer.json`)"*.
- **Everything runs on bounded crons**, `docs/DEPLOY_CHECKLIST.md:82-89`:

  ```cron
  * * * * * /home/USER/bin/php /home/USER/PROJECT/artisan schedule:run
  * * * * * /home/USER/bin/php /home/USER/PROJECT/artisan queue:work --stop-when-empty --max-time=50
  ```

  `--max-time=50` exists precisely because a job must never outlive the minute.
- `.env.hostinger.example:40-54`: `SESSION_DRIVER=database`, `QUEUE_CONNECTION=database`,
  `CACHE_STORE=database`, `BROADCAST_CONNECTION=log`, comment *"no Redis/Memcached on
  shared hosting"*.
- Scheduler content: `routes/console.php` (16 lines, 3 reminder entries) — no presence
  or session sweeper.

### 8.2 Deploy pipeline (`.github/workflows/deploy.yml`)

Actual steps (verified from the file, lines 15-109):

1. Node 22 → `npm ci`, `npm run lint`, `npm run typecheck`, `npm run build`, verify
   `public/build/manifest.json`.
2. `burnett01/rsync-deployments` ships **only `public/build/`** to `${{ secrets.DEPLOY_PATH }}`.
3. `appleboy/ssh-action` with a **hard-coded** `cd /home/u565688252/domains/solano-lgu-himlayan.com/laravel-app`:
   writes the maintenance flag file `storage/framework/down`, `git pull origin master`,
   `composer install --no-dev`, `config:clear` / `config:cache` / `route:cache` /
   `view:clear` / `view:cache`, mirrors `public/build/*` into `../public_html/build/`,
   removes the flag.

**The pipeline does NOT run `migrate`, `event:cache`, `storage:link`, `queue:work` or
any long-lived process.** (Note: `docs/HOSTINGER_DEPLOY.md:14-27` describes a different,
full-repo rsync workflow with `migrate --force` and `event:cache` — the doc and the
workflow have diverged; the workflow above is what actually runs.)

### 8.3 Alternate target: Render + Docker

- `render.yaml`: single `web` service, Docker, SQLite disk, health check `/up`,
  `SESSION/CACHE/QUEUE = database`, **no `BROADCAST_*`, no `REDIS_*`, no worker service**.
- `deploy/supervisord.conf` runs exactly three programs: `nginx`, `php-fpm`,
  `scheduler` (`artisan schedule:work`). **No `queue:work`, no WebSocket server.**
- `docs/RENEWAL_EMAIL_PLAN.md:77`: *"no `queue:work` is running — queued notifications
  strand silently"*.
- `Dockerfile` does compile `pcntl`, which would matter if long-running workers were
  ever added to that image.

### 8.4 Verdict on a persistent WebSocket / Reverb process

**As currently configured, neither deploy target can host a persistent Reverb/WebSocket
process:**

- Hostinger shared: documented as having no persistent workers; the only sanctioned
  mechanism is a per-minute cron with a 50-second budget; no supervisor, no systemd,
  no port exposure for a websocket listener.
- Render/Docker: supervisord is written for nginx + php-fpm + scheduler only, the
  nginx config has no `Upgrade`/`Connection` websocket proxy, and `render.yaml` exposes a
  single web service with one health-checked port.

Therefore realtime transport cannot be assumed. Three viable directions exist and the
choice is a prerequisite, not an implementation detail:

1. **Hosted relay** (Pusher / Ably / a managed Laravel-Redis broadcaster) — needs only
   `BROADCAST_CONNECTION` + credentials; no local process. Works on Hostinger as-is.
2. **Reverb on a host that allows long-running processes** (the Render Docker target,
   or Hostinger VPS instead of shared) — requires supervisord + nginx upgrade proxy
   entries + `routes/channels.php`.
3. **Stay HTTP** — short-interval presence polling or long-polling against
   `POST /api/invites/presence`; no new infrastructure, but higher latency and more
   requests.

This audit does not pick one; §9 records what each option would require.

---

## 9. Recommended Architecture

Grounded strictly in the findings above. **Nothing here is implemented yet.**

1. **Keep the invite system as the membership source of truth.**
   `cemetery_collaborators` already models membership, role (`editor`/`viewer`),
   status and `last_seen_at`. Realtime presence should read/write **that same table**
   (or a thin session table that references it), not a parallel user list. The
   existing `InviteController::heartbeat()` and `serialize()` stay the compatibility
   surface so current UI behaviour does not change.
2. **Separate "who is here" from "what changed" — and touch neither map state.**
   - *Presence* (who is online, where their cursor is) is ephemeral, per-cemetery,
     and can be delivered however the transport allows.
   - *Map data* stays on the existing 8 s poll with its `dirtyPlotIdsRef` /
     `connectionsDirtyRef` / `pollOriginRef` guards (`EngineerWorkspacePage.tsx:1910-1936`).
     No new channel may call `setPlots` / `setConnections`. If broadcast-driven map
     updates are ever wanted, they should at most **trigger the existing `sync()`**
     (i.e. the same code path as `himlayan_plots_updated` at line 5572-5575), which is
     already a no-op when nothing changed.
3. **Broadcast transport must be chosen against §8.4 before any code is written.**
   - If Hostinger shared stays the production target → **hosted relay (option 1)** or
     **HTTP (option 3)**. Reverb is not deployable there today.
   - If Render/Docker becomes the target → Reverb (option 2) becomes viable with
     supervisord + nginx changes.
   The abstraction boundary should be Laravel's broadcasting contract
   (`ShouldBroadcast` + channel auth) so the driver can be swapped by changing
   `BROADCAST_CONNECTION` alone.
4. **Channel authorization is per-cemetery and must be server-side.**
   A private/presence channel keyed on `cemetery_id` must verify the subscriber is an
   `accepted` collaborator for that cemetery **or** has the engineer/super_admin role —
   this requires a new `routes/channels.php` (none exists today) and closes the gap
   documented in §2.2/§12.
5. **Cursor/viewport observation goes into `MapEventsCapture`**
   (`EngineerWorkspacePage.tsx:1527-1826`), throttled client-side (Leaflet fires
   `mousemove` continuously), and viewport state from `moveend`/`zoomend`
   (`useMapZoom`, `MapCoordsReadout`). Both are already-attached listener patterns
   with correct cleanup, so this adds no new overlay and no layout change.
6. **Avatar identity: fix resolution first, colour second.**
   Run collaborator avatars through the existing `resolveAvatarUrl()`/
   `display_avatar_url` logic (`AccountMenu.tsx:55-88`) and include
   `display_avatar_url` in `InviteController::serialize()` — this is a bug fix, not a
   redesign. Profile ring colour must be introduced as **new data** (§11) or a
   deterministic hash of `user.id`; there is no existing colour to reuse (§4).
7. **Render surfaces stay where they are.** Presence indicators continue to live in the
   existing avatar stack and invite popover (`Navbar.tsx:591-826`); any new banner goes
   in the `hud` slot of `WorkspaceLayout` (`WorkspaceLayout.tsx:125-127`), which exists
   for exactly that purpose. No new absolute-positioned elements in the page
   (per `AGENTS.md`).
8. **Add a feature flag before enabling anything.** Follow the existing pattern
   (`FeatureService::isEnabled("feature.…")` + `EnsureFeatureEnabled` middleware, plus
   a `tool.engineer.*` entry if it is workspace-specific) so realtime can be switched
   off from Settings without a deploy. Remember: **missing row = enabled**
   (`FeatureService::isEnabled` → `Setting::get($key, '1')`), so the seeder must write
   an explicit `'0'` row if it should ship disabled.

---

## 10. Files That Need Modification

Nothing below has been modified. Listed as the anticipated change set.

### Backend (PHP)

| File | Why |
| --- | --- |
| `routes/web.php` | Register new presence/session endpoints (and/or `Broadcast::routes()`); add `role:`/`feature:` middleware to the existing `/api/invites*` block at lines 372-377 |
| **new** `routes/channels.php` | Channel authorization — file does not exist; must be registered in `bootstrap/app.php` |
| `bootstrap/app.php` | Register the channels file / broadcasting routes (currently only web, commands, `/up` — lines 8-13) |
| **new** `config/broadcasting.php` (and `config/reverb.php` if Reverb) | Both absent; today the framework vendor default with `BROADCAST_CONNECTION=log` applies |
| `app/Http/Controllers/Api/InviteController.php` | `heartbeat()` gains session semantics; `serialize()` must expose `display_avatar_url` (line 240) and any profile colour |
| `app/Models/CemeteryCollaborator.php` | New constants / relations for sessions if presence is tracked per session |
| **new** `app/Models/…` | A workspace-session / presence model if §11 option (a) is taken |
| `database/seeders/SettingSeeder.php` | Explicit `feature.*` row for the new realtime feature (missing row defaults to enabled) |
| `app/Models/User.php` | Only if a persistent `profile_color` column is added (§11 option (a)) |

### Frontend (TypeScript/React)

| File | Why |
| --- | --- |
| `resources/js/Components/Engineer/Navbar.tsx` | Owns `fetchCollaborators` (192-209), the 45 s heartbeat (261-268), the `Collaborator` interface (13-23) and all avatar rendering (591-826) — the only surface for presence UI |
| `resources/js/Pages/Engineer/EngineerWorkspacePage.tsx` | `MapEventsCapture` (1527-1826) for cursor/viewport observation; `map` state (1838); the `hud` slot content (6399+) for any banner |
| `resources/js/types/inertia.d.ts` | `AuthUser` (4-21) if a profile colour / corrected avatar fields are added |
| `resources/js/types/index.ts` | No collaborator/presence type exists today — the `Collaborator` interface should move here so it is shared rather than module-local |
| `resources/js/constants/geo.ts` | Presence/cursor throttle constants next to `COLLAB_POLL_INTERVAL_MS` (line 55) |
| `resources/js/lib/workspaceMerge.ts` | Only if presence is kept separate from the merge rules (expected: **no change**) |
| **new** `resources/js/hooks/useWorkspacePresence.ts` (or similar) | Extract today's inline invite/presence state out of `Navbar.tsx` — optional, purely structural |

### Build/tooling coupling (easy to miss)

- Any **new** file under `resources/js` must be added to the `lint` script in
  `package.json` to be linted at all (the script is an explicit file list run with
  `--max-warnings 0`), and the `files` array in `eslint.config.js` if it needs the
  geometry-literal rule block. Both must stay in sync with files that exist
  (per `AGENTS.md`).
- `npm run typecheck` (`tsc --noEmit`, no `any`, no `!`) must stay clean.

### Deployment config

| File | Why |
| --- | --- |
| `.env.hostinger.example` | `BROADCAST_CONNECTION=log` (line 51) would need real credentials for a hosted relay, or Reverb keys |
| `deploy/entrypoint.sh` | Line 33 `BROADCAST_CONNECTION` default |
| `render.yaml` | Would need `BROADCAST_*`/`REDIS_*` and a worker service for Reverb |
| `deploy/supervisord.conf` | Would need a `reverb:start` program (currently nginx + php-fpm + scheduler only) |
| `deploy/nginx.conf` | No `Upgrade`/`Connection` websocket proxy block exists |
| `Dockerfile` | Already compiles `pcntl`; would need to expose/allow the Reverb port |
| `docs/HOSTINGER_DEPLOY.md`, `docs/DEPLOY_CHECKLIST.md`, `DEPLOYMENT_READINESS.md` | All currently assert "no websockets"; must be updated together with whatever is chosen |

---

## 11. Database Changes Required

**No realtime tables exist.** Verified: no migration or model matching `presence`,
`workspace_session`, `realtime`, `ws_`, `socket` or `heartbeat` (grep over
`database/migrations` and `app/Models`).

### Existing tables that could support workspace sessions

| Table | Model | Assessment |
| --- | --- | --- |
| **`cemetery_collaborators`** (`2026_10_01_000011`) | `App\Models\CemeteryCollaborator` | **The membership + presence primitive.** Already has `last_seen_at`, `user_id`, `cemetery_id`, `role`, `status`. Correct place for *membership-level* online/offline. One row per (cemetery, user) — cannot express "two tabs open" or cursor identity on its own. |
| **`sessions`** (`0001_01_01_000000:50-57`) | none (raw `DB::table`) | Laravel session store only (`SESSION_DRIVER=database`). Technically contains `user_id`, `ip_address`, `user_agent`, `last_activity` and *could* derive a coarse "is logged in" signal, but it is not scoped to a cemetery, has no model, and coupling presence to the session table would leak auth lifecycle into the UI. Not recommended. |
| **`activity_logs`** (`2026_10_01_000019`) | `App\Models\ActivityLog` | Audit trail. Wrong granularity and already used for `CREATE_INVITE` / `ACCEPT_INVITE` / `REVOKE_INVITE`. |
| **`notifications`** (`2026_10_01_000021`) | `App\Models\UserNotification` | Custom in-app bell schema. Unrelated. |
| **`users`** (`0001_01_01_000000`) | `App\Models\User` | Has `last_login_at` (line 26) — written only by `LoginRequest.php:92` / `GoogleAuthController.php:183`, read by Admin metrics. **Not** presence. No colour column. |

### Proposed additive changes (not yet made)

**Option (a) — session-level presence (supports multi-tab + cursor identity):**

- New table, e.g. `workspace_sessions`: `id`, `cemetery_id` (indexed), `user_id`
  (indexed), `session_key` (client-generated, unique), `role` (`editor`/`viewer`),
  `cursor_lat`, `cursor_lng`, `zoom`, `viewport_bounds`, `is_editing`,
  `last_seen_at` (indexed), timestamps + a TTL sweeper.
- Optional: `users.profile_color` (string, nullable) if persistent identity colours are
  preferred over a deterministic hash.

**Option (b) — no new table:** keep all presence in
`cemetery_collaborators.last_seen_at` and carry cursor/viewport **only** in the
broadcast payload (ephemeral, never persisted). Smallest schema change; loses
per-tab identity and restarts cursor state on refresh.

**Either way:**

- No existing migration needs to be altered; all changes are **additive new
  migrations**, matching the repo's `2026_10_01_0000NN_*.php` naming.
- `cemetery_collaborators` already uses enum columns for `role`/`status`; if those enums
  ever change, they **must** go through
  `app/Support/Migrations/RebuildsEnumCheck` — never raw `->enum()->change()`
  (Postgres gotcha in `AGENTS.md`). Adding a *new* table avoids that entirely.
- Target DBs to keep working: **SQLite** (local/Render), **Postgres 15**
  (docker-compose), **MySQL 8** (Hostinger + CI `mysql` job). Prefer portable column
  types; the repo already supports all three.

---

## 12. Security/Authorization Requirements

These are gaps in the **current** system that realtime work must not inherit or widen.

1. **No channel authorization exists.** `routes/channels.php` is absent, so any
   broadcasting setup must introduce it and default-deny. A channel must verify:
   `cemetery_collaborators` has an `accepted` row for `(cemetery_id, user_id)`, **or**
   `$user->role` is `engineer`/`super_admin`.
2. **`/api/invites*` has no `role:` and no `feature:` middleware**
   (`routes/web.php:372-377`). Any authenticated account — including `cemetery_admin` — can list,
   create, accept and revoke invites for **any `cemetery_id` it names**. Realtime must
   not copy that pattern.
3. **`InviteController::destroy()` performs no ownership check**
   (`InviteController.php:82-102`): it looks the row up by id and revokes it, with no
   verification that `$request->user()` is the inviter, an admin, or even associated
   with that cemetery.
4. **Collaborator roles are never enforced.** `ROLE_EDITOR` / `ROLE_VIEWER` are
   referenced only by the model and the `in:editor,viewer` validation string
   (`InviteController.php:48`). No write endpoint checks `viewer`. A viewer can edit the
   map today. Realtime must decide and enforce this server-side.
5. **There is no cemetery-level authorization at all.** `CemeteryCollaborator` is
   referenced only in `InviteController`, `routes/web.php:150` and one test — map write
   endpoints are gated solely by `feature_for_role:map_editor` (role-level, not
   cemetery-level). Any engineer can read/write any cemetery by passing its
   `cemetery_id`. Presence/broadcast scoped to `cemetery_id` must not be treated as if
   it were already enforced elsewhere.
6. **Role mismatch on invite acceptance.** `accept()` requires only `auth`
   (`InviteController.php:112-114`), but `/engineer/workspace` requires
   `role:engineer,silent`. An `cemetery_admin` account can accept an invite and then get 403 on the
   workspace. Realtime join must apply the same rule as the page.
7. **Presence leaks PII to any authenticated caller.** `GET /api/invites` returns names,
   emails, avatars and `is_online` for a cemetery the caller need not be a member of.
   Broadcast payloads must be minimal (id, display name, colour, cursor) and the
   subscription must be authorized first.
8. **Heartbeat endpoint is unthrottled.** `POST /api/invites/presence` has no
   `throttle:` middleware (other endpoints do, e.g. `throttle:google-auth` at
   `routes/web.php:388`) and does a write on every call. If the interval is ever
   shortened for snappier presence, add a throttle.
9. **CSRF/session model.** `/api/*` is in the `web` group (`routes/web.php:177`), so
   cookies + XSRF protect it (`bootstrap.ts:12-18`). A websocket handshake that bypasses
   this must re-authenticate from the session cookie in the channel definition — never
   trust a client-supplied `user_id` or `cemetery_id`.
10. **Feature-flag semantics.** Missing `settings` row = **enabled**
    (`FeatureService::isEnabled` → `Setting::get($key, '1')`), and `feature:` middleware
    `abort(404)`s when disabled. Ship an explicit row if realtime should default off.
11. **Activity logging is the established trail.** `ActivityLog::record()` is already
    used for `CREATE_INVITE` / `ACCEPT_INVITE` / `REVOKE_INVITE` — realtime join/leave
    and any new privileged endpoint should follow suit (module `Collaboration`).

---

## 13. Risks and Compatibility Concerns

1. **The workspace page is 9,854 lines in one component.** Any hook or state added to
   `EngineerWorkspacePage.tsx` increases re-render surface for the whole editor. Keep
   realtime state isolated (separate hook, memoized, no context that the plot tree
   subscribes to).
2. **Navbar is 1,093 lines and already owns three concerns** (invite UI, heartbeat,
   notifications). Adding presence there without extraction risks further coupling;
   extracting is optional and must not change behaviour.
3. **The 8 s poll must not be disturbed.** It has carefully-tuned guards
   (`dirtyPlotIdsRef`, `pendingTempIdsRef`, `connectionsDirtyRef`, `pollOriginRef`,
   drag suppression at line 5601, `document.hidden` at 5604, `visibilitychange`
   restart at 5698-5706). A broadcast that calls `setPlots` would reintroduce the
   mid-edit clobbering bug documented at `EngineerWorkspacePage.tsx:1910-1921`.
4. **Avatar resolution is currently wrong for collaborators** (§3): raw
   `users.avatar` used as `src` with no `/storage/` prefix and no Google fallback, and
   `serialize()` omits `display_avatar_url`. Fixing this is safe and additive but *is* a
   visible change — flag it deliberately.
5. **`handleAvatarChange` in the Navbar does not persist** (`Navbar.tsx:270-282`).
   Any "avatar + colour" work should not assume that flow saves.
6. **Presence timing is loose:** 45 s write cadence against a 90 s window means up to
   ~2 min 15 s of stale "online", and it is evaluated only when a viewer's own timer
   runs. `/engineer` home has no heartbeat at all (`Navbar.tsx:262` +
   `EngineerHomeScreen.tsx:495`).
7. **"Lead Owner" is hard-coded** (`Navbar.tsx:778`) and the current user's online dot
   is unconditional (`Navbar.tsx:607`) — real presence data will make these visibly
   inconsistent unless addressed.
8. **Zero test coverage for the invite API.** Only
   `tests/Feature/UserInviteFlowTest.php:272-283` touches `CemeteryCollaborator`, and it
   asserts only the `/invite/{token}` → 301 redirect. Any behavioural change needs new
   tests; the suite is currently **536 passing** via `/usr/bin/php artisan test`.
9. **Deployment/docs drift already exists** (§8.2): `docs/HOSTINGER_DEPLOY.md` describes
   a different pipeline than `.github/workflows/deploy.yml` actually runs, and it claims
   `migrate --force` which the workflow does not execute. Adding realtime instructions to
   these docs without reconciling them will compound the drift.
10. **Two deploy targets coexist** (`deploy.yml` for Hostinger, `render.yaml` for Docker)
    with different DBs (MySQL vs SQLite) and different process models. Any realtime
    choice must work on both, or the pipeline must be narrowed first
    (`docs/CLEANUP_AUDIT.md:440` already flags this ambiguity).
11. **Lint script coupling:** a new TS file is not linted unless added to the explicit
    file list in `package.json` `lint`, and `eslint.config.js`'s `files` array must stay
    consistent. Easy to forget; CI gates on `npm run lint` → `typecheck` → `build`.
12. **Collaborator invite emails are never sent** — `store()` only writes the row. Do
    not build realtime notification on the assumption that an invite email exists.
13. **Cache invalidation points** exist for the map list only
    (`InviteController::CEMETERY_MAP_CACHE_KEY`, busted on store/destroy/accept). Presence
    should not go through that cache; `FeatureService`'s 1 h cache
    (`features.config`) also matters if a flag gates realtime.

---

## 14. Recommended Implementation Order

Each step is independently verifiable and leaves the existing UI/behaviour intact.

1. **Settle the transport decision** against §8.4 (hosted relay / Reverb on a
   process-capable host / stay on HTTP). Everything below is blocked on this.
2. **Characterize the current behaviour with tests** — cover
   `GET/POST/DELETE /api/invites*`, `POST /api/invites/presence`, `is_online`
   computation around the 90 s window, and the `accept()` expiry/email checks. The
   suite currently has no coverage here beyond a 301 redirect.
3. **Close the authorization gaps first** (§12 items 2, 3, 4, 6): add `role:` /
   `feature:` middleware to `/api/invites*`, ownership check in `destroy()`, and a
   documented policy for `editor` vs `viewer`. These are prerequisites for putting a
   channel in front of the same data.
4. **Add the feature flag** (`feature.*` + explicit seeded row) so realtime can ship
   dark.
5. **Fix avatar resolution** (§3) — include `display_avatar_url` in
   `InviteController::serialize()` and route collaborator images through
   `resolveAvatarUrl()`. Small, visible, and independent of realtime.
6. **Introduce identity colour** — new migration per §11 (or the deterministic-hash
   alternative), surfaced through `serialize()` and `AuthUser`. Still no UI change.
7. **Schema + channel auth** — the §11 option (a) table (or none, for option (b)), plus
   a new `routes/channels.php` registered in `bootstrap/app.php`, with the
   cemetery-membership check from §12 item 1.
8. **Broadcasting plumbing** — `config/broadcasting.php` (+ `reverb.php`), env keys in
   `.env.hostinger.example` / `deploy/entrypoint.sh` / `render.yaml`, and the process
   changes listed in §10 if Reverb is chosen (supervisord program, nginx upgrade proxy).
9. **Presence transport** — replace the *delivery* of presence while keeping
   `POST /api/invites/presence` and `serialize()`'s `is_online` contract intact, so
   `Navbar.tsx` keeps working unchanged if the socket is down (graceful fallback to the
   45 s poll).
10. **Cursor/viewport observation** — one throttled effect inside `MapEventsCapture`
    (`EngineerWorkspacePage.tsx:1527-1826`) publishing to the channel; render remote
    cursors as a Leaflet pane inside the existing `map` slot. **No writes to `plots` or
    `connections`.**
11. **Presence UI** — only inside the existing avatar stack / invite popover
    (`Navbar.tsx:591-826`) and, if a banner is wanted, the `hud` slot
    (`WorkspaceLayout.tsx:125-127`). No new absolute-positioned elements.
12. **Guard the 8 s poll** — if broadcast-driven data refresh is wanted, wire it to
    re-run the existing `sync()` (`EngineerWorkspacePage.tsx:5600-5684`) rather than
    replacing merge logic, and re-verify the dirty/drag/hidden guards.
13. **Update the docs that currently assert "no websockets"** —
    `docs/HOSTINGER_DEPLOY.md`, `docs/DEPLOY_CHECKLIST.md` step 12, and
    `DEPLOYMENT_READINESS.md:343` — and reconcile the deploy-pipeline drift noted in
    §8.2 while touching them.
14. **Add every new TS file to the `lint` script and, where applicable,
    `eslint.config.js`**, then run `npm run lint`, `npm run typecheck`, `npm run build`
    and `/usr/bin/php artisan test`.

---

*Generated as a read-only audit. No implementation, no schema changes, no UI changes,
no dummy data.*
