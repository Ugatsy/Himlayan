# Dashboard Audit & Specification — Admin Dashboard & Cemetery Admin Dashboard

> **Status:** AUDIT / SPECIFICATION ONLY. **No dashboard code, route, schema, or business logic was changed to produce this document.**
> **Scope:** `Admin/DashboardPage` (`/admin/dashboard`) and `Cemetery Admin/RccDashboardPage` (`/cemetery-admin/dashboard`), their single shared data endpoint `GET /api/dashboard`, the surrounding RBAC/feature-flag layer, and company/cemetery scoping.
> **Method:** every number in both dashboards was traced from the JSX render site → the HTTP call → the controller method → the Eloquent model/scope → the SQL/column. Claims below cite `file:line`.
> **Companion docs:** `docs/CONTRACT_WORKSPACE_FLOWS.md`, `docs/CEMETERY_ADMIN_CONTRACT_PLOT_FLOW.md`, `docs/system-context.md`, `SECURITY.md`, `docs/CLEANUP_AUDIT.md`.

---

## Table of Contents

- [A. Executive Summary](#a-executive-summary)
- [B. Current Admin Dashboard](#b-current-admin-dashboard)
- [C. Recommended Admin Dashboard](#c-recommended-admin-dashboard)
- [D. Current Cemetery Admin Dashboard](#d-current-cemetery_admin-dashboard)
- [E. Recommended Cemetery Admin Dashboard](#e-recommended-cemetery_admin-dashboard)
- [F. Dashboard "Needs Attention" Design](#f-dashboard-needs-attention-design)
- [G. Real Data and Calculation Audit](#g-real-data-and-calculation-audit)
- [H. Role and Access Separation](#h-role-and-access-separation)
- [I. Company/Cemetery Scoping](#i-companycemetery-scoping)
- [J. Dashboard UX Structure](#j-dashboard-ux-structure)
- [K. Quick Actions](#k-quick-actions)
- [L. Charts and Trends](#l-charts-and-trends)
- [M. Empty, Loading, and Error States](#m-empty-loading-and-error-states)
- [N. Performance Considerations](#n-performance-considerations)
- [O. Final Recommended Dashboard Blueprint](#o-final-recommended-dashboard-blueprint)
- [P. Implementation Priority](#p-implementation-priority)
- [Appendix 1 — Data Source Reference](#appendix-1--data-source-reference)
- [Appendix 2 — Contract Status & Next-Action Matrix](#appendix-2--contract-status--next-action-matrix)

---

# A. Executive Summary

## A.1 What the Admin dashboard is today

`GET /admin/dashboard` renders `Admin/DashboardPage` inside `AdminLayout`. It performs **exactly one** API call — `GET /api/dashboard` — and turns the response into **4 KPI cards, 2 charts, and a 5-row audit table** (`resources/js/Pages/Admin/DashboardPage.tsx:28`, `:79-198`).

Its data payload comes entirely from `app/Http/Controllers/Api/DashboardController.php:16-45`, a 30-line controller with **10 metrics and no auth logic**:

```
totalPlots, availablePlots, occupiedPlots, fullPlots, occupancyRate,
totalRevenue, pendingInquiries, activeContracts, completedBurials,
scheduledBurials, recentActivity[10]
```

**Reality check:** of the 4 KPI cards, **1 is a hardcoded literal** (`12`), 2 have magic-number fallbacks that replace a legitimate `0` with a fake value (`80`, and `25000` inside the chart), and only 2 are fully real. The "Revenue & Collection Projection" line chart is **6 of 7 points fabricated** (`DashboardPage.tsx:57-62`). The donut chart has a permanently-empty "Reserved" slice because it reads `stats.reservedPlots`, which the controller never returns (`DashboardPage.tsx:52` vs `DashboardController.php:29-44`).

There is **no user management statistic, no role breakdown, no account-health state, no system configuration status, and no administrative alert anywhere on the Admin dashboard** — despite `/admin/users`, `/admin/audit`, `/admin/control-panel`, and `/admin/settings` all existing and all being fully functional pages with rich, already-available data.

## A.2 What the Cemetery Admin dashboard is today

`GET /cemetery-admin/dashboard` renders `Cemetery Admin/RccDashboardPage` inside `CemeteryAdminLayout`. It performs **4 parallel API calls** (`RccDashboardPage.tsx:43-48`): `/api/dashboard`, `/api/inquiries`, `/api/burials`, `/api/contracts`.

It shows a decorative welcome banner, **4 KPI cards**, and a **tabbed "Needs Attention" panel** with 4 tabs (Contracts / Inquiries / Burials / Activity).

The Cemetery Admin work-queue concept is genuinely good and the **server already computes exactly the right data**: `/api/contracts` attaches `next_action` (from `ContractWorkspaceService::computeNextAction`, `app/Services/ContractWorkspaceService.php:336-452`), `can_renew`, `renewal_available_at`, and `renewal_fee` per contract (`ContractController.php:64-81`). The dashboard displays a `NextActionBadge` (`RccDashboardPage.tsx:329`) and a status-chip breakdown. **The good news is the data is right. The bad news is almost everything else on the page is decoration or a client-side re-count of an unbounded payload.**

## A.3 Major differences between the two dashboards

| Dimension | Admin | Cemetery Admin |
|---|---|---|
| API calls per load | 1 | 4 |
| Data endpoint | `GET /api/dashboard` (shared) | `GET /api/dashboard` + 3 operational endpoints |
| Charts | 2 (one 86% fabricated) | 0 |
| Work queue | None | Yes (Contracts / Inquiries / Burials / Activity tabs) |
| Uses server-computed `next_action` | No | Yes |
| Hardcoded metrics | `12`, `80`, `25000`, 6 fake revenue points | `'12,500'`, `v1.2` |
| Real financial figure | Yes (`Payment::sum`) | Yes (same figure, fake fallback) |
| Notification bell (real, per-user) | Yes (`AdminLayout.tsx:66-80`) | Yes (`CemeteryAdminLayout.tsx:68-81`) |
| Nav filtering by role/feature flags | **None** (`AdminLayout.tsx:219` is a no-op alias) | Real (`CemeteryAdminLayout.tsx:223-234`) |
| Layout role label | Hardcoded `"Role: Administrator"` (`:343`) | Hardcoded `"Role: Cemetery Admin Staff"` (`:358`) |

## A.4 Does the implementation properly separate Admin from Cemetery Admin?

**Partially. Separation is real at the route layer, absent at the API layer.**

**What is correct (do not change):**
- `routes/web.php:116` — the entire `/admin/*` group is `role:super_admin`.
- `routes/web.php:132` — the entire `/cemetery-admin/*` group is `role:cemetery_admin`.
- `EnsureUserRole.php:25` uses strict `in_array($user->role, $roles, true)` — **super_admin does NOT inherit `/cemetery-admin/*`, and cemetery_admin does NOT inherit `/admin/*`.** There is no implicit hierarchy. This is a good design; keep it.
- `AdminLayout.tsx:210-217` nav contains only `/admin/*` + `/profile`. `CemeteryAdminLayout.tsx:214-221` contains only `/cemetery-admin/*` + `/profile`. **Zero cross-nav link leakage.**
- `app/Services/PostLoginRedirector.php:41-52` sends engineer → `/engineer`, cemetery_admin → `/cemetery-admin/dashboard`, super_admin → `/dashboard` → `/admin/dashboard`.

**What is broken:**
- **`GET /api/dashboard` has NO role check.** It is gated only by `feature_for_role:dashboard` (`routes/web.php:243`) → `FeatureService::roleCan($role, 'dashboard')` → `Setting::get("role.{$role}.dashboard", '1')`. Because `MATRIX_ROLES = ['cemetery_admin']` (`FeatureService.php:75`), `SettingSeeder` seeds only `role.cemetery_admin.*`, and `isEnabled()` **defaults to enabled** (`FeatureService.php:138`) — `role.engineer.dashboard` is **unseeded, fail-open, and unwritable via `FeatureController::isKnownFlag` (`:69-75`)**. Net effect: **an `engineer` account can read org-wide `Payment::sum('amount')` and 10 raw audit-log rows.** The Admin dashboard's own data source is not Admin-only.
- **`AdminLayout.tsx:219`: `const filteredNavItems = navItems;`** — the variable name promises role filtering that does not exist. `AdminLayout` never reads `user.role` at all. Admin safety rests 100% on route middleware, with zero frontend defense-in-depth (CemeteryAdminLayout has genuine gating — the asymmetry is undocumented, and `docs/system-context.md:190` incorrectly claims AdminLayout has "role/module-filtered nav").
- **Cemetery Admin and Admin consume the identical `/api/dashboard` payload.** Admin sees `totalRevenue`, `activeContracts`, `occupancyRate`; Cemetery Admin sees `totalRevenue`, `activeContracts`. This is exactly the "one generic dashboard with different labels" shape the brief says to avoid — currently they are two different UIs over one shared, unscoped, un-authorized metric bundle.

## A.5 Major problems found

**P0 — actively misleading output**
1. `DashboardPage.tsx:116` — "Staff Access" KPI is the literal `12`. Never changes.
2. `DashboardPage.tsx:57-62` — 6 of 7 revenue chart points are literals (`15000, 22000, 35000, 28000, 42000, 38000`).
3. `RccDashboardPage.tsx:184` — `|| '12,500'` fabricates ₱12,500 of collections on a fresh install with zero payments.
4. `DashboardPage.tsx:83` `|| 80` and `:63` `|| 25000` — `||` smashes a legitimate `0` into a fake value. `??` is required.
5. `DashboardPage.tsx:52` reads `stats.reservedPlots` — **never returned by the API** → permanent 0-value legend row.
6. `DashboardController.php:39` `activeContracts = whereNotIn('status', ['draft','cancelled'])` includes `for_plot_assignment` (contracts with **no plot assigned and no money collected**) and is labelled "Active Deeds registered" / "deeds registered". It also contradicts the Cemetery Admin page's own work-queue definition (`status !== released && !== cancelled`, `RccDashboardPage.tsx:216`). Same word, two meanings.
7. `DashboardPage.tsx:84` and `RccDashboardPage.tsx:170` — hardcoded "Sections A - D Active" prose. Unverifiable, and will be wrong the moment a Section E is mapped.

**P0 — authorization / correctness**
8. `/api/dashboard` reachable by `engineer` (see A.4).
9. `RccDashboardPage.tsx:43-48` — a single `Promise.all` of 4 requests. If **any one** flag is off (e.g. `role.cemetery_admin.inquiries = '0'` → 403), the `catch` at `:62` swallows it and the **entire Cemetery Admin dashboard renders with `stats === null`**, which then triggers the fake `'12,500'` fallback and empty work queues. This is a real production failure mode, not a theoretical one.
10. Neither page has an error state. `DashboardPage.tsx:32-34` and `RccDashboardPage.tsx:62-66` only `console.error`.

**P1 — missing operational/admin value**
11. Admin dashboard has **zero** user/account/security/configuration data despite all of it existing.
12. Cemetery Admin dashboard has **no payment queue, no renewal queue, no plot-assignment queue, no permit queue, no installment queue** — all derivable from existing columns and the server's own `next_action`.
13. `RccDashboardPage.tsx:432-437` — the "Convert" button on an inquiry navigates to `/cemetery-admin/contracts`, not to the inquiry's convert action (`POST /api/inquiries/{inquiry}/create-contract`). The CTA does not do what it says.
14. `RccDashboardPage.tsx:384` — burials table prints `b.plot_id` (a raw ULID like `plt-01J…`) under a column headed "Plot". Should be `b.plot?.plot_number`.
15. `RccDashboardPage.tsx:378` — the "Scheduled Interments" table shows `burials.slice(0,5)` **regardless of status**, so completed/cancelled rows appear under a "Scheduled" heading.
16. `RccDashboardPage.tsx:424` — the inquiries list shows **all** statuses, not the pending ones the section is about.
17. `RccDashboardPage.tsx:151` — "reviewed & resolved" counts only `status === 'completed'`. The enum is `pending|contacted|approved|rejected|completed|closed` (migration `:34`) — `contacted`, `approved`, `rejected`, `closed` are all invisible, so this label under-reports by 4 of 6 resolved states.

**What already works correctly — document, do not rewrite**
- `Plot::scopeWherePlotStatus` (`app/Models/Plot.php:318-361`) derives occupancy from **live contract relationships** via a correlated subquery, deliberately ignoring the denormalized `plots.status` cache. This is the authoritative occupancy logic in the codebase. Use it; do not re-derive.
- `Payment::sum('amount')` for lifetime collections is a real, defensible figure.
- `/api/inquiries` already applies ticket semantics — `whereDoesntHave('contract')` (`InquiryController.php:56-59`), so converted inquiries correctly leave the queue.
- `ActivityLog` is a bespoke but genuinely solid audit store: 16 modules, 49 distinct actions, indexed `risk_level`, `module+action` composite index, and a documented "never auto-prune" policy (`ActivityLog.php:28-36`).
- The `next_action` cascade in `ContractWorkspaceService::computeNextAction` is a well-designed, single-source-of-truth workflow engine. All 8 keys are already routed in `ContractWorkspace.tsx:211-220`.
- `/api/assign-plot/stats` (`AssignPlotController.php:433-480`) already returns total/unassigned/assigned/verified plus per-import-batch breakdown — a ready-made plot-assignment backlog source.
- `UsersPage.tsx:331-339` `statusBadge()` already implements the correct 3-state account model (Suspended / Pending first login / Active). Reuse it rather than inventing a fourth definition.
- Per-role, per-user notifications (`UserNotificationController.php:14-30`) are correctly scoped to `$request->user()->id` with a real `unread_count`.

## A.6 Major opportunities

- **One authoritative metrics endpoint per role** (`GET /api/admin/dashboard`, `GET /api/cemetery-admin/dashboard`) with real role checks, server-side aggregation, and no dependence on the frontend to count anything.
- **Turn `next_action` into a real action queue.** The server already ranks the single next step for every contract. Grouping contracts by `next_action.key` gives Cemetery Admin eight precise, pre-prioritised work queues for free — with zero new business logic.
- **Surface the audit store as the Admin's primary asset.** `risk_level='high'` events, `ACCESS_DENIED` counts, failed logins, pending user invites, unconfigured settings — all already queryable, none currently on the dashboard.
- **Delete both charts until they can be real.** Replace the donut with a capacity table and the fake revenue line with a `GROUP BY` aggregation or nothing at all.
- **Give both dashboards real loading / empty / error states** so a flag-off or a network failure can never again masquerade as "zero records" plus a fake ₱12,500.

---

# B. Current Admin Dashboard

**Route:** `routes/web.php:118-119` → `Inertia::render('Admin/DashboardPage')`, inside `Route::prefix('admin')->middleware(['auth','verified','role:super_admin'])` (`:116`).
**Layout:** `AdminLayout` (`DashboardPage.tsx:203`).
**Data:** one call, `window.axios.get('/api/dashboard')` (`DashboardPage.tsx:28`), gated by `auth` + `feature_for_role:dashboard` (`routes/web.php:243`).
**Backend:** `DashboardController::show()` — `app/Http/Controllers/Api/DashboardController.php:16-45`.

## B.1 Item-by-item inventory

| # | Item | Current Display | Data Source | Real/Dynamic? | Purpose | Keep/Change/Remove |
|---|------|------------------|-------------|---------------|---------|--------------------|
| 1 | Header eyebrow | `"Administrator Overview"` (`:70-72`) | Hardcoded string | **No** | Branding | Keep |
| 2 | Page title | `"Admin Dashboard"` (`:74-75`) | Hardcoded string | No | Branding | Keep |
| 3 | KPI 1 — Total Mapped Plots | `stats.totalPlots`, fallback `80` (`:83`) | `Plot::count()` — `DashboardController.php:18`. SoftDeletes honoured (no trashed rows). Global, no cemetery filter | **Yes, but fallback lies** | Park size | **Change** — `?? 0`, drop fallback |
| 4 | KPI 1 sub-label | `"Sections A - D Active"` (`:84`) | **Hardcoded prose** | **No** | Context | **Remove** — unverifiable; will be wrong for Section E |
| 5 | KPI 2 — Occupancy Rate | `stats.occupancyRate`, fallback `0` (`:94`) | `round((occupied+full)/total*100)` — `DashboardController.php:25-27` over `Plot::whereOccupied()` / `whereFull()` / `count()`. Authoritative (live contracts) | **Yes** | Utilisation | **Keep, relabel** — it is *plot* utilisation, not slot occupancy (see §G.4) |
| 6 | KPI 2 sub-label | `"{n} Occupied / Reserved"` (`:95`) | `stats.occupiedPlots` only | **Misleading** | Context | **Change** — "Reserved" is not a value that exists anywhere in the schema |
| 7 | KPI 3 — Total Collections | `₱{stats.totalRevenue.toLocaleString()}` (`:105`) | `Payment::sum('amount')` — `DashboardController.php:23`. Lifetime, all cemeteries, includes renewals + payments on later-cancelled contracts | **Yes** | Finance | **Keep, relabel** — must say "lifetime, all cemeteries, incl. renewals" |
| 8 | KPI 3 sub-label | `"Logged Official Receipts"` (`:106`) | Hardcoded prose | No (but true) | Context | Keep |
| 9 | KPI 3 empty rendering | Optional-chained `?.toLocaleString()` (`:105`) | — | **Bug** — renders a bare `₱` with no number when `totalRevenue` is null | — | **Change** — use `?? 0` |
| 10 | **KPI 4 — Staff Access** | **Literal `12`** (`:116`) | **NONE — hardcoded in JSX** | **NO — FABRICATED** | — | **REMOVE AND REPLACE** with a real `users` count |
| 11 | KPI 4 sub-label | `"Active Admin / Cemetery Admin Accounts"` (`:117`) | Hardcoded prose describing a number that is not computed | **NO** | — | Remove with the card |
| 12 | Donut chart — "Park Capacity Overview" | 3-slice pie: Available / Reserved / Occupied (`:50-54`) | Available ← `Plot::whereAvailable()`, Occupied ← `Plot::whereOccupied()`, **Reserved ← `stats.reservedPlots` which the API never returns** | **2 of 3 real; "Reserved" permanently 0** | Visual | **Remove or rebuild** — a 3-slice donut with one dead slice is worse than a table |
| 13 | Line chart — "Revenue & Collection Projection (₱)" | 7 points, Jan→Jul (`:56-64`) | **Jan–Jun are literals** `15000/22000/35000/28000/42000/38000`; **Jul = `stats.totalRevenue \|\| 25000`** | **NO — ~86% fabricated** | Trend | **REMOVE.** `DashboardController` performs **no** monthly aggregation; no revenue-by-month query exists in the codebase |
| 14 | Chart rendering lib | `recharts` (`Components/Admin/DashboardCharts.tsx:2-12`), lazy-loaded in `<Suspense>` with a skeleton | n/a | n/a | Perf | Keep the component; it is clean and stateless — just feed it real data or don't mount it |
| 15 | Audit table title | `"System Security & Audit Logs"` (`:133-136`) | — | No | Framing | **Relabel** — it shows unfiltered, un-risk-sorted rows |
| 16 | Audit table — rows | `stats.recentActivity.slice(0,5)` (`:158`, `:179`) | `ActivityLog::orderByDesc('created_at')->limit(10)->get()` — `DashboardController.php:42`. **Unfiltered, unscoped, un-risk-sorted** — a routine `UPDATE_PROFILE` outranks a `risk_level='high'` `ACCESS_DENIED` | **Real but raw** | Recent activity | **Change** — surface high-risk first |
| 17 | Audit table — columns | Timestamp, Module, Action, User, Description (`:149-155`) | `created_at`, `module`, `action`, `user_email`, `description` | Real | Audit | **Change** — add `risk_level` (indexed, currently never displayed here) and drop `description` in favour of `attempted_url` for denials |
| 18 | "View Full Audit Trail" link | `router.visit('/admin/audit')` (`:138`) | Hardcoded path | n/a | Nav | Keep — correctly targets the existing page |
| 19 | Mobile audit cards | Duplicate of rows 16-17 for `< md` (`:178-197`) | same | Real | Responsive | Keep if the table is kept |
| 20 | Loading state | Full-page spinner, `"Loading admin dashboard metrics..."` (`:41-48`) | n/a | n/a | Loading | **Change** — wrap the whole page; layout chrome pops in after |
| 21 | Error state | **None** — `console.error` only (`:32-34`) | n/a | n/a | — | **Add** |
| 22 | Empty state | **None** — an empty audit table renders as a bare `<tbody>` (`:157-176`) | n/a | n/a | — | **Add** |
| 23 | Quick actions | **None** | n/a | n/a | — | **Add** (§K) |
| 24 | Notification bell | Real, polls `/api/user-notifications` every 60 s (`AdminLayout.tsx:66-80`) | `UserNotificationController::index`, correctly scoped to `$request->user()->id`, `limit(50)`, real `unread_count` | **Yes** | Notifications | **Keep** — correct as-is |
| 25 | Nav | 6 items, **no filtering** (`AdminLayout.tsx:210-217`, `:219`) | Hardcoded array | n/a | Nav | **Change** — `:219` is a no-op alias; see §H |
| 26 | Role label | `"Role: Administrator"` (`:343`, `:510`) | Hardcoded string, `user.role` never read | **No** | Context | **Change** — derive from `user.role` |
| 27 | "My Profile" link | `/profile` (`:216`) | Renders `Pages/Profile/Edit.tsx` → `AuthenticatedLayout` | n/a | — | **Change UX** — drops the user out of the Admin shell into the bare Breeze layout with no way back |
| 28 | Profile-modal `Institution` / `Address` fields | Read-only (`:585`, `:600`) | `GET /api/settings` (`:124-132`) — **super_admin-gated**, so this works for Admin and is permanently empty for Cemetery Admin | Real (for Admin) | Profile | Keep for Admin; see §M for the Cemetery Admin breakage |

## B.2 Items returned by the API that the Admin page never uses

`DashboardController.php` computes these and `DashboardPage.tsx` ignores all of them:

| Field | Line | Why it matters |
|---|---|---|
| `fullPlots` | `:35` | The donut omits the "Full" slice even though the value is computed — a park with many full plots would under-report utilisation |
| `pendingInquiries` | `:38` | A real actionable queue count; the Cemetery Admin page recomputes the same number client-side from a full table fetch |
| `completedBurials` | `:40` | Interment volume — an operational KPI Admin should see |
| `scheduledBurials` | `:41` | Forward load — an operational KPI Admin should see |

## B.3 What the Admin dashboard is missing entirely

Every one of these has a working data source today:

- **User & access:** total users, active/suspended, by-role breakdown, never-signed-in (`users.last_login_at IS NULL`), pending first login (`users.email_verified_at IS NULL` — the exact predicate `UsersPage.tsx:331-339` uses), outstanding invites (`UserInvite::scopeValid()`, `app/Models/UserInvite.php:41-44`), live sessions (`sessions` table, `0001_01_01_000000_create_users_table.php:50-57`).
- **Security:** `risk_level='high'` event count (indexed!), `action='ACCESS_DENIED'` count, `LOGIN_FAILED` count, failed Google logins, invite-lock events.
- **Configuration:** 5 settings keys (`SettingsController.php:20-36`), feature-flag enable ratios (already computed at `ControlPanelPage.tsx:268/301/382`), `Setting::get('address') === ''` as a genuine "unconfigured" health check.
- **System health:** `failed_jobs` count (table exists — `0001_01_01_000002_create_jobs_table.php:37`; no model, no route), `email_logs` where `status='failed'` (`app/Models/EmailLog.php`; no controller, no route).
- **Business oversight:** contracts stuck in one status for > N days, imported contracts never plot-assigned, unpaid balances, leases expiring (`plot.lease_expires_at`).

---

# C. Recommended Admin Dashboard

Design principle: the Admin dashboard answers **"is the system healthy, who has access, what changed, and what needs my attention?"** — never "how many plots are free" (that is Cemetery Admin's job, and the Occupancy Report already owns it).

Everything below is verifiable against existing schema. Nothing here requires new tables.

## C.1 System Overview (KPI row, 6 cards)

| Section | What Should Be Displayed | Exact Data Source | Calculation / Filter | Why Admin Needs It | Priority |
|---|---|---|---|---|---|
| Users — total | Total accounts | `users` table via `User::count()` | `User::query()->count()` | The headline of an admin dashboard | **P0** (replaces the fake `12`) |
| Users — active | Active accounts | `users.is_active` | `->where('is_active', true)->count()` — **strict `true`**, mirroring `UserController::cemeteryAdminStaff()` (`:38-42`) | Must exclude suspended | **P0** |
| Users — suspended | Suspended accounts | `users.is_active` | `->where('is_active', false)->count()` — **strict `false`**, because legacy `NULL` rows are treated as ACTIVE at all three enforcement sites (`EnsureUserIsActive.php:22`, `LoginRequest.php:72`, `GoogleAuthController.php:148`) | Suspended accounts are a real admin concern | **P0** |
| Users — pending first login | Authorized but never signed in | `users.email_verified_at` | `->whereNull('email_verified_at')->count()` — same predicate as `UsersPage.tsx:335` "Pending first login" | These accounts were pre-authorized by an admin but never arrived | **P1** |
| Contracts — total | System-wide contract volume | `contracts` | `Contract::count()` | Scale context for the whole system | **P1** |
| Plots — total | System-wide mapped lots | `plots` | `Plot::count()` (SoftDeletes applied) | Scale context | **P1** |

> **Do not add** "companies" or "cemeteries" counts. There is no `companies` table, no `cemeteries` table, no `Company` model, and no `Cemetery` model. `cemetery_id` is a plain nullable **string** on 11 tables and is never a foreign key. Counting `Plot::distinct('cemetery_id')` is technically possible but meaningless as a "number of cemeteries" because nothing else in the system validates or maintains that list. See §I.

## C.2 User & Access Overview

| Section | What Should Be Displayed | Exact Data Source | Calculation / Filter | Why Admin Needs It | Priority |
|---|---|---|---|---|---|
| Role distribution | Count per role | `users.role` | `User::query()->selectRaw('role, count(*) as n')->groupBy('role')->pluck('n','role')` — enum is `super_admin\|cemetery_admin\|engineer` (`users` migration `:16`) | Detects an accidental mass-role change | **P1** |
| Auth-method split | Google / Password / Both | `users.auth_method` | `groupBy('auth_method')` — enum `google\|password\|both`, DB default `both` (`users` migration `:27-28`) | Shows onboarding-path mix | **P2** |
| Outstanding invites | Accounts with a live invite | `user_invites` | `UserInvite::whereNull('used_at')->where('expires_at','>',now())->count()` — **use the existing `scopeValid()`** (`UserInvite.php:41-44`) rather than re-deriving. Note: revocation is implemented as `used_at = now()` (`UserController.php:287`), so there is no separate revoked flag | A "sent but never accepted" invite is a stalled onboarding | **P1** |
| Never signed in | Accounts with `last_login_at IS NULL` | `users.last_login_at` | `->whereNull('last_login_at')->count()` — `last_login_at` has exactly 2 writers, both `forceFill(...)->save()`: `LoginRequest.php:92` and `GoogleAuthController.php:168` | Distinguishes "pending first login" from "never authenticated" | **P1** |
| Live sessions | Currently signed-in users | `sessions` table | `DB::table('sessions')->where('last_activity','>', now()->getTimestamp() - 3600)->distinct('user_id')->count('user_id')` | A legitimate "who is in the system right now" panel. **Note: raw table, no model** — a new read-only query | **P2** |
| Recent accounts | 5 newest users | `users` | `User::orderByDesc('created_at')->limit(5)->get(['id','full_name'→name,'email','role','is_active','created_at'])` | New-account review | **P1** |

> **Do not surface** `must_set_password`, `authorized_at`, `is_legacy_sso`, or `authorized_by_user_id` as dashboard KPIs. `must_set_password` is written but never read by any UI (`UserPasswordController`, `UserInviteController`, `SecureAccountController` write it; nothing consumes it), and `authorized_at` is written exactly once (`UserController.php:80`) and **never read anywhere**. They are dangling columns, not states. Keep them out of the dashboard until the product defines what they mean.

## C.3 System Activity & Security (the Admin's real differentiator)

`activity_logs` is a strong, bespoke store: **16 modules, 49 distinct actions, `risk_level` indexed, `module+action` composite-indexed, permanent-retention policy** (`ActivityLog.php:28-36`). The Admin dashboard currently uses ~8% of it.

| Section | What Should Be Displayed | Exact Data Source | Calculation / Filter | Why Admin Needs It | Priority |
|---|---|---|---|---|---|
| High-risk events (24 h) | Count of `risk_level = 'high'` | `activity_logs.risk_level` | `ActivityLog::where('risk_level','high')->where('created_at','>=',now()->subDay())->count()` — column is indexed (migration `:22`) | The single most actionable security signal available | **P0** |
| Blocked access attempts | `ACCESS_DENIED` events | `activity_logs.action` | `->where('action','ACCESS_DENIED')->where('created_at','>=',...)->count()` — emitted by all 3 middlewares (`EnsureUserRole.php:29`, `EnsureFeatureEnabled.php:17`, `EnsureFeatureForRole.php:17`) | Probing / misconfiguration detection | **P0** |
| Failed logins (24 h) | `LOGIN_FAILED` + Google rejects | `activity_logs.action` | `->whereIn('action', ['LOGIN_FAILED','GOOGLE_LOGIN_REJECTED','GOOGLE_LOGIN_INACTIVE_USER','SSO_REJECTED_UNAUTHORIZED'])->where('created_at','>=',...)->count()` | Brute-force signal. **Caveat:** lockouts are deliberately de-duplicated (`LoginRequest.php:123-136`), so this under-reports | **P1** |
| Admin actions table | High-risk + RBAC + Users modules first | `activity_logs` | `orderByRaw("CASE WHEN risk_level='high' THEN 0 WHEN module='Users' THEN 1 WHEN module='RBAC' THEN 2 ELSE 3 END")->orderByDesc('created_at')->limit(10)` | Replaces the current un-sorted `recentActivity` (which lets a `UPDATE_PROFILE` outrank a high-risk denial) | **P1** |
| Module × action facets | Filterable counts | `activity_logs` | `->selectRaw('module, action, count(*) as n')->groupBy('module','action')` — hits the `['module','action']` composite index | `/admin/audit` has **no** module or risk filter today (`AuditController.php:24-46` supports only `action`, `from`, `to`, `q`, `page`, `per_page`). This is additive, not a rewrite | **P2** |
| Queued-mail failures | Failed jobs | `failed_jobs` table | `DB::table('failed_jobs')->count()` — table exists (`0001_01_01_000002_create_jobs_table.php:37`), no model, no route | The scheduler runs 4 reminder commands daily (`routes/console.php`). `AppServiceProvider.php:117-143` already logs `QUEUED_EMAIL_FAILED` for mail jobs | **P2** |
| Email delivery health | Failed sends | `email_logs` | `EmailLog::where('status','failed')->where('created_at','>=',now()->subDays(7))->count()` — richest telemetry store in the repo, currently **write-only** (no controller, no route) | 16 email types including contract documents and renewal reminders | **P2** |

**Caveat that must be surfaced in the UI:** GIS map mutations are **completely untracked**. `CemeteryMapController` logs only `CREATE_MAP`; `PathNode`, `PathConnection`, `PlotConnection`, `Block`, `BorderNode`, and `ApartmentStack` writes produce **no activity-log rows at all**. `DeceasedRecord`, `PreNeedPlan`, and `ColumbaryNiche` are likewise untracked. An Admin reading "System Activity" must not assume it is complete.

## C.4 Configuration Status

| Section | What Should Be DisplayED | Exact Data Source | Calculation / Filter | Why Admin Needs It | Priority |
|---|---|---|---|---|---|
| Cemetery identity | Name, address, contact, visiting hours | `settings` table | The 5 keys in `SettingsController::index()` (`:20-36`): `cemetery_name`, `address`, `office_contact`, `visiting_hours`, `default_department` | A dashboard is the natural place to show "what is this system configured as" | **P1** |
| Unconfigured address | `address === ''` | `Setting::get('address','')` | Direct `SELECT` — `Setting::get` bypasses cache (`Setting.php:19-22`) | A genuinely actionable config warning | **P2** |
| Feature-flag ratios | `x / y enabled` for public tools, role modules, engineer tools | `FeatureService::all()` | Already computed at `ControlPanelPage.tsx:268`, `:301`, `:382`. **Caveat:** those read local optimistic state; the dashboard must read `FeatureService::all()` directly | At-a-glance config posture | **P1** |
| Disabled flags list | Every flag currently `'0'` | `settings` where `value = '0'` | `Setting::where('value','0')->get()` — the Control Panel only knows 4 key shapes (`FeatureController::isKnownFlag` `:55-84`) so anything else is invisible there | A disabled flag silently 404s routes; this is the only place that would surface it | **P1** |
| Feature-cache staleness | Whether `features.config` is stale | n/a | ⚠️ **`Setting::set()` does NOT clear the cache** (`Setting.php:24-27`). Only `FeatureService::setFlag`/`forget` do, and only `FeatureController::update` calls them. `AGENTS.md` is wrong about this | A flag written outside the Control Panel leaves nav UI stale for up to 1 h while route enforcement changes instantly | **P2** (documentation fix at minimum) |

> **Do not add** a "version / environment / PHP version / migration status / uptime" panel. **None of that data exists.** There is no health endpoint beyond Laravel's `/up`, no `laravel/telescope`, no version constant. `RccDashboardPage.tsx:114` hardcodes `v1.2` — the only "version" in the codebase, with no source of truth. Adding a real version panel means new plumbing; it is **P3**, not P1.

## C.5 Cemetery / System Overview (evaluate carefully — mostly *do not add*)

| Candidate | Verdict | Reasoning |
|---|---|---|
| Total cemeteries | **Do not add** | No `cemeteries` table. `cemetery_id` is an unvalidated string. `CemeteryMap` (`app/Models/CemeteryMap.php`) stores one master-boundary row per park but has **zero relationships** — no `plots()`, no `collaborators()`, no `user()` |
| Total plots / available / occupied / full | **Do not add** | These belong to the **Cemetery Admin** operational view and the Occupancy Report. `Components/Reports/OccupancyReport.tsx:79-85` already publishes total/available/occupied/full/utilisation with filters and CSV/XLSX export. Duplicating it on the Admin dashboard adds no admin value |
| Companies distribution | **Not possible** | No company concept exists (§I) |
| Active collaborators per cemetery | **Retired** | The `cemetery_collaborators` table and `CemeteryCollaborator` model no longer exist (dropped by `2026_10_10_000001`), so this KPI is unbuildable. Even when they existed, `editor`/`viewer` was **never enforced anywhere**. Live presence is realtime-only and is not a persistence source. See §H.4 |

**What Admin *should* get instead of business stats:** the §C.3 activity + §C.5 configuration data. If the Admin genuinely needs a business-level sanity check, the honest one is a **single line**: "N contracts · M plots · K interments" with a link to `/cemetery-admin/reports?report=contracts`, not a chart grid.

---

# D. Current Cemetery Admin Dashboard

**Route:** `routes/web.php:134-135` → `Inertia::render('Cemetery Admin/RccDashboardPage')`, inside `Route::prefix('cemetery_admin')->middleware(['auth','verified','role:cemetery_admin'])` (`:132`).
**Layout:** `CemeteryAdminLayout`.
**Data:** `Promise.all([/api/dashboard, /api/inquiries, /api/burials, /api/contracts])` (`RccDashboardPage.tsx:43-48`).

| Endpoint | Gate | Bounded? | Note |
|---|---|---|---|
| `/api/dashboard` | `auth` + `feature_for_role:dashboard` | 10 metrics | **No role check** — also reachable by `engineer` |
| `/api/inquiries` | `auth` + `feature_for_role:inquiries` | **Unbounded** — `Inquiry::with([...])->whereDoesntHave('contract')->orderByDesc('created_at')->get()` (`InquiryController.php:56-59`) | Correctly excludes converted inquiries (ticket semantics) ✅ |
| `/api/burials` | **None** (public route, `routes/web.php:216`) | **Unbounded** — `Burial::...->get()` with `with(['plot','contract'])` (`BurialController.php:74-90`) | No filters at all. Authenticated users get all 32 columns |
| `/api/contracts` | `auth` + `feature_for_role:contracts` | **Unbounded** — `Contract::with([...])->orderByDesc('created_at')->get()` (`ContractController.php:34-38`) | Also **writes on GET** (contract-number backfill `:39-41`, `computeTermStatus()` → `saveQuietly()`) |

## D.1 Item-by-item inventory

| # | Item | Current Display | Data Source | Real/Dynamic? | Purpose | Keep/Change/Remove |
|---|------|------------------|-------------|---------------|---------|--------------------|
| 1 | Header eyebrow / title | `"Cemetery Admin Clerk Workspace"` / `"Clerk Dashboard"` (`:84-89`) | Hardcoded | No | Branding | Keep |
| 2 | Welcome banner | Green gradient card (`:93-117`) | n/a | n/a | Cosmetics | **Remove or reduce** |
| 3 | `"Active Work Session"` pill with pulsing dot (`:99-100`) | Static markup | **No session/heartbeat check exists** | **No — fake live indicator** | Fake | **Remove** |
| 4 | `"Cemetery operations are running smoothly"` (`:105-106`) | Hardcoded assertion of system health | n/a | **No** | Fake | **Remove or replace** with the real §F queue counts |
| 5 | Banner pending-inquiries / scheduled counts (`:106`) | `inquiries.filter(i=>i.status==='pending').length`, `burials.filter(b=>b.burial_status==='scheduled').length` | Client-side re-count of an unbounded payload | Real but wasteful | Context | **Change** — server should count |
| 6 | Banner date | `new Date().toLocaleDateString(...)` (`:111`) | Client clock | Real | Context | Keep |
| 7 | Banner version | `"Himlayan Memorial Portal v1.2"` (`:114`) | **Hardcoded literal** | **NO** | — | **REMOVE** — no version source of truth exists |
| 8 | KPI 1 — Scheduled Burials | `burials.filter(scheduled).length` (`:127`) | Client-side over `GET /api/burials` (no `status` filter exists) | Real, inefficient | Ops | **Change** — server count |
| 9 | KPI 1 sub-label | `"{n} completed interments"` (`:132`) | Client-side `burial_status === 'completed'` | Real | Context | Keep |
| 10 | KPI 2 — Pending Inquiries | `inquiries.filter(i=>i.status==='pending').length` (`:146`) | Client-side over `GET /api/inquiries` | Real | Ops | **Change** — server count |
| 11 | KPI 2 sub-label | `"{n} reviewed & resolved"` counting `status === 'completed'` (`:151`) | Enum is `pending\|contacted\|approved\|rejected\|completed\|closed` (migration `:34`) | **Misleading** — 4 of 6 resolved states ignored | Context | **Change** — use `!= 'pending'`, or label it exactly "completed" |
| 12 | KPI 3 — "Active Deeds" | `stats.activeContracts` (`:165`) | `Contract::whereNotIn('status',['draft','cancelled'])->count()` (`DashboardController.php:39`) — **includes `for_plot_assignment`** (no plot, no payment) | **Misleading label** | Ops | **Change** — relabel or replace with real queue counts |
| 13 | KPI 3 sub-label | `"Plots Section A - D active"` (`:170`) | **Hardcoded prose** | **No** | Context | **Remove** |
| 14 | KPI 4 — Total Collections | `₱{stats.totalRevenue \|\| '12,500'}` (`:184`) | `Payment::sum('amount')` with a **fabricated `'12,500'` fallback** | **Data real, fallback FABRICATED** | Finance | **Change** — `?? 0`, add scoping + period |
| 15 | "Needs Attention" panel shell | Tabbed card (`:198-260`) | n/a | n/a | Work queue | **Keep the pattern** — it is the right idea |
| 16 | Tab 1 — Contracts | 8 open contracts + 6 status chips (`:263-343`) | `contracts.filter(c => c.status !== 'released' && c.status !== 'cancelled')` (`:216`, `:287`, `:316`) | Real, client-side | Work queue | **Keep, move server-side** |
| 17 | Tab 1 status chips | Draft / Needs Plot / Awaiting Payment / Paid / Pending Approval / Approved (`:289-296`) | `contracts.filter(c => c.status === status).length` over the fetched array | Real, client-side | Breakdown | **Change** — replace with `next_action` grouping (§F) |
| 18 | Tab 1 row badge | `<NextActionBadge nextAction={c.next_action}>` (`:329`) | **Server-computed** by `ContractWorkspaceService::computeNextAction` (`:336-452`) via `ContractController.php:64` | **Yes — the best data on the page** ✅ | Action | **Keep and promote** |
| 19 | Tab 1 row CTA | `router.visit('/cemetery-admin/contracts?contract={id}')` (`:323`) | Opens the contract workspace | Correct ✅ | Nav | Keep |
| 20 | Tab 1 empty state | `"All contracts are finalized. Great work!"` (`:308-312`) | Correct — dashed border + `Inbox` icon | Real | Empty | **Keep** ✅ (the only proper empty state on either dashboard) |
| 21 | Tab 2 — Inquiries | 5 rows + a rose dot if pending > 0 (`:401-443`) | `inquiries.slice(0,5)` — **all statuses, not just pending** (`:424`) | Real, **mis-scoped** | Queue | **Change** — filter to pending, or label the section "All open inquiries" |
| 22 | Tab 2 "Convert" CTA | `router.visit('/cemetery-admin/contracts')` (`:433`) | Navigates to the **contracts list**, not to the inquiry | **Does not do what it says** | Broken CTA | **Change** — link to `/cemetery-admin/inquiries` focused on that row, or invoke `POST /api/inquiries/{id}/create-contract` |
| 23 | Tab 2 badge | A 2px rose dot, **no count** (`:229-231`) | `inquiries.filter(pending).length > 0` | Real but unreadable | Badge | **Change** — show the number |
| 24 | Tab 3 — Burials | Table of 5 (`:345-399`) | `burials.slice(0,5)` — **all statuses** (`:378`) under a heading reading "Scheduled Interments" | **Mis-scoped** | Queue | **Change** — filter to `scheduled`, or rename the section |
| 25 | Tab 3 "Plot" column | `b.plot_id \|\| '—'` (`:384`) | Raw ULID (e.g. `plt-01J…`), **not** a plot number | **Wrong data displayed** | Broken | **Change** — `b.plot?.plot_number` |
| 26 | Tab 3 empty state | `"No burial services are currently scheduled."` (`:361-365`) | Correct pattern | Real | Empty | Keep ✅ |
| 27 | Tab 4 — Activity | 6 rows of `stats.recentActivity` (`:445-481`) | `ActivityLog::orderByDesc('created_at')->limit(10)` (`DashboardController.php:42`) — **the same global feed the Admin sees**, no role filter, no risk sort | Real but not role-scoped | Awareness | **Change** — filter to modules this clerk's actions produce, or drop the tab |
| 28 | **Payment queue** | **ABSENT** | `balance_remaining > 0`, `status IN (rental_computed, pending_approval)`, `next_action.key = 'record_payment'` all exist | — | — | **MISSING** |
| 29 | **Renewal queue** | **ABSENT** | `can_renew`, `renewal_available_at`, `term_status`, `next_action.key = 'renew'` are all **already returned** by `/api/contracts` (`ContractController.php:65-67`) and completely unused here | — | — | **MISSING — biggest single gap** |
| 30 | **Plot-assignment backlog** | **ABSENT** | `AssignPlotController::stats()` (`:433-480`) already returns `total/unassigned/assigned/verified` + per-batch | — | — | **MISSING** |
| 31 | **Permit queue** | **ABSENT** | `BurialPermit` (`issued\|used\|cancelled`), `contracts.burial_permits` HasOne, `STATUS_PERMIT_ISSUED` | — | — | **MISSING** |
| 32 | **Installment queue** | **ABSENT** | `InstallmentSchedule` (`unpaid\|partial\|paid\|overdue`) | — | — | **MISSING** |
| 33 | **Quick actions** | **ABSENT** | — | — | — | **MISSING** (§K) |
| 34 | Charts | **NONE** | — | — | — | Deliberate; Cemetery Admin is action-oriented. **Correct choice — do not add charts** (§L) |
| 35 | Loading state | Full-page spinner (`:71-78`) | n/a | n/a | Loading | **Change** — whole-page |
| 36 | Error state | **NONE** — `console.error` only (`:62-66`) | n/a | n/a | — | **Add — highest priority** (§M) |
| 37 | Nav | 6 items with **real** role/feature gating (`:214-234`) | `props.features.roles[role]` + `?? true` default | Real ✅ | Nav | Keep. Note: `super_admin` short-circuit at `:224` is dead code (`role:cemetery_admin` is strict) |
| 38 | Nav coverage gap | `/cemetery-admin/payments`, `/cemetery-admin/burials`, `/cemetery-admin/inquiries`, `/cemetery-admin/assign-plot` are routable (`routes/web.php:147-162`) but have **no nav item** | — | — | — | **Change** — either add nav or add dashboard CTAs that reach them |
| 39 | "My Profile" | `/profile` → `AuthenticatedLayout` | — | — | — | **Change UX** — leaves the Cemetery Admin shell |
| 40 | Profile modal Institution/Address | Read-only (`:589-617`) | `GET /api/settings` is **`role:super_admin`** (`routes/web.php:262`) → Cemetery Admin gets 403, swallowed by `catch (e) { void e; }` (`:135`) | **Permanently empty for every Cemetery Admin user** | Broken | **Fix** — share settings via `HandleInertiaRequests`, or grant a read-only public shape |
| 41 | Notification bell | Real, per-user, 60 s poll (`CemeteryAdminLayout.tsx:68-81`) | Correctly scoped ✅ | Real | Notifications | Keep |

---

# E. Recommended Cemetery Admin Dashboard

The Cemetery Admin dashboard must answer one question above all: **"what do I process next?"** The system already computes the answer per contract. This design surfaces it instead of re-deriving it.

## E.1 Operational Overview (KPI row, 6 cards — server-counted)

Every count below maps to an existing column or an existing server-computed field. All statuses are real values from `database/migrations/2026_10_01_000012_create_contracts_table.php:34` (11 values) unless stated.

| Section | What Should Be Displayed | Exact Data Source | Calculation / Filter | Why Cemetery Admin Needs It | Priority |
|---|---|---|---|---|---|
| Contracts requiring action | Open contracts with any incomplete stage | `contracts` | `whereNotIn('status', ['released','cancelled'])` — **identical to today's work-queue filter** (`RccDashboardPage.tsx:216`) | The true workload number | **P0** |
| Needs plot assignment | Backlog | `contracts.assignment_status`, `plot_id` | `whereNull('assignment_status')->whereNull('plot_id')` — **exactly the default filter of `AssignPlotController::index`** (`:38-44`). Prefer `AssignPlotController::stats()->unassigned` | Blocks the whole downstream chain | **P0** |
| Awaiting payment | Unsettled balances | `contracts.balance_remaining` | `where('balance_remaining','>',0)->whereIn('status',['rental_computed','pending_approval'])` — the **exact payable window enforced by `PaymentController::store`** (`:42-53`) | The clerk's primary revenue task | **P0** |
| Awaiting approval | Signature queue | `contracts.status` + approval timestamps | `status = 'pending_approval'` split into: Treasurer pending (`approved_by_treasurer_at IS NULL`) and Mayor pending (`approved_by_treasurer_at IS NOT NULL AND approved_by_mayor_at IS NULL`) — the ordering enforced by `approveMayor` (`:710-718`) | Signatures are the legal gate | **P0** |
| Ready to release | Approved, awaiting release | `contracts.status` | `status = 'approved'` — the exact precondition of `release()` (`:980-985`) and `finalize()` (`:1022-1027`) | The last step before the client is served | **P0** |
| Renewals due | Renewals unlocked and actionable | `contracts.contract_date`, `status`, `term_status` | Prefer the server's `ContractWorkspaceService::canRenew()` (`:124-135`): 10-year gate on `contract_date` **AND** (`historical import cycle with plot` OR `status IN ('approved','released')`). Also surface `term_status IN ('expiring_soon','expired')` — the exact predicate `ContractsPage.tsx:56-74` uses | Highest-value recurring revenue | **P0** |

**Explicitly excluded:** `active`, `completed` — these two are **declared in the `contracts.status` enum** (`:34`) but are **never written by any code path**. Counting them will always return 0 and will look like a bug. Same for `permit_issued` as a KPI (it is a real status but a rare side-effect of `storeBurialPermit`, `:623-625`).

## E.2 Plot & Cemetery Overview

**Rule: use `Plot::scopeWherePlotStatus`. Do not re-derive occupancy.** `Plot.php:318-361` builds a correlated `COUNT(*)` over `contracts` excluding `draft`, `cancelled`, and `for_plot_assignment`, compared against `plots.capacity`. The `plots.status` column is a **denormalised cache that the model itself documents as possibly stale** (`Plot.php:290-294`). Any dashboard that reads `plots.status` would contradict the map, the Occupancy Report, and the plot assignment guard.

| Section | What Should Be DisplayED | Exact Data Source | Calculation / Filter | Why Cemetery Admin Needs It | Priority |
|---|---|---|---|---|---|
| Total plots | Mapped lots | `plots` | `Plot::count()` | Denominator | **P0** |
| Available | Fully unoccupied | `Plot::scopeWhereAvailable` (`:342-345`) | `whereRaw(activeContractCountSql = 0)` | Sellable inventory | **P0** |
| Occupied | Partially occupied | `Plot::scopeWhereOccupied` (`:358-361`) | `count > 0 AND count < capacity` | Family/apartment lots with room | **P0** |
| Full | At capacity | `Plot::scopeWhereFull` (`:350-353`) | `count >= capacity` | No more interments possible | **P0** |
| Plot utilisation | Percentage | derived | `round((occupied + full) / total * 100)` — **identical formula to `OccupancyReport.tsx:75`**, so the dashboard and the report can never disagree | Trend | **P1** |
| **Slot-level** occupancy | Deceased slots used / total | `plots.capacity` + `ApartmentStack` | `sum(capacity)` over all plots vs `sum(occupyingContracts)` count. **This is the number the `capacity` column actually exists for** — a capacity-8 apartment lot is 1 plot but 8 slots | Apartment lots make the plot-level rate misleading on its own | **P1** |
| Assignment backlog detail | Unassigned / assigned / verified | `AssignPlotController::stats()` (`:433-480`) | Already implemented, already returns per-`import_batch_id` breakdown | The Cemetery Admin's real plot-assignment work queue | **P0** |
| Section distribution | Plots per `section` | `plots.section` | `groupBy('section')` | Walking order, matches `SendLeaseRenewalReminders`' `section`-first ledger ordering | **P2** |
| Leases expiring | Plot lease reminders | `plots.lease_expires_at` | `whereNotNull('lease_expires_at')->where('lease_expires_at','<=',now()->addDays(30))` — matches the `--days=60` → `max($daysAhead,30)` window of `SendLeaseRenewalReminders.php:54-60`. **Stage semantics are exact-day**: `due_soon` only on day −30, `expires_today` on day 0, `overdue` on any past day (`RenewalReminderService.php:39-54`) | Fee revenue | **P1** |

**Do not add** "available slots" as `sum(capacity) - plotCount`. `Plot::free_slots` (`Plot.php:217-220`) already accounts for **held** contracts — including `draft` — which `occupant_count` deliberately excludes. Two different, both-correct numbers. Pick one and label it precisely.

## E.3 Payment / Financial Overview

Every figure here is reliably calculable from existing columns.

| Section | What Should Be Displayed | Exact Data Source | Calculation / Filter | Why Cemetery Admin Needs It | Priority |
|---|---|---|---|---|---|
| Collected (lifetime) | Total received | `payments.amount` | `Payment::sum('amount')` — what the dashboard shows today. Include a caveat chip: includes renewals and payments on contracts later cancelled | Baseline | **P0** (fix the `'12,500'` fallback) |
| Collected (30 days) | Recent trend | `payments.payment_date` | `where('payment_date','>=',now()->subDays(30))->sum('amount')` | Actionable trend | **P1** |
| Outstanding balance | Money owed | `contracts.balance_remaining` | `where('balance_remaining','>',0)->sum('balance_remaining')`, excluding `cancelled`. Recomputed by `Contract::refreshPaymentTotals()` (`:194-201`): `max(0, total_amount + additional_fees_total - SUM(payments.amount))` | The number that matters commercially | **P0** |
| Contracts fully paid | Settled | `contracts` | `balance_remaining = 0 AND status IN ('paid','pending_approval','approved','released')` | Sanity check | **P1** |
| Contracts partially paid | Instalments in flight | `contracts.payment_type` | `payment_type = 'installment' AND amount_paid > 0 AND balance_remaining > 0` | Real — `payment_type` enum is `cash\|installment` (`contracts` migration `:28`) | **P1** |
| Additional fees | Surcharges / penalties | `contract_additional_fees.amount` → `contracts.additional_fees_total` | `ContractAdditionalFee::sum('amount')`, or `Contract::where('additional_fees_total','>',0)` | `fee_type` ∈ `penalty\|surcharge\|adjustment\|other`, validated at `ContractController.php:1363` | **P2** |
| Recent payments | Last 8 receipts | `payments` + `contracts.contract_number` | `Payment::with('contract')->orderByDesc('payment_date')->limit(8)` — `PaymentController.php:18` already eager-loads `contract` | Proof of work + OR traceability | **P1** |
| Instalments due | Upcoming schedule | `installment_schedules` | ⚠️ Use `whereDate('due_date','<=',now()->addDays(3))->where('status','!=','paid')` rather than copying `SendInstallmentReminders.php:8`, which uses an **exact-day** match on `status='unpaid'` and therefore **ignores `partial` rows entirely**. Also note `overdue` is a declared enum value that **is never written** — `PaymentController.php:127-166` only writes `unpaid`/`partial`/`paid` | Recurring revenue | **P1** |

## E.4 Contract Workflow / Next Actions

**The workflow is fixed and must be respected:**

```
Inquiry / Walk-in / Import → Contract → Plot → Payment → Print → Approval → Release → Renewal
```

`ContractWorkspaceService::computeNextAction()` (`:336-452`) is a first-match-wins cascade across 8 keys. **Every actionable item below is derived from that existing cascade — no new business logic is invented.**

| Stage complete? | `next_action.key` | Label (`:340-449`) | Destination |
|---|---|---|---|
| contract stage `not_started` | `edit_contract` | Complete Contract | `/cemetery-admin/contracts?contract={id}` → Contract Edit |
| plot stage `needs_action` | `assign_plot` | Assign Plot | `/cemetery-admin/assign-plot?contract={id}` |
| payment stage `needs_action` | `record_payment` | Record Payment | `/cemetery-admin/contracts?contract={id}` → Record Payment modal (`ContractWorkspace.tsx:213`) |
| print stage `not_started` + payment complete + not historical | `generate_contract` | Generate Contract | `/cemetery-admin/contracts?contract={id}` → Generate (`ContractWorkspace.tsx:214`) |
| approval `needs_action`, treasurer unsigned | `approve_treasurer` | Treasurer Approval | `/cemetery-admin/contracts?contract={id}` (`ContractWorkspace.tsx:215`) |
| approval `needs_action`, treasurer signed | `approve_mayor` | Mayor Approval | `/cemetery-admin/contracts?contract={id}` (`ContractWorkspace.tsx:216`) |
| release stage `needs_action` (status `approved`) | `finalize_release` | Release Contract | `/cemetery-admin/contracts?contract={id}` (`ContractWorkspace.tsx:217`) |
| renewal unlocked (historical-with-plot, or `released` + term active/expiring/expired) | `renew` | Renew Contract | `/cemetery-admin/contracts?contract={id}` → Renew modal (`ContractWorkspace.tsx:218`) |

## E.5 Recommended Cemetery Admin Sections (proposed structure)

| Section | Content | Notes |
|---|---|---|
| **1. Next Actions (Needs Attention)** | Eight queue rows, one per `next_action.key`, each with a live count, sorted by the cascade's own priority order | The core of the page. Full spec in §F |
| **2. Operational KPIs** | The 6 cards from §E.1 | Server-counted |
| **3. Plot & Occupancy** | 4 status counts + utilisation + assignment backlog + a compact by-section bar | Table/list, **not a donut** |
| **4. Payments** | Collected 30 d / outstanding / unpaid count + last 8 receipts | List of receipts, not a chart |
| **5. Upcoming interments** | `burial_status='scheduled' AND burial_date BETWEEN today AND today+14d`, sorted by date, showing `plot.plot_number` | Fixes today's wrong "Plot" column and wrong status filter |
| **6. Pending inquiries** | `status='pending'` only, oldest first, with a working Convert CTA | Fixes today's all-statuses list and broken button |
| **7. Recent activity** | Module-scoped feed (`Contracts`, `Payments`, `Burials`, `Inquiries` only) | Admin keeps the global feed |
| **8. Quick actions** | §K | |

---

# F. Dashboard "Needs Attention" Design

Both dashboards **should** have one. The current Cemetery Admin "Needs Attention" panel has the right name and roughly the right placement but is built on client-side filters of unbounded payloads. The Admin dashboard has none at all.

**Hard rule: every item below must be a query the backend can count cheaply, must have a real destination page, and must be silent (or explicitly positive) when the count is 0.** No "Nothing to see here!" cards, no decorative warnings.

## F.1 Cemetery Admin — Needs Attention

| Attention Item | Condition | Count Source | CTA | Destination |
|---|---|---|---|---|
| Complete contract details | `next_action.key = 'edit_contract'` (contract stage `not_started`) | `contracts` where the stage predicate fails — `client_id IS NULL AND deceased records empty AND died_on_* NULL` (mirrors `isContractStageComplete`, `Contract.php:252-263`) | "Complete contract" | `/cemetery-admin/contracts?contract={id}` |
| Assign plot | `next_action.key = 'assign_plot'` **or** `assignment_status IS NULL AND plot_id IS NULL` | `AssignPlotController::stats()->unassigned` (`:437`) — reuse, do not re-derive | "Assign plot" | `/cemetery-admin/assign-plot` |
| Record payment | `next_action.key = 'record_payment'` | `contracts.balance_remaining > 0 AND status IN ('rental_computed','pending_approval')` — the exact payable window (`PaymentController.php:42-53`) | "Record payment" | `/cemetery-admin/contracts?contract={id}` |
| Generate contract | `next_action.key = 'generate_contract'` | `status = 'paid' AND plot_id IS NOT NULL AND payment recorded` — preconditions at `ContractController.php:759-782` | "Generate" | `/cemetery-admin/contracts?contract={id}` |
| Treasurer approval | `next_action.key = 'approve_treasurer'` | `status = 'pending_approval' AND approved_by_treasurer_at IS NULL` (`:668-673`) | "Approve" | `/cemetery-admin/contracts?contract={id}` |
| Mayor approval | `next_action.key = 'approve_mayor'` | `status = 'pending_approval' AND approved_by_treasurer_at IS NOT NULL AND approved_by_mayor_at IS NULL` (`:710-718`) | "Approve" | `/cemetery-admin/contracts?contract={id}` |
| Ready to release | `next_action.key = 'finalize_release'` | `status = 'approved'` | "Release" | `/cemetery-admin/contracts?contract={id}` |
| Renewals due | `next_action.key = 'renew'` | Server `can_renew()` (`ContractWorkspaceService.php:124-135`) — 10-year gate on `contract_date` **AND** (`isHistoricalImportCycle() && plot_id !== NULL` OR `status IN ('approved','released')`) | "Renew" | `/cemetery-admin/contracts?contract={id}` |
| Pending inquiries | `Inquiry::where('status','pending')` **AND** `whereDoesntHave('contract')` | The latter clause is already in `InquiryController.php:57` — **ticket semantics: a converted inquiry leaves the queue** | "Respond" | `/cemetery-admin/inquiries` |
| Scheduled interments (next 14 d) | `burial_status='scheduled' AND burial_date BETWEEN today AND today+14` | `burials` | "View schedule" | `/cemetery-admin/burials` |
| Instalments due in 3 d | `due_date <= now()+3d AND status != 'paid'` | `installment_schedules` — **use `!= 'paid'`, not `= 'unpaid'`**, so `partial` rows are included (the scheduler omits them) | "View schedule" | `/cemetery-admin/contracts` |
| Imported contracts never assigned | `import_batch_id IS NOT NULL AND assignment_status IS NULL AND plot_id IS NULL` | `contracts` — **this is the historical-import backlog and it is exactly the `assign_plot` queue for imported rows** | "Assign plot" | `/cemetery-admin/assign-plot` |
| Leases expiring ≤ 30 d | `lease_expires_at IS NOT NULL AND lease_expires_at <= now()+30d` | `plots` — mirrors `SendLeaseRenewalReminders.php:54-60` | "Review leases" | `/cemetery-admin/map` (plots carry `lease_expires_at`) |

**Authorization for all Cemetery Admin items:** `role:cemetery_admin` (page) + `feature_for_role:{contracts,payments,burials,inquiries,map}` per destination. Because `FeatureService::roleCan()` defaults to enabled and only `role.cemetery_admin.*` is seedable, **each queue row must independently degrade to "hidden" when its module flag is `0`** — otherwise the Cemetery Admin dashboard reproduces the `Promise.all` single-point-of-failure described in §M.

## F.2 Admin — Needs Attention

| Attention Item | Condition | Count Source | CTA | Destination |
|---|---|---|---|---|
| High-risk security events (24 h) | `risk_level = 'high' AND created_at >= now()-1d` | `activity_logs` — **indexed** (`2026_10_01_000019:22`) | "Review audit trail" | `/admin/audit?q=&from=<date>` (`AuditController` supports `from`/`to`/`q`) |
| Blocked access attempts (7 d) | `action = 'ACCESS_DENIED' AND created_at >= now()-7d` | `activity_logs` — emitted by all 3 middlewares | "Review denials" | `/admin/audit?q=ACCESS_DENIED` |
| Failed logins (24 h) | `action IN ('LOGIN_FAILED','GOOGLE_LOGIN_REJECTED','GOOGLE_LOGIN_INACTIVE_USER','SSO_REJECTED_UNAUTHORIZED')` | `activity_logs` | "Review" | `/admin/audit` — **note the lockout de-duplication caveat** (`LoginRequest.php:123-136`) |
| Accounts pending first login (30 d) | `email_verified_at IS NULL AND created_at <= now()-30d AND is_active = true` | `users` — same predicate as `UsersPage.tsx:335`. **The 30-day threshold matters:** a 1-day-old invite is normal, a 45-day-old one is a stall | "Review accounts" | `/admin/users` |
| Outstanding invites expired | `used_at IS NULL AND expires_at < now()` | `user_invites` — **complement of the existing `scopeValid()`** (`UserInvite.php:41-44`) | "Resend / revoke" | `/admin/users` |
| Suspended accounts | `is_active = false` | `users` — **strict `false`**, because legacy `NULL` counts as active at all 3 enforcement sites | "Review" | `/admin/users` |
| Queued job failures | `count(*)` | `failed_jobs` table — exists, no model, no route | "Inspect" | **No destination exists.** Either build one or make this row non-clickable |
| Email delivery failures (7 d) | `status = 'failed' AND created_at >= now()-7d` | `email_logs` — write-only today, no controller, no route | "Inspect" | **No destination exists** |
| Disabled feature flags | `settings WHERE value = '0'` | `settings` | "Review flags" | `/admin/control-panel` |
| Unconfigured system address | `Setting::get('address','') === ''` | `settings` | "Configure" | `/admin/settings` |
| Contracts stuck > 30 d in one status | `status NOT IN ('released','cancelled') AND updated_at < now()-30d` | `contracts` — a genuine oversight signal; `updated_at` is maintained by Eloquent | "Review" | `/cemetery-admin/reports?report=contracts` (**super_admin can reach Cemetery Admin reports** — `roleCan` short-circuits at `FeatureService.php:147`) |
| Imported contracts never plot-assigned (> 30 d) | `import_batch_id IS NOT NULL AND assignment_status IS NULL AND created_at < now()-30d` | `contracts` + `import_batches` | "Review backlog" | `/cemetery-admin/reports?report=contracts` |

**Authorization for all Admin items:** `role:super_admin` for the pages; `/api/admin/dashboard` must itself be `role:super_admin` (§H.2).

**Do not include** as an alert: any statement about map/GIS integrity. Those mutations are **completely untracked** (§C.3), so the Admin cannot know whether anything is wrong.

---

# G. Real Data and Calculation Audit

Classification of every value currently rendered on either dashboard.

## G.1 Hardcoded / fabricated values (P0 — all must go)

| Value | Location | Classification | Correct treatment |
|---|---|---|---|
| `12` | `DashboardPage.tsx:116` | **Fabricated KPI.** Rendered in a live-looking "Staff Access" card labelled "Active Admin / Cemetery Admin Accounts". | `User::whereIn('role',['super_admin','cemetery_admin'])->where('is_active',true)->count()` — the exact predicate `UserController::cemeteryAdminStaff()` uses (`:38-42`) |
| `80` | `DashboardPage.tsx:83` | **Magic fallback** that replaces a legitimate `0` plots with a lie | `?? 0` |
| `25000` | `DashboardPage.tsx:63` | Same, in the chart | `?? 0`, and replace the whole series |
| `15000, 22000, 35000, 28000, 42000, 38000` | `DashboardPage.tsx:57-62` | **6 fabricated monthly revenue points** | Delete. `DashboardController` has no monthly aggregation |
| `'12,500'` | `RccDashboardPage.tsx:184` | **Fabricated peso collections.** A new deployment with zero payments shows ₱12,500 | `?? 0` |
| `stats.reservedPlots` | `DashboardPage.tsx:52` | **Reads a field the API never returns** → permanent 0 | Either add the field with a real definition, or delete the slice. **`reserved` is not a value in any status column in the schema** |
| `"Sections A - D Active"` | `DashboardPage.tsx:84`, `RccDashboardPage.tsx:170` | **Hardcoded prose** about `plots.section` | Derive from `groupBy('section')`, or delete |
| `"Himlayan Memorial Portal v1.2"` | `RccDashboardPage.tsx:114` | **Hardcoded version string**, no source of truth anywhere in the repo | Delete until a real version constant exists |
| `"Active Work Session"` + pulsing dot | `RccDashboardPage.tsx:99-100` | **Fake live indicator** — no heartbeat/session check | Delete |
| `"Cemetery operations are running smoothly"` | `RccDashboardPage.tsx:105` | **Hardcoded health assertion** — shown regardless of actual state | Replace with real queue counts |
| `"Himlayan Admin"` | `UsersPage.tsx:28,201,380,428,806` | Default duplicated in TSX **and** PHP (`SettingsController.php:28`). Not dashboard, but same class of defect | Single source: `Setting::get('default_department','Himlayan Admin')` |
| `"Admin Dashboard"` / `"Clerk Dashboard"` / `"Administrator Portal"` / `"Cemetery Admin Staff Portal"` | `DashboardPage.tsx:75`, `RccDashboardPage.tsx:88`, `AdminLayout.tsx:362-364`, `CemeteryAdminLayout.tsx:377-379` | Hardcoded role branding | Acceptable; keep |

## G.2 Real database data, correctly computed ✅ — document as working, do not rewrite

| Value | Location | Source | Assessment |
|---|---|---|---|
| `totalPlots` | `DashboardPage.tsx:83` | `Plot::count()` (`DashboardController.php:18`) | **Correct.** SoftDeletes applied automatically. Global (no cemetery filter) |
| `availablePlots` / `occupiedPlots` / `fullPlots` | `DashboardController.php:20-22` | `Plot::whereAvailable()` / `whereOccupied()` / `whereFull()` → `scopeWherePlotStatus` (`Plot.php:327-361`) | **Correct and authoritative.** Derived from live contract relationships via correlated subquery; deliberately ignores the stale `plots.status` cache. **This is the right implementation** |
| `totalRevenue` | `DashboardController.php:23` | `Payment::sum('amount')` | **Correct** as *lifetime gross collections*. Needs a scope caveat: includes renewals, includes payments on contracts later cancelled, spans all cemeteries |
| `pendingInquiries` | `DashboardController.php:38` | `Inquiry::where('status','pending')->count()` | **Correct** — but **never displayed**. The Cemetery Admin page recomputes the same number client-side |
| `completedBurials` / `scheduledBurials` | `DashboardController.php:40-41` | `Burial::where('burial_status', ...)` — enum `scheduled\|completed\|cancelled` (burials migration `:30`) | **Correct** — but **never displayed** |
| `recentActivity[10]` | `DashboardPage.tsx:158`, `RccDashboardPage.tsx:460` | `ActivityLog::orderByDesc('created_at')->limit(10)` | **Correct data, poor selection.** Not filtered by risk, module, or role. Both roles see the identical global feed |
| Cemetery Admin `next_action`, `can_renew`, `renewal_available_at` | `RccDashboardPage.tsx:329` via `/api/contracts` | `ContractController.php:64-67` → `ContractWorkspaceService` | **Correct and excellent.** The single best data asset on either dashboard — and used for one badge |
| Cemetery Admin work-queue filter | `RccDashboardPage.tsx:216,287,316` | `status !== 'released' && status !== 'cancelled'` | **Correct**, but **inconsistent with `activeContracts`** (`DashboardController.php:39`), which uses a *different* exclusion set. Two definitions of "active" shipping simultaneously |
| Cemetery Admin inquiry queue membership | `/api/inquiries` | `InquiryController.php:56-59` `whereDoesntHave('contract')` | **Correct** — converted inquiries correctly leave the queue. Well designed |
| Cemetery Admin scheduled/completed burial counts | `RccDashboardPage.tsx:127,132` | Client-side filter over `GET /api/burials` | **Correct** value, **inefficient** method (whole-table fetch to count) |
| Notification unread badge | `AdminLayout.tsx:66-80`, `CemeteryAdminLayout.tsx:68-81` | `UserNotificationController::index` — scoped to `$request->user()->id`, `limit(50)`, real `unread_count` | **Correct** ✅ |

## G.3 Incorrect / misleading values (P0)

| Value | Location | Why it's wrong | Correct calculation |
|---|---|---|---|
| `activeContracts` labelled **"Active Deeds registered"** / **"deeds registered"** | `DashboardPage` doesn't use it; `RccDashboardPage.tsx:165` labels it "Active Deeds" | `whereNotIn('status',['draft','cancelled'])` includes `for_plot_assignment` — contracts with **no plot assigned and no money collected**. Calling that a "registered deed" is wrong. | If the label is kept, use `status IN ('released')` for deeds actually delivered, or `status NOT IN ('draft','cancelled','for_plot_assignment')` for "contracts in progress". Better: replace with the §E.1 queue counts |
| KPI 2 sub-label **"Occupied / Reserved"** | `DashboardPage.tsx:95` | Only `occupiedPlots` is shown; `reserved` is not a real value | "N of M plots occupied or full" |
| **"reviewed & resolved"** | `RccDashboardPage.tsx:151` | Counts only `status === 'completed'`. The enum has 6 values; `contacted`, `approved`, `rejected`, `closed` are all omitted | `status != 'pending'` (and note `pending` is the only unresolved state in practice) |
| Burials table under heading **"Scheduled Interments"** | `RccDashboardPage.tsx:356,378` | Shows `burials.slice(0,5)` regardless of status — completed/cancelled rows appear | Filter `burial_status === 'scheduled'` |
| Inquiries list under **"Client Inquiries"** in the Pending queue | `RccDashboardPage.tsx:410,424` | Shows all 6 statuses in a section whose tab badge counts only `pending` | Filter to `pending`, or rename the tab |
| **"Plot"** column | `RccDashboardPage.tsx:384` | Prints `b.plot_id` — a ULID like `plt-01JQ…` — not a human-readable plot number | `b.plot?.plot_number` (`/api/burials` already eager-loads `plot` at `BurialController.php:90`) |
| **"Convert"** button | `RccDashboardPage.tsx:432-437` | Navigates to `/cemetery-admin/contracts` — it does not convert anything. The real action is `POST /api/inquiries/{inquiry}/create-contract` (`routes/web.php:337`) | Route to `/cemetery-admin/inquiries` focused on that inquiry, or invoke the endpoint |
| Admin donut **"Reserved"** slice | `DashboardPage.tsx:52` | Field does not exist in the API → always 0 | Delete |
| Audit table titled **"System Security & Audit Logs"** | `DashboardPage.tsx:135` | Shows unfiltered rows in reverse-chronological order — a routine `UPDATE_PROFILE` outranks a `risk_level='high'` `ACCESS_DENIED` | Risk-first ordering + show the `risk_level` column (indexed, and never displayed on either dashboard) |

## G.4 Calculation-correct-but-semantically-ambiguous (document, then relabel)

**Occupancy rate.** `DashboardController.php:25-27`:
```
occupancyRate = round((occupiedPlots + fullPlots) / totalPlots * 100)
```
This is **plot-level utilisation**, not slot-level occupancy. A capacity-8 apartment lot counts as 1 in the denominator and 1 in the numerator regardless of how many of its 8 stacks are filled.

**This is not a bug** — it is identical to `OccupancyReport.tsx:75` and `wherePlotStatus`'s own semantics, so the dashboard and the report are consistent. The fix is **labelling**, not arithmetic:
- Label it **"Plot utilisation"** and state the denominator is plots.
- If slot-level occupancy is wanted, it must be computed from `sum(plots.capacity)` (plus `ApartmentStack::sum(capacity)` for apartments) against the active-contract count. That is a genuinely different and arguably more meaningful number for a cemetery whose apartments hold 8 interments each.

## G.5 Duplicated values

| Duplication | Locations | Resolution |
|---|---|---|
| "Active contracts" computed **two different ways** | `DashboardController.php:39` (`notIn draft,cancelled`) vs `RccDashboardPage.tsx:216` (`notIn released,cancelled`) | Define **one** server-side helper. Both dashboards should call it |
| `occupied/available/full` computed in **both** the API and the Occupancy Report (client-side, from `computed_status`) | `DashboardController.php:20-22` vs `OccupancyReport.tsx:64-77` | Acceptable — different pages, different filters. But both must use the same definition (they do) |
| Burial/inquiry counts computed **both** server-side and client-side | `DashboardController.php:38,40,41` (unused) vs `RccDashboardPage.tsx:127,132,146` | Delete the client-side version; use the server counts |
| Settings defaults duplicated in **PHP and TSX** | `SettingsController.php:22-26` vs `SettingsPage.tsx:14-18` | 10 literals for 5 settings. Out of dashboard scope but worth noting |
| Role→home mapping in **three places** | `PostLoginRedirector.php:41-52`, `routes/web.php:86-96`, framework `RedirectIfAuthenticated::defaultRedirectUri()` → `/dashboard` | Drift risk. `PostLoginRedirector` is the designated source of truth and the other two bypass it |

## G.6 Missing but should exist

| Missing value | Why it matters | Source that already exists |
|---|---|---|
| Users total / active / suspended / by role | Replaces the fabricated `12` | `users` table |
| Pending first login | Real onboarding stall | `users.email_verified_at IS NULL` (`UsersPage.tsx:335`) |
| Outstanding / expired invites | Real onboarding stall | `UserInvite::scopeValid()` (`UserInvite.php:41-44`) |
| High-risk event count | The strongest security signal | `activity_logs.risk_level` (indexed) |
| `ACCESS_DENIED` count | Probing detection | `activity_logs.action` |
| Outstanding contract balance | Commercial reality | `contracts.balance_remaining` |
| Assignments awaiting verification | `AssignPlotController` has a whole `verified` bucket (`:443`) that nothing surfaces | `contracts.assignment_status` |
| `fullPlots` on the Admin page | Computed, never shown | `DashboardController.php:35` |
| Pending inquiries / burial counts on the Admin page | Computed, never shown | `DashboardController.php:38,40,41` |
| Live sessions | Real, unused | `sessions` table |
| Failed jobs | Real, unused | `failed_jobs` table |
| Email delivery health | Real, unused | `email_logs` |
| Disabled-flag list | Silent 404 source | `settings WHERE value='0'` |

## G.7 Correctly-excluded records — do not "fix" these

These are deliberate and must be preserved:

| Exclusion | Where | Why it is right |
|---|---|---|
| `draft`, `cancelled`, `for_plot_assignment` contracts do **not** count toward plot occupancy | `Plot::occupyingContracts()` (`Plot.php:151-159`) and `activeContractCountSql()` (`:318-321`) | `for_plot_assignment` always has `plot_id = NULL`; drafts are incomplete. This is the authoritative rule |
| `draft` contracts **do** still hold a bookable slot | `Plot::heldContracts()` / `getFreeSlotsAttribute()` (`:204-220`) | Two distinct, both-correct concepts: `occupant_count` (derived status) vs `free_slots` (bookability). **Keep both** |
| Converted inquiries leave the inquiry queue | `InquiryController.php:57` `whereDoesntHave('contract')` | Ticket semantics — once converted, the inquiry lives under Contracts |
| `is_active === false` (strict) defines suspended | `EnsureUserIsActive.php:22`, `LoginRequest.php:72`, `GoogleAuthController.php:148` | Legacy `NULL` rows are treated as **active** at all three sites. Any count using `whereNotNull` or truthiness will disagree with the login path |
| `/api/burials` withholds 18 fields from guests | `BurialController::GUEST_VISIBLE_FIELDS` (`:23-38`) | PII/financial containment. **Do not relax this** |
| `RebuildsEnumCheck` is currently unused | `app/Support/Migrations/RebuildsEnumCheck.php` | Kept intentionally (`docs/CLEANUP_REPORT.md:52`). Not a dashboard concern |

---

# H. Role and Access Separation

## H.1 Current enforcement — the parts that work ✅

| Control | Location | Verdict |
|---|---|---|
| `/admin/*` requires `role:super_admin` | `routes/web.php:116` | **Correct** |
| `/cemetery-admin/*` requires `role:cemetery_admin` | `routes/web.php:132` | **Correct** |
| Strict role check, no hierarchy | `EnsureUserRole.php:25` `in_array($user->role, $roles, true)` | **Correct** — super_admin does **not** inherit `/cemetery-admin/*` |
| Denial behaviour | `EnsureUserRole.php:42` `abort(403)` | **Correct** — 403, not a redirect |
| Role-denial audit trail | `EnsureUserRole.php:29-40` writes `ACCESS_DENIED` / `RBAC` / `risk_level='high'` | **Correct and valuable** — but silently suppressed for `role:engineer,silent` |
| Post-login redirect per role | `PostLoginRedirector.php:41-52` | **Correct** — and it validates `url.intended` against the target role's prefix (`:59-80`), so a stale `/cemetery-admin/map` deep link can't 403 a super_admin |
| `/dashboard` role dispatch | `routes/web.php:86-96` | **Correct** (a 3rd duplicate of the same mapping — §G.5) |
| Engineer isolation | `routes/web.php:167,171` `role:engineer,silent` | **Correct** — strict `engineer` only |
| User-management API locked to super_admin | `routes/web.php:251-260` `role:super_admin` on all 8 `/api/users*` routes | **Correct** ✅ |
| Admin page smoke test | `tests/Feature/AdminPagesSmokeTest.php` | Asserts 403 for wrong role |

## H.2 Authorization leaks 🔴

### H.2.1 `GET /api/dashboard` is not role-protected (P0)

`routes/web.php:243`:
```php
Route::get('dashboard', [DashboardController::class, 'show'])->middleware('feature_for_role:dashboard');
```
`EnsureFeatureForRole` → `FeatureService::roleCan($role,'dashboard')` → `Setting::get("role.{$role}.dashboard", '1')`.

The chain that fails:
1. `FeatureService::isEnabled()` **defaults to enabled** — `Setting::get($key, '1')` (`FeatureService.php:138`).
2. `MATRIX_ROLES = ['cemetery_admin']` (`FeatureService.php:75`).
3. `SettingSeeder` seeds 13 `role.cemetery_admin.*` keys and **zero `role.engineer.*` keys**.
4. `FeatureController::isKnownFlag()` (`:69-75`) loops `MATRIX_ROLES` only — so **`role.engineer.dashboard` can never be set to `0` through any application path.**

**Net effect: `role.engineer.dashboard` is permanently `true`.** An `engineer` can call `GET /api/dashboard` and read:
- `totalRevenue` = org-wide `Payment::sum('amount')` — the system's complete financial total
- `recentActivity` = 10 raw `ActivityLog` rows including `user_email`, `ip_address`, `attempted_url`, `risk_level`

The **Admin dashboard's own data source is not Admin-only.** The fix is a `role:` check, not a flag.

The identical fail-open pattern applies to every `feature_for_role:*` route that lacks an explicit `role:` — including `/api/contracts`, `/api/payments`, `/api/inquiries`, `/api/audit`, `/api/burials`, `/api/clients`, `/api/cemetery-data/export|import`, and every `map_editor` mutation.

### H.2.2 `/api/audit` reachable by non-admins (P1)

`routes/web.php:244` gates `/api/audit` with `feature_for_role:audit` **only**. `FeatureService::ADMIN_MODULES` *does* define an `audit` module (`FeatureService.php:57`), but only `role.cemetery_admin.*` is seedable — so `role.engineer.audit` is permanently `true`. **The `/admin/audit` page is `role:super_admin` (`:116`), but the API behind it is not.** An engineer can read the full audit trail: emails, IPs, attempted URLs, failed-login history.

### H.2.3 `/api/invites*` has no role gate (P1, pre-existing — note only)

`routes/web.php:390-394`: `GET/POST/DELETE /api/invites*` and `POST /api/invites/{token}/accept` sit inside `auth` with **no `role:` and no feature flag**. Any authenticated user of any role can list, mint, and revoke collaborators for any `cemetery_id`. `POST /api/invites/{token}/preview` (`:239`) is **fully public** and returns the collaborator email + token + role + the inviter's name and email.

Not a dashboard defect, but it **is** an Admin-surface concern: it means the audit/activity story on the Admin dashboard is incomplete for the collaboration module.

> **Removed since this audit.** The whole cemetery invitation surface described in
> H.2.3/H.2.4 is gone: `Api/InviteController`, every `/api/invites*` route,
> `/engineer/invite/{token}`, the `CemeteryCollaborator` model and the
> `cemetery_collaborators` table (dropped by `2026_10_10_000001_drop_cemetery_collaborators_table`).
> The Engineer header reads realtime presence only, and `WorkspacePresence::canAccess()`
> allows engineers and super admins alone. Do not build widgets against any of the
> objects below.

### H.2.4 `CemeteryCollaborator::ROLE_EDITOR` is dead (P1 — note only) — **table dropped**

`app/Models/CemeteryCollaborator.php:23-25` declares `editor|viewer`; `InviteController::store:60` writes it. **Nothing ever reads it.** No middleware, no scope, no policy. An "editor" and a "viewer" are indistinguishable to the server. Any dashboard widget counting "active editors per cemetery" would be reporting a fiction. **Do not build one.**

## H.3 Frontend inheritance — what the layouts do

| Aspect | `AdminLayout` | `CemeteryAdminLayout` | Verdict |
|---|---|---|---|
| Nav item list | `AdminLayout.tsx:210-217` — Dashboard, Audit Logs, User Accounts, Control Panel, Settings, My Profile | `CemeteryAdminLayout.tsx:214-221` — Dashboard, Contracts, Map, Reports, Ordinance, My Profile | ✅ **No cross-prefix leakage in either direction** |
| Reads `user.role`? | **Never** (zero occurrences) | Yes — `:224`, `:225` | ⚠️ Asymmetric |
| Nav filtering | `AdminLayout.tsx:219` `const filteredNavItems = navItems;` — **a no-op alias** | `CemeteryAdminLayout.tsx:223-234` — real per-role + per-feature gating with `?? true` fail-open default | ⚠️ Admin has no defence-in-depth |
| Role label | Hardcoded `"Role: Administrator"` (`:343`, `:510`) | Hardcoded `"Role: Cemetery Admin Staff"` (`:358`, `:525`) | ⚠️ Both ignore `user.role` |
| `super_admin` short-circuit in `moduleEnabled` | n/a | `CemeteryAdminLayout.tsx:224` — **dead code**, since `role:cemetery_admin` is strict and super_admin cannot reach `/cemetery-admin/*` | 🟡 Harmless |
| Shared items | `/profile` only | `/profile` only | ✅ Intentional and role-agnostic (`routes/web.php:399`) |
| Page components | `Pages/Admin/` (5 pages) | `Pages/Admin/` (**10 pages**) + `Pages/Cemetery Admin/` (1) | ⚠️ **10 Cemetery Admin pages live in the `Admin/` folder** — a maintenance trap, not a security issue |
| Docs accuracy | `docs/system-context.md:190` claims AdminLayout has a "role/module-filtered nav" — **it does not** | — | 🟡 Doc drift |

## H.4 Required separations for the new dashboards

1. **`GET /api/admin/dashboard` → `role:super_admin`.** Absolute, not flag-based. Admin metrics (revenue, user counts, audit counts, config) must never be readable by Cemetery Admin or ENGR.
2. **`GET /api/cemetery-admin/dashboard` → `role:cemetery_admin`.** Cemetery Admin operational counts are global today (§I), which is acceptable — but they must not be reachable by super_admin *by accident*, and must not be reachable by ENGR.
3. **No shared metrics payload.** Split `DashboardController` into role-specific endpoints. The current single bundle is exactly the "one generic dashboard with different labels" pattern the brief prohibits.
4. **Each queue row degrades independently.** Because `roleCan()` is fail-open and only `role.cemetery_admin.*` is writable, a Cemetery Admin queue bound to `feature_for_role:contracts` must hide itself when that flag is `0` rather than throwing and taking the page down.
5. **Derive role labels from `user.role`**, not literals.
6. **Remove the dead `filteredNavItems` alias** in `AdminLayout` — or implement the filtering it implies.
7. **Leave the Engineer area alone.** `/engineer` and `/engineer/workspace` are already strictly `role:engineer,silent` and use a completely separate `Engineer/Navbar.tsx`. No dashboard work should touch them.

---

# I. Company/Cemetery Scoping

## I.1 The finding that reframes this section

**There is no company concept and no cemetery entity table in this system.** Verified repo-wide:

- No `Company` model, no `companies` table, no `company_id` column anywhere.
- No `Cemetery` model, **no `cemetries` table**.
- `cemetery_id` is a **plain nullable `string`** — never a foreign key — on 11 tables:
  `path_nodes`, `plots`, `inquiries`, `cemetery_collaborators` (dropped), `cemetery_maps`, `border_nodes`, `blocks`, `plot_connections`, `reference_images`, `path_connections`.
- The closest thing to a cemetery record is `app/Models/CemeteryMap.php`, which stores one master-boundary row per park — and it has **zero relationships** (no `plots()`, no `collaborators()`, no `user()`).
- `User` has **no** `cemetery()` / `collaborations()` / `company()` relation (`User.php:118-136`).

**Therefore there is no per-cemetery or per-company access boundary for a Cemetery Admin user to cross.** Every user sees every cemetery. This is the system's actual design, not a bug — but it must be stated plainly, because the brief assumes boundaries that do not exist.

## I.2 What Admin can see

| Surface | Scope | Verdict |
|---|---|---|
| `/api/dashboard` | Global — no cemetery filter at all | Consistent with "Admin sees everything" ✅ |
| `/api/users*` | Global — `role:super_admin` (`:251-260`) | ✅ Correct for Admin |
| `/api/audit` | Global, unfiltered, unpaginated by default (`AuditController.php:48,66`) | ✅ Scope-correct; ⚠️ unbounded payload |
| `/api/contracts`, `/api/payments`, `/api/inquiries`, `/api/plots`, `/api/burials` | Global | ✅ Scope-correct for Admin |

## I.3 What Cemetery Admin can see

| Surface | Scope | Verdict |
|---|---|---|
| `/api/dashboard` | Global, **no cemetery filter** | ⚠️ Occupancy KPIs cannot be scoped — see I.5 |
| `/api/contracts` | **Global.** `ContractController::index` (`:34-84`) has no filters at all | ⚠️ Not cemetery-scoped |
| `/api/payments` | **Global.** `PaymentController::index` (`:16-21`) has no filters | ⚠️ Not scoped |
| `/api/inquiries` | Global, minus converted (`:57`) | ⚠️ Not scoped |
| `/api/plots` | **Global.** `PlotController::index` (`:62-92`) supports `section`, `lot_type`, `status`, `minPrice`, `maxPrice`, `search`, `page`, `limit` — **but NOT `cemetery_id`**, even though the column exists on `plots` | ⚠️ Not scoped |
| `/api/burials` | Global, **and public** (`routes/web.php:216`) | ⚠️ Not scoped |
| `/api/deceased-records` | **Global, `auth`-only, no role, no flag** (`routes/web.php:248`) — eager-loads `contract.client` (buyer PII) | 🔴 Over-broad (pre-existing, note only) |

**Consequence for the Cemetery Admin dashboard:** because there is no user↔cemetery binding, "what a Cemetery Admin can see within its authorised cemetery scope" is currently **everything**. This must be documented rather than assumed away.

## I.4 Frontend filters vs backend authorization

| Frontend filter | Backend backing | Verdict |
|---|---|---|
| `CemeteryAdminLayout.moduleEnabled()` (`:223-234`) — hides nav when `role.cemetery_admin.{module}` is `'0'` | ✅ Real: `EnsureFeatureForRole` 403s the route | ✅ Nav hiding **is** backed by enforcement |
| `module === 'map'` also checks `feature.map` (`:230`) | ✅ `cemetery-admin.map` route carries **both** `feature:map` and `feature_for_role:map` (`routes/web.php:158-159`) | ✅ Correctly dual-gated |
| Cemetery Admin dashboard "Contracts" tab → `/cemetery-admin/contracts` | ✅ `role:cemetery_admin` + `feature_for_role:contracts` | ✅ |
| Cemetery Admin dashboard inquiry "Convert" → `/cemetery-admin/contracts` | ✅ routable, ❌ but the wrong destination | Functional, semantically broken |
| `AdminLayout` nav | N/A — no filters, but every target is `role:super_admin` | ✅ Enforcement-only, which works |
| **Dashboard counts vs the pages they link to** | `/api/dashboard` counts are global; `/cemetery-admin/contracts` and `/api/plots?status=` are also global | ✅ **They match** — no count/page mismatch |

## I.5 Cross-scoping leakage risk

| Risk | Severity | Detail |
|---|---|---|
| Cemetery Admin sees all cemeteries' contracts/payments/plots | **Not a leak today** | No boundary exists to cross. It *is* a blocker for per-cemetery scoping later |
| **`contract.cemetery_id` does not exist** | **P1 blocker for future scoping** | `contracts` has no `cemetery_id`. Any per-cemetery contract scope would need `whereHas('plot', fn($q) => $q->where('cemetery_id', $id))` — **which silently excludes every `for_plot_assignment` contract** (they always have `plot_id = NULL`, `Plot.php:151-159`). A naive future implementation would under-count the plot-assignment backlog, which is precisely the number Cemetery Admin cares about most |
| Engineer can read any cemetery's map data | **Pre-existing** | GIS endpoints are gated by `feature_for_role:map_editor`, which is permanently `true` for engineers (§H.2.1); the `CemeteryCollaborator::role` enforcement that used to be absent no longer applies at all (the model and table are gone — §H.2.4). `tests/Feature/PublicCemeteryIsolationTest.php:260-287` codifies "each engineer can edit each cemetery independently" as intended |
| Optional-`cemetery_id` public endpoints return everything when the param is omitted | **P1 (pre-existing)** | `BlockController.php:17-19`, `BorderNodeController.php:21-23`, `ReferenceImageController.php:24-26`, `PlotConnectionController.php:26-28` — all use `if ($cemeteryId = $request->query('cemetery_id'))`. Omit the param → **every** cemetery's data, unauthenticated, gated only by `feature:map`. The intent is documented in `app/Support/RequiresCemeteryScope.php:24-27` ("organisation-wide endpoints intentionally stay unscoped") |
| `GET /api/cemetery-map` returns all parks | Informational | `CemeteryMapController.php:22` — `CemeteryMap::orderByDesc('created_at')->get()`, cached 1 h |

## I.6 Dashboard scoping recommendations

1. **Do not add a cemetery filter to the dashboards.** It would imply a scoping model the backend does not have. Any dropdown would be cosmetic and misleading.
2. **Label global KPIs honestly.** Every Cemetery Admin and Admin finance/occupancy figure must say "all cemeteries" or carry a tooltip. `totalRevenue` and `activeContracts` currently carry no such qualifier.
3. **Preserve count/page scope parity.** Any new endpoint must count over exactly the same predicate the destination page filters by — otherwise the dashboard becomes a liar. Today's parity is correct; keep it.
4. **If per-cemetery scoping is ever requested,** the blockers are: (a) no `cemetery_id` on `contracts`/`payments`/`burials`/`inquiries`-as-contracts, (b) `for_plot_assignment` contracts have no plot and therefore no derivable cemetery, (c) no user↔cemetery binding exists. That is a schema + auth design project, explicitly out of scope here.

---

# J. Dashboard UX Structure

## J.1 Principles

1. **Top = a handful of numbers. Middle = actionable queues. Bottom = reference.**
2. **Tables/lists beat charts whenever the user must process individual records.** Both dashboards' audiences do exactly that.
3. **One primary action per card.** A card that needs explaining needs removing.
4. **Never show a fake value.** A `0` is a valid, meaningful answer. `₱12,500` is not.
5. **Empty is a state, not an error.** "0 contracts awaiting release" is a success message.

## J.2 Admin — recommended hierarchy

```
┌─ TOP ────────────────────────────────────────────────────────────────────────┐
│ Users total · Users active · Suspended · Pending first login ·              │  5–6 compact KPI cards
│ Contracts total · Plots total                                               │
│ Each card: value + one-line meaning + destination on click. No charts.       │
└──────────────────────────────────────────────────────────────────────────────┘
┌─ MIDDLE ─────────────────────────────────────────────────────────────────────┐
│ NEEDS ATTENTION (only rows where count > 0; sorted by severity)             │  §F.2
│  · High-risk events (24h)      → /admin/audit                               │
│  · Blocked access attempts     → /admin/audit                               │
│  · Failed logins               → /admin/audit                               │
│  · Accounts pending 1st login  → /admin/users                               │
│  · Expired invites             → /admin/users                               │
│  · Disabled feature flags      → /admin/control-panel                       │
│  · Unconfigured address        → /admin/settings                            │
├──────────────────────────────┬───────────────────────────────────────────────┤
│ RECENT ADMINISTRATIVE ACTIONS  │ CONFIGURATION STATUS                        │
│ table: time · module · action  │ Cemetery identity (5 settings keys)         │
│ · user · risk · description    │ Feature-flag ratios (x / y enabled)          │
│ risk-first ordering            │ Disabled-flag list                           │
│ 10 rows, real, risk column     │ Deep-links into existing pages              │
└──────────────────────────────┴───────────────────────────────────────────────┘
┌─ BOTTOM ─────────────────────────────────────────────────────────────────────┐
│ QUICK ACTIONS: User Accounts · Audit Logs · Control Panel · Settings         │
└──────────────────────────────────────────────────────────────────────────────┘
```

**Why this shape:** the Admin has no daily transaction queue. Their job is *review*, so the page should be dominated by things that require a decision, plus a direct path to the four admin pages they own. Business KPIs are demoted to context; occupancy and revenue charts are **removed** entirely (they are Cemetery Admin/report concerns).

## J.3 Cemetery Admin — recommended hierarchy

```
┌─ TOP ────────────────────────────────────────────────────────────────────────┐
│ Needs action · Awaiting plot · Awaiting payment · Awaiting approval ·         │  5–6 cards,
│ Ready to release · Renewals due                                               │  each = a queue count
└──────────────────────────────────────────────────────────────────────────────┘
┌─ MIDDLE ─────────────────────────────────────────────────────────────────────┐
│ NEEDS ATTENTION — 8 rows, one per next_action.key, cascade priority order,   │
│ each showing count + the 3 highest-priority contract rows inline             │
│ (contract number · client · plot · amount · badge) → click opens workspace    │
│ Secondary chips: Pending inquiries · Scheduled interments · Instalments due  │
└──────────────────────────────────────────────────────────────────────────────┘
┌─ MIDDLE ─────────────────────────────────────────────────────────────────────┐
│ PLOT & OCCUPANCY          │ PAYMENTS                                        │
│ Available / Occupied /     │ Collected 30d · Outstanding balance ·          │
│ Full / utilisation %       │ Unpaid contracts count                        │
│ (from scopeWherePlotStatus)│ Last 8 receipts table (OR, date, amount,       │
│ Assignment backlog chips:  │ contract, collected_by)                       │
│ unassigned / assigned /     │                                                │
│ verified                    │                                                │
└─────────────────────────────┴────────────────────────────────────────────────┘
┌─ BOTTOM ─────────────────────────────────────────────────────────────────────┐
│ UPCOMING INTERMENTS (next 14 d) · PENDING INQUIRIES · RECENT ACTIVITY        │
│ QUICK ACTIONS: New Contract · Assign Plot · Record Payment · Burials · Reports│
└──────────────────────────────────────────────────────────────────────────────┘
```

**Why this shape:** Cemetery Admin's job is *processing*, so the queue is the hero and the KPIs are derived from it. A "Contracts Needing Action" table with inline rows beats a chart of contract statuses, because the clerk needs to open the specific contract, not observe a distribution.

## J.4 Component-type decisions

| Information | Correct component | Do **not** use |
|---|---|---|
| Queue count | KPI card with a destination link | A pie chart |
| Contracts awaiting action | **Table/list with inline rows** | A status-distribution chart |
| Plot status breakdown | A compact **stacked bar or 4 labelled counts** | A donut with a dead slice |
| Plot-level detail | Table (already exists: `/cemetery-admin/reports?report=occupancy`) | — |
| Audit / activity | Table with `risk_level` column | — |
| Configuration | Definition list (label → value) | Cards |
| "Needs attention" | List of condition rows, each with count + CTA | Toasts, modals, banners |
| Revenue trend over time | **Small table or sparkline** — only if the aggregation is real | A line chart fed by literals |
| Empty queue | One line of reassuring copy inside the existing panel (today's `:308-312` pattern ✅) | A full-page empty state |

---

# K. Quick Actions

**Rule: quick actions are shortcuts to *existing* destinations. They must not duplicate the sidebar.** Six to eight actions maximum per dashboard. Every one below already exists as a route or a workflow action.

## K.1 Admin

| Action | Destination | Exists? | Priority |
|---|---|---|---|
| User Accounts | `/admin/users` | ✅ `routes/web.php:123-124` | **P0** |
| Audit Logs | `/admin/audit` | ✅ `:121-122` | **P0** |
| Control Panel | `/admin/control-panel` | ✅ `:125-126` | **P0** |
| Settings | `/admin/settings` | ✅ `:127-128` | **P0** |
| Add Staff Account | `/admin/users` + open the Add modal | ✅ `UsersPage.tsx:532-740` — requires a small prop/query-param addition | **P1** |
| Reports (financial ledger, occupancy) | `/cemetery-admin/reports?report=ledger` | ✅ super_admin can reach it — `roleCan` short-circuits (`FeatureService.php:147`) and `FeatureService::roleCan` returns `true` for super_admin regardless of the `role.cemetery_admin.reports` flag | **P2** |
| My Profile | `/profile` | ✅ | **P2** |

**Do not add:** import/export of cemetery data (`/api/cemetery-data/export|import` is `map_editor`-gated and would expose a full DB dump to a super_admin who is not necessarily an engineer), raw SQL/tinker, or any engineer tool.

## K.2 Cemetery Admin

| Action | Destination | Exists? | Priority |
|---|---|---|---|
| New Contract | `/cemetery-admin/contracts/create` | ✅ `routes/web.php:143-144` → `ContractCreateController@index` | **P0** |
| Assign Plot | `/cemetery-admin/assign-plot` | ✅ `:147-148` | **P0** |
| Record Payment | `/cemetery-admin/contracts` (list, filtered to payable) or open a contract's payment modal | ✅ `RecordPaymentModal.tsx`, `ContractWorkspace.tsx:213` | **P0** |
| Contracts | `/cemetery-admin/contracts` | ✅ `:141-142` | **P0** |
| Renew Contract | `/cemetery-admin/contracts` filtered to `can_renew` — the Renewals tab's `ready` chip filter | ✅ `RenewContractModal.tsx`, `RenewalsTable.tsx:126-134` | **P1** |
| Burial / Permit | `/cemetery-admin/burials` | ✅ `:153-154` | **P1** |
| Inquiries | `/cemetery-admin/inquiries` | ✅ `:162-163` — **currently has no nav item** (`CemeteryAdminLayout.tsx:214-221`) | **P1** |
| Payments | `/cemetery-admin/payments` | ✅ `:151-152` — **no nav item** | **P1** |
| Reports | `/cemetery-admin/reports` | ✅ `:155-156` | **P1** |

**Cemetery Admin nav coverage gap (P1):** `routes/web.php:147-162` defines 9 `role:cemetery_admin` pages; `CemeteryAdminLayout.tsx:214-221` lists 5 in the sidebar (Dashboard, Contracts, Map, Reports, Ordinance). `payments`, `burials`, `inquiries`, and `assign-plot` are reachable **only** via direct URL. `tests/Feature/AdminPagesSmokeTest.php:40` still calls it "seven tabs". Either add nav items or ensure the dashboard's quick actions cover them — **quick actions are not a substitute for navigation** (see the K rule).

---

# L. Charts and Trends

**Overall verdict: delete the Admin charts; keep the Cemetery Admin chart-free.**

## L.1 Current charts

| Chart | Location | Purpose claimed | Data source | Verdict |
|---|---|---|---|---|
| Donut — "Park Capacity Overview" | `DashboardPage.tsx:50-54` → `DashboardCharts.tsx:23-61` | Plot status distribution | `availablePlots` ✅, `occupiedPlots` ✅, `reservedPlots` ❌ (**field does not exist**) | **Remove.** A 3-slice donut with one permanently-zero slice is worse than no chart. It also omits `fullPlots`, which *is* computed |
| Line — "Revenue & Collection Projection (₱)" | `DashboardPage.tsx:56-64` → `DashboardCharts.tsx:64-79` | Monthly revenue trend | **6 of 7 points are literals**; Jul = lifetime `Payment::sum`, not a month | **Remove.** No monthly aggregation query exists anywhere in the codebase. The chart asserts a trend that was never measured |

**`DashboardCharts.tsx` itself is clean** — pure, stateless, no defaults, no mock data (`DashboardCharts.tsx:14-17`). The corruption is entirely in the caller's props. It can be kept as a component if real data is ever wired in. One minor issue: the Y-axis formatter renders `₱25k` with no space (`:70`).

## L.2 Charts worth keeping — none today, two conditionally

### L.2.1 Monthly collections trend (Admin **or** Cemetery Admin) — P3, only if aggregated server-side

| Attribute | Specification |
|---|---|
| **Purpose** | Show whether collections are rising or falling |
| **Data source** | `payments.amount` grouped by month on `payment_date` |
| **Time range** | Last 6 or 12 months, explicit |
| **Grouping** | `DATE_TRUNC('month', payment_date)` — **Postgres only**. Must branch on `DB::getDriverName()` exactly as `BurialController.php:80-84` already does for `nullif(...)::integer`. CI runs SQLite **and** MySQL 8, so a Postgres-only expression will break CI |
| **Calculation** | `SUM(amount)` per bucket; **exclude nothing** but label it "all payments incl. renewals" |
| **Why the role needs it** | Admin (system oversight) or Cemetery Admin (cash-flow planning) |
| **Verdict** | **Optional.** A compact table (month → total) is equally useful, cheaper, and driver-safe. **Prefer the table** |

### L.2.2 Plot status split — P2, and only as a stacked bar

| Attribute | Specification |
|---|---|
| **Purpose** | Show inventory mix at a glance |
| **Data source** | `Plot::whereAvailable()` / `whereOccupied()` / `whereFull()` — the **existing, authoritative** scopes |
| **Grouping** | None; 3 buckets |
| **Calculation** | Three `count()`s from `scopeWherePlotStatus` |
| **Why the role needs it** | Cemetery Admin needs the *available* count; Admin does not |
| **Verdict** | **Four labelled counts are better than any chart** for 3 numbers. If a bar is used, it must include **Full** and exclude the non-existent "Reserved" |

## L.3 Charts explicitly recommended against

| Rejected chart | Why |
|---|---|
| Contract status distribution pie (current `:289-296` chips) | Already solved correctly as chips. 11 possible statuses; a pie cannot render the queue order the clerk actually works in |
| Users by role pie | 3 values. Use a one-line sentence: "3 super admins · 12 Cemetery Admin · 2 engineers" |
| Activity-over-time line | `activity_logs` has no date bucket in any existing query. Adds a query for a trend nobody acts on |
| Occupancy gauge | The Occupancy Report already provides filtered counts + CSV/XLSX export (`OccupancyReport.tsx:92-103`). A gauge adds nothing |
| Any chart on the Cemetery Admin dashboard | **Deliberate omission. Cemetery Admin needs action, not analytics. Keep it that way** |

---

# M. Empty, Loading, and Error States

**Current state on both dashboards: a single full-page spinner, and no error state at all.** Both pages `console.error` and continue (`DashboardPage.tsx:32-34`, `RccDashboardPage.tsx:62-66`). Combined with the `\|\|` fallbacks, **a failed request produces a fully-populated, entirely fabricated dashboard.**

## M.1 Required behaviour matrix

| Condition | Admin Dashboard | Cemetery Admin Dashboard |
|---|---|---|
| **Initial load** | Per-section skeletons; KPI cards show a pulse placeholder, not `0` | Per-section skeletons; queue rows show pulse lines |
| **A section's request fails** | That section shows an inline error: message + "Retry" button. **Other sections still render.** | **Same — this is the critical fix.** One failed request must not blank the page |
| **All requests fail** | Full-page error with a Retry action and the real HTTP status if 403/404 | Full-page error distinguishing **403** ("module disabled by administrator") from **404** ("feature off") from **network** — the `feature:` vs `feature_for_role:` split makes these genuinely different diagnoses (`EnsureFeatureEnabled` 404s, `EnsureFeatureForRole` 403s) |
| **Zero records** | Show `0`. Label it. E.g. "0 plots mapped — no cemetery data has been imported yet" | Show `0` with a positive frame: the current `"All contracts are finalized. Great work!"` pattern (`RccDashboardPage.tsx:308-312`) is correct and should be reused |
| **No pending tasks** | Render the Needs Attention block as collapsed/satisfied: *"No high-risk events, no pending invitations, no blocked access attempts."* Do **not** hide it — absence of alerts is information | Collapse the queue to a single success line. Do **not** show eight zero-rows |
| **No activity** | "No recorded events." (today an empty `<tbody>` renders silently) | Same |
| **No records in scope** | N/A today (no scoping exists — see §I) | Same. When scoping arrives: "No contracts in your cemetery scope" |
| **Value is genuinely 0** | Render `0`. **Never a fallback** | Render `0`. **Never `'12,500'`** |
| **Value is null** | Render an em-dash + tooltip, or `0` with a note. Never a bare `₱` (`DashboardPage.tsx:105`) | Same |
| **Stale / partial** | Show "Updated {time}" | Same |
| **403 / 404 from a feature flag** | n/a (super_admin short-circuits `roleCan`) | **Hide the affected queue row and show an inline notice**: "Contracts module is disabled by the administrator." This is the fix for the `Promise.all` blast radius (§M.2) |

## M.2 The `Promise.all` blast radius (P0)

`RccDashboardPage.tsx:43-48`:
```ts
const [dashRes, inqRes, burRes, ctrRes] = await Promise.all([
  window.axios.get('/api/dashboard'),
  window.axios.get('/api/inquiries'),
  window.axios.get('/api/burials'),
  window.axios.get('/api/contracts'),
]);
```
One rejection discards **all four** results (the array never destructures), and `stats`, `inquiries`, `burials`, `contracts` all stay at their initial `null`/`[]`. The page then renders with `|| '12,500'` and four empty tabs.

**Concrete trigger:** an admin sets `role.cemetery_admin.inquiries` to `0` in the Control Panel (`FeatureService.php:45-59` defines the module; `FeatureController.php:69-75` makes it writable). `/api/inquiries` now 403s → **the entire Cemetery Admin dashboard breaks**, including contract counts that had nothing to do with the disabled module.

**Required fix:** `Promise.allSettled` (or independent `try/catch` per request), per-section error state, and per-queue flag awareness so a disabled module hides its own row.

> `docs/system-context.md:193` claims `/api/inquiries` and `/api/burials` are fetched "only when `role === cemetery_admin`". **They are not** — all four calls are unconditional. Doc drift to fix alongside.

## M.3 Silent failures that must gain surfaces

| Failure | Where | Current behaviour | Required |
|---|---|---|---|
| Notification poll fails | `AdminLayout.tsx:71`, `CemeteryAdminLayout.tsx:73` | `catch (e) { void e; }` — **indistinguishable from "no notifications"** | A subtle offline indicator on the bell after ≥ 2 consecutive failures |
| `GET /api/settings` 403 (Cemetery Admin) | `CemeteryAdminLayout.tsx:127,135` | Swallowed → **Institution & Address permanently empty for every Cemetery Admin user** (`routes/web.php:262` is super_admin-only) | Either share settings via `HandleInertiaRequests` or a public read-only shape; at minimum hide the fields rather than showing empty disabled inputs |
| `GET /api/profile` fails | `AdminLayout.tsx:138`, `CemeteryAdminLayout.tsx:141` | `hasPassword` stays `true` → the Security tab offers "change password" to a Google-only account with no password | Default `hasPassword` to `null` and render the Security tab in a loading/unknown state |
| Dashboard request 403/404 | Both pages | Silent | Distinguish flag-off (404) from permission (403) from network |
| `FileReader.onerror` / `img.onerror` | `AdminLayout.tsx:156-183`, `CemeteryAdminLayout.tsx:159-186` | Not handled — a corrupt upload silently keeps the old avatar | Handle both; show an error |

---

# N. Performance Considerations

**Nothing below is implemented here.** These are the queries that would become expensive, identified so the future implementation avoids them.

## N.1 `DashboardController::show` — 4 full `plots` scans

`DashboardController.php:18-22` issues `Plot::count()`, `Plot::whereAvailable()->count()`, `Plot::whereOccupied()->count()`, `Plot::whereFull()->count()`. **Each of the last three evaluates a correlated subquery per plot row** (`Plot.php:318-321`):
```sql
(SELECT COUNT(*) FROM contracts
 WHERE contracts.plot_id = plots.id
   AND contracts.status NOT IN ('draft','cancelled','for_plot_assignment'))
```
With `capacity` compared to that count. At 1,000 plots × 3 queries, that is ~3,000 correlated subqueries per dashboard load — **for both dashboards, on every page view.**

**Recommendation:** one pass, three `SUM(CASE WHEN ...)` aggregates, or better, a single derived table joined once. Add an index on `contracts(plot_id, status)` — **`contracts` currently has no composite index for this**; `refreshPaymentTotals()` also does `payments()->sum('amount')` per contract.

## N.2 `/api/contracts` — unbounded, N+1-ish, **and it writes on GET**

`ContractController::index` (`:34-84`):
- `Contract::with([...])->orderByDesc('created_at')->get()` — **the entire table**, no pagination, no filters.
- Per row: `nextActionFor()` (loads `client, plot, deceasedRecords, deceasedRecord, payments, importBatch.user`) and `renewalFeeAmount()` (memoised per lot-type/area, `:251-255`) and a `renewal_email` lookup — **effectively N+1**.
- **GET performs writes:** backfills `contract_number` when missing and `save()`s it (`:37-40`), and calls `computeTermStatus()` → `saveQuietly()` (`:41`).

**The Cemetery Admin dashboard calls this endpoint on every load to compute six client-side counts.** A single 5,000-contract deployment would serialise 5,000 full contract objects plus their relations over JSON, and write to the DB twice per null-numbered row, on a page view.

**Recommendation:** the Cemetery Admin dashboard must not need `/api/contracts`. A dedicated count endpoint (`GET /api/cemetery-admin/dashboard`) with ~15 `count()` queries serves the KPIs. If a queue list is needed, request a **filtered, limited** list — `ContractController::index` accepts **no** query parameters today, so this needs either a new endpoint or opt-in filters. Separately, the write-on-GET should move out of the read path regardless.

## N.3 `/api/burials` — unbounded, eager-loading everything

`BurialController.php:74-101` loads the full table, `orderByRaw` on `coalesce(section,'')` and a driver-aware `nullif(ledger_number,'')::integer`, then eager-loads `plot` + `contract` for authenticated users. The guest branch calls `->get()` a **second time** inside `map()`.

**Recommendation:** the dashboard only needs counts plus a 14-day window. Neither requires the full table.

## N.4 `/api/inquiries` — unbounded

`InquiryController.php:56-59` — full `with(['client','plot','contract'])` + `whereDoesntHave('contract')` + `get()`. Used on the dashboard only to count `status='pending'`.

## N.5 `/api/payments` — unbounded

`PaymentController.php:18` — `Payment::with('contract')->orderByDesc('created_at')->get()`.

## N.6 `/api/audit` — unbounded by default

`AuditController.php:48` — pagination is **opt-in** (`if ($request->filled('page'))`); without `?page=`, `:66` returns the **entire** `activity_logs` table. `AuditPage.tsx:36` calls it with **no params**, so the Admin Audit page downloads everything and paginates client-side at `pageSize = 10` (`AuditPage.tsx:32`).

`activity_logs` is explicitly designed for permanent retention (`ActivityLog.php:28-36` — *"security evidence must never be silently pruned by volume. Consumers should filter/paginate instead"*). `AuditPage.tsx` violates that contract. Any Admin dashboard panel reusing `/api/audit` **must** pass `page`/`per_page`.

## N.7 `/api/plots` — already paginated ✅

`PlotController.php:87-92` — `paginate($limit, ..., 'page', $page)` with `$limit` clamped to `max 10000`. `OccupancyReport.tsx:33` requests `limit: 10000` — i.e. it downloads the entire park to compute counts client-side. This is the **pattern to stop repeating**, not a model to copy.

## N.8 Duplicate work already in the codebase

| Issue | Detail |
|---|---|
| "Active contracts" computed twice, differently | `DashboardController.php:39` vs `RccDashboardPage.tsx:216` |
| Unused API fields | `fullPlots`, `pendingInquiries`, `completedBurials`, `scheduledBurials` computed (`:35,38,40,41`) and never rendered — 4 wasted queries per load |
| `ActivityLog::limit(10)` fetched, 5 rendered | `DashboardController.php:42` vs `DashboardPage.tsx:158` |
| `FeatureService::all()` on every Inertia request | `HandleInertiaRequests.php:33` — cached 3600 s, so cheap. ✅ Fine |
| `Setting::get()` bypasses cache | `Setting.php:19-22` — every read is a `SELECT`. Fine for one-off settings, wrong for per-row use |

## N.9 Performance requirements for the new endpoints

1. **`GET /api/admin/dashboard`** — target ≤ ~15 aggregate queries, no `->get()` of a full table, no N+1. All `count()`/`sum()`/`selectRaw`.
2. **`GET /api/cemetery-admin/dashboard`** — same, plus the 8 queue counts. Where a queue needs a *list*, request a **bounded** slice (`limit(3)` inline rows) rather than the full set.
3. **Cache candidates:** none of the queue counts (they must be live). Occupancy counts **could** be cached 60–300 s given how slowly they change — but only if the cache is invalidated on contract status change, or it will drift from the pages it links to (§I.4 parity requirement). **Recommendation: no cache in v1; optimise the SQL instead.**
4. **Indexes worth adding** (schema change — explicitly out of scope for this task, listed for the implementer): `contracts(plot_id, status)`, `contracts(status)`, `contracts(import_batch_id)`, `plots(section)`, `burials(burial_date, burial_status)`, `installment_schedules(due_date, status)`. Note `users.last_login_at` and `users.email_verified_at` are **unindexed**, as are `authorized_at`, `must_set_password`, and `password_changed_at`.

---

# O. Final Recommended Dashboard Blueprint

Based entirely on verified tables, columns, scopes, and endpoints in this repository.

## ADMIN DASHBOARD — `/admin/dashboard`

1. **System Overview** *(KPI row — real counts, replacing the fabricated `12`, `80`)*
   - Users: total · active (`is_active = true`) · suspended (`is_active = false`) · pending first login (`email_verified_at IS NULL`)
   - Records: contracts · plots
   - Source: `users`, `contracts`, `plots`. Each card links to its page.
   - **No charts. No occupancy. No revenue card** — those are Cemetery Admin/report concerns.

2. **User & Access** *(table + chips)*
   - Role distribution: `groupBy('role')` → `super_admin · cemetery_admin · engineer`
   - Outstanding invites: `UserInvite::scopeValid()` — reuse, don't re-derive
   - Never signed in: `last_login_at IS NULL`
   - Recent accounts: 5 newest, click → `/admin/users`
   - *Not included:* `must_set_password`, `authorized_at`, `is_legacy_sso` — dangling columns with no defined meaning

3. **System Activity & Security** *(the Admin's core asset — replaces the current unfiltered 5-row table)*
   - High-risk events (24 h): `risk_level = 'high'` — indexed
   - Blocked access attempts (7 d): `action = 'ACCESS_DENIED'`
   - Failed logins (24 h): 4 actions
   - Table (10 rows): time · module · action · user · **risk** · description, **risk-first ordering**
   - **Visible caveat:** GIS and `DeceasedRecord` mutations are untracked

4. **Configuration Status** *(replaces the fabricated charts)*
   - Cemetery identity: the 5 `settings` keys
   - Feature-flag ratios: `x / y enabled` for public tools, role modules, engineer tools (`FeatureService::all()`)
   - Disabled flags list: `settings WHERE value = '0'`
   - Unconfigured address: `Setting::get('address','') === ''`
   - *Not included:* version, environment, PHP/Laravel version, uptime, migration status — **none of this exists**

5. **Needs Attention** *(only rows with `count > 0`; severity-ordered)*
   - High-risk events → `/admin/audit`
   - Blocked access attempts → `/admin/audit`
   - Failed logins → `/admin/audit`
   - Accounts pending first login > 30 d → `/admin/users`
   - Expired outstanding invites → `/admin/users`
   - Suspended accounts → `/admin/users`
   - Disabled feature flags → `/admin/control-panel`
   - Unconfigured address → `/admin/settings`
   - Contracts stuck > 30 d in one status → `/cemetery-admin/reports?report=contracts`
   - Imported contracts never plot-assigned > 30 d → `/cemetery-admin/reports?report=contracts`
   - *Excluded:* failed-jobs and email-failure rows have **no destination page** — either build one or omit

6. **Quick Actions** — User Accounts · Audit Logs · Control Panel · Settings · Add Staff Account

**Removed entirely:** the donut chart, the "Revenue & Collection Projection" line chart, the "Sections A - D Active" strings.

---

## Cemetery Admin DASHBOARD — `/cemetery-admin/dashboard`

1. **Operational Overview** *(KPI row — 6 cards, all server-counted, all queue-derived)*
   - Needs action · Awaiting plot · Awaiting payment · Awaiting approval · Ready to release · Renewals due
   - Every card links into the queue it summarises.

2. **Needs Attention / Next Actions** *(the hero section — replaces today's 4-tab client-side filter)*
   - **Eight queue rows**, one per `next_action.key`, in the cascade's own priority order:
     `edit_contract` → `assign_plot` → `record_payment` → `generate_contract` → `approve_treasurer` → `approve_mayor` → `finalize_release` → `renew`
   - Each row: count + up to 3 highest-priority contracts inline (contract number · client · plot · amount · `NextActionBadge`) → click opens `/cemetery-admin/contracts?contract={id}` in the workspace
   - Secondary chips: Pending inquiries · Scheduled interments (14 d) · Instalments due (3 d) · Imported backlog · Leases expiring (30 d)
   - **Each row hides itself if its `role.cemetery_admin.*` module flag is `'0'`** — the fix for the `Promise.all` blast radius.

3. **Plot & Occupancy** *(counts + backlog — no donut)*
   - Available / Occupied / Full via `Plot::scopeWherePlotStatus` — **never** `plots.status`
   - Plot utilisation %, labelled as plot-level; slot-level shown separately if wanted
   - Assignment backlog from `AssignPlotController::stats()`: unassigned / assigned / verified + per-import-batch
   - By-section distribution (optional)

4. **Payments** *(real figures, no fabrication)*
   - Collected 30 d · Outstanding balance (`sum(balance_remaining)`) · Unpaid contract count · Contracts partially paid
   - Last 8 receipts: OR number · date · amount · contract · collected_by
   - Instalments due, using `status != 'paid'` so `partial` rows are included

5. **Upcoming Interments** *(next 14 d)*
   - `burial_status = 'scheduled'`, sorted by `burial_date`, showing **`plot.plot_number`** (not `plot_id`)
   - Click → `/cemetery-admin/burials`

6. **Pending Inquiries** *(`status = 'pending'` only)*
   - Oldest first, with a **working** Convert action (`POST /api/inquiries/{id}/create-contract`) — fixing today's button that just navigates to `/cemetery-admin/contracts`

7. **Recent Activity** *(module-scoped — `Contracts`, `Payments`, `Burials`, `Inquiries` only)*
   - Admin keeps the global feed. This separation is deliberate.

8. **Quick Actions** — New Contract · Assign Plot · Record Payment · Contracts · Renew · Burial/Permit · Reports
   - **Plus:** add nav items for Payments / Burials / Inquiries, or accept that these are deep-link-only — quick actions are not a substitute for navigation.

**Removed:** the welcome banner (and its `v1.2`, fake "Active Work Session", and "operations are running smoothly"), the "Sections A - D active" string, the `'12,500'` fallback.

---

# P. Implementation Priority

## P0 — Critical (misleading data, security, workflow)

| # | Item | Location | Why P0 |
|---|---|---|---|
| 1 | Delete the hardcoded `12` "Staff Access" KPI | `DashboardPage.tsx:116` | A fabricated number presented as a live system metric |
| 2 | Delete the fabricated revenue chart (6 of 7 literals) | `DashboardPage.tsx:56-64` | Asserts a trend never measured |
| 3 | Delete the `\|\| '12,500'` fallback | `RccDashboardPage.tsx:184` | Invents ₱12,500 of collections on a zero-payment install |
| 4 | Replace all `\|\|` fallbacks with `??` | `DashboardPage.tsx:83,63`; `RccDashboardPage.tsx:184` | `\|\|` converts a legitimate `0` into a lie |
| 5 | Remove the non-existent `reservedPlots` donut slice | `DashboardPage.tsx:52` | Permanently 0; `reserved` is not a value in the schema |
| 6 | Add `role:super_admin` to `GET /api/dashboard` (or split it) | `routes/web.php:243` | Org-wide revenue + audit rows are readable by `engineer` today, because `role.engineer.dashboard` is unseeded, fail-open, and unwritable (`FeatureService.php:75,138`; `FeatureController.php:69-75`) |
| 7 | Replace `Promise.all` with per-request handling + per-section error state | `RccDashboardPage.tsx:43-48` | One disabled module flag (`role.cemetery_admin.inquiries='0'`) currently blanks the entire Cemetery Admin dashboard |
| 8 | Add a real error state to both dashboards | `DashboardPage.tsx:32-34`; `RccDashboardPage.tsx:62-66` | A failed request currently produces a fully-populated fake dashboard |
| 9 | Fix `activeContracts` labelling or the definition | `DashboardController.php:39`; `RccDashboardPage.tsx:165` | "Active Deeds registered" counts `for_plot_assignment` contracts that have no plot and no payment; also contradicts the Cemetery Admin page's own definition |
| 10 | Fix the burials "Plot" column | `RccDashboardPage.tsx:384` | Prints a raw ULID where a plot number is expected |
| 11 | Fix the inquiry "Convert" CTA | `RccDashboardPage.tsx:432-437` | Navigates to `/cemetery-admin/contracts`; does not convert |
| 12 | Remove hardcoded "Sections A - D Active" prose | `DashboardPage.tsx:84`; `RccDashboardPage.tsx:170` | Unverifiable claim about `plots.section` |
| 13 | Remove `"v1.2"`, the fake "Active Work Session" pill, and "operations are running smoothly" | `RccDashboardPage.tsx:114, 99-100, 105` | No version source of truth; no heartbeat check; unconditional health claim |
| 14 | Filter the burials table to `scheduled` (or rename the section) | `RccDashboardPage.tsx:378` | Shows completed/cancelled rows under "Scheduled Interments" |
| 15 | Fix "reviewed & resolved" | `RccDashboardPage.tsx:151` | Counts 1 of 6 resolved inquiry statuses |

## P1 — Important (missing operational / administrative value)

| # | Item | Rationale |
|---|---|---|
| 16 | **Real `next_action` work queues on Cemetery Admin** — 8 rows from `ContractWorkspaceService::computeNextAction` | The server already computes the single next step per contract. This is the largest value-add available and requires **zero new business logic** |
| 17 | **Renewals queue on Cemetery Admin** | `can_renew`, `renewal_available_at`, `term_status`, and `next_action.key='renew'` are **already returned** by `/api/contracts` (`ContractController.php:65-67`) and completely unused. Highest-value recurring revenue |
| 18 | **Payment queue + outstanding balance on Cemetery Admin** | `balance_remaining` is maintained by `refreshPaymentTotals()`; the payable window is enforced in `PaymentController.php:42-53` |
| 19 | **Plot-assignment backlog** | `AssignPlotController::stats()` already returns total/unassigned/assigned/verified + per-batch |
| 20 | **Real user & security data on Admin** — users by role, active/suspended, pending first login, outstanding invites, `risk_level='high'` count, `ACCESS_DENIED` count | Replaces the entire "Staff Access" concept with something true and actionable |
| 21 | **Configuration status on Admin** — 5 settings keys, feature-flag ratios, disabled-flag list | `ControlPanelPage.tsx` already computes the ratios; the Admin dashboard is their natural home |
| 22 | **Risk-first ordering + `risk_level` column on the audit table** | `activity_logs.risk_level` is indexed and never displayed. A routine `UPDATE_PROFILE` currently outranks a high-risk denial |
| 23 | **"Needs Attention" on Admin** (§F.2) | The Admin has no actionable surface at all today |
| 24 | **Cemetery Admin nav items for Payments / Burials / Inquiries** | 4 routable `role:cemetery_admin` pages have no nav entry |
| 25 | **Fix the Cemetery Admin Institution/Address fields** — `GET /api/settings` is `role:super_admin` | Permanently empty for every Cemetery Admin user, error swallowed (`CemeteryAdminLayout.tsx:127,135`) |
| 26 | **Move the write-on-GET out of `ContractController::index`** (`:37-41`) | `contract_number` backfill + `saveQuietly()` on every page view |
| 27 | **Verify the `PaymentController::update/destroy` gap** | `store()` applies the balance-aware `markPaid()` (`:72`); `update()`/`destroy()` (`:86-121`) do not — an edited or deleted payment can leave a settled contract stuck in `rental_computed`. **Pre-existing business logic — flagged, not changed here** |
| 28 | **Gate `/api/audit` with `role:super_admin`** | Currently reachable by engineer/cemetery_admin via fail-open `role.engineer.audit` |

## P2 — Improvement (UX, organisation, presentation)

| # | Item |
|---|---|
| 29 | Per-section loading skeletons instead of a full-page spinner |
| 30 | Derive role labels from `user.role` — `AdminLayout.tsx:343,510` and `CemeteryAdminLayout.tsx:358,525` are hardcoded literals |
| 31 | Implement or delete the dead `filteredNavItems` alias at `AdminLayout.tsx:219` |
| 32 | Distinguish the two legitimate occupancy concepts in the UI: `occupant_count` / `remaining_capacity` (derived status) vs `free_slots` / `heldContracts` (bookability including drafts) — `Plot.php:184-220` |
| 33 | Relabel "Occupancy Rate" as **plot utilisation** (denominator is plots, not slots) — `DashboardController.php:25-27`, `OccupancyReport.tsx:75` |
| 34 | Scope-qualify the global finance figures ("all cemeteries", "includes renewals") — `Payment::sum('amount')` is currently unqualified on both dashboards |
| 35 | Add empty states to the Admin audit table (an empty `<tbody>` currently renders silently) — `DashboardPage.tsx:157-176` |
| 36 | Surface notification-poll failure after ≥ 2 consecutive failures — `AdminLayout.tsx:71`, `CemeteryAdminLayout.tsx:73` |
| 37 | Default `hasPassword` to `null` in both layouts so a failed `GET /api/profile` doesn't offer "change password" to a Google-only account — `AdminLayout.tsx:56,138` |
| 38 | Handle `FileReader.onerror` / `img.onerror` in the avatar cropper — `AdminLayout.tsx:156-183`, `CemeteryAdminLayout.tsx:159-186` |
| 39 | Filter the Cemetery Admin inquiries list to `status = 'pending'` (or rename the tab) and show a numeric badge instead of a dot — `RccDashboardPage.tsx:229-231,424` |
| 40 | Fix `docs/system-context.md:190` ("role/module-filtered nav" for AdminLayout — does not exist) and `:193` ("fetches only when role === cemetery_admin" — all four calls are unconditional) |

## P3 — Optional (analytics, niceties)

| # | Item | Note |
|---|---|---|
| 41 | Monthly collections trend (Admin or Cemetery Admin) — `GROUP BY` on `payments.payment_date` | Must branch on `DB::getDriverName()` as `BurialController.php:80-84` does; CI runs SQLite **and** MySQL 8, so a Postgres-only `DATE_TRUNC` will break CI. **A month→total table is cheaper and driver-safe — prefer it** |
| 42 | Plot status as a stacked bar | Only if it includes **Full** and excludes the non-existent "Reserved". Four labelled counts are better |
| 43 | Live sessions panel (`sessions` table, `last_activity`) | Raw table, no model; a new read-only query |
| 44 | Failed-jobs / email-delivery-health panel | Requires **new** destinations — `failed_jobs` and `email_logs` have no model, controller, or route |
| 45 | Slot-level occupancy (from `sum(plots.capacity)` + `ApartmentStack`) | The number `capacity` actually exists for. Only meaningful for apartment lots |
| 46 | Contracts stuck > N days per status | `contracts.updated_at`; a genuine oversight signal, but requires agreeing on N |
| 47 | Fix the duplicated `resolveAvatarUrl` / `timeAgo` helpers across both layouts | `AdminLayout.tsx:29-35,80-89` / `CemeteryAdminLayout.tsx:30-36,83-92` — byte-identical. Both layouts also exceed the repo's 400-line guideline (646 and 661 lines) |
| 48 | Fix `catch (err: any)` in `AdminLayout.tsx:203` and `SettingsPage.tsx:77,116` | Violates the AGENTS.md no-`any` rule. `CemeteryAdminLayout.tsx:206-207` already uses the correct `unknown` + cast pattern. Passes only because `eslint.config.js:35` sets `'@typescript-eslint/no-explicit-any': 'off'` |
| 49 | Fix the `risk_level` TypeScript union — `'high' \| 'low' \| null` omits `'medium'`, which the backend emits | `resources/js/types/index.ts:598` vs 20+ `'medium'` emit sites |
| 50 | Move the 10 `Pages/Admin/` components that actually serve Cemetery Admin into `Pages/Cemetery Admin/` | Maintenance clarity. `routes/web.php:141-163` renders `Admin/ContractsPage`, `Admin/PaymentsPage`, `Admin/BurialSchedulingPage`, `Admin/InquiriesPage`, `Admin/PlotAssignmentPage`, `Admin/ReportsPage`, `Admin/OrdinancePage`, `Admin/RccMapPage`, `Admin/ContractCreatePage`, `Admin/ContractEditPage` inside `CemeteryAdminLayout` |
| 51 | Remove dead `initialFetchDone` + the uncleaned 100 ms `setTimeout` in `CemeteryAdminLayout.tsx:65,76,80` | Written twice, never read; timer never cleared |
| 52 | Fix nav active-state exact-equality on a query-stripped path | `AdminLayout.tsx:280`, `CemeteryAdminLayout.tsx:295`, `currentPath` at `:61`/`:62` — an item never highlights when the URL carries a query string (e.g. `/admin/users?filter=…`) |

---

# Appendix 1 — Data Source Reference

Tables verified to exist and usable for dashboard metrics.

| Table | Model | Dashboard-relevant columns | Notes |
|---|---|---|---|
| `users` | `User` | `role` (enum 3), `is_active` (bool, nullable-legacy), `email_verified_at`, `last_login_at`, `auth_method` (enum 3), `authorized_at`, `must_set_password`, `password_changed_at`, `created_at` | `is_active` is the **only** status column. Enforcement uses `=== false` (3 sites). `last_login_at` has 2 writers. `authorized_at` / `must_set_password` are **never read** by any UI |
| `activity_logs` | `ActivityLog` | `action`, `module`, `description`, `user_email`, `user_id`, `ip_address`, `risk_level`, `attempted_url`, `created_at` | 16 modules, 49 distinct actions. Indexes: `['module','action']`, `created_at`, `risk_level`. **Permanent retention by design.** `record(action, module, description, request, riskLevel)` |
| `plots` | `Plot` (SoftDeletes) | `plot_number`, `section`, `lot_type`, `lot_kind`, `lot_view`, `capacity`, `stacks_count`, `cemetery_id`, `block_id`, `lease_started_at`, `lease_expires_at`, `status` (**stale cache**) | Authoritative occupancy = `scopeWherePlotStatus`. `Plot.php:290-294` documents `status` as denormalised |
| `contracts` | `Contract` | `status` (enum **11**), `contract_type`, `payment_type`, `term_status`, `total_amount`, `amount_paid`, `balance_remaining`, `additional_fees_total`, `lot_count`, `assignment_status`, `assigned_at`, `verified_at`, `import_batch_id`, `workflow_reset_at`, `contract_date`, `commencement_date`, `expiration_date`, `renewal_count`, `approved_by_*_at`, `reapproved_by_*_at`, `or_number` | **No `cemetery_id`** — the key blocker for future scoping. `active` and `completed` are declared in the enum but **never written** |
| `payments` | `Payment` | `amount`, `payment_date`, `payment_method` (enum 6), `receipt_number`, `collected_by`, `contract_id`, `import_batch_id` | **No status column.** `contract_id` cascades on delete |
| `burials` | `Burial` | `burial_status` (enum 3), `burial_date`, `plot_id`, `contract_id`, `deceased_name`, `section`, `ledger_number`, `amount_paid`, `af_number` | `cancelled` is declared and validated but **never written**. `term_begin`/`term_end` are **strings**, not dates |
| `deceased_records` | `DeceasedRecord` | `full_name`, `date_of_birth`, `date_of_death`, `contract_id`, `sort_order`, `inquiry_id`, `import_batch_id` | **Zero activity-log coverage** |
| `inquiries` | `Inquiry` | `status` (enum 6), `full_name`, `cemetery_id`, `plot_id`, `quoted_price`, `inquiry_date`, `processed_by`, `processed_at` | `/api/inquiries` already excludes converted (`whereDoesntHave('contract')`) |
| `installment_schedules` | `InstallmentSchedule` | `due_date`, `amount_due`, `amount_paid`, `status` (enum 4), `paid_at` | `overdue` is **never written**. `SendInstallmentReminders` matches only `unpaid` on an exact date |
| `contract_additional_fees` | `ContractAdditionalFee` | `fee_type` (**plain string, no enum**), `amount`, `description`, `added_by` | Allowed values enforced only in controller validation |
| `burial_permits` | `BurialPermit` | `permit_number`, `status` (enum 3), `burial_permit_fee`, `issued_at` | Only `issued` is ever written |
| `clients` | `Client` | contact/address/PII | `/api/clients` is unbounded |
| `user_invites` | `UserInvite` | `token`, `used_at`, `expires_at`, `attempts` | **`scopeValid()`** (`:41-44`) is the ready-made outstanding-invite query. Revocation = `used_at = now()` |
| `pending_password_changes` | `PendingPasswordChange` | `expires_at` | Unread by any UI |
| `settings` | `Setting` (PK `key`) | 5 keys used + all feature flags | `get()` bypasses cache; `set()` does **not** clear `features.config` |
| `sessions` | **none** | `user_id`, `ip_address`, `user_agent`, `last_activity` | Raw `DB::table` only. Implies `SESSION_DRIVER=database` |
| `failed_jobs` | **none** | — | Exists; no model, no route |
| `email_logs` | `EmailLog` | `status` (`sending\|queued\|sent\|failed`), `email_type` (16), `recipient`, `error_code`, `attempts`, `sent_at`, `failed_at` | **Write-only today** — no controller, no route |
| `import_batches` / `import_batch_logs` | `ImportBatch` / `ImportBatchLog` | `rows_total`, `imported`, `skipped`, `action`, `changes`, `summary` | Reachable via `/api/import-batches` |
| `cemetery_maps` | `CemeteryMap` | `cemetery_id`, `name`, `boundary_data`, `lat`, `lng`, `zoom` | **Zero relationships** |
| `cemetery_collaborators` | ~~`CemeteryCollaborator`~~ | **Table dropped** (`2026_10_10_000001`) — cemetery invites retired | |
| `client_feedback` | **none** | — | **Orphan table** — no model, controller, route, seeder, or test (`docs/CLEANUP_AUDIT.md:132`). Unusable |
| `cemeteries` / `companies` | **DOES NOT EXIST** | — | See §I.1 |

---

# Appendix 2 — Contract Status & Next-Action Matrix

## A2.1 Valid `contracts.status` values (11)

Migration `database/migrations/2026_10_01_000012_create_contracts_table.php:34`.

| Status | Meaning | Written by | Notes |
|---|---|---|---|
| `for_plot_assignment` | Awaiting a plot | `InquiryController::createContract`, import | Always `plot_id = NULL`. Excluded from occupancy. **The true start of the workflow** |
| `draft` | Plot assigned, data incomplete | `autoAdvanceStatus()` (`Contract.php:230-235`), `AssignPlotController::assign` (`:191-235`) | Holds a bookable slot (`heldContracts`) but is not an occupant |
| `rental_computed` | Data complete, rental priced, awaiting payment | `autoAdvanceStatus()` (`:238-243`), `Contract::addFee()` (`:299-304`) | **Payable window opens here** |
| `permit_issued` | Burial permit issued | `storeBurialPermit` (`:623-625`) | Rare side-branch |
| `paid` | Balance settled | `PaymentController::store` (`:72`) | Requires `canTransitionTo` |
| `pending_approval` | Submitted for signature | `generate()` (`:789`) | Treasurer must sign before Mayor |
| `approved` | Both signatures recorded | `approveMayor()` (`:734-736`), `AssignPlotController::assign` for imports (`:165-190`) | **Release precondition** |
| `released` | Delivered to client | `release()` (`:987`), `finalize()` (`:1076`) | `finalize` additionally creates the `Burial` row; **`release` does not** |
| `cancelled` | Voided | *(no `markCancelled()` exists)* | `canTransitionTo('cancelled')` always returns `false` — **no transition map entry** |
| `active` | — | **NEVER WRITTEN** | Declared in the enum only. Do not count it |
| `completed` | — | **NEVER WRITTEN** | Declared in the enum only. Do not count it |

Legal transitions (`Contract::TRANSITIONS`, `:309-317`) — keyed by **target**:
```
draft            ← [for_plot_assignment]
permit_issued    ← [draft]
rental_computed  ← [draft, permit_issued, paid, approved, released]
paid             ← [permit_issued, rental_computed]
pending_approval ← [rental_computed, paid]
approved         ← [pending_approval, for_plot_assignment]
released         ← [approved, for_plot_assignment]
```
**No entry for `cancelled`, `active`, or `completed`** → `canTransitionTo('cancelled')` is always `false`.

## A2.2 `next_action` cascade (8 keys)

`ContractWorkspaceService::computeNextAction()` — `:336-452`, **first-match-wins in fixed priority order**.

| Priority | Key | Label | Icon / colour | Condition | Destination |
|---|---|---|---|---|---|
| 1 | `edit_contract` | Complete Contract | `FileText` / amber | contract stage ∈ {`needs_action`, `not_started`} | `/cemetery-admin/contracts?contract={id}` |
| 2 | `assign_plot` | Assign Plot | `MapPin` / amber | plot stage = `needs_action` | `/cemetery-admin/assign-plot` |
| 3 | `record_payment` | Record Payment | `CreditCard` / sky | payment stage = `needs_action` | Record Payment modal |
| 4 | `generate_contract` | Generate Contract | `FileText` / violet | print = `not_started` **AND** payment = `complete` **AND** not historical import | Generate |
| 5 | `approve_treasurer` | Treasurer Approval | `BadgeCheck` / amber | approval = `needs_action` **AND** `approved_by_treasurer_at IS NULL` | Approve |
| 6 | `approve_mayor` | Mayor Approval | `BadgeCheck` / amber | approval = `needs_action` **AND** treasurer done | Approve |
| 7 | `finalize_release` | Release Contract | `CheckCircle2` / emerald | release stage = `needs_action` (status `approved`) | Release |
| 8 | `renew` | Renew Contract | `RefreshCw` / slate | (a) historical import cycle **AND** `plot_id !== NULL` **AND** renewal unlocked — **or** (b) `status = 'released'` **AND** `term_status ∈ {active, expired, expiring_soon}` **AND** renewal unlocked | Renew modal |
| — | `null` | — | — | everything else | no badge rendered |

**`NextActionBadge` accepts:** icons `MapPin, CreditCard, FileText, BadgeCheck, CheckCircle2, Printer, RefreshCw, Clock` (`NextActionBadge.tsx:14-23`; backend emits 6 — `Printer` and `Clock` are dead entries). Colours `amber, sky, violet, emerald, slate` (`:25-31`). Renders `null` when `nextAction` is `null` (`:43`).

## A2.3 Stage completion rules

| Stage | Values | Rule | Line |
|---|---|---|---|
| `contract` | `complete` \| `not_started` | **Any one** of: client name, client address, deceased name, or date of death is present | `:172-187` |
| `plot` | `complete` \| `needs_action` | `plot_id !== NULL && plot !== NULL` | `:192-199` |
| `payment` | `complete` \| `needs_action` \| `not_started` | `complete` if `or_number`, `amount_paid > 0`, or `date_paid` is set; else `needs_action` once a plot exists | `:210-235` |
| `print` | `historical` \| `complete` \| `not_started` | `historical` for historical imports; `complete` for `pending_approval`/`approved`/`released`; else `not_started` | `:248-259` |
| `approval` | `historical` \| `waiting` \| `needs_action` \| `complete` | Both `approved_by_treasurer_at` and `approved_by_mayor_at` set → `complete`; status `pending_approval` → `needs_action`; historical + no plot → `waiting` | `:269-297` |
| `release` | `historical` \| `waiting` \| `needs_action` \| `complete` | status `released` → `complete`; status `approved` → `needs_action` | `:305-320` |

**Renewal gates:** `RENEWAL_YEARS = 10` (`Contract.php:413`); anchor is **`contract_date`**, not `commencement_date` (`renewalAvailableAt()`, `:420-423`); `NULL contract_date` is **never blocked** (`:429-434`). `renew()` rewrites `contract_date` to the new commencement (`:1310`), re-arming the gate each cycle. `canRenew()` (`ContractWorkspaceService.php:124-135`) adds: historical import → requires a plot; otherwise `status ∈ {approved, released}`.

**Two independent renewal clocks exist and can disagree:**
- **Contract-level:** `expiration_date` vs `now()+5mo` (→ `expiring_soon`), `now()` (→ `expired`), `expiration_date + 1y` (→ `renewed`) — `Contract::computeTermStatus()` `:445-472`. `SendContractTermReminders` selects `expiration_date <= now()+5mo AND >= now()-1y` with **no cooldown and no status filter**.
- **Plot-level:** `plot.lease_expires_at` with **exact-day** stages — `due_soon` only on day −30, `expires_today` on day 0, `overdue` on any past day (`RenewalReminderService::stageFor()` `:39-54`). `SendLeaseRenewalReminders` selects `lease_expires_at <= now() + max($daysAhead, 30)` with a 14-day cooldown.

**Known divergence:** `RenewalsTable.tsx` membership excludes `term_status === 'renewed'` and `'active'` (`ContractsPage.tsx:56-74`), while `computeNextAction` priority 8b surfaces `renew` for `active`, `expiring_soon`, **and** `expired`. A released contract with an `active` term and an unlocked gate shows a "Renew Contract" badge but **never appears in the Renewals tab**. Resolve before building the renewal queue — otherwise the queue and the tab will disagree.

---

*End of audit. No dashboard code, route, schema, or business logic was modified in producing this document.*