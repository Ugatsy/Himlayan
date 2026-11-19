# Cleanup Audit — pre-production

> **PHASE 1 (read-only) output.** No code, migration, seeder or config was changed.
> This document is the only new file (untracked).
>
> - Branch `cleanup/seeders-migrations-files` · tag `pre-cleanup` on starting commit `88054eb`
> - Date 2026-09-29 · Laravel 13 + Inertia + React 19
> - Method: greps (excluding `vendor/`, `node_modules/`, `public/build/`), `knip`, `ts-prune`,
>   `depcheck`, plus **read-only** migration runs against a throwaway MySQL 8 container
>   (`cleanup-audit-mysql`, port **3307**) and a temp SQLite file under `C:\Users\Jameson\AppData\Local\Temp\`.
>   No local/real database was contacted. `php` on PATH works here (PHP 8.5.1).

**Legend:** `SAFE TO DELETE` · `MOVE` · `NEEDS MY DECISION` · `KEEP`
**Nothing is removed or changed until you approve all three sections.**

---

## A. Seeders

### A.1 — Every file in `database/seeders/`

| # | File | Purpose / what it inserts | References (file:line) |
|---|------|---------------------------|------------------------|
| 1 | `DatabaseSeeder.php` | Orchestrator; calls **UserSeeder → SettingSeeder → CemeterySectionSeeder → OrdinanceSeeder → CemeteryMapSeeder → PlotSeeder** (`:16-23`) | **11 tests**: `AdminPagesSmokeTest:16`, `ContractAdditionalFeesTest:25`, `ContractBurialPermitTest:22`, `ContractCycleVerificationTest:34`, `ContractPlotAssignmentTest:20`, `ContractRenewalLifecycleTest:24`, `ContractRenewalTenYearGateTest:28`, `ContractWorkspaceStateTest:24`, `InquiryTicketLifecycleTest:20`, `PlotContractStatusSyncTest:21`, `PlotOccupancyContractDrivenTest:70`. **Docs**: `README.md:44,142`, `AGENTS.md:37,56`, `docs/DEPLOY_CHECKLIST.md:49`, `docs/system-context.md:49`, `DEPLOYMENT_READINESS.md:43,57`, `ACCOUNT_SECURITY_AUDIT.md:105`. **Not** referenced by CI, Dockerfile, render.yaml or composer scripts. |
| 2 | `UserSeeder.php` | 3 accounts on empty `users` only (`:18-22`): `admin@himlayan.gov.ph` (super_admin), `jameson@example.com` (engineer), `jose@example.com` (cemetery_admin). Password = `SEED_USER_PASSWORD` (`config/seed.php:17`), skipped in production if unset (`:68-75`), else hardcoded `Hash::make('Admin@123')` (`:78`) | **`DatabaseSeeder.php:17`**, **`deploy/entrypoint.sh:116`** (`db:seed --class=UserSeeder --force` under `set -e`), **8 tests**: `ContractBackendHardeningTest:21`, `ContractDocumentEmailTest:37`, `ContractRenewalEmailPayloadTest:23`, `ContractRenewalWorkflowTest:30`, `HimlayanApiTest:23`, `InquirerLotQuoteTest:20`, `LoginJsonTest:18`, `CemeteryAdminModuleApiTest:26`. **Env/docs**: `.env.example:135-138`, `.env.hostinger.example:87-90`, `render.yaml:58-62`, `README.md:142,176`, `docs/DEPLOY_CHECKLIST.md:58`, `DEPLOYMENT_READINESS.md:32,43,58,91`, `ACCOUNT_SECURITY_AUDIT.md:99-109,202-203`, `AGENTS.md:118` |
| 3 | `SettingSeeder.php` | 38 `settings` rows (all `'1'`), idempotent `Setting::set`: 9 `feature.*`, 7 `map.*`, 13 `role.cemetery_admin.*`, 9 `tool.engineer.*` | `DatabaseSeeder.php:18`; `docs/DEPLOY_CHECKLIST.md:43-50`, `docs/HOSTINGER_DEPLOY.md:87,139`, `docs/records-reports-import-export.md:50,240`, `DEPLOYMENT_READINESS.md:57`. No test seeds it directly. |
| 4 | `OrdinanceSeeder.php` | 3 `ordinances` (real §8.2.2 fee schedule: "Before 2002", "2002-2013", "2013-Present"; mirrors constants in `RentalComputationService.php:21-31`) | `DatabaseSeeder.php:20`; **tests seed it directly**: `ActiveOrdinanceRenewalFeeTest:7,32,60`, `GisMarkerSplitTest:472-474` (asserts `Ordinance::count() === 3`) |
| 5 | `CemeterySectionSeeder.php` | 11 `cemetery_sections` (idempotent): site-specific "Left/Right Wing", "New Municipal Cemetery N/S/E", "Multi-Levelled Tomb", "Curifang Municipal Cemetery" + generic "Section A-D (Legacy)". **No geometry** (code/label/layout_type/sort_order only) | `DatabaseSeeder.php:19` **only** — no test/doc/script anywhere else |
| 6 | `CemeteryMapSeeder.php` | 1 `cemetery_maps` row ("Curifang", `16.5180103/121.2089127`, real Solano location string, **`boundary_data.features = []`**), 4 `border_nodes` (section E, non-round coords), 1 `reference_images` row (`width_m 310.91` …) → `reference-images/refimg-….png` **which is untracked** (`storage/app/public/.gitignore` = `*`) | `DatabaseSeeder.php:21`; `DEPLOYMENT_READINESS.md:57` (mention). No tests. |
| 7 | `PlotSeeder.php` | 23 `plots` `A-105…A-127`, coords `16.5179617-16.5181672 / 121.2096447-121.2097415` (~1.05 m spacing, matches 0.66×1.81 m graves at 114.03°), all `price 2000 / capacity 5`, notes "Created via GIS standard tool." — a **partial GIS export**, one section only | `DatabaseSeeder.php:22`; `DEPLOYMENT_READINESS.md:57` (mention). No tests. |
| 8 | `DemoDataSeeder.php` (442 L) | ≈198 synthetic rows: 20 `path_nodes` at **round coords 14.6700/121.0400 (not Himlayan)**, 23 `path_connections`, 80 formula-generated plots, 3 demo clients (`cli-1 Maria Santos`…), 2 contracts, 2 inquiries, 1 burial, 2 payments, 3 pre-need plans, 48 niches, 5 schedules, 1 log, 1 placeholder map polygon; calls `LotViewTestSeeder` (`:39`); all rows reference `usr-1` | **Orphaned — zero references** outside its own file |
| 9 | `LotViewTestSeeder.php` | 6 fixture plots `TV-S1…TV-A6` at `14.6680/121.0440`, `Plot::create` so not re-runnable | Only `DemoDataSeeder.php:39` |
| 10 | `ContractPaymentMockSeeder.php` | 3 mock `contracts` (`HMC-2026-1201…`) + 3 `payments`; **requires `cli-1/2/3` + 3 available plots** (`:24-38`) i.e. depends on the orphaned `DemoDataSeeder` | `docs/system-context.md:49` (directory listing only) |
| 11 | `RenewalDemoSeeder.php` | 10 demo leases covering every renewal state (10 clients/plots/contracts + up to 4 notifications); self-cleaning; "Not wired into DatabaseSeeder — run manually" (`:29-30`) | Only itself |

`database/factories/*` does not depend on any seeder (protected, untouched).

### A.2 — Classification

| Seeder | Verdict | Reason |
|--------|---------|--------|
| `SettingSeeder` | **KEEP** (protected) | Idempotent production flags; docs/checklists depend on it. Note: `FeatureService::isEnabled()` defaults *missing* rows to `'1'` (`app/Services/FeatureService.php:136-139`), so the claim in `DEPLOY_CHECKLIST.md:45-46`, `HOSTINGER_DEPLOY.md:139` and AGENTS that "missing rows → 404" is **stale** — seeding makes flags explicit/toggleable, it is not load-bearing (doc fix only). |
| `DemoDataSeeder` | **REMOVE** | Fully orphaned; synthetic data at wrong coordinates; hard-depends on `usr-1`. |
| `LotViewTestSeeder` | **REMOVE** | Explicit test fixtures, placeholder coords; only reachable via `DemoDataSeeder`. |
| `ContractPaymentMockSeeder` | **REMOVE** | Mock data; unrunnable today (needs orphaned `cli-1/2/3`). |
| `RenewalDemoSeeder` | **REMOVE** | Demo-only, manually run, orphaned. |
| `UserSeeder` | **REMOVE** (proposal, detail A.3) | Demo accounts + hardcoded fallback password; prod uses `admin:create` + invites. |
| `OrdinanceSeeder` | **KEEP** (file; not called by new DatabaseSeeder) | Real reference data; 2 test files seed it directly and one asserts its row count. |
| `PlotSeeder` | **NEEDS MY DECISION** | below |
| `CemeteryMapSeeder` | **NEEDS MY DECISION** | below |
| `CemeterySectionSeeder` | **NEEDS MY DECISION** | below |

**PlotSeeder / CemeteryMapSeeder / CemeterySectionSeeder — detail**

*Real or placeholder?*
- `PlotSeeder`: **real survey geometry, partial export** — non-round coords inside Solano, Nueva Vizcaya, grave-sized spacing, GIS provenance in `notes`; but only 23 lots, one section (`A`), uniform `price 2000 / capacity 5` (looks like a default, not survey truth).
- `CemeteryMapSeeder`: **real site metadata** (map centre, WGS84 location string, 4 real section-E border nodes, metric overlay size) but **empty boundary polygon** and the overlay PNG is **not in git** → on a fresh deploy the `image_path` dangles. Net effect: 1 header row + 4 nodes.
- `CemeterySectionSeeder`: **site-specific names, no geometry**; 4 of 11 rows are generic "Section A-D (Legacy)". Partly real, partly placeholder.

*Other ways to load real plots/sections/maps?*
- Plots / border nodes / reference images / map records: **yes** — GIS editor CRUD (`routes/web.php:341-376`), full export/import bundle `GET|POST /api/cemetery-data/export|import` (`DataTransferController` whitelist covers `cemetery_maps, path_nodes, border_nodes, blocks, plots, ordinances, apartment_stacks, path_connections, plot_connections, reference_images`), and CAD/DXF import (`parseCadLayout`).
- Contract spreadsheet import creates clients/contracts only — **not** plots/sections.
- **`cemetery_sections` has no create path at all** — only `GET /api/cemetery-sections` (`CemeterySectionController::index()`); not in the DataTransfer whitelist; no UI. Sections exist *only* because `CemeterySectionSeeder` runs. (If removed: add `cemetery_sections` to the DataTransfer whitelist, or keep the seeder.)

*What breaks in production without them?*
- Nothing hard: no `firstOrFail` on plots/sections/maps, no FK from `plots` to sections (`section`/`cemetery_id` are free strings). `/lots`, `/map` and the engineer workspace start empty and the UIs handle empty states (`MemorialMapPage.tsx:997`, `EngineerHomeScreen.tsx:178`).
- Soft: a fresh production ships with an **empty catalog/map** until drawn or imported; removing `CemeterySectionSeeder` makes sections un-re-creatable in-app; the seeded `cemetery_id` (`cemetery-1788367783073`) differs from the frontend default (`default-himlayan`, `constants/geo.ts:7`) — harmless today because `PlotController::index` does not filter by it.
- **No test** references plots `A-105…A-127`, map `map-aa5d2f7c…`, or any section row.

### A.3 — UserSeeder: proposal = REMOVE

Production accounts come from `php artisan admin:create` (`CreateAdminUser`, documented `README.md:176`, `DEPLOY_CHECKLIST.md:56`, `HOSTINGER_DEPLOY.md:89`) plus the invite flow (`UserInviteController`); `DEPLOY_CHECKLIST.md:58` already says *"UserSeeder is not for production"*.

| Dependent | Current usage | Update if removed |
|---|---|---|
| `deploy/entrypoint.sh:113-116` | `db:seed --class=UserSeeder --force` on **every container start**, under `set -e` → **boot aborts if the class is gone** | delete lines 113-116 (keep migrate / storage:link / config:cache) |
| `LoginJsonTest:18,26-27,38` | seeds it, logs in `admin@himlayan.gov.ph`/`Admin@123`, asserts **exactly 3** users in `/api/users` | create the super_admin in `setUp()`; change `assertJsonCount(3,…)` to a self-based assertion |
| `HimlayanApiTest:23,28` | `User::where('email','admin@himlayan.gov.ph')->firstOrFail()` | create that user in `setUp()` |
| `CemeteryAdminModuleApiTest:26`, `ContractRenewalWorkflowTest:30`, `InquirerLotQuoteTest:20`, `ContractRenewalEmailPayloadTest:23`, `ContractDocumentEmailTest:37`, `ContractBackendHardeningTest:21` | convenience only — each creates its own user right after | replace `$this->seed(UserSeeder::class)` with the test's own setup |
| 11 `DatabaseSeeder` tests | seed DatabaseSeeder (→ UserSeeder) — all build their own users/plots, **none reference `usr-1` or seeded emails** | none |
| `AdminPagesSmokeTest:16` | seeds DatabaseSeeder but guards `first() ?? User::factory()->create(…)` (`:21-22`) | tolerant already |
| `config/seed.php:10-17`, `.env.example:135-138`, `.env.hostinger.example:87-90`, `render.yaml:58-62` | `SEED_USER_PASSWORD` plumbing exists only for UserSeeder | remove all four (env var becomes dead) |
| Docs | `README.md:142` "Default Accounts" table; `AGENTS.md:118`; `DEPLOYMENT_READINESS.md:32,43,58,91`; `ACCOUNT_SECURITY_AUDIT.md:99-109,202-203,227,322` (several already stale: describes `updateOrCreate`, unconditional reseeding) | rewrite "Default Accounts" → `admin:create` + invites; drop UserSeeder mentions |

### A.4 — Proposed new `DatabaseSeeder`

```php
public function run(): void
{
    $this->call([
        SettingSeeder::class,   // explicit feature/role/tool rows (idempotent, production-safe)
    ]);
}
```

- **No users, no demo data.** `OrdinanceSeeder` stays in the repo (tests seed it directly) but is *not* called here — say so if you'd rather seed real ordinance rows in prod too.
- The 11 `DatabaseSeeder` tests keep passing (they build their own data).
- `README.md:44` / `AGENTS.md:37` `migrate --seed` no longer creates an admin → both must point at `admin:create`.
- `deploy/entrypoint.sh` never calls `DatabaseSeeder` (only `UserSeeder`), so its edit is limited to A.3.

---

## B. Migrations

66 files. Laravel sorts by basename, so the duplicate-timestamp pairs resolve alphabetically (`backfill_…` before `increase_…`, `add_for_plot_assignment…` before `create_import_batches…`, `create_import_batch_logs` before `make_contract_date_nullable`).

### B.1 — Inventory in execution order

**Key:** ✅ clean · ⚠️ redundant history (create-then-drop / retype / enum rebuild / duplicate) · 📦 data backfill or no-op · 🔀 mixed

| # | Migration | What it does | Flag |
|---|-----------|--------------|------|
| 1 | `0001_01_01_000000_create_users_table` | `users` (password NOT NULL here), `password_reset_tokens`, `sessions` | ✅ (⚠️ later relaxed) |
| 2 | `0001_01_01_000001_create_cache_table` | `cache`, `cache_locks` | ✅ |
| 3 | `0001_01_01_000002_create_jobs_table` | `jobs`, `job_batches`, `failed_jobs` | ✅ |
| 4 | `2026_08_01_000002_create_clients_table` | `clients` | ✅ |
| 5 | `2026_08_01_000003_create_path_nodes_table` | `path_nodes` | ✅ |
| 6 | `2026_08_01_000004_create_path_connections_table` | `path_connections` + 2 FKs | ✅ |
| 7 | `2026_08_01_000005_create_ordinances_table` | `ordinances` | ✅ |
| 8 | `2026_08_01_000006_create_pre_need_plans_table` | `pre_need_plans` | ✅ |
| 9 | `2026_08_01_000007_create_columbary_niches_table` | `columbary_niches` | ✅ |
| 10 | `2026_08_01_000008_create_plots_table` | `plots` — **creates 6 columns later dropped** (`deceased_names, deceased_name, burial_date, burial_time, inquirer_name, current_occupants`), `section varchar(5)`, index `[status,burial_date]` | ⚠️ history source |
| 11 | `2026_08_01_000009_create_inquiries_table` | `inquiries` (37 cols) | ✅ |
| 12 | `2026_08_01_000010_create_contracts_table` | `contracts` — `contract_date NOT NULL`, status enum of 10 | ⚠️ later changed ×4 |
| 13 | `2026_08_01_000011_create_burials_table` | `burials` (33 cols) | ✅ |
| 14 | `2026_08_01_000012_create_payments_table` | `payments` — `payment_method enum(cash,installment)` | ⚠️ later expanded |
| 15 | `2026_08_01_000013_create_activity_logs_table` | `activity_logs` | ✅ |
| 16 | `2026_08_01_000014_create_cemetery_maps_table` | `cemetery_maps` | ✅ |
| 17 | `2026_08_01_000015_create_notifications_table` | `notifications` | ✅ |
| 18 | `2026_08_01_000016_create_installment_schedules_table` | `installment_schedules` | ✅ |
| 19 | `2026_08_01_000017_create_burial_permits_table` | `burial_permits` | ✅ |
| 20 | `2026_08_01_000018_create_client_feedback_table` | `client_feedback` — **orphan table: no model/controller/route/seeder/test** | ✅ schema, see C.2 |
| 21 | `2026_08_01_000019_create_sent_client_notifications_table` | `sent_client_notifications` | ✅ |
| 22 | `2026_08_01_000020_create_settings_table` | `settings` | ✅ |
| 23 | `2026_08_02_000001_create_plot_connections_table` | `plot_connections` (no FKs, logical refs) | ✅ |
| 24 | `2026_08_07_000001_create_cemetery_collaborators_table` | `cemetery_collaborators` | ✅ — **now dropped** by `2026_10_10_000001_drop_cemetery_collaborators_table` (cemetery invites retired) |
| 25 | `2026_08_08_000001_create_cemetery_sections_table` | `cemetery_sections` | ✅ |
| 26 | `2026_08_25_000001_create_apartment_stacks_table` | `apartment_stacks` | ✅ |
| 27 | `2026_08_25_000002_create_border_nodes_table` | `border_nodes` | ✅ |
| 28 | `2026_09_01_000001_create_reference_images_table` | `reference_images` | ✅ |
| 29 | `2026_09_03_000001_create_deceased_records_table` | `deceased_records` | ✅ |
| 30 | `2026_09_04_000001_drop_deceased_columns_from_plots` | **drops the 6 columns + index #10 created**, samples rows pre-drop, rebuilds `plots.status` enum (+`full`) via `RebuildsEnumCheck` | ⚠️ create-then-drop + enum rebuild |
| 31 | `2026_09_06_000001_add_vertices_to_border_nodes` | `border_nodes.vertices` | ✅ |
| 32 | `2026_09_06_000002_create_blocks_table` | `blocks` | ✅ |
| 33 | `2026_09_06_000003_migrate_block_borders_to_blocks` | copies `border_nodes border_type='block_border'` → `blocks`, deletes them; no-op on empty DB | 📦 data-only |
| 34 | `2026_09_09_000001_add_border_id_to_blocks_and_block_id_to_plots` | `blocks.border_id`, `plots.block_id` + indexes | ✅ |
| 35 | `2026_09_09_000002_backfill_blocks_cemetery_id` | UPDATE literal `'default-himlayan'` → real cemetery; `down()` no-op | 📦 backfill |
| 36 | `2026_09_09_000002_increase_plots_section_column_length` | `plots.section varchar(5) → varchar(50)` via `->change()` | ⚠️ retype — and this SQLite table rebuild **silently dropped the enum CHECKs on `plots`** |
| 37 | `2026_09_10_000001_add_for_plot_assignment_to_contracts_status` | enum rebuild `contracts.status` → 11 values (`RebuildsEnumCheck`) | ⚠️ enum rebuild |
| 38 | `2026_09_10_000001_create_import_batches_table` | `import_batches` | ✅ |
| 39 | `2026_09_10_000002_create_import_batch_logs_table` | `import_batch_logs` | ✅ |
| 40 | `2026_09_10_000002_make_contract_date_nullable` | `contracts.contract_date` NOT NULL → NULL (driver-branched SQL) | ⚠️ nullability change |
| 41 | `2026_09_10_000003_add_import_batch_id_to_entities` | `import_batch_id` + index on clients/contracts/deceased_records/payments | ✅ |
| 42 | `2026_09_15_000001_add_assignment_fields_to_contracts` | `assignment_status/assigned_at/assigned_by/verified_at/verified_by` + index | ✅ |
| 43 | `2026_09_15_000002_create_plot_assignments_table` | `plot_assignments` (4 FKs) | ✅ |
| 44 | `2026_09_15_000003_add_verified_fields_to_plot_assignments` | `verified_by` (+FK), `verified_at` | ✅ |
| 45 | `2026_09_16_000001_add_legacy_plot_location_to_contracts` | `legacy_plot_location` | ✅ |
| 46 | `2026_09_16_000002_add_renewal_tracking_to_contracts` | `renewal_count` D(0), `original_commencement_date` | ✅ |
| 47 | `2026_09_17_000001_add_additional_fees_to_contracts` | `additional_fees_total` D(0), `reapproved_by_*_at` | ✅ |
| 48 | `2026_09_17_000002_create_contract_additional_fees_table` | `contract_additional_fees` | ✅ |
| 49 | `2026_09_17_000003_expand_payment_method_enum` | enum rebuild `payments.payment_method` → 6 values | ⚠️ enum rebuild |
| 50 | `2026_09_22_000001_add_original_expiration_date_to_contracts` | `original_expiration_date` | ✅ |
| 51 | `2026_09_22_000002_add_sort_order_to_deceased_records` | `sort_order` D(0) | ✅ |
| 52 | `2026_09_22_130309_add_informants_to_payments_table` | `payments.informants` (off-pattern wall-clock timestamp) | ✅ |
| 53 | `2026_09_23_000001_add_workflow_reset_at_to_contracts` | `workflow_reset_at` | ✅ |
| 54 | `2026_09_24_000001_add_normalized_name_and_address_to_clients` | first/last/middle_name, address_no/street/barangay/municipality | ✅ |
| 55 | `2026_09_24_000002_add_client_contacts_to_payments_table` | `payments.client_contacts` | ✅ |
| 56 | `2026_09_25_000001_make_users_password_nullable` | `users.password` → nullable | ⚠️ **duplicate** — re-done under a guard by #60 |
| 57 | `2026_09_25_000002_create_social_accounts_table` | `social_accounts` (no FK by design) | ✅ |
| 58 | `2026_09_25_000003_add_last_login_at_to_users` | `users.last_login_at` | ✅ |
| 59 | `2026_09_25_000004_add_case_insensitive_email_unique_to_users` | **mysql → early return**; others: dup-check `echo WARNING`, **data `UPDATE lower(email)`**, raw `CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email))` | 🔀 backfill + driver-conditional index |
| 60 | `2026_09_26_000001_make_users_password_nullable_and_add_auth_fields` | (a) conditional **re-run** of #56; (b) adds 5 needed cols `auth_method, must_set_password, authorized_by_user_id, authorized_at, is_legacy_sso`; (c) self-FK **skipped on SQLite** (table rebuild would recompile the `lower(email)` expression index → hard error) | 🔀 needed cols + redundant guard |
| 61 | `2026_09_26_000002_create_user_invites_table` | `user_invites` | ✅ |
| 62 | `2026_09_26_000003_create_pending_password_changes_table` | `pending_password_changes` | ✅ |
| 63 | `2026_09_26_000004_add_password_changed_at_to_users_table` | `users.password_changed_at` | ✅ |
| 64 | `2026_09_26_000005_backfill_auth_method_for_existing_users` | **no DDL**; chunked UPDATE classifying `auth_method/must_set_password/is_legacy_sso`; reads `config('auth.legacy_sso_cutoff_date')` | 📦 backfill — **but `tests/Feature/LegacyUserMigrationTest.php:17-19` `require`s this exact filename** |
| 65 | `2026_09_26_000006_add_google_self_linked_to_social_accounts` | `social_accounts.google_self_linked` D(0) | ✅ |
| 66 | `2026_09_26_000007_create_email_logs_table` | `email_logs` | ✅ |

**Tally:** 55 clean · 9 redundant-history · 2 mixed. Smells: 3 duplicate-timestamp pairs, 1 off-pattern timestamp (#52), and #64 only works because a `Schema::hasColumn` guard compensates for sorting *before* #65 (which adds the column it reads).

**Latent defect (relevant to C):** on SQLite the enum `CHECK` constraints on `plots.*`, `contracts.*` and `users.role` were **silently lost** during later non-enum `->change()` table rebuilds (Laravel rebuilds read `pragma table_info`, which hides CHECKs). MySQL unaffected (native enum). Consolidated creates would *restore* those CHECKs → SQLite tests get **stricter** (flagged in B.3/B.4).

**Cross-driver state of the final schema (verified by diffing live MySQL 8 vs SQLite dumps):** 44 tables, identical columns/nullability/defaults/declared indexes, 40 identical FKs. Only real deltas: `users.authorized_by_user_id` FK absent on SQLite (by design) and `users_email_lower_unique` absent on MySQL (by design; its `utf8mb4_unicode_ci` already makes the plain unique case-insensitive).

### B.2 — Proposed consolidated set (66 → 41 files)

Design rules:
1. One `Schema::create` per table with the **final** schema exactly as it stands today (final schema is protected — nothing about the end state changes).
2. Strict FK-dependency ordering.
3. Framework tables keep their `0001_01_01_*` filenames (users corrected in place); `social_accounts` kept.
4. Enums stay declared with `->enum()` inside `CREATE TABLE` → MySQL native `enum`, SQLite `varchar + CHECK`, so `app/Support/Migrations/RebuildsEnumCheck` (pgsql branch relies on constraint name `{table}_{column}_check`) keeps working for **future** enum edits. **`RebuildsEnumCheck` itself is kept.**
5. Driver-conditional DDL stays in one guard migration: the `lower(email)` unique index (sqlite/pgsql only) and the SQLite skip of the `users.authorized_by_user_id` self-FK.

**New files, in FK order:**

| New file | Contents | Depends on |
|---|---|---|
| `0001_01_01_000000_create_users_table` *(name kept, corrected)* | `users` **final shape**: `password` nullable, `last_login_at`, `password_changed_at`, `auth_method` enum D(both), `must_set_password`, `authorized_by_user_id` + IDX (+ driver-guarded self-FK), `authorized_at`, `is_legacy_sso`; + `password_reset_tokens`, `sessions` | — |
| `0001_01_01_000001_create_cache_table` | `cache`, `cache_locks` | — |
| `0001_01_01_000002_create_jobs_table` | `jobs`, `job_batches`, `failed_jobs` | — |
| `2026_10_01_000001_create_settings_table` | `settings` | — |
| `2026_10_01_000002_create_ordinances_table` | `ordinances` | — |
| `2026_10_01_000003_create_path_nodes_table` | `path_nodes` | — |
| `2026_10_01_000004_create_path_connections_table` | `path_connections` | path_nodes |
| `2026_10_01_000005_create_clients_table` | `clients` (+`import_batch_id`, name/address split cols) | — |
| `2026_10_01_000006_create_plots_table` | `plots` final 33 cols: `section varchar(50)`, `status enum(available,occupied,full)`, `block_id`, **no deceased cols**, no `[status,burial_date]` index | ordinances, path_nodes |
| `2026_10_01_000007_create_inquiries_table` | `inquiries` | clients, plots, users |
| `2026_10_01_000008_create_columbary_niches_table` | `columbary_niches` | — |
| `2026_10_01_000009_create_pre_need_plans_table` | `pre_need_plans` | — |
| `2026_10_01_000010_create_cemetery_sections_table` | `cemetery_sections` | — |
| `2026_10_01_000011_create_cemetery_collaborators_table` | `cemetery_collaborators` | — **dropped by `2026_10_10_000001`** — table retired with the cemetery invitation system |
| `2026_10_01_000012_create_contracts_table` | `contracts` final 58 cols: `contract_date` **nullable**, 11-value `status` enum, all assignment/renewal/fee/workflow/import cols | clients, plots, inquiries, pre_need_plans, columbary_niches, users |
| `2026_10_01_000013_create_burials_table` | `burials` | plots, contracts, users |
| `2026_10_01_000014_create_payments_table` | `payments`: 6-value `payment_method`, `informants`, `client_contacts`, `import_batch_id` | contracts, users |
| `2026_10_01_000015_create_installment_schedules_table` | `installment_schedules` | contracts |
| `2026_10_01_000016_create_burial_permits_table` | `burial_permits` | contracts, users |
| `2026_10_01_000017_create_client_feedback_table` | `client_feedback` — **kept for schema equivalence; dropping it is your call (C.2), needs a separate new migration** | clients, contracts |
| `2026_10_01_000018_create_sent_client_notifications_table` | `sent_client_notifications` | clients |
| `2026_10_01_000019_create_activity_logs_table` | `activity_logs` | users |
| `2026_10_01_000020_create_cemetery_maps_table` | `cemetery_maps` | users |
| `2026_10_01_000021_create_notifications_table` | `notifications` | users |
| `2026_10_01_000022_create_apartment_stacks_table` | `apartment_stacks` | plots, ordinances |
| `2026_10_01_000023_create_border_nodes_table` | `border_nodes` (+`vertices`) | — |
| `2026_10_01_000024_create_blocks_table` | `blocks` (+`border_id`) | — |
| `2026_10_01_000025_create_plot_connections_table` | `plot_connections` | — |
| `2026_10_01_000026_create_reference_images_table` | `reference_images` | — |
| `2026_10_01_000027_create_deceased_records_table` | `deceased_records` (+`sort_order`, `import_batch_id`) | contracts, inquiries |
| `2026_10_01_000028_create_import_batches_table` | `import_batches`, `import_batch_logs` | — |
| `2026_10_01_000029_create_contract_additional_fees_table` | `contract_additional_fees` | contracts |
| `2026_10_01_000030_create_plot_assignments_table` | `plot_assignments` (incl. `verified_by/verified_at`) | contracts, plots, users |
| `2026_10_01_000031_create_social_accounts_table` | `social_accounts` (+`google_self_linked`) | — |
| `2026_10_01_000032_create_user_invites_table` | `user_invites` | users |
| `2026_10_01_000033_create_pending_password_changes_table` | `pending_password_changes` | users |
| `2026_10_01_000034_create_email_logs_table` | `email_logs` | — |
| `2026_10_01_000035_add_driver_specific_auth_indexes` | conditional: `users_email_lower_unique ON lower(email)` on sqlite/pgsql (skip mysql); guard `users.authorized_by_user_id` FK on sqlite | users |

**Old → new mapping (1:1 creates omitted):**

| Old file(s) | New file |
|---|---|
| `create_clients` + `2026_09_10_000003` (clients) + `2026_09_24_000001` | `…_000005_create_clients_table` (3→1) |
| `create_plots` + `2026_09_04_000001` + `2026_09_09_000001` (plots) + `2026_09_09_000002_increase…` | `…_000006_create_plots_table` (4→1) |
| `create_contracts` + `2026_09_10_000001_add_for_plot_assignment…` + `2026_09_10_000002_make_contract_date_nullable` + `2026_09_10_000003` (contracts) + `2026_09_15_000001` + `2026_09_16_000001/2` + `2026_09_17_000001` + `2026_09_22_000001` + `2026_09_23_000001` | `…_000012_create_contracts_table` (**11→1**) |
| `create_payments` + `2026_09_10_000003` (payments) + `2026_09_17_000003` + `2026_09_22_130309` + `2026_09_24_000002` | `…_000014_create_payments_table` (5→1) |
| `create_border_nodes` + `2026_09_06_000001` | `…_000023` (2→1) |
| `create_blocks` + `2026_09_09_000001` (blocks) | `…_000024` (2→1) |
| `create_deceased_records` + `2026_09_10_000003` (deceased) + `2026_09_22_000002` | `…_000027` (3→1) |
| `create_plot_assignments` + `2026_09_15_000003` | `…_000030` (2→1) |
| `create_import_batches` + `create_import_batch_logs` | `…_000028` (2→1) |
| `create_social_accounts` + `2026_09_26_000006` | `…_000031` (2→1) |
| `2026_09_25_000001` + `2026_09_26_000001` + `2026_09_25_000003` + `2026_09_26_000004` + `2026_09_25_000004` (index part) | `0001_01_01_000000_create_users_table` + `…_000035` (5→1+1) |
| all other `create_*` | matching `2026_10_01_*` (1→1) |

**Dropped entirely (9):**

| Dropped | Why |
|---|---|
| `2026_09_04_000001_drop_deceased_columns_from_plots` | creates-then-drops 6 cols + 1 index; `full` folded into create; pre-drop sampling dead on fresh DBs |
| `2026_09_06_000003_migrate_block_borders_to_blocks` | data-only backfill for legacy DBs |
| `2026_09_09_000002_backfill_blocks_cemetery_id` | data-only UPDATE, `down()` no-op |
| `2026_09_09_000002_increase_plots_section_column_length` | retype folded into create (`varchar(50)`) |
| `2026_09_10_000001_add_for_plot_assignment_to_contracts_status` | enum folded into create (11 values) |
| `2026_09_10_000002_make_contract_date_nullable` | nullability folded into create |
| `2026_09_17_000003_expand_payment_method_enum` | enum folded into create (6 values) |
| `2026_09_25_000001_make_users_password_nullable` | duplicate, folded into users create |
| `2026_09_26_000005_backfill_auth_method_for_existing_users` | data backfill, already applied wherever the ledger reached #66 — **must first be decoupled from `LegacyUserMigrationTest.php:17-19` which `require`s it** (move body into an `auth:backfill-auth-method` command; keep a thin migration or update the test) |

**Not droppable wholesale:** `2026_09_25_000004` (its conditional `CREATE UNIQUE INDEX users_email_lower_unique` survives as `…_000035`; only the `UPDATE lower(email)` goes away) and `2026_09_26_000001` (its 5 auth columns fold into the users create).

**Data-only migrations → your call:** #33, #35, #64 and the `lower(email)` UPDATE of #59 are pure data, meaningless on fresh DBs. Options: (a) preserve as one-off artisan commands for legacy DBs, (b) drop outright with a documented note. No known DB is mid-history.

### B.3 — Schema-equivalence verification plan (Phase 2)

1. **Baseline (old set):** empty throwaway MySQL 8 (port 3307) → run existing migrations → `mysqldump --no-data --skip-comments` → `old_mysql.sql`; same on a temp SQLite file → dump `sqlite_master` → `old_sqlite.txt`. *(Already captured during this audit at `C:\Users\Jameson\AppData\Local\Temp\opencode\mig-audit\`; will be re-taken at Phase 2a as required.)*
2. **New set:** run consolidated migrations on a *fresh* empty MySQL 8 + fresh SQLite, export identically.
3. **Diff** (normalizing type spelling, default quoting, enum-vs-varchar, auto-generated names). **Allowed:** column order; auto-generated constraint/backing-index names (`*_foreign`). **Anything else → list and stop for your decision.**
   - *Special case to flag for sign-off:* SQLite gains CHECK constraints on `plots.*`, `contracts.*`, `users.role` (B.1 latent defect) — stricter and intentional; it restores cross-driver parity but is a real behavior change for tests.
4. `php artisan test` on **MySQL 8** and **SQLite** (all green), then `npm run typecheck`, `npm run lint`, `npm run build`.
5. **No local DB touched.** At the end of Phase 2 I print the exact steps *you* run yourself: `mysqldump` backup → `migrate:fresh` → `SettingSeeder` → `admin:create`, with an explicit warning that local data is lost otherwise.
6. Recommended extra: repeat baseline/diff on a throwaway Postgres 15 (prod driver) and assert `pg_get_constraintdef` for `{table}_{column}_check` naming.

### B.4 — Risks (especially DBs that already ran the old migrations)

1. **Migration ledger** — every existing DB (prod, preview, dev) has rows keyed by **old basenames**. Naively swapping files makes `migrate --force` attempt `CREATE TABLE` on existing tables → failure. On Render, `deploy/entrypoint.sh:111` runs `migrate --force` on **every boot** → boot-loop. **Mitigation:** one-shot `schema:baseline` artisan command run *before* the first consolidated deploy on each pre-existing DB: mark all new names applied (batch 999), delete `2026_08_%`/`2026_09_%` rows, keep `0001_01_01_*`. Fresh DBs (CI, empty instance) run the new set normally.
2. **Rollback history** for old rows disappears — acceptable pre-1.0, stated explicitly.
3. **Hard filename dependency:** `tests/Feature/LegacyUserMigrationTest.php:17-19` `require`s the backfill migration → fatal if deleted without refactor.
4. **Guarded-creates trap:** `Schema::hasTable()` guards mask real failures — use the baseline instead.
5. **Stricter SQLite** (restored CHECKs) may surface any test/seeder writing out-of-list enum values — fix data, not schema.
6. **Hostinger rsync has no `--delete`** (`deploy.yml:72-92`): old migration files will **linger on the server** after removal from git. Harmless for `migrate` (it keys off the `migrations` table), but the baseline command must key off the table, not the filesystem.
7. **Index/constraint names** must be declared identically (`users_email_lower_unique`, `*_foreign`) or the diff gate fails.

---

## C. Unused files and dead code

### C.1 — Frontend

**Method:** `resources/js/app.tsx:13-17` resolves pages via `import.meta.glob('./Pages/**/*.tsx')`, so knip/ts-prune treat every page as an entry — page deadness was determined by tracing PHP renders instead: 42 `Inertia::render` hits, **0 dynamic/variable renders** (grep `Inertia::render($` / `::render("` → 0), `Route::inertia` → 0 (so the "no dynamic `Inertia::render($var)`" rule has nothing to dodge here). Then knip, ts-prune, depcheck, with every hit re-confirmed by manual greps of imports, route names and Ziggy names.

