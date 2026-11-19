# Phase 2 Cleanup Report

**Branch:** `cleanup/seeders-migrations-files` · **Base:** tag `pre-cleanup` (`88054eb`) · **Completed:** 2026-09-29
**Scope:** approved plan of 25 numbered items (bug fixes, seeder removal, migration consolidation, frontend/backend cleanup, final report).

**Totals (cleanup commits only, `6298a3a..HEAD`):** 143 files changed, +377 / −5,886 lines — 63 files deleted, 35 renamed (incl. migration renames), 44 modified, 1 added.

**Verification gate (run after every commit, all PASS):** PHPUnit on SQLite `:memory:` (395 tests / 2,292 assertions) → PHPUnit on throwaway MySQL 8 (`cleanup-audit-mysql`, port 3307) → `tsc --noEmit` → ESLint `--max-warnings 0` → `vite build`.

> Note: `pre-cleanup..HEAD` also contains `6298a3a` (contract document email service) which predates item 1. Cleanup items proper start at `5f5abf8` (preliminary) / `1d4b1ed` (item 1).

---

## 1. Item → commit map

| # | Commit | Change |
|---|--------|--------|
| — | `5f5abf8` | fix: valid `plots.lot_type` enum value in `ContractDocumentEmailTest` fixture (preliminary) |
| 1 | `1d4b1ed` | fix: `EmailLog::scrub` reads `config('mail.mailers.smtp.password')` instead of `env()` (config:cache safety) |
| 2 | `8b4920e` | fix: declare `axios` as a direct dependency |
| 3 | `7211b7c` | chore: remove 4 orphaned demo seeders (DemoData, LotViewTest, ContractPaymentMock, RenewalDemo) |
| 4 | `19e0ace` | feat: slim `DatabaseSeeder` to `SettingSeeder` only |
| 5 | `2fc350a` | refactor: drop `UserSeeder` from tests and delete the seeder |
| 6 | `c63272a` | fix: stop seeding `UserSeeder` on every container boot (`deploy/entrypoint.sh`) |
| 7 | `f8f62a1` | chore: remove dead `SEED_USER_PASSWORD` plumbing (config, env examples, render, entrypoint) |
| 8 | `015ddac` | docs: point to `admin:create`, correct feature-flag default-enabled wording |
| 9 | `de20827` | feat: extract auth-method data backfill into `auth:backfill-auth-method` command |
| 10 | — | (no commit) schema baselines + dump tooling in `%TEMP%\opencode\mig-audit\` |
| 11 | `e56d3b3` | refactor: **migrations 66 → 38 files**, one create per table |
| 12–14 | — | (no commit) schema diffs verified; production runbook delivered (see §4) |
| 15 | `20dff5a` | chore: remove 7 orphaned admin pages + stale lint/doc references |
| 16 | `deadd5b` | chore: remove 8 orphaned components + doc references |
| 17 | `0caf80d` | chore: remove 10 unused exported symbols + dead import |
| 18 | `571c247` | chore: remove 14 unreferenced images (7.72 MB) |
| 19 | `688020b` | chore: remove unused devDeps `autoprefixer`/`postcss` |
| 19b | `8ccaabc` | chore: drop unused `react-is`; fix `dependencies`/`devDependencies` split |
| 20 | `25fb17d` | chore: drop dead `MAIL_ENCRYPTION` key (app uses `MAIL_SCHEME`) |
| 21 | `d462b3c` + `70a1132` | chore: remove dead `GEMINI_API_KEY` references + **README-truncation fix** (see §3) |
| 22 | `6fa4608` | chore: remove unused `laravel/sanctum` + all `SANCTUM_STATEFUL_DOMAINS` refs |
| 23 | `14ba20e` | chore: remove dev packages `breeze`, `pao`, `pint` (**`mockery` restored** — see §3) |
| 24 | `84fe316` | fix: remove shadowed duplicate `GET /api/plots/{plot}/stacks` route |
| — | `d906090`, `7ebf111` | docs: refresh stale migration filenames, backfill-command pointers, Render/CI/test-count claims |

## 2. Migration consolidation (items 11–14)

- **66 → 38 files:** 11 new merged `create_*` (one per table, with folded ALTERs), 35 renames (`git mv`), data-only migrations folded (backfill preserved as the `auth:backfill-auth-method` command; `cemetery:import-ledger` and `blocks:backfill-vertices` commands kept as-is), 3 framework files untouched (`0001_01_01_00000{0,1,2}` users/cache/jobs).
- **Schema diffs accepted (recorded in `%TEMP%\opencode\mig-audit\`):**
  - MySQL 7/7 changed lines = column/index **order** + `migrations AUTO_INCREMENT 67→39` only.
  - SQLite 48/48 = column **order** + **regained CHECK constraints** (contracts 6 enums, plots 4, `users.role`).
  - Cross-driver: old-pair vs new-pair schema dumps are the **same line multiset** (reordering only).
- `client_feedback` migration **renamed to slot `2026_10_01_000017`** (FK ordering); content byte-identical — table untouched.
- `app/Support/Migrations/RebuildsEnumCheck` **kept** (no current migration uses it; reserved for future enum changes). Guard migration `2026_10_01_000035_add_driver_specific_auth_indexes` handles driver differences (sqlite early-return; `lower(email)` unique index only when driver ≠ mysql).
- **Existing-DB migration ledger is keyed by old basenames** — before first deploy of this set on any real DB, run `php artisan migrate:status` and **STOP if any pre-2026_10_01 row shows "Ran: Yes"** (see runbook §4).

## 3. Incidents & corrections

1. **README truncation (`d462b3c` → `70a1132`).** A PowerShell string-join bug wrote `System.Collections.ArrayList` over `README.md` during the GEMINI cleanup. Caught by post-commit diff-stat review, restored from `git checkout HEAD~1 -- README.md`, redo verified (195 lines, 0 Gemini refs). History kept (no amend) per policy.
2. **`mockery/mockery` removal disproven by the gate.** The audit's "0 usages in our 45 test files" was true, but Laravel's own `TestCase::setUp()` requires the class (390/395 tests failed without it). Restored in the same commit (`14ba20e`) — final state: `breeze`, `pao`, `pint` removed; `mockery` kept.
3. **Composer timeouts:** `composer remove`/`require` occasionally exceed the shell timeout while still completing — always re-check `composer.json`/`composer.lock`/`vendor` state instead of re-running. PowerShell/cmd strips unquoted `^` version constraints — edit `composer.json` directly and `composer update <pkg>` when needed.
4. **Gate caveats:** `Select-Object -First` kills its upstream pipeline (use `Out-String`); verify label history: `item11`, `item13`, `item15`–`item24`, `item19b`, `item23b`, `docs-refresh`, `docs-refresh2` — all `ALL PASS`.

## 4. Production runbook (item 14 — user to execute against the real DB)

```bash
# 0. full DB backup first (mysqldump / file copy), restore path known
php artisan migrate:status     # STOP if any pre-2026_10_01 migration row shows "Ran: Yes"
php artisan migrate            # applies the consolidated set
php artisan db:seed --class=SettingSeeder --force
php artisan admin:create       # first super_admin (no accounts are ever seeded)
php artisan auth:audit-legacy-users          # read-only listing
php artisan auth:backfill-auth-method        # idempotent, chunked; logs [auth-method-backfill] …
php artisan mail:test you@example.com
php artisan schedule:work       # keep running (reminders + installments)
# NEVER run migrate:fresh on real data
```

## 5. User decisions recorded during execution

- `GEMINI_API_KEY` → **remove all references** (feature never wired).
- Composer → **remove sanctum + breeze + pao + pint + mockery** (mockery reverted by evidence, §3.2).
- Duplicate `stacks` route → **keep the `feature_for_role:contracts` gate** (`routes/web.php:309`), delete shadowed `map_editor` duplicate (zero behavior change).
- npm → **remove `react-is` + move runtime packages to `dependencies`**.
- (earlier) flaky `ContractRenewalLifecycleTest::test_release_after_renewal_then_can_renew_again` (activity_logs.id collision in `app/Models/ActivityLog.php`) → **left as-is**, noted here per decision.

## 6. Known leftovers / follow-ups (out of approved scope)

**Not decided / not touched (audit "NEEDS MY DECISION" items):**
- Repo bloat: root `CemeteryLotApplicationnewupdated.xls` (4 MB), duplicate `public/fonts` vs `storage/fonts` (4.13 MB), `print_layout/` tree incl. **letterhead name-rotation anomaly** (possible swapped logos in contract PDFs — verify visually first), superseded prototypes (`page_layout/` etc.), root doc sprawl (`CONTRACT_WORKFLOW.md`, `CONTRACT_PRINT_IMPLEMENTATION.md`, `ENGINEER_WORKSPACE*`, `DEPLOYMENT_READINESS.md` staleness, `docs/FINAL_REPORT.md`, `docs/cemetery-admin-client-process.md`).
- Deploy-path overlap: `deploy.yml` (Hostinger, fires on push to master) vs wired Render stack.
- CDN self-hosting candidates: Google Fonts, Leaflet marker icons, generated offline-map CDN refs, `api.qrserver.com` QR API (privacy).
- `LEGACY_SSO_CUTOFF_DATE`, `MUNICIPAL_*`, `ADMIN_*` env vars → still missing from `.env.example` (audit "MOVE" items).
- `MailTestCommand.php:43` dead read of `config('mail.mailers.smtp.encryption')` (harmless `?:`).
- Docker Redis container (`docker-compose.yml:55`) provisioned but unused; `BROADCAST_CONNECTION`/`REDIS_*`/`MEMCACHED_*`/`AWS_*` read by framework config only.
- `cemetery:import-ledger`, `blocks:backfill-vertices`, `client_feedback` table → **kept** (protected by scope).

**Historical docs deliberately left stale** (marked historical, not updated): `ACCOUNT_SECURITY_AUDIT.md` (references `UserSeeder` era), `docs/FINAL_REPORT.md` (old one-shot report incl. now-resolved GEMINI items), `docs/CLEANUP_AUDIT.md` (**untracked**, scope reference — never commit).

**Other notes:**
- `composer audit`: 10 advisories, 1 package — `league/commonmark` (transitive, pre-existing; not introduced by this work).
- `docs/system-context.md` :90/:41, `routes/web.php:401` keep "Breeze-scaffolded" heritage annotations — intentional.
- Test count now **395** (was 340 in older docs); AGENTS/DEPLOYMENT_READINESS/system-context updated (`d906090`, `7ebf111`).

## 7. Suggested next steps

1. Run §4 runbook against the production DB (after backup + `migrate:status` STOP check).
2. Push `cleanup/seeders-migrations-files` → open PR to `master` (push to `master` auto-deploys via `deploy.yml`).
3. Decide the §6 bloat/deploy/CDN items as a separate, smaller pass.
4. Remove the throwaway container `cleanup-audit-mysql` when no longer needed.