**Pages with no matching render/route — `SAFE TO DELETE` (7 files, ~88 KB):**

| Page | Evidence |
|---|---|
| `Pages/Admin/MapEditorPage.tsx` | No render anywhere; `tests/Feature/AdminPagesSmokeTest.php:59-61` asserts `/admin/map-editor` → **404** ("retired map tools"). ⚠️ Must also update tooling/docs: `package.json:9` (lint script lists it), `eslint.config.js:45` (rule override), `AGENTS.md:81`, `docs/system-context.md:228`, comment `resources/js/types/index.ts:58` |
| `Pages/Admin/PlotsPage.tsx` | No render; `AdminPagesSmokeTest.php:59` asserts `/admin/plots` 404 |
| `Pages/Admin/PathwaysPage.tsx` | No render; same test |
| `Pages/Admin/AssignPlotPage.tsx` | No render; superseded by `Admin/PlotAssignmentPage` (rendered `routes/web.php:147`); stale doc refs `docs/CEMETERY_ADMIN_CONTRACT_PLOT_FLOW.md:86,603,2019,2069` |
| `Pages/Admin/DeceasedRecordsPage.tsx` | No render; `/cemetery-admin/records` is a redirect (`web.php:139`); stale refs `CONTRACT_WORKSPACE_AND_IMPORT_DOCS.md:457`, `docs/system-context.md:197` |
| `Pages/Admin/DocumentsPage.tsx` (28 KB) | No render; `/cemetery-admin/documents` redirects (`web.php:149`); self-documented orphan `docs/records-reports-import-export.md:78,235` |
| `Pages/Admin/UnifiedPipelinePage.tsx` (29 KB) | grep hits **only itself** — no route, test, doc or importer |

None of the 7 contains a `route()` call → no Ziggy route names orphaned. `AdminPagesSmokeTest` keeps passing (the routes already 404).

**Components with no imports — `SAFE TO DELETE` (8 files, ~52 KB):**

| Component | Evidence |
|---|---|
| `Components/Admin/CemeteryLotRentalContract.tsx` (20 KB) | only importer = dead `UnifiedPipelinePage.tsx:22` |
| `Components/Admin/Af58BurialPermit.tsx` | 0 importers (grep → self + `types/index.ts:303,417`) |
| `Components/Checkbox.tsx` | 1 repo-wide hit: its own declaration |
| `Components/Engineer/EditableLayerPanel.tsx` | 0 importers; replaced by `LayerManagementPanel`; `ENGINEER_WORKSPACE_POSITIONING.md:44,259` already says "still exist but not imported" |
| `Components/Engineer/LayerVisibilityPanel.tsx` | same |
| `Components/Engineer/PropertyInspector.tsx` | same |
| `Components/Engineer/WorkspaceModeControls.tsx` | 0 importers |
| `Components/Public/FadingVideo.tsx` | 0 importers |

No cascade: none of the eight imports another local component (only `react`, `lucide-react`, `@/types`).

**Unused symbols — `SAFE TO DELETE` (low risk):** `downloadTablePair` (`lib/reportExport.ts:53`), `DUPLICATE_MULTI_OFFSET` (`constants/geo.ts:42`), types `PathEdge` + `PathConnection` (`types/index.ts:272-280`), `LayerKey` (`types/workspace.ts:14-20`), `NotificationType` (:93), `CemeterySection` (:523), `SentClientNotification` (:593), `PathFindingResult` (:700), `DashboardStats` (:706); dead import `pixelsToMeters` (`EngineerWorkspacePage.tsx:44`). Undetected by CI because `tsconfig.json:15-16` sets `noUnusedLocals:false` and `eslint.config.js:36` disables `no-unused-vars`.

**npm dependencies:**

| Package | Verdict | Evidence |
|---|---|---|
| `autoprefixer`, `postcss` (devDeps) | **SAFE TO DELETE** | 0 refs in `vite.config.js`, `eslint.config.js`, `tsconfig.json`, `resources/css/**`; no PostCSS config exists (Tailwind v4 via `@tailwindcss/vite` + Lightning CSS) — flagged by both depcheck and knip |
| **`axios`** | **MISSING — must ADD** (not a deletion) | `resources/js/bootstrap.ts:1` imports it; `window.axios` used in 53 files; present only transitively via `@inertiajs/core` |
| `@tailwindcss/forms` | KEEP (false positive) | `resources/css/app.css:3` `@plugin "@tailwindcss/forms"` |
| `concurrently` | KEEP | `composer.json:51` (`composer dev` script), `README.md:53` |
| `tailwindcss` | KEEP | `app.css:1` + peer of `@tailwindcss/vite` |
| `motion` (16 files), `recharts` (`DashboardCharts.tsx:12`), `xlsx` (dynamic imports `lib/reportExport.ts:42`, `exportMtoContracts.ts:6`, `ContractImportModal.tsx:44`), `@headlessui/react`, `lucide-react` (60+ files), `leaflet`/`react-leaflet` (7 pages) | KEEP | all actively imported |
| `react-is` (dependencies) | NEEDS MY DECISION | never imported; exists only to satisfy recharts' peerDependency (`package-lock.json:4393`); redundant since npm ≥7 auto-installs peers, and it's misfiled as a runtime dep |
| deps-vs-devDeps split (`react`, `react-dom`, `@inertiajs/react`, `tailwindcss`, `motion`, `leaflet`, `recharts`… all in **devDependencies**; only `react-is`, `xlsx` in dependencies) | NEEDS MY DECISION | cosmetic for a Vite-built SPA, but inconsistent |

**Images never referenced:** 14 files in `resources/js/assets/images/` (7.72 MB) — see C.4. `SAFE TO DELETE`.

**Ziggy route names:** 18 literal names used by the frontend, all resolve to defined routes; no dynamic route-name construction (only `route().current('dashboard')`, `AuthenticatedLayout.tsx:41,145`).

**NEEDS MY DECISION (frontend):**
- Route names never used by name *and* with no inbound link found: `admin` (`web.php:117`), `cemetery_admin` (`:133`), **`columbarium`** (`:74-76` — no `href`/`router.visit('/columbarium')` anywhere), **`plans` / `plans.show`** (`:64-72` — the two pages only cross-link each other; nothing links in). Removing these pages/routes is a product decision (docs claim they're visitor-facing). Left untouched.
- `public/contract-preview.html` (0 refs) and empty `public/favicon.ico` (0 bytes, no `<link>`) — delete or keep?
- `export`-keyword-only removals in `ContractStepper.tsx`, `renewClientMapping.ts`, `FilterFields.tsx`, `constants/geo.ts`, `parseCadLayout.ts`, `types/workspace.ts`, `types/workspace-state.ts` and ~25 internally-used types in `types/index.ts` — low value; default = leave.
- `types/workspace.ts` vs `types/workspace-state.ts` confusingly named (different domains, both used) — optional rename.

### C.2 — Backend

**Controllers:** all 47 referenced by routes; all 168 `[XController::class,'method']` refs resolve to existing public methods; both invokable refs have `__invoke`. **No dead controllers.**

**Models:** all 36 referenced (≥2 external refs each); no morph maps; every model's table exists. **No dead models.** Inverse finding: **`client_feedback`** (`2026_08_01_000018`) has no model/controller/route/seeder/test → `NEEDS MY DECISION` (the table is part of the final schema, which is protected: dropping it needs your approval + a new migration; default = keep).

**Services (11), middleware (5), observers (2), notifications (6), mail (5):** all referenced. `app/Policies`, `app/Jobs`, `app/Events` do not exist.

**Commands (10):**

| Command | Status |
|---|---|
| `reminders:burial/installment/renewal/contract-term`, `mail:test`, `auth:audit-legacy-users`, `admin:create`, `cemetery:import-relational` | KEEP (scheduled in `routes/console.php` and/or documented) |
| `cemetery:import-ledger` (`ImportCemeteryLedger`) | **NEEDS MY DECISION** — signature only in its own file + a code-map comment (`docs/system-context.md:39`) |
| `blocks:backfill-vertices` (`BackfillBlockVertices`) | **NEEDS MY DECISION** — zero references outside its own file |

**Routes:** no missing methods, no missing middleware aliases/limiters/feature flags; all 40 Inertia page names exist. One dead route: **`GET /api/plots/{plot}/stacks` registered twice** — `routes/web.php:309` (gate `feature_for_role:contracts`) shadows `:343` (gate `map_editor`); first match wins → `:343` unreachable → **NEEDS MY DECISION** (pick the gate you want, delete the other).

**Composer packages:**

| Package | Verdict | Evidence |
|---|---|---|
| `laravel/sanctum` (require) | **NEEDS MY DECISION** | zero usage: no `HasApiTokens`, `Sanctum::`, token routes or config; `docs/system-context.md:77` "No Sanctum token flow is configured". Removing it also makes `SANCTUM_STATEFUL_DOMAINS` fully dead. AGENTS/README advertise "Sanctum" as part of the stack |
| `laravel/socialite`, `barryvdh/laravel-dompdf`, `tightenco/ziggy`, `inertiajs/inertia-laravel`, `laravel/tinker` | KEEP | used (`GoogleAuthController:15,51,83`, `ContractDocumentService:6,154`, `app.blade.php:15`, docs tinker procedures) |
| `laravel/breeze` (dev) | NEEDS MY DECISION | scaffolding already committed; zero refs in code/tests/CI beyond the provider |
| `laravel/pao` (dev) | NEEDS MY DECISION | zero refs outside lock/bootstrap cache; Pest-oriented, repo uses PHPUnit |
| `laravel/pint` (dev) | NEEDS MY DECISION | no `pint.json`, not in CI, not in any script |
| `mockery/mockery` (dev) | NEEDS MY DECISION | 0 usages across 45 test files |
| `fakerphp/faker` | KEEP | `database/factories/*` (protected) |
| `laravel/pail`, `nunomaduro/collision`, `phpunit/phpunit` | KEEP | `composer dev` / `php artisan test` / CI |

**Config keys & env vars never read:**

| Item | Verdict | Evidence |
|---|---|---|
| **`GEMINI_API_KEY`** | **NEEDS MY DECISION — dead** | read nowhere in `app/`, `config/`, `routes/`, `tests/`, `resources/`; appears only in `render.yaml:44`, `deploy/entrypoint.sh:49`, `README.md:63` (+ feature blurb `README.md:17,28`, `AGENTS.md:8,110`), `DEPLOYMENT_READINESS.md`, `docs/FINAL_REPORT.md`; not in `.env.example`. Either remove everywhere **or** wire the advertised "Gemini AI concierge" |
| `MAIL_ENCRYPTION` | SAFE TO DELETE | written into generated `.env` (`entrypoint.sh:45`) and `.env.example:107-109`, but `config/mail.php` has no `encryption` key (app uses `MAIL_SCHEME`) |
| `SANCTUM_STATEFUL_DOMAINS` | NEEDS MY DECISION (follows Sanctum) | read only by `vendor/laravel/sanctum/config` |
| `LEGACY_SSO_CUTOFF_DATE` | MOVE — add to `.env.example` | read `config/auth.php:130` + migration `…000005:31`; only in `.env.hostinger.example:85` |
| `MUNICIPAL_MAYOR/_TITLE`, `MUNICIPAL_TREASURER/_TITLE` | MOVE — add to `.env.example` | read `config/officials.php:14-18` → `individual.blade.php:155-156,303-304` |
| `ADMIN_EMAIL/NAME/PASSWORD` | MOVE — document | read `CreateAdminUser.php:30,43,45` |
| `BROADCAST_CONNECTION`, `REDIS_*`, `MEMCACHED_*`, `AWS_*` | NEEDS MY DECISION (infra) | read by framework config only; no broadcasting code; `CACHE_STORE=database`, `QUEUE_CONNECTION=database`; `docker-compose.yml:55` provisions a Redis nobody connects to |
| `config('mail.mailers.smtp.encryption')` | NEEDS MY DECISION | key doesn't exist — dead read at `MailTestCommand.php:43` (harmless `?:`) |
| `app/Models/EmailLog.php:194` uses `env('MAIL_PASSWORD')` | **bug — NEEDS MY DECISION** | returns `null` under `config:cache` (production runs it, `entrypoint.sh:123`); should be `config('mail.mailers.smtp.password')` |

### C.3 — Repo bloat

**Tracked files > 500 KB:** 34 files, **36.9 MB ≈ 86 % of all tracked bytes** (560 tracked files, ~43 MB total).

| Item | Size | Class |
|---|---|---|
| `CemeteryLotApplicationnewupdated.xls` | 4.0 MB | **NEEDS MY DECISION** — original MTO spreadsheet behind the print areas (`print_layout/README.md:10-15`); 0 code refs; already excluded from rsync (`.dockerignore:19`, `deploy.yml:87`); `DEPLOYMENT_READINESS.md:34,54` lists it as "exclude from upload" |
| 14 unreferenced images in `resources/js/assets/images/` | **7.72 MB** | **SAFE TO DELETE** (C.4) |
| `public/fonts/*.ttf` (4) vs `storage/fonts/*.ttf` (4) | 4.13 MB ×2 | **NEEDS MY DECISION** — byte-identical (same MD5s). `storage/fonts` = dompdf runtime (`config/dompdf.php:12`, shipped by `deploy.yml:90`) and **protected**; `public/fonts` = print blade (`individual.blade.php:10,16,22,28`). Only `public/fonts` could be re-pointed at `storage/fonts` — needs blade/PDF verification |
| `print_layout/family_lot.pdf` (769 KB), `print_layout/individual.pdf` (740 KB) | 1.5 MB | NEEDS MY DECISION — reference renders of the original Excel, 0 refs |
| Referenced hero JPGs (8 × 1.0–1.29 MB in `resources/js/assets/images/`) | ~9 MB | KEEP — **compression candidates** (C.4) |
| `print_layout/*.png` vs `public/images/letterhead/*.png` duplicate trees | 3.87 MB redundant | **NEEDS MY DECISION** — `public/images/letterhead/` is **protected**; `print_layout/` copies are byte-identical for 3 pairs but **name-rotated** for 3 others (`bagong-pilipinas.png`(1.98 MB) / `seal-of-good-local-governance.png`(258 KB) / `iso9001-tuvnord.png`(46 KB) swapped vs `print_layout/`). `individual.blade.php:124,133,136` renders by filename and `CONTRACT_PRINT_LAYOUT.md:239-243` documents the `print_layout` sizes → **possible swapped logos in contract PDFs**; verify visually before touching either tree |
| `page_layout/`, `print_layout/` prototypes (`contract-print.blade.php`, `individual_form.html`, `try.html`, `contract-preview.html`) | ~65 KB | NEEDS MY DECISION — superseded prototypes, 0 refs (MOVE to `reference/`?) |

**Temp/backup artifacts tracked in git:** **none** (0 matches for `*.bak/*.old/*.orig/*.tmp/*~/*-copy/*.log/*.cache/*.sqlite/*.sql/.DS_Store/Thumbs.db/*.swp`). `.phpunit.result.cache` (81 KB) is on disk but untracked/ignored.

**Root-level sprawl (11 `*.md`, 1 `*.xls`, 1 `*.docx`):**

| File | Class | Evidence |
|---|---|---|
| `README.md`, `AGENTS.md`, `SECURITY.md`, `ACCOUNT_SECURITY_AUDIT.md` | **KEEP** | linked hub docs (SECURITY ↔ ACCOUNT_SECURITY_AUDIT explicitly complement each other) |
| `CONTRACT_PRINT_IMPLEMENTATION.md` | **NEEDS MY DECISION (superseded)** | 0 inbound refs; it's a one-shot agent task brief; work shipped in `a26a3f6`; `CONTRACT_PRINT_LAYOUT.md` is the live data guide for the print blade |
| `CONTRACT_PRINT_LAYOUT.md` | **MOVE → docs/** | 0 inbound refs but actively describes `individual.blade.php` data fields |
| `CONTRACT_WORKFLOW.md` (19 KB), `CONTRACT_WORKSPACE_AND_IMPORT_DOCS.md` (22 KB) | **NEEDS MY DECISION (overlap)** | 0 refs each; `docs/CONTRACT_WORKSPACE_FLOWS.md` (49 KB, 2026-09-28) is the fresher sibling covering lifecycle/statuses/import |
| `ENGINEER_WORKSPACE.md` (47 KB), `ENGINEER_WORKSPACE_POSITIONING.md` (15 KB), `docs/block-and-border-tools.md` (35 KB) | **NEEDS MY DECISION** | complementary, not copies, but two of three unlinked; oldest is 2026-08-25 (pre-refactor) |
| `DEPLOYMENT_READINESS.md` | **NEEDS MY DECISION (stale)** | `:8` "no Hostinger-specific deploy path", `:24`/`:41` "no deploy job/deploy.sh" all contradicted by `deploy.yml` + `HOSTINGER_DEPLOY.md` (2026-09-28); still linked from `DEPLOY_CHECKLIST.md:7` |
| `MTO_PR_006_Burial_Permit_Procedure.docx` | **NEEDS MY DECISION** | 0 refs; procurement source doc |
| `docs/FINAL_REPORT.md` | **NEEDS MY DECISION (one-shot report)** | 0 inbound refs |
| `docs/CEMETERY_ADMIN_CONTRACT_PLOT_FLOW.md` (79 KB), `docs/records-reports-import-export.md`, `docs/cemetery-admin-client-process.md` | **NEEDS MY DECISION** | cemetery_admin-client-process is known-stale (`system-context.md:491`: cites endpoints that don't exist); others unlinked but potentially useful |
| `docs/system-context.md` | NEEDS MY DECISION | `:6` machine-specific path; built for LLM upload; contains several stale claims (below) |

**Known stale doc claims (fix regardless of deletion):** `AGENTS.md:28` "54 tests pass" vs `DEPLOYMENT_READINESS.md:8,35` / `docs/FINAL_REPORT.md:19` "340/340" (one is wrong); `AGENTS.md:119` claims Render Postgres `himlayan-postgres` but `render.yaml:34-40` uses **SQLite on a disk**; feature-flag "→404" wording (A.2); `DEPLOYMENT_READINESS.md` deploy claims; `print_layout/README.md:24-31` references `logos/` and `reference-render.pdf` which don't exist; `docs/system-context.md:475` cites a non-existent migration.

**Docker/Render/deploy files:**

| File | Used by | Class |
|---|---|---|
| `.github/workflows/deploy.yml` | **Hostinger** (rsync + ssh artisan steps, no `--delete`) | KEEP |
| `.env.hostinger.example`, `docs/HOSTINGER_DEPLOY.md`, `docs/DEPLOY_CHECKLIST.md` | **Hostinger** | KEEP |
| `.github/workflows/ci.yml` | CI (SQLite + MySQL 8 tests, lint/typecheck/build) | KEEP |
| `Dockerfile`, `.dockerignore`, `deploy/*` (entrypoint, nginx, php-fpm, php-upload.ini, supervisord), `render.yaml`, `.env.docker` | **Render** + **local docker-compose** | **NEEDS MY DECISION** — `HOSTINGER_DEPLOY.md:129` says "one deploy target", yet the Render path is fully wired; `deploy.yml` fires Hostinger rsync on every push to `master`, so if the Render service is still attached both would deploy. Decide: Render = staging (keep) or retire (`render.yaml` + AGENTS Render section) |
| `docker-compose.yml` | local dev (AGENTS.md workflow) | KEEP (ask before touching; its Redis container, `:55`, is unused — see C.2) |

*(Per your rules I don't recommend deleting any Docker/render file used by local dev — flagging the Render-vs-Hostinger overlap only for your decision.)*

### C.4 — Assets

**14 unreferenced images — `SAFE TO DELETE` (8,092,326 B = 7.72 MB)** in `resources/js/assets/images/` (filename grep across `resources, routes, app, public, tests, config, database` = 0 hits; no dynamic directory loader exists):

```
himlayan_blurred_backdrop_1784964194577.jpg      674,995
himlayan_cemetery_hero_bg_1785131197646.jpg      821,081
himlayan_clean_backdrop_1784963911343.jpg        719,025
himlayan_compact_backdrop_1784963743014.jpg      677,300
himlayan_exact_backdrop_1784962003072.jpg        729,572
himlayan_header_logo_png_1784965326801.jpg       213,600
himlayan_header_logo_transparent.png             433,255
himlayan_hero_backdrop_1784961033208.jpg         739,915
himlayan_logo_header_1785130589793.jpg           176,174
himlayan_logo_official_1785166790688.jpg         484,815
himlayan_logo_text_1784964612107.jpg             560,776
himlayan_logo_transparent_clean.png              303,354
himlayan_user_backdrop_1784962190592.jpg         619,812
untitled_design_v2_1784970561208.jpg             938,652
```

The 11 **referenced** images (keep) are imported by `LandingPage`, `Login`, `Navbar`, `LotDetailPage`, `MemorialLotsPage`, `EngineerHomeScreen`.

**Compression candidates (report only — nothing compressed):** every referenced image ≥ 500 KB: the five hero JPGs used by `LandingPage`/`MemorialLotsPage` (1.0–1.29 MB each, shipped in the Vite bundle), and the two 1.98 MB letterhead PNGs which are **base64-inlined into every contract PDF** via `imgDataUri()` (`individual.blade.php:121-318`).

**Remote CDN dependencies:**

| Where | URL | Class |
|---|---|---|
| `resources/views/app.blade.php:10-12` | Google Fonts (Inter + Playfair Display) — render-blocking, every page | **MOVE → self-host** candidate |
| `EngineerHomeScreen.tsx:34-36`, `EngineerWorkspacePage.tsx:92-94` | cdnjs Leaflet **1.7.1** marker icons (lib is 1.9.4 — version skew) | **MOVE → self-host** (icons exist in `node_modules/leaflet/dist/images/`) |
| `LotDetailPage.tsx:32-34` | unpkg Leaflet 1.9.4 marker icons | **MOVE → self-host** (same package already local) |
| `MemorialMapPage.tsx:887-888` | unpkg `leaflet.css` + `leaflet.js` inside the generated **"Offline Map"** HTML | **MOVE → self-host/inline** (fails offline today) |
| `MemorialMapPage.tsx:1936` | `api.qrserver.com` third-party QR API | NEEDS MY DECISION (privacy/availability; in-bundle QR lib safer) |
| OSM/ArcGIS/OpenTopoMap tiles, `nominatim.openstreetmap.org` geocoding | external map services | KEEP (cannot self-host; acceptable) |

No Tailwind CDN, no cdnjs scripts, no reCAPTCHA; `vite.config.js` has zero external URLs.

---

## Decisions I need from you

**A — Seeders**
1. `PlotSeeder`, `CemeteryMapSeeder`, `CemeterySectionSeeder`: delete, keep in repo (unwired from `DatabaseSeeder`), or keep wired? (My read: plot/map rows are a *partial real GIS export* — keep the files, unwire from `DatabaseSeeder`; `CemeterySectionSeeder` is the only source of sections, so either keep it wired or accept an empty sections table.)
2. Confirm `UserSeeder`, `DemoDataSeeder`, `LotViewTestSeeder`, `ContractPaymentMockSeeder`, `RenewalDemoSeeder` → delete (with the test/doc/entrypoint updates in A.3).
3. Confirm new `DatabaseSeeder` = `SettingSeeder` only. Should `OrdinanceSeeder` also run in prod?

**B — Migrations**
4. Confirm consolidation 66 → 41 files per B.2 (final schema unchanged).
5. Data-only migrations #33/#35/#64/#59-UPDATE: drop outright, or preserve as artisan commands?
6. Accept the known intentional diff: SQLite regains CHECK constraints on `plots.*`, `contracts.*`, `users.role`?
7. Accept the `schema:baseline` command for existing DBs (prod + preview) before first deploy of the new set?

**C — Files/code**
8. Frontend: approve the 7 orphan pages + 8 orphan components + unused symbols + 14 images + `autoprefixer`/`postcss` deletion; add `axios`.
9. Backend: `GEMINI_API_KEY` — remove from docs/render/entrypoint, or wire the feature? Sanctum + `SANCTUM_STATEFUL_DOMAINS` — remove? `mockery`, `breeze`, `pao`, `pint` — remove from composer.json? Duplicate `/api/plots/{plot}/stacks` route — which gate? `client_feedback` table, `cemetery:import-ledger`, `blocks:backfill-vertices` — keep or drop? `EmailLog.php:194` `env()` bug — fix?
10. Bloat: root `.xls` (4 MB), duplicate `public/fonts` (4.13 MB), `print_layout` tree incl. the **letterhead name-rotation anomaly**, root doc sprawl (which to MOVE to `docs/`, which to delete), Render-vs-Hostinger deploy path, Google Fonts + Leaflet CDN self-hosting.

**No changes have been made beyond creating this file. Awaiting your approval of sections A, B and C.**
