# Automatic Plot ↔ Contract/Deceased Matching — Implementation Tracker

Tracks the multi-phase feature: engineer-drawn graves automatically reconcile against
existing (or future) contracts and deceased records, in both directions, without manual
"Assign Plot" on every imported row. Keep this file factual and current — it is the
continuation checkpoint across sessions.

## 0. Verified architecture (read this before changing anything)

### 0.1 The three authoritative models

```
Plot 1──* Contract 1──* DeceasedRecord
Plot 1───────────────* DeceasedRecord   (direct link: contract_id IS NULL, plot_id SET)
```

- `Plot::contracts()` — `hasMany(Contract::class)` via `contracts.plot_id`.
- `Plot::deceasedRecords()` — `hasMany(DeceasedRecord::class, 'plot_id')`; `directDeceasedRecords()` narrows to `contract_id IS NULL`.
- `Contract::deceasedRecords()`/`deceasedRecord()` — via `deceased_records.contract_id`.
- `DeceasedRecordController::store/update` already keeps `deceased_records.plot_id` in sync with the linked contract's `plot_id` whenever `contract_id` is set manually (`DeceasedRecordController.php:126-131,196-203`). **This sync does not run for the bulk/automated paths** (XLSX import, future matching engine) — anything that links a contract to a plot or a deceased record to a contract outside that controller must replicate this, or resolve the "effective plot" by joining through the contract instead of trusting `deceased_records.plot_id` to always be populated.
- `burials` is excluded from all of this by design (ledger only, written solely by `ContractController::finalize()`). Do not read it for matching, occupancy, or public deceased listings.
- `data_status` / `is_verified` on `deceased_records` reflect **record completeness** (name + DOB + DOD present), not physical-interment confirmation or public-display approval (`DeceasedRecord.php:53-72`). Never gate occupancy or public visibility on these fields.

### 0.2 Occupancy — now a single source of truth (Phase 2, revised)

`app/Services/PlotOccupancyService.php` is the one place occupancy is computed. **Used
capacity** is `qualifying_contract_count + direct_deceased_count`:
- Each **qualifying contract** (status not `draft`/`cancelled`/`for_plot_assignment`) is one
  allocation unit, however many deceased records are attached to it (a contract may itself
  bundle several deceased — not double capacity; the contract is the allocation unit).
- Each **direct (contract-less) deceased record** (`deceased_records.plot_id` set, `contract_id`
  NULL) is a real, unpapered physical interment and occupies exactly one space too — **this was
  revised mid-session**: the first pass only let a direct record flip an otherwise-empty plot
  from `available` to `occupied` without incrementing the numeric count, which was wrong (a
  capacity-1 plot with one direct deceased record and zero contracts must read `full`, not
  `occupied` with 0 used — the user caught this). `PlotOccupancyService::usedCapacity()`/
  `usedCapacitySql()` are now the one place this sum is computed; `Plot::getOccupantCountAttribute()`
  delegates to it too, so `occupant_count`/`remaining_capacity` (public API fields) agree with
  `computed_status` for a direct-deceased-only plot, which they did not before this revision.

```
used = qualifying_contract_count + direct_deceased_count
used == 0        → available
used >= capacity → full
otherwise        → occupied
```

Before Phase 2, three independent implementations only agreed in the common case:
- `Plot::getComputedStatusAttribute()` (PHP accessor, read by the public API/map) — already counted direct deceased, but (until the mid-session revision above) only as a flip, not a slot.
- `Plot::activeContractCountSql()`/`scopeWherePlotStatus()` (used by `/api/plots?status=`, `/api/reports/occupancy`) — didn't count direct deceased at all originally.
- `ContractObserver`/`PlotObserver` (write the cached `plots.status` column) — same gap, plus nothing recomputed the cache when a `DeceasedRecord` was linked/unlinked/moved (fixed by the new `DeceasedRecordObserver`).

All three (plus `ReportController::occupancy()`) now delegate to `PlotOccupancyService` and agree
exactly, including the revised direct-deceased-counts-as-a-slot rule. See §2 for what changed.

### 0.3 Existing matching mechanisms — do not duplicate, extend carefully

Three independent, already-tested matching mechanisms exist. **None of them do cemetery/block
scoping, because contracts carry no cemetery/block identifier of their own** (see §0.4).

1. **`App\Services\LegacyPlotMatcher::matchPendingContracts(Plot $plot)`** — exact string match
   of `contracts.legacy_plot_location` against the plot's `plot_number`, only for
   `status = for_plot_assignment` contracts with `plot_id IS NULL`. On match: sets `plot_id`,
   `assignment_status = assigned`, `assigned_at`, calls `markDraft()` if still
   `for_plot_assignment`. Never advances payment/approval status. Enforces capacity via a
   DB-transaction + count check. Called from `PlotController::store()` (`:335`), `bulkStore()`
   (`:468`), and `persistPlotUpdate()` **only when `plot_number` changed** (`:570-572`).
   **23 passing tests pin this exact behavior** (`tests/Feature/LegacyPlotAutoMatchTest.php`) —
   do not change its signature or behavior; extend around it.
2. **`ContractObserver::relinkByPlotNumber()`** (`app/Observers/ContractObserver.php:110-133`) —
   a *second*, narrower mechanism: on any `Contract::saved()`, if `plot_id` is null and
   `space_number` is set and the contract "looks like an active lease" (approved/released,
   or date range covers now), it strips a trailing `-NN` suffix from `space_number` and looks
   for a plot with that `plot_number` (including soft-deleted plots via `withTrashed()`, but
   only assigns if the match is *not* trashed). **Gap found, not yet fixed:** this path does
   **not** check plot capacity before setting `plot_id` — unlike `LegacyPlotMatcher` and
   `AssignPlotController`, it can over-fill a plot. Low practical risk today (it only fires for
   contracts with a `space_number` already shaped like a plot reference), but worth closing
   before this feature leans on either of these paths more. **Not fixed in this session** —
   flagged for Phase 3 cleanup, see §5.
3. **`AssignPlotController::assign()`/`unassign()`** — the explicit, authorized, one-contract-
   at-a-time "Assign Plot" action surfaced in the Contract workspace. Its capacity check
   excludes only `cancelled` (not `draft`/`for_plot_assignment`) — **verified equivalent, not a
   bug**: a `for_plot_assignment` contract always has `plot_id = NULL`, so it can never appear
   in the `where('plot_id', $plot->id)` count regardless of exclusion list. For imported
   contracts (`import_batch_id` set) it deliberately fast-tracks straight to `released`
   (`AssignPlotController.php:109-112`) — a *manual, authorized* action, not automatic
   matching, so this does **not** conflict with "do not advance imported contract statuses
   merely to change map colors" (that rule is about the *automatic* matchers, which correctly
   stop at `draft`).

**Decision:** the new `PlotMatchingService` (Phase 3) is additive — a new, more capable entry
point for the save-trigger, import, and reconciliation flows. It does not *replace* the three
mechanisms above (their call sites, signatures, and lifecycle behavior are untouched), but as
of the follow-up session it **does inject the one shared ambiguity policy into all of them**:
- `LegacyPlotMatcher::matchPendingContracts()` now calls
  `PlotMatchingService::activePlotsSharingNumber()` before assigning anything; if the plot's
  number is not unique system-wide, every pending contract is reported
  `assigned: false, reason: 'ambiguous_plot_number'` instead of being guessed onto the first
  match. This is additive-only to its own logic (no behavior change for the common,
  unique-number case that all 23 existing tests exercise — confirmed by running them).
- `ContractObserver::relinkByPlotNumber()` gets the same ambiguity check, plus the capacity
  check that was already added (see below) — both were real gaps, since this path previously
  had *neither* safety rule.

So "no competing auto-assignment implementations" is satisfied by sharing the **ambiguity
rule** (one source: `PlotMatchingService::normalizePlotNumber()` +
`activePlotsSharingNumber()`) across every automatic entry point, while deliberately keeping
three distinct matching *mechanisms* (different trigger conditions, different source fields —
`legacy_plot_location` vs `space_number`) rather than collapsing them into one, which would have
meant rewriting 23 pinned tests for no behavioral gain.

### 0.4 Cemetery/block identity — confirmed gaps, decisions locked in

- **No `cemeteries` table.** `CemeteryMap` is the cemetery entity. It has two differently-
  shaped id columns: `id` (server `'map-'.Str::uuid()`, generated on create) and `cemetery_id`
  (a **client-chosen stable slug**, e.g. `'cemetery-'.Date.now()` from
  `EngineerHomeScreen.tsx:336`, used to find-or-update the same logical cemetery across
  repeated saves — `CemeteryMapController::store()` looks up `where('cemetery_id', ...)
  orWhere('id', ...)`).
- **The frontend's `activeCemeteryId`** (seeded from `?cemeteryId=`, used uniformly for every
  `plots.cemetery_id`, `blocks.cemetery_id`, and `path_nodes.cemetery_id` write in
  `EngineerWorkspacePage.tsx`) **is always the `cemetery_maps.cemetery_id` slug**, confirmed
  by tracing `EngineerHomeScreen.tsx` → `router.visit(...?cemeteryId=${newId})` →
  `EngineerWorkspacePage.tsx:1964` seed. `PlotController::index()`'s `cemetery_id` query-param
  validation (`CemeteryMap::where('cemetery_id', $cemeteryId)->exists()`) agrees with this.
- **`Block::cemetery(): belongsTo(CemeteryMap::class, 'cemetery_id')` is latently broken** —
  Eloquent's default owner key for `belongsTo` is the related model's primary key (`id`), but
  `blocks.cemetery_id` actually stores the *slug* (same value as plots/path_nodes), not
  `cemetery_maps.id`. The relationship method would never resolve a row. **Not fixed in this
  session** — nothing in the codebase currently calls `Block::cemetery()` (confirmed by grep),
  so it's dead code, not a live bug. Flagged so the matching engine never relies on it: any
  cemetery scoping must compare raw `cemetery_id` strings directly (as `BlockAssignment` already
  does, e.g. `BlockAssignment.php:88-92`), never through that relationship.
- **`contracts` and `deceased_records` carry no cemetery/block identifier of their own** —
  confirmed via full migration grep and `ImportController::normalizeRow()`
  (`ImportController.php:280-309`), which maps `legacy_plot_location`/`location`/`space_number`
  but nothing cemetery-shaped. This means **Case F ("same lot number exists in multiple
  blocks/cemeteries") cannot be resolved by matching against stored cemetery context today —
  there isn't any to compare.**
  **Decision:** do **not** add a `cemetery_id` column to `contracts`/`deceased_records` in this
  phase. The production snapshot the user reviewed shows `blocks` and `cemetery_maps` both
  *empty* — multi-cemetery is not yet real production data, so the migration isn't justified
  yet (per the "additive migrations only when justified" rule). Instead: **`PlotMatchingService`
  treats a `plot_number` match as `AMBIGUOUS` whenever more than one active, non-soft-deleted
  plot system-wide shares that exact normalized number** (regardless of cemetery), and only
  auto-links when the match is unique system-wide. This correctly refuses to guess (Case F) at
  zero migration cost. **Revisit this decision** (add the column) the first time a real
  multi-cemetery deployment reports a genuine lot-number collision.

### 0.5 Plot capacity defaults — confirmed intentional, not a bug

The Navicat snapshot's 28 soft-deleted individual plots with `capacity = 5` are **not** a data
integrity bug. `PlotController::store()`/`bulkStore()` (`:306,439`) and the Engineer's
"Standard" placement tool (`EngineerWorkspacePage.tsx:4676`) **agree**: every individual/
single lot is deliberately created with capacity 5; the ground/family tool explicitly sends 8.
The schema default of 1 (`2026_10_01_000006_create_plots_table.php:21`) is never used in
practice for standard lots because both the frontend and backend override it consistently.
**No change made** — this is existing, consistent business policy, not drift. If the real
policy is "one casket per individual lot," that's a product decision for the user to make
explicitly (change both the frontend tool and the backend default together); not assumed here.

### 0.6 Soft-delete / invalid-assignment guards — already correct

- `SoftDeletes` default scope applies everywhere (`Plot::find()`, `Plot::query()`) — no
  `withTrashed()` in `PlotController` or `LegacyPlotMatcher`.
- `AssignPlotController::assign()` double-checks `$plot->trashed()` explicitly (`:59-61`).
- `BlockAssignment::syncPlot()`/`syncForCemetery()` scope block lookup by the plot's own
  `cemetery_id` (raw string equality, `BlockAssignment.php:88-92,167-173`) — a plot can never be
  assigned to a block from a different cemetery; this is already enforced, not something Phase
  1 needs to add.

### 0.7 Public map payload / Loved One Search — confirmed performance gap (not yet fixed)

`PlotController::index()` (the bulk marker-list endpoint) eager-loads
`occupyingContractsWithDeceased`, `nonOccupyingContractsWithDeceased`, and
`directDeceasedRecordsEagerLoad` **unconditionally on every row**, and `presentPublic()`
(`:181-188`) only strips one of the three. `MemorialMapPage.tsx`'s Loved One Search is a
**client-side scan** over `plot.occupying_contracts` / `plot.direct_deceased_records` across the
full already-loaded list (`:890-910,1009-1016`) — there is no server-side search endpoint today.
**Not fixed in this session.** Trimming the bulk payload (brief §14.3) requires first moving
search server-side; doing one without the other breaks Loved One Search. Sequenced into Phase
10 (see §6).

## 1. Decisions locked in

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | Fix the capacity-5 "anomaly"? | **No change.** | Confirmed intentional, frontend+backend agree (§0.5). |
| 2 | Add `cemetery_id` to `contracts` for Case F? | **Not yet.** Treat system-wide `plot_number` collisions as `AMBIGUOUS` instead. | No real multi-cemetery data exists yet; avoids an unjustified migration (§0.4). |
| 3 | Replace `LegacyPlotMatcher`/`relinkByPlotNumber` with the new service? | **No — additive**, but both now share the new service's ambiguity policy (§0.3). | 23 existing tests pin exact `LegacyPlotMatcher` behavior; a full replacement risked regression for no behavioral gain. |
| 4 | Use `is_verified`/`data_status` as occupancy or publication evidence? | **Never.** | They measure data completeness, not physical interment or approval (§0.1). |
| 5 | Does a direct deceased record consume a numeric capacity slot? | **Yes — revised mid-session.** `used_capacity = qualifying_contract_count + direct_deceased_count`. | Original Phase 2 design only flipped availability without incrementing the count; a capacity-1 plot with one direct deceased record and zero contracts must read `full`, not `occupied` with 0 used (§0.2). |
| 6 | Add a `legacy_plot_location` column to `deceased_records` for standalone (contract-less) historical rows? | **Yes — additive migration `2026_11_01_000001`.** | Phase 5 explicitly authorized this when needed; there was no existing field a contract-less deceased row could preserve a lot reference in, and "do not match by name alone" requires one. |
| 7 | How does an XLSX row become a standalone deceased record instead of a rejected no-client-name contract row? | **Explicit opt-in only**: `row['record_type'] === 'deceased_only'`. Never inferred from a blank `client_name`. | `test_row_without_client_name_is_skipped_with_an_actionable_reason` already pins "blank client_name → rejected" for ordinary contract rows (whose default fixture also has a deceased_name and a `loc`) — inferring intent from absence would have silently flipped that test's expected behavior. |
| 8 | Does an imported contract left in `draft` (the automatic matchers never auto-advance it) count toward occupancy once there's a confirmed physical interment? | **Yes, conditionally**: only when `import_batch_id` is set AND the contract's effective date of death (its deceased record's, else `died_on_new`/`died_on_old`) is non-null and in the past. A non-imported draft, or an imported draft with no past death date, never counts. | A historical grave with a real, decades-old interment must not display "available" purely because the automatic matcher correctly refuses to auto-release it — but a mere imported *name* with no confirmed death date, or a brand-new reservation, must not be promoted to "proof of interment" either (Task 1). |
| 9 | Should the batch contract matcher and the batch standalone-deceased matcher share one capacity counter when processing one mixed import/reconciliation run? | **Yes.** Both `matchPendingContractsBatch()`/`matchStandaloneDeceasedRecordsBatch()` accept an optional `&$sharedCounts` array; `ImportController` and `ReconciliationController` pass the same variable into both calls. | Without this, a contract row and a standalone-deceased row targeting the same plot in the same file could each independently see "0 used" during a dry-run preview and both show MATCHED, even though only one slot existed (Task 2). |
| 10 | Should the write-time capacity check additionally lock the plot row? | **Yes, for the new/modified writers** (`linkContractToPlot()`, `linkStandaloneDeceasedToPlot()`) — `Plot::lockForUpdate()` + a fresh recount inside the same transaction, mirroring `AssignPlotController`'s existing "lock + recheck" pattern. | Closes a real concurrency gap: the in-memory batch counter alone cannot protect against a second concurrent process (another import, a reconciliation run, or a manual assign) racing on the same plot. **Known remaining gap**: `AssignPlotController`/`LegacyPlotMatcher`/`relinkByPlotNumber` still use their own older, narrower re-check and do not lock the plot row, so a race between those paths and these new ones is only partially mitigated — unifying that is future work, not attempted this session to avoid touching three more pinned-by-tests code paths. |
| 11 | How does the existing XLSX upload UI produce a `record_type: 'deceased_only'` row? | **A new file-level checkbox** in `ContractImportModal.tsx` ("This file lists historical deceased records only"), not a per-row toggle or inferred from blank fields. | The existing column parser is hard-coded to one specific 3-row-header legacy ledger template (confirmed by investigation — see Task 4 below); a per-row type-mixing UI would require redesigning that parser. A file-level toggle needs zero changes to the parsing logic itself and keeps existing contract-ledger imports completely unaffected when left off (the default). |
| 12 | Is "import_batch_id + past death date" sufficient proof of confirmed historical occupancy? | **No — reversed.** Requires an explicit `historical_occupancy_confirmed` flag (set only via a batch-level `historical_occupancy_register` import request flag) in addition to the past death date. | A general contract/rental ledger row's death date proves the person died, not that they're buried in *this* plot — decision #5 (second follow-up session) was correctly rejected as too loose by the user. |
| 13 | Does Tomb/Lot No. or LOC win when both are present on an import row? | **Tomb/Lot No. wins** (LOC only used when tomb is absent). On disagreement, tomb still wins but a non-fatal warning is reported. | Tomb/Lot No. is this cemetery's authoritative grave identifier; LOC is secondary/descriptive. The importer had this backwards. Silently resolving a genuine disagreement either way, with no record of it, risked linking to the wrong grave undetected. |
| 14 | Should capacity-safety locking be unified across every assignment path, or only the ones built this feature? | **Unified across all four** (`LegacyPlotMatcher`, `AssignPlotController`, `ContractObserver::relinkByPlotNumber()`, `PlotMatchingService`'s matchers/`ReconciliationController`) via one shared `PlotMatchingService::seedOccupyingCounts()` + a `Plot::lockForUpdate()` pattern in each. | The brief explicitly required it ("no assignment entry point bypasses capacity safety"), and doing so surfaced a real bug: `AssignPlotController` previously ignored direct deceased records entirely when checking capacity. |
| 15 | Should a standalone (contract-less) deceased record require the same verification as imported contracts before counting toward occupancy? | **Yes, for imported ones.** Added `deceased_records.historical_occupancy_confirmed` (migration `2026_11_01_000003`, backfilled `true` for already-plot-linked imported rows so no existing record's occupancy silently changes), gated by the same `historical_occupancy_register` batch flag. A **manually created** direct record (`import_batch_id IS NULL` — an authorized Cemetery Admin action via `DeceasedRecordController`) is unconditionally trusted regardless of the flag. | Symmetry with decision #12 — an imported deceased-only row's name/date is not automatic proof of interment either, only the declared-register provenance is. A manual CRUD action by an authorized user is a different, already-trustworthy act. |
| 16 | Does the matching-time capacity *gate* (does this plot have room for one more claim) need the same confirmation requirement as the occupancy *status* calculation? | **No — deliberately different.** `PlotMatchingService::seedOccupyingCounts()` (used to decide whether a new link is safe to create) still counts *every* direct deceased record regardless of confirmation; only `PlotOccupancyService` (status/display) requires confirmation. | An unconfirmed imported direct record still physically occupies that plot's data slot — allowing a second contract/record to also claim it would create two different people both claiming the same capacity unit. The "is this proven occupancy for display" question and the "is this slot already claimed" question are different, and conflating them would let an unconfirmed-but-real claim be silently double-booked. |
| 17 | Does "one contract = one capacity unit regardless of attached deceased count" (session 1's decision) match the real cemetery business model? | **Confirmed correct, unchanged.** `capacity` represents the number of separately-sellable burial allocations a plot holds; a contract is one sold allocation, and `PlotOccupancyContractDrivenTest`'s pre-existing, heavily-pinned tests (`5 contracts fill a 5-capacity plot`) already encode exactly this model. | Verified by re-reading the original brief's own explicit instruction ("a qualifying contract allocation must not automatically add another space for each deceased record already consuming that allocation") and the pre-existing test suite — this was a deliberate design decision from before this feature existed, not an oversight to fix. |
| 18 | Does `PlotOccupancyService` correctly reflect occupancy for `lot_view = 'apartment'` plots? | **No — confirmed real gap, NOT fixed this session.** Apartment-lot occupancy is tracked entirely through a separate, pre-existing mechanism — `ApartmentStack.deceased_names` (a denormalized JSON array) and `ApartmentStack.status`, set by `PlotController::stacksSync()` — with no relationship to `contracts` or `deceased_records` at all. `PlotOccupancyService::computeStatus()` only ever sees contracts/direct-deceased-records linked at the *parent plot* level, which `stacksSync()` never populates — so an apartment plot with several stacks full of real deceased names can still read `computed_status = 'available'`. | Reconciling this would mean either migrating `ApartmentStack` onto the `Contract`/`DeceasedRecord` architecture (a large, separate rewrite of a working subsystem nothing in this feature's four sessions has touched) or teaching `PlotOccupancyService` to also query `apartment_stacks` (a second, parallel occupancy source that was explicitly out of scope — "preserve the three-primary-model architecture"). Documented as a known limitation rather than silently patched; see Phase 7's panel design below for how this is surfaced to the Engineer instead of hidden. |

## 2. Phase status

- [x] **Phase 0 — Audit.** Complete; findings above.
- [x] **Phase 2 — Unified occupancy service.** `app/Services/PlotOccupancyService.php` created.
      `Plot::getComputedStatusAttribute()`, `activeContractCountSql()`, `scopeWherePlotStatus()`,
      `ContractObserver`, `PlotObserver` all delegate to it. New `DeceasedRecordObserver` added
      so linking/unlinking/moving a direct deceased record recomputes the plot's cached status
      too. `ReportController::occupancy()` updated to agree. Tests added and passing
      (`PlotOccupancyDirectDeceasedConsistencyTest`).
      **Gotcha hit and fixed:** `DeceasedRecordObserver` initially checked
      `wasRecentlyCreated` to skip `saved()` on create (relying on `created()` instead) — but
      `wasRecentlyCreated` stays `true` on an in-memory instance even across a later, genuine
      `update()` call in the same request/test, which silently skipped real updates too. Fixed by
      dropping that guard entirely and relying on `wasChanged()`, which is reliably false on
      create (Eloquent's `performInsert()` never calls `syncChanges()`) and reliably correct on
      update.
- [x] **Phase 3 — Matching engine (`PlotMatchingService`).** `app/Services/PlotMatchingService.php`
      created — additive, does not replace `LegacyPlotMatcher` (see §0.3). Implements
      `normalizePlotNumber()` (trim/case/whitespace, no digit-stripping),
      `activePlotsSharingNumber()` (system-wide ambiguity check), and `matchContractsForPlot()`
      returning the same row shape as `LegacyPlotMatcher` (`contract_id`, `assigned`,
      `plot_number?`, `reason?` — `ambiguous_plot_number` | `capacity_exceeded` on refusal).
      Also fixed a real gap found while in this area: `ContractObserver::relinkByPlotNumber()`
      had no capacity check (unlike every other matcher) — added, with a regression test
      (`ContractObserverRelinkCapacityTest`). **Deliberately narrower than the full brief §7.4
      classification set** (no `ALREADY_LINKED`/`CONFLICT`/`UNMATCHED`/`INVALID_REFERENCE`) —
      only what Phase 4's integration actually needed was built; add the rest when Phase 5/6
      (import preview, bulk reconciliation) need them, not speculatively.
      **Deceased-record matching was not built**: there is currently no data shape to match
      against (see Phase 5 gap below) — `PlotMatchingService` only matches contracts for now.
- [x] **Phase 4 — Engineer save-triggered reconciliation (contracts only).**
      `PlotController::persistPlotUpdate()` now triggers `PlotMatchingService::matchContractsForPlot()`
      on `block_id` or `cemetery_id` change, in addition to the existing `LegacyPlotMatcher` call
      on `plot_number` change. Both trigger flags are captured via local variables immediately
      after the relevant `save()` call, not re-read from `wasChanged()`/`getPrevious()` later —
      those are backed by `$this->changes`/`$this->previous`, which `BlockAssignment::syncPlot()`'s
      own `saveQuietly()` call can overwrite with its own (unrelated) dirty set if it runs a
      second save. Side-fix: `plot_number`'s flag was previously read *after* that possible
      second save; moved the read to immediately after the main save (behavior-identical in the
      common case — no second save happens unless `block_id` actually changes — and fixes a
      latent bug in the one case that does: renaming a lot and moving it across a block boundary
      in the same PUT). Tests: `PlotMatchingServiceTest` (8 cases, including that an unrelated
      field change triggers nothing, and that the legacy plot_number trigger is unaffected).
      **Not done:** this only wires contract matching. Plot creation (`store()`/`bulkStore()`)
      still only calls `LegacyPlotMatcher`, not `PlotMatchingService` — acceptable since a new
      plot's `block_id`/`cemetery_id` are part of its initial create, not a later *change*, so
      there is nothing to "trigger" on there yet; `LegacyPlotMatcher`'s plot_number-based match on
      create already covers the Workflow-A "plot first" case.
- [x] **Phase 5 — XLSX import matching.** `ImportController` extended, not replaced:
  - **Standalone deceased rows**: opt-in via `record_type: 'deceased_only'` (decision #7 above).
    `normalizeStandaloneDeceasedRow()` requires both a name and a lot reference (rejects
    otherwise — "never match by name alone" means a record with no reference is unmatchable
    forever, so it's refused at import time rather than created as an orphan).
    `deceased_records.legacy_plot_location` (migration `2026_11_01_000001`) preserves the
    reference. `insertChunk()` branches on `record_type` and skips all
    client/contract/payment writes for these rows.
  - **Batch matching**: `PlotMatchingService::matchPendingContractsBatch()` and
    `::matchStandaloneDeceasedRecordsBatch()` — the inverse direction from Phase 3/4's
    per-plot matchers (given many pending contracts/records, find each one's plot). One query
    for all candidate plots + one for their occupancy, then an in-memory loop — O(1) queries
    regardless of import size, not one query per row. Both support `dryRun: true`, which
    classifies and simulates capacity exactly like a real run but calls no `->update()`.
  - **Deceased-plot_id sync**: `PlotMatchingService::linkContractToPlot()` (the shared writer
    behind both the single-plot and batch contract matchers) now also sets
    `deceased_records.plot_id` for the contract's deceased records where it was null —
    extending `DeceasedRecordController`'s existing manual-CRUD sync policy to the automated
    paths, which it previously did not cover.
  - **`storeContracts()`** (the existing confirm/persist endpoint) now runs the batch matcher
    on exactly the rows it just inserted (not every pending record system-wide — that's
    Phase 6), transactionally, and returns `matched_contracts`/`matched_deceased` counts.
    `ActivityLog`'s `IMPORT_CONTRACTS` entry mentions the match counts too.
  - **New `previewContracts()` endpoint** (`POST /api/import/contracts/preview`): parses,
    normalizes, dedupes (shared `dedupePreparedRows()`, extracted so preview and confirm can
    never disagree), then classifies every surviving row via the batch matchers in `dryRun`
    mode — zero database writes. Returns a summary (`matched_contracts`, `matched_deceased`,
    `unmatched`, `ambiguous`, `capacity_conflicts`, `invalid_reference`, `rows_rejected`) and a
    per-row detail array (`original_lot_reference`, `deceased_name`, `matched_plot_number`,
    `capacity`, `current_capacity_used`, `projected_capacity_used`, `result`, `reason`), plus
    `rejected_rows` (the same shape `storeContracts()` would reject, so the preview UI can show
    them too).
  - **Idempotency**: standalone deceased rows get their own fingerprint (name + both dates +
    lot reference — structurally distinct from the contract fingerprint's JSON shape, so they
    can share one `$seenInFile` map) and their own `loadExistingStandaloneDeceasedFingerprints()`.
  - Both workflows verified end-to-end by test: plot-first (plot exists, import links it),
    import-first (no plot yet, stays unassigned with its reference preserved, matched 0), and
    the reverse already covered by Phase 4's Engineer-trigger tests.
  - **Not done**: no UI for the preview (Phase 8 will consume it). No bulk-reconciliation
    endpoint yet (Phase 6 — the batch matchers are already built for it; only the controller
    endpoint + route are missing). `relinkByPlotNumber`'s mechanism (by `space_number`) is
    unrelated to the importer and was not touched further this phase.
- [x] **Task 1 (follow-up session) — Historical occupancy for imported draft contracts.**
      `PlotOccupancyService::applyOccupyingContractScope()` (query-builder) and
      `activeContractCountSql()` (SQL string) both now carve out "a `draft` contract with
      `import_batch_id` set and a confirmed past effective date of death" as occupying, on top
      of the existing non-draft/cancelled/for_plot_assignment rule. `Plot::occupyingContracts()`
      delegates to the shared scope so the PHP accessor, the eager-loaded relation, and
      `recomputeCachedStatus()` all agree. `summary()` gained `historically_confirmed_draft_count`
      for auditability (how many of the qualifying contracts are only counted via this
      carve-out). Contract lifecycle itself is completely untouched — no status, approval, or
      payment field changes. Tests: `HistoricalOccupancyTest` (7 cases: confirmed-full via
      `died_on_old`, via the linked `DeceasedRecord.date_of_death`, non-imported draft never
      counts even with a past date, no-death-date never counts, future-death-date never counts,
      cancelled never counts, and a plain save doesn't advance the contract's status).
- [x] **Task 2 (follow-up session) — Unified capacity accounting across record types.**
      Found and fixed two related gaps: (a) the contract batch matcher's own capacity seed
      previously counted only contracts, never existing direct deceased records, so it could
      over-fill a plot that was already full purely from a prior direct deceased record; (b) the
      contract batch and the standalone-deceased batch seeded two independent counters, so a
      mixed import/reconciliation run could show both a contract row and a deceased row for the
      same plot as eligible when only one slot remained. Fixed via one shared
      `seedOccupyingCounts()` helper (contracts-not-cancelled + direct deceased, in two queries)
      and an optional `&$sharedCounts` parameter threaded through both batch methods;
      `ImportController`/`ReconciliationController` pass one shared array into both calls.
      Tests: `ContractImportTest` (+3: mixed-batch conflict on confirm, same conflict shown by
      preview, standalone import respects pre-existing direct-deceased capacity).
- [x] **Task 3 (follow-up session) — Engineer-triggered standalone-deceased matching.**
      New `PlotMatchingService::matchStandaloneDeceasedForPlot()` (single-plot direction,
      mirrors `matchContractsForPlot()`). Wired into all three Engineer save triggers:
      `PlotController::store()`, `bulkStore()` (on create), and `persistPlotUpdate()` (on any
      lot-identity change — `plot_number`, `block_id`, or `cemetery_id`, not just the narrower
      block/cemetery set contracts use). Geometry-only moves correctly trigger nothing; renaming
      a plot preserves an already-linked direct deceased record. Tests:
      `PlotMatchingServiceStandaloneDeceasedTest` (7 cases).
- [x] **Task 6 (follow-up session) — Phase 6 bulk reconciliation endpoint.** New
      `ReconciliationController` (`POST /api/reconciliation/preview`, `POST /api/reconciliation/confirm`),
      behind the same `feature_for_role:contracts` middleware as the import routes. Reuses
      `matchPendingContractsBatch()`/`matchStandaloneDeceasedRecordsBatch()` with no `$contracts`/
      `$records` argument (= every pending record system-wide) and one shared counter — no second
      matching engine. `confirm()` logs `RECONCILE_PLOT_MATCHES` to `ActivityLog`. Response shape
      mirrors `ImportController::previewContracts()`'s (`summary` + `rows`) so one future frontend
      component can render both. Tests: `ReconciliationControllerTest` (9 cases, including
      idempotency, soft-deleted-plot exclusion, and confirm re-validating rather than trusting a
      preview snapshot invalidated by a concurrent change in between).
- [x] **Task 4 (follow-up session, partial) — XLSX frontend compatibility verified and extended.**
      Investigated the actual upload UI (`resources/js/Components/Admin/ContractImportModal.tsx`
      — the only upload entry point; confirmed via grep that nothing in the frontend calls the
      Phase 5 `previewContracts()` endpoint at all yet). Confirmed: the column parser is
      hard-coded to one specific 3-row-header legacy ledger template (header-substring matching,
      not a generic mapper), has no row-type concept, and cannot produce `record_type:
      'deceased_only'` today. **Fixed the gap** with the smallest compatible change: a new
      file-level checkbox ("This file lists historical deceased records only") that, when
      checked, sends the already-parsed `deceased_name`/dates/`loc`/`tomb` fields with
      `record_type: 'deceased_only'` instead of the contract-shaped payload — zero changes to
      the parsing/column-detection logic itself, so existing contract-ledger imports are
      completely unaffected when the box is left unchecked (the default). Also surfaced
      `matched_contracts`/`matched_deceased` in the post-import result panel. **Not done:** the
      modal still does not call `previewContracts()` — the "preview" the user sees before
      confirming is still purely the client-side parse, not a server-validated dry run. Wiring
      that in, and building the `ReconciliationController` review UI, is Phase 8 (frontend) work.
- [~] **Task 5 (follow-up session) — Preview/confirmation consistency.** No dedicated new
      service — this was validated by tests across Task 2 and Phase 6's work rather than a
      separate code change: mixed contract/deceased batches agree between preview and confirm
      (Task 2's tests), soft-deleted plots are excluded from both (`ReconciliationControllerTest`),
      and confirm re-validates live state rather than trusting a preview snapshot invalidated by
      a concurrent change (`test_confirm_revalidates_rather_than_trusting_a_stale_preview`).
      Repeated-upload idempotency for both record types was already covered in Phase 5's own
      tests. Marked partial only because "concurrent changes between preview and confirmation"
      was tested as a *sequential* simulation (not actual parallel requests, which PHPUnit's
      single-threaded test runner cannot exercise) — the locking added in Task 2/10 is the real
      protection for true concurrency, decisions #9/#10 above.
- [x] **Task 1 (THIRD follow-up session) — Narrowed historical occupancy evidence.**
      The second follow-up session's Task 1 (`import_batch_id` + past date of death ⇒ occupying)
      was correctly rejected as too loose: a general contract/rental ledger row's death date
      proves the person died, not that they are buried in *this* plot. Added
      `contracts.historical_occupancy_confirmed` (migration `2026_11_01_000002`, additive,
      default `false`) — an explicit, auditable, batch-level signal
      (`ImportController::storeContracts()`'s new `historical_occupancy_register` request flag,
      never inferred from row content) that an import source was declared a verified historical
      grave-occupancy register. `PlotOccupancyService::applyOccupyingContractScope()`/
      `activeContractCountSql()` now require BOTH this flag AND a resolved past death date —
      narrower than before, not just additive. Matching itself (which plot a contract links to)
      is unaffected; only whether a matched-but-still-draft contract *counts toward occupancy*
      changed. Frontend: a second, independent checkbox in `ContractImportModal.tsx`
      ("verified historical grave-occupancy register"), separate from the Task 4 "deceased-only"
      toggle. Tests: `HistoricalOccupancyTest` (8 cases, revised — the un-confirmed case is now
      the core pinned behavior) + 3 new `ContractImportTest` cases.
- [x] **Task 2 (THIRD follow-up session) — Tomb/Lot No. priority over LOC.** The parser
      previously preferred `loc` over `tomb` — backwards for this cemetery's records, where
      Tomb/Lot No. (`NMC-NORTH-1`, `NMC-MLT-NICHES-1A`, etc.) is the authoritative identifier and
      LOC is secondary/descriptive. New `ImportController::resolveLotReference()` (shared by both
      `normalizeImportRow()` and `normalizeStandaloneDeceasedRow()` — "applies to both contract
      and standalone-deceased imports") now prefers tomb/lot, falling back to LOC only when tomb
      is absent. No digit-stripping, so `1A`/`1B` stay distinct (already true via
      `PlotMatchingService::normalizePlotNumber()`, confirmed by test, not changed). When both
      are present and materially disagree (normalized forms differ and neither contains the
      other), the tomb value still wins — Tomb/Lot No. is authoritative — but a non-fatal
      `lot_reference_warning` is attached to the row and surfaced in both `storeContracts()`'s
      new top-level `warnings` array and `previewContracts()`'s per-row
      `lot_reference_warning` field, rather than silently resolving the conflict or blocking the
      import. The existing frontend already sends both `loc` and `tomb` for every row, so no
      frontend change was needed for the priority fix itself. Tests: 7 new `ContractImportTest`
      cases.
- [x] **Task 3 (THIRD follow-up session) — Unified locking across every assignment path.**
      Closed the "known gap" the second follow-up session flagged: `LegacyPlotMatcher::tryAssign()`,
      `AssignPlotController::assign()`, and `ContractObserver::relinkByPlotNumber()` now all lock
      the plot row (`Plot::lockForUpdate()`) and re-check capacity inside their transaction
      against `PlotMatchingService::seedOccupyingCounts()` — the exact same function
      `PlotMatchingService`'s own matchers and `ReconciliationController` already used, now made
      `public` and reused everywhere instead of each path maintaining its own (narrower) count.
      This also fixed a real bug in `AssignPlotController`: it previously counted only
      contracts, so a plot already full purely from a direct (contract-less) deceased record
      could still accept a manual assignment. `LegacyPlotMatcher`'s docblock had claimed
      "enforces capacity within a DB transaction with locking" when it did neither (the count ran
      *before* the transaction, unlocked) — now actually true. All 4 entry points
      (`LegacyPlotMatcher`, `AssignPlotController`, `ContractObserver::relinkByPlotNumber()`,
      `PlotMatchingService`'s matchers/`ReconciliationController`) share one capacity rule and
      one locking pattern; none can bypass what another enforces. Tests: existing 27 + 32 pinned
      `LegacyPlotAutoMatchTest`/`LegacyPlotAssignmentTest` suites re-verified unaffected, plus
      1 new regression test proving the `AssignPlotController` fix.
- [~] **Task 9 (THIRD follow-up session, partial — backend only) — Audit logging.**
      `PlotController::summarizeAutoMatch()` (new) builds a counts-only summary ("auto-linked 2
      contract(s) and 1 deceased record(s); 1 candidate(s) flagged for review") with no
      client/contract/financial detail, appended to the existing `CREATE_PLOT`/`UPDATE_PLOT`
      `ActivityLog` entries whenever `auto_matched` is non-empty — closing the gap the prior
      session flagged. **Not done:** "verify all matching entry points follow the same
      eligibility rules" is satisfied by Task 3 above for *capacity*; the *ambiguity* rule was
      already shared (prior session). Migration integration and API authorization were reviewed
      (see §0 updates below) — no issues found, no code changes needed there.
- [ ] **Phase 1 — Data foundation.** Mostly already satisfied by existing code (§0.5, §0.6);
      no code changes were needed beyond documenting the findings. Revisit only if the
      capacity-5 policy question gets revisited.
- [x] **Phase 7 — Engineer relationship/occupancy panel (FOURTH follow-up session).**
      `Plot::getOccupancySummaryAttribute()` (new) exposes `PlotOccupancyService::summary()`
      per-instance via `->append('occupancy_summary')` — opted in **only** by
      `PlotController::show()` for authenticated users, never added to `$appends` globally
      (that was tried first and reverted: it tripped `PlotCemeteryFilterTest`'s N+1 guard, since
      `summary()` runs several queries no bulk-list eager-load covers). The right-click plot
      inspector in `EngineerWorkspacePage.tsx` now fetches `GET /api/plots/{id}` on open (one
      request per inspector open, skipped for block/path/border/entrance markers) and renders
      Cemetery / Block-Section / Lot Type / Capacity / Used-Allocated / Remaining, a "Direct
      Historical Deceased" list when any exist, and (once the live summary loads) the
      historically-confirmed-draft and total-deceased-on-record lines — all real backend numbers,
      never recomputed client-side. Separately, a new `summarizeAutoMatchForEngineer()` helper
      turns a create/update response's real `auto_matched` array into a dismissible HUD banner
      ("Automatic matching complete — 2 contracts linked, 3 deceased records associated" /
      "Matching review required — 1 ambiguous match, 0 records automatically linked") — wired
      into every path that can trigger matching: single-plot create (drag-drop tool drop),
      single-plot update (`updatePlotField`, covers plot_number/block_id/cemetery_id edits),
      bulk create (`POST /api/plots/bulk`, the duplicate-selection path), and bulk update
      (`PUT /api/plots/bulk`, the multi-select drag path). The last two needed a small backend
      fix first: `PlotController::bulkStore()`/`bulkUpdate()` already computed `auto_matched` per
      plot (for the audit-log summary) but never returned it in the response — fixed by
      aggregating it across the loop into a top-level `auto_matched` field on both endpoints,
      mirroring the single-plot shape exactly. New `tests/Feature/PlotShowOccupancySummaryTest.php`
      (3 cases) pins: `show()` includes `occupancy_summary` for authenticated users, omits it for
      guests, and the bulk list never includes it. Existing `PlotBulkUpdateTest` continues to pass
      unchanged (it does not assert on `auto_matched`'s absence, so adding the field was additive).
- [x] **Phase 8 — Cemetery Admin/Admin import + reconciliation UI (FOURTH follow-up session).**
      `ContractImportModal.tsx` now calls the real `POST /api/import/contracts/preview`
      (`fetchMatchingPreview()`) right after the client-side XLSX parse, and again whenever the
      "historical deceased records only" checkbox is toggled (since that changes the row shape —
      and therefore the matching — sent to both preview and confirm). A new `buildImportRows()`
      helper is shared by the preview call and `handleConfirmImport()`, so the preview can never
      disagree with what confirm actually sends. The old client-side-only 3-column guess table is
      replaced by: a real summary strip (Total/Matched/Ambiguous/Unmatched/Capacity
      Conflicts/Invalid Ref., from the server's dry-run `PlotMatchingService` batch matchers) and
      a per-row matching table (Row / Tomb-Lot No. / Deceased / Contract / Matched Plot /
      Occupancy / Result / Warning) with a color-coded result badge. Both existing checkboxes
      (deceased-only, historical-occupancy-register) are preserved. New
      `resources/js/Components/Reports/ReconciliationPanel.tsx` is a new "Reconciliation" tab in
      the Cemetery Admin Reports Center (`ReportsPage.tsx` / `reportFilters.ts`'s `CenterTab` type) that
      calls `POST /api/reconciliation/preview` on mount (same summary-strip + table pattern,
      Type/Tomb-Lot Ref./Deceased/Matched Plot/Occupancy/Result/Reason) and
      `POST /api/reconciliation/confirm` behind a "Confirm & Link N Record(s)" button disabled
      when nothing matched; confirming re-runs the preview immediately so linked rows fall out of
      the table on their own (the backend's own idempotency, not local bookkeeping). No backend
      changes were needed for this half — `ImportController::previewContracts()` and
      `ReconciliationController` were already complete and tested.
- [x] **Phase 9 — Public Map + Loved One Search (verified FOURTH follow-up session — already
      satisfied by pre-existing work, not built this feature).** Audited
      `resources/js/Pages/Public/MemorialMapPage.tsx` and `app/Http/Controllers/Api/PlotController.php`
      against the brief's Task 5 checklist before writing anything, per "inspect the repository,
      do not repeat previously completed phases." Everything the brief asked for is already
      there, built by base-feature commits (`c666619`, `8ec87f1`) that predate this matching
      effort: **(a)** the map already reflects the Plot→Contract→Deceased architecture —
      `GET /api/plots` eager-loads `occupyingContractsWithDeceased` /
      `nonOccupyingContractsWithDeceased` / `directDeceasedRecordsEagerLoad` (2 batched queries,
      no N+1) and `presentPublic()` strips the raw contract relation and `occupancy_summary`;
      **(b)** one marker per `Plot` row already means no duplicate markers regardless of how
      many deceased a grave holds; **(c)** privacy is already correct —
      `Plot::getOccupyingContractsAttribute()` only ever exposes
      `{id, contract_number, status, deceased: {id, full_name, date_of_birth, date_of_death,
      data_status}}`, never client name/phone/financial fields, for both Cemetery Admin and public callers;
      **(d)** `findDeceasedMatches()` (`MemorialMapPage.tsx`) already searches both
      `occupying_contracts` (contract-linked) and `direct_deceased_records` (standalone
      historical) per plot, with one match per plot and correct multi-cemetery disambiguation
      (two different people sharing a name in two parks produce two separately selectable
      results, not a silently-picked first match); **(e)** pathfinding already routes to the
      plot carrying the match (`selectPlotInCemetery` + the existing A* flow), and since the
      search only reads `occupying_contracts` (the qualifying/active subset, not every contract
      ever attached), it already resolves to the *active* grave, not a stale or released one.
      **One observed, pre-existing, out-of-scope note** (not fixed — not introduced by this
      feature, and changing a shared accessor without being asked risks regressing the Cemetery Admin map
      UI that also reads it): `getHeldContractsAttribute()` (draft/cancelled contracts) is not
      stripped by `presentPublic()`, so a visitor inspecting network traffic could see an
      unreleased deceased name with no other PII attached. The public frontend never reads this
      field today (confirmed — `held_contracts` has zero references in `MemorialMapPage.tsx`),
      so nothing is currently displayed; flagged here only in case a future public-facing change
      ever starts reading it.
- [x] **Phase 10 — Performance (public map payload trim + server-side search). Complete across
      two sessions: search moved server-side (SIXTH follow-up session), payload trim + on-demand
      detail (SEVENTH follow-up session).** Confirmed already true before touching anything: no
      re-matching or re-fetch happens on pan/zoom (`ZoomListener` only updates local marker-size
      state; `PlotMatchingService` is never invoked from any public-facing route), and the list
      endpoint's eager loads were already batched (no N+1) — so only the payload-size/server-side-search
      piece the brief named was actually missing.
      - **Server-side search — done.** New `GET /api/plots/search-deceased`
        (`PlotController::publicDeceasedSearch()`, `feature:map`-gated) reproduces
        `findDeceasedMatches()`'s exact rules in SQL: contract-linked matches scoped through
        `PlotOccupancyService::applyOccupyingContractScope()` (active/qualifying only, never a
        draft/cancelled/held contract's name), direct deceased matches intentionally **not**
        confirmation-filtered (an unconfirmed imported standalone record is still a real,
        legitimately associated person — the client-side matcher never filtered on this either),
        one result per plot (contract preferred over direct, mirroring the old `seenPlotIds`
        short-circuit), and the same name on two different plots/cemeteries still returns two
        separate, individually selectable rows. 8 new test cases
        (`tests/Feature/PublicDeceasedSearchTest.php`) pin all of the above plus the
        soft-deleted-plot exclusion and the short-query/feature-disabled guards.
        `MemorialMapPage.tsx`'s new `resolveDeceasedMatches()` calls it for both the suggestion
        dropdown (`debouncedSearchQuery`, guarded by `searchSuggestionsTokenRef` against a stale
        response landing after a newer keystroke) and the search submit path
        (`executeDeceasedSearch()`), resolving each result's `plot_id` back against the
        already-loaded `plots` array to recover the full `Plot` object the rest of the page needs
        — `plots` itself was untouched at the time, so the detail sidebar/legend/pathfinding code
        needed zero changes for this half.
      - **Payload trim + on-demand detail — done (SEVENTH follow-up session).** Audited every
        field `MemorialMapPage.tsx` reads off a `Plot` before changing anything (per `plotIcon.ts`
        — the actual marker factory, found via its own `PlotMarker.tsx`/`cachedPlotIcon` — markers
        only ever need `id`, `lat`, `lng`, `computed_status`, `lot_type`, `lot_view`, `width`,
        `height`, `rotation`, `stacks_count`, `name`; every `occupying_contracts` /
        `direct_deceased_records` / `held_contracts` / `has_direct_deceased` / `occupants` /
        `occupancy_summary` read in the whole file is scoped to `selectedPlot` only). Also found
        that guest markers are **non-interactive** (`interactive={isEmbedded}` — a visitor cannot
        click a marker at all; `selectedPlot` only ever becomes populated through search or a
        `?toLat=&toLng=` deep link), which simplified the design: there is no marker-click fetch
        path to build, only a "selection enrichment" one.
        - `PlotController::index()`'s guest branch (`$isGuest`) now `selectRaw`s the two occupancy
          aggregate subqueries (`Plot::activeContractCountSql()` /
          `PlotOccupancyService::directDeceasedCountSql()` — the exact pair
          `ReportController::occupancy()` already uses) instead of eager-loading the three
          relations, and the new `presentPublicList()` calls `$plot->setAppends([])` before
          `toArray()` so none of the relation-backed appended accessors (`computed_status`,
          `occupant_count`, `remaining_capacity`, `occupying_contracts`, `held_contracts`,
          `has_direct_deceased`, `direct_deceased_records`) fire their own per-row fallback query
          — `setAppends([])` first, not unsetting the array keys afterward, because by the time
          `toArray()` returns the N+1 query would already have happened. `computed_status` is
          then set from the aggregate columns by hand. The authenticated branch is byte-for-byte
          unchanged (still eager-loads all three relations, still the full accessor-driven shape)
          — guarded by `test_authenticated_list_still_includes_full_relations`.
        - `presentPublic()` was split into `presentPublicList()` (the above, `index()` only) and
          `presentPublicDetail()` (`show()` only, logic otherwise unchanged) — a guest's
          **on-demand detail fetch** still returns full `occupying_contracts`/
          `direct_deceased_records`. **Closed a real privacy gap flagged but not fixed last
          session**: `presentPublicDetail()` now also strips `held_contracts` (a
          draft/cancelled/for-plot-assignment contract's linked deceased name — never a confirmed
          occupant, and never read by the public frontend, confirmed by inspection), so a guest
          inspecting network traffic can no longer see an unreleased name that used to leak
          through the detail endpoint.
        - `MemorialMapPage.tsx`: new `fetchPlotDetail()` (cached by plot id, in-flight de-duped)
          backs a `useEffect` keyed on `selectedPlot` that enriches a guest's selection in place
          — `{...prev, ...detail}` — the moment it resolves, guarded by
          `selectedPlotDetailTokenRef` against a stale response landing after a newer selection.
          The presence of `occupying_contracts` (even as `[]`) is itself the "already fetched"
          signal, since the lightweight list never sends that key at all — `undefined`
          unambiguously means "not fetched yet," so every existing `selectedPlot.occupying_contracts`
          / `.direct_deceased_records` / `.occupants` read in the file (all already
          optional-chained or `?? []`-defaulted) needed **zero changes** — they just resolve from
          `undefined` to real data once the merge lands. `isSelectedPlotDetailLoading` /
          `selectedPlotDetailError` are threaded into `NavigatorDetailsTab` (new optional
          `isLoadingDetail?`/`detailError?` props) for an explicit "Loading memorial details…" /
          error line; the searched name itself is shown instantly regardless (set from the search
          result before the fetch even starts), so the card is never blank while loading, only
          missing dates/other occupants briefly. A 404 (deleted/reassigned grave) surfaces as an
          honest error message, not a silent blank.
        - The now-dead `findDeceasedMatches()` client-side fallback was **removed outright**
          rather than kept: once the guest list carries no relations at all, that fallback would
          silently "succeed" with zero matches on every network failure — exactly the
          "silently return incomplete results" failure mode the brief named. `resolveDeceasedMatches()`
          now returns `{ok: true, matches} | {ok: false}`; both the dropdown
          (`searchSuggestionsError` + a "Retry search" button, new `LovedOneSearch` props) and the
          submit path (`executeDeceasedSearch`) show an honest, retryable error instead. It also
          now falls back to `fetchPlotDetail()` (a direct by-id lookup) for a search result whose
          plot is not in the client's own `plots` snapshot, rather than silently dropping it.
        - **A second, independent regression found and fixed by inspection, not by test
          failure**: `resources/js/Pages/Public/LandingPage.tsx`'s Hero search box had its own,
          separate client-side scan over `occupying_contracts` from its own `/api/plots` fetch —
          the same pattern the map page used to have, broken the same way. Replaced with a
          debounced call to the same `GET /api/plots/search-deceased` endpoint; the landing page's
          suggestions were always just an autocomplete preview before redirecting to `/map?search=`,
          so no further change was needed there. The `DeceasedBearingPlot` interface (used only for
          the available-lots counter, which reads `computed_status` and was never affected) was
          renamed `PlotStatusSummary` to match what it actually carries now.
        - Two **pre-existing** tests were reproducing the old client-side scan against the guest
          list endpoint and failed once the shape changed — both updated to call
          `GET /api/plots/search-deceased` / `GET /api/plots/{id}` instead, which is where that
          lookup actually lives now; the end-to-end guarantee each one pins (search resolves the
          correct cemetery and pathfinding follows it; a direct deceased record is findable) is
          unchanged: `tests/Feature/PublicCemeteryIsolationTest.php`'s `searchDeceased()` helper,
          `tests/Feature/DeceasedRecordDirectPlotTest.php::test_public_search_includes_direct_linked_deceased`.
        - New `tests/Feature/PublicMapLightweightPayloadTest.php` (13 cases): list shape
          (relation keys absent, marker/identity fields present), occupancy correctness without
          the relation route (occupying contract / direct deceased / draft-never-counts /
          partially-occupied-family), a list query-count N+1 guard (tripling plot count must not
          meaningfully increase query count), detail-fetch correctness (sanitized relations
          present, `held_contracts` stripped for guests but not for auth, multiple deceased
          without dual-link duplication, 404 for a deleted plot), list exclusion of a deleted
          plot, and a payload-wide scan proving no client/financial field (`client_id`,
          `total_amount`, `amount_paid`, `balance_remaining`, `client_phone`, `contact_number`)
          ever appears in either guest response.
        - **Verification caveat, stated explicitly rather than silently assumed passing**: every
          backend piece (list shape, occupancy math, N+1, privacy, detail fetch, 404s) is
          PHPUnit-tested and green. The frontend enrichment/loading/error flow has **not been
          exercised in a live browser** this session (no dev server / browser tool available) —
          smoke-test a search selection's progressive enrichment (name first, then dates), the
          loading line, a forced-404 (search for someone on a plot you then delete), and a
          forced-network-failure retry on both the dropdown and the landing page before fully
          trusting it.
- [x] **Phase 11 — Automated integration, regression, security and readiness review.**
      See §4 for verified scenarios, fixes, test results and explicit browser/staging release gates.
- [x] **Task 1 re-verification (FIFTH follow-up session) — end-to-end audit of
      `historical_occupancy_confirmed`, requested explicitly rather than re-derived.** Checked
      each of the 8 sub-requirements against the actual current code (not against this doc's own
      prior claims) before changing anything:
      1. `DeceasedRecord` fillable + boolean cast — already correct.
      2. `PlotOccupancyService` (`directDeceasedCountSql()`, `usedCapacity()`,
         `recomputeCachedStatus()`, `summary()`) — already correctly gates every imported
         standalone record on the flag, while a manually created one (`import_batch_id IS NULL`)
         stays unconditionally trusted — already correct.
      3. Legacy-data safety — migration `2026_11_01_000003`'s backfill already set `true` only
         for already-plot-linked imported standalone rows at migration time, preserving existing
         occupancy without guessing — already correct, but **had no test pinning it**; see below.
      4. **Real bug found and fixed**: `ContractImportModal.tsx` rendered the "verified historical
         grave-occupancy register" checkbox inside `{!standaloneDeceasedOnly && (...)}` — it
         disappeared entirely the moment "Standalone Deceased Only" was checked, with a stale,
         incorrect comment claiming this was fine because "a standalone deceased record already
         counts unconditionally." That claim was true for a *manually created* direct record, but
         false for an *imported* one — exactly the row shape this modal produces — so there was
         no way to mark a standalone burial-register import as verified at all. Both checkboxes
         now render unconditionally and independently (removed the gate, corrected the comment,
         reworded the checkbox's own copy to explain the rule for both row shapes).
      5. Preview/confirmation/reconciliation preserving classification — confirmed by reading
         each: `previewContracts()` never touches the column (matching's capacity gate already
         counts every direct deceased record regardless of confirmation, decision #16, so the
         flag cannot change what previews as MATCHED/AMBIGUOUS/capacity-exceeded);
         `storeContracts()`/`insertChunk()` sets it correctly for both row shapes from the one
         request-level flag; `ReconciliationController` never references the column at all
         (confirmed via grep) — it only links existing pending records, never re-derives or
         resets whatever confirmation status they already carry. All already correct.
      6. Matching ≠ verification — confirmed via grep: `historical_occupancy_confirmed` appears
         in zero matching/linking/assignment code paths (`PlotMatchingService`,
         `LegacyPlotMatcher`, `ReconciliationController`, `AssignPlotController`,
         `ContractObserver`) — it is set only at import time from the explicit request flag.
         Already correct.
      7. Consistency across computed status / SQL filters / cached status / Cemetery Admin reports / public
         map — confirmed every consumer (`Plot` accessors, both observers,
         `ReportController::occupancy()`) delegates to the same `PlotOccupancyService` methods;
         none hand-duplicates the rule. Already correct.
      8. Tests — `HistoricalOccupancyTest` (contract side), plus
         `test_standalone_deceased_row_auto_matches_an_existing_plot` /
         `test_confirmed_standalone_deceased_import_makes_a_matched_grave_full` /
         `test_manually_created_direct_deceased_record_counts_unconditionally` in
         `ContractImportTest` already covered verified standalone, unverified standalone, and
         manually-created-legacy. **Missing**: nothing exercised the migration's backfill itself
         against simulated pre-migration data. New
         `tests/Feature/HistoricalOccupancyMigrationBackfillTest.php` (2 cases) rolls the
         migration back, inserts rows shaped like pre-existing data (already-plot-linked
         imported, unlinked imported, contract-linked, and manually-created), re-runs it, and
         pins exactly which rows get confirmed and which don't — plus an idempotency case.
      **Net result: one real frontend bug fixed, one real test gap filled, everything else in the
      8-point list re-verified correct by reading the code rather than trusted from memory.**

## 3. Files touched

**Phase 2 (incl. the mid-session used-capacity revision):**
- `app/Services/PlotOccupancyService.php` (new; `usedCapacity()`/`usedCapacitySql()` added on revision)
- `app/Observers/DeceasedRecordObserver.php` (new)
- `app/Models/Plot.php` (`getComputedStatusAttribute()`, `activeContractCountSql()`, `scopeWherePlotStatus()`, `getOccupantCountAttribute()` all delegate to the service)
- `app/Observers/ContractObserver.php` (`recomputePlotStatus()` delegates to the service; `relinkByPlotNumber()` ambiguity + capacity guards)
- `app/Observers/PlotObserver.php` (`deriveStatus()` delegates to the service)
- `app/Providers/AppServiceProvider.php` (registers `DeceasedRecordObserver`)
- `app/Http/Controllers/Api/ReportController.php` (`occupancy()`/`occupancyRow()` use `usedCapacitySql()`)
- `tests/Feature/PlotOccupancyDirectDeceasedConsistencyTest.php` (new; revised to pin "full" not "occupied")

**Phase 3/4:**
- `app/Services/PlotMatchingService.php` (new; `matchContractsForPlot()`/`tryLinkContract()`/`linkContractToPlot()`)
- `app/Services/LegacyPlotMatcher.php` (ambiguity guard added, behavior otherwise untouched)
- `app/Http/Controllers/Api/PlotController.php` (`persistPlotUpdate()` wires block_id/cemetery_id triggers)
- `tests/Feature/PlotMatchingServiceTest.php` (new, 8 cases)
- `tests/Feature/ContractObserverRelinkCapacityTest.php` (new)

**Phase 5:**
- `database/migrations/2026_11_01_000001_add_legacy_plot_location_to_deceased_records_table.php` (new, additive)
- `app/Models/DeceasedRecord.php` (`legacy_plot_location` fillable)
- `app/Services/PlotMatchingService.php` (added `matchPendingContractsBatch()`, `matchStandaloneDeceasedRecordsBatch()`, `linkContractToPlot()`'s deceased-sync, `activePlotsGroupedByNumber()`)
- `app/Http/Controllers/Api/ImportController.php` (standalone-deceased row support, `dedupePreparedRows()` extraction, post-insert matching in `storeContracts()`, new `previewContracts()`)
- `routes/web.php` (`POST /api/import/contracts/preview`)
- `tests/Feature/ContractImportTest.php` (+15 cases)
- `tests/Feature/PlotMatchingServiceBatchTest.php` (new, 8 cases)

**Follow-up session (Tasks 1-6):**
- `app/Services/PlotOccupancyService.php` (`applyOccupyingContractScope()`, `contractEffectiveDeathDateSql()`, `historicallyConfirmedDraftCountSql()`; `activeContractCountSql()` and `recomputeCachedStatus()` rewritten to use them; `summary()` gained `historically_confirmed_draft_count`)
- `app/Models/Plot.php` (`occupyingContracts()` delegates to the new scope)
- `app/Services/PlotMatchingService.php` (added `seedOccupyingCounts()`, `extendSharedCounts()`, `&$sharedCounts` params on both batch methods, `matchStandaloneDeceasedForPlot()`/`tryLinkStandaloneDeceased()`, locked re-check in `linkContractToPlot()` (now returns `bool`) and new `linkStandaloneDeceasedToPlot()`)
- `app/Http/Controllers/Api/PlotController.php` (`store()`/`bulkStore()`/`persistPlotUpdate()` all call `matchStandaloneDeceasedForPlot()` too)
- `app/Http/Controllers/Api/ImportController.php` (`storeContracts()`/`previewContracts()` share one `$sharedCounts` array across both batch calls)
- `app/Http/Controllers/Api/ReconciliationController.php` (new)
- `routes/web.php` (`POST /api/reconciliation/preview`, `POST /api/reconciliation/confirm`)
- `resources/js/Components/Admin/ContractImportModal.tsx` (standalone-deceased-only file toggle; surfaces `matched_contracts`/`matched_deceased` in the result panel)
- `tests/Feature/HistoricalOccupancyTest.php` (new, 7 cases)
- `tests/Feature/PlotMatchingServiceStandaloneDeceasedTest.php` (new, 7 cases)
- `tests/Feature/ReconciliationControllerTest.php` (new, 9 cases)
- `tests/Feature/ContractImportTest.php` (+3 Task 2 cases)

**Third follow-up session (Tasks 1-3, 9):**
- `database/migrations/2026_11_01_000002_add_historical_occupancy_confirmed_to_contracts_table.php` (new, additive)
- `app/Models/Contract.php` (`historical_occupancy_confirmed` fillable + boolean cast)
- `app/Services/PlotOccupancyService.php` (`applyOccupyingContractScope()`/`activeContractCountSql()`/`historicallyConfirmedDraftCountSql()`/`summary()` all require the new flag, not just a past death date)
- `app/Http/Controllers/Api/ImportController.php` (`historical_occupancy_register` request flag threaded through `insertChunk()`; new `resolveLotReference()` fixes tomb/lot-over-loc priority + conflict warnings for both row types; `dedupePreparedRows`/`storeContracts`/`previewContracts` surface `warnings`/`lot_reference_warning`)
- `app/Services/PlotMatchingService.php` (`seedOccupyingCounts()` made `public`)
- `app/Services/LegacyPlotMatcher.php` (`tryAssign()` now actually locks the plot row + uses the shared count, matching its own docblock's prior claim)
- `app/Observers/ContractObserver.php` (`relinkByPlotNumber()` locks the plot row + uses the shared count)
- `app/Http/Controllers/Api/AssignPlotController.php` (`assign()` locks the plot row + uses the shared count, fixing a real direct-deceased undercounting bug)
- `app/Http/Controllers/Api/PlotController.php` (new `summarizeAutoMatch()`; all three `CREATE_PLOT`/`UPDATE_PLOT` `ActivityLog` calls append a counts-only match summary)
- `resources/js/Components/Admin/ContractImportModal.tsx` (second checkbox: "verified historical grave-occupancy register")
- `tests/Feature/HistoricalOccupancyTest.php` (rewritten — 8 cases, the unconfirmed case is now the pinned default)
- `tests/Feature/ContractImportTest.php` (+10: 3 historical-register, 7 tomb/lot-priority)
- `tests/Feature/LegacyPlotAssignmentTest.php` (+1 regression case)
- `tests/Feature/PlotMatchingServiceTest.php` (+1 audit-log case)

**Fourth follow-up session (Tasks 1-4 of the "Engineer/Cemetery Admin/Public Map/Performance" brief):**
- `app/Models/Plot.php` (`getOccupancySummaryAttribute()`, deliberately not in `$appends`)
- `app/Http/Controllers/Api/PlotController.php` (`show()` opts authenticated users into
  `occupancy_summary`; `presentPublic()` defensively unsets it; `bulkStore()`/`bulkUpdate()` now
  aggregate and return a top-level `auto_matched` field, previously computed but discarded)
- `resources/js/Pages/Engineer/EngineerWorkspacePage.tsx` (`summarizeAutoMatchForEngineer()`,
  `matchStatus` state + HUD banner, `inspectorOccupancySummary` state + on-demand fetch effect,
  inspector card's Cemetery/Block-Section/Capacity-breakdown/Direct-Historical-Deceased sections,
  `auto_matched` wiring into the single-create, single-update, bulk-create and bulk-update paths)
- `resources/js/types/index.ts` (`Plot.occupancy_summary`, new `AutoMatchResult` type)
- `tests/Feature/PlotShowOccupancySummaryTest.php` (new, 3 cases)
- `resources/js/Components/Admin/ContractImportModal.tsx` (`buildImportRows()` extraction,
  `fetchMatchingPreview()` calling the real `POST /api/import/contracts/preview`, matching
  summary strip + per-row table replacing the old client-side-only preview)
- `resources/js/Components/Reports/ReconciliationPanel.tsx` (new)
- `resources/js/Components/Reports/reportFilters.ts` (`CenterTab` gains `'reconciliation'`)
- `resources/js/Pages/Admin/ReportsPage.tsx` (new "Reconciliation" tab wired to the panel above)

**Fifth follow-up session (Task 1 re-verification):**
- `resources/js/Components/Admin/ContractImportModal.tsx` (removed the `{!standaloneDeceasedOnly && (...)}` gate hiding the historical-occupancy-register checkbox; corrected the stale comment above `historicalOccupancyRegister`'s declaration; reworded the checkbox copy to explain the rule under both row shapes)
- `tests/Feature/HistoricalOccupancyMigrationBackfillTest.php` (new, 2 cases — pins the `2026_11_01_000003` migration's backfill against simulated pre-existing data)

**Full suite status: 881 passed, 0 failures, 0 regressions** (confirmed baseline progression
across every checkpoint: 807 → 817 → 832 → 836 → 853 → 860 → 862 → 873 → 874 → 879 → 881).

**Sixth follow-up session (Phase 10, search half):**
- `app/Http/Controllers/Api/PlotController.php` (new `publicDeceasedSearch()`)
- `routes/web.php` (`GET /api/plots/search-deceased`, `feature:map`-gated, registered before the `plots/{plot}` catch-all)
- `tests/Feature/PublicDeceasedSearchTest.php` (new, 8 cases)
- `resources/js/Pages/Public/MemorialMapPage.tsx` (new `resolveDeceasedMatches()`; `searchSuggestionsTokenRef` guard; `searchSuggestions` converted from a synchronous `useMemo` to state populated by a debounced effect; `executeDeceasedSearch()` now awaits the resolver)

**Seventh follow-up session (Phase 10, payload trim + on-demand detail; brief's full "Complete Phase 10" task):**
- `app/Http/Controllers/Api/PlotController.php` (`index()`'s guest branch now `selectRaw`s the
  two occupancy aggregates instead of eager-loading relations; new `presentPublicList()`; old
  `presentPublic()` split into `presentPublicList()` + `presentPublicDetail()`, the latter now
  also stripping `held_contracts`)
- `tests/Feature/PublicMapLightweightPayloadTest.php` (new, 13 cases)
- `tests/Feature/PublicCemeteryIsolationTest.php` (`searchDeceased()` helper updated to call the
  search endpoint instead of scanning the now-lightweight list)
- `tests/Feature/DeceasedRecordDirectPlotTest.php` (`test_public_search_includes_direct_linked_deceased`
  updated the same way)
- `resources/js/Pages/Public/MemorialMapPage.tsx` (new `fetchPlotDetail()` + cache/in-flight refs;
  detail-enrichment `useEffect` + `isSelectedPlotDetailLoading`/`selectedPlotDetailError` state;
  `findDeceasedMatches()` removed outright — dead/unsafe once the list lost its relations;
  `resolveDeceasedMatches()` now returns `{ok, matches}` and falls back to `fetchPlotDetail()` for
  an off-snapshot match instead of dropping it)
- `resources/js/Components/Map/LovedOneSearch.tsx` (new optional `error`/`onRetry` props; an error
  state in the dropdown replacing the "no results" state)
- `resources/js/Components/Map/NavigatorDetailsTab.tsx` (new optional `isLoadingDetail`/`detailError` props)
- `resources/js/Pages/Public/LandingPage.tsx` (Hero search suggestions moved from a client-side
  `occupying_contracts` scan to a debounced call to the same search endpoint; `DeceasedBearingPlot`
  renamed `PlotStatusSummary`)

**Full suite status: 913 passed, 0 failures, 0 regressions** — confirmed by a full fresh run
after all seventh-session changes, not estimated (progression: 807 → … → 881 → 889 → 913).

## 4. Phase 11 verification — 2026-11-01

This section supersedes earlier chronological notes that describe gaps later fixed.
The implementation was continued in place; existing unrelated working-tree changes were
preserved. No push, deployment, application-database mutation, or Docker restart was performed.

### 4.1 Integration and regression checks

- Added 16 API integration journeys covering NORTH, SOUTH, EAST and MLT-NICHES in both
  plot-first/import-second and import-first/plot-second order, for contracts and standalone
  deceased imports. These use lowercase, spaced Tomb/Lot references, conflicting descriptive
  LOC, explicit historical-register confirmation, capacity 1, and distinct Engineer/Cemetery Admin sessions.
  Each journey checks deceased/contract linkage, unchanged draft lifecycle, Engineer occupancy
  summary, idempotent reconciliation, guest search cemetery identity, public detail privacy and
  lightweight marker status.
- Existing regression suites cover duplicate/ambiguous numbers, soft deletion, no matching by
  name alone, shared mixed-import capacity, import preview, historical confirmation and backfill,
  the relationship summary, on-demand detail, public payload privacy, cemetery isolation and A*
  routing. The full regression suite is run against SQLite `:memory:` only.
- Existing query-count guards cover authenticated plot listing and guest lightweight listing.
  The existing large-import tests exercise thousands of rows. Candidate lookup/preview remains
  batched; actual confirmations intentionally perform per-record locked rechecks and writes.
  Query-count guards are not a production latency or concurrent-load benchmark.
- Reviewed React 19/TypeScript interfaces and call sites for the relationship panel, import
  preview, reconciliation, lightweight markers, Loved One Search and navigator details. No UI
  redesign, new dependencies, `any` types, or non-null assertions were introduced by Phase 11.

### 4.2 Defects fixed

1. **Batch confirmation ignored failed capacity rechecks.** Contract batches discarded the
   locked writer's boolean result; standalone batches wrote directly without the locked writer.
   Both now use locked writers, refresh the capacity ledger after a rejection, and report the
   actual failure rather than incrementing successful matches. Regression tests inject stale
   shared counts against a plot already filled by another allocation.
2. **Stale source snapshots could overwrite an assignment.** The shared writers lock and reload
   the source contract/deceased record and revalidate pending state and current lot reference.
   Changed sources return `UNMATCHED` / `record_no_longer_pending`. The legacy matcher also
   reloads its contract under a lock before writing. Existing assignments are preserved.
3. **PostgreSQL boolean comparison failed.** Occupancy subqueries used `boolean_column = 1`.
   They now use SQL `TRUE`, accepted by SQLite, MySQL and PostgreSQL. The prior comment claiming
   PostgreSQL implicitly accepts the integer comparison was incorrect.
4. **Search depended on SQLite's case-insensitive LIKE behavior.** Search now compares
   `LOWER(column)` against a lowercased, bound pattern. Explicit `ESCAPE '!'` makes `%`, `_` and
   the escape character literal. Tests cover both contract-linked/direct records and literals.
5. **Legacy plot-first/import-first behavior differed.** The Engineer-triggered legacy matcher
   used exact SQL equality, missing case/spacing variants that import matching accepted. It now
   uses the existing shared normalizer without changing significant characters/leading zeros.
   It also syncs null deceased `plot_id` values when linking their contract, as the batch writer
   already did. No automatic release/approval/payment transition was added.
6. **Cached occupancy missed historical-evidence changes.** Contract/deceased observers now
   respond to the confirmation flag, import classification and relevant death-date changes.
   Contract unlinking refreshes the former plot; contract-linked deceased updates refresh the
   effective plot through the contract even when the deceased row's own `plot_id` is null.
   Tests pin verification toggles, date changes, deletion and unlinking.
7. **Engineer access depended on absent permission flags.** Import preview/confirmation,
   import-batch history/deletion and reconciliation now explicitly require `cemetery_admin` or `super_admin`
   in addition to the existing Contracts permission gate. Missing flags cannot grant engineers
   access to these flows. Tests cover engineer/guest denial, disabled Cemetery Admin permission and admin
   access; reconciliation audit logging is asserted.
8. **Engineer plot responses exposed raw contract finances/client identifiers.** Engineer
   list/detail responses hide the raw eager-loaded contract relation while retaining sanitized
   relationships and occupancy summaries used by the existing UI. Cemetery Admin/Admin behavior is preserved.
   Guest sanitization remains intact. Payload-wide tests verify client/financial fields are absent.
9. **Manual contracts could overbook direct deceased allocations.** `Plot::free_slots` counted
   contracts only. It now uses the existing conservative shared allocation count, including
   unconfirmed direct imports (the existing matching reservation policy, distinct from displayed
   physical occupancy). Contract create/reassignment hold the plot lock inside their write
   transaction. Tests reject both confirmed direct interments and unconfirmed direct imports.
10. **Public async responses could outlive their selection/search.** Clearing a selection or
    query now invalidates pending responses; effect cleanup does the same. An already-loaded
    selection clears the loading indicator. A failed on-demand fallback no longer silently drops
    a server search match and reports a false empty result. These frontend changes were reviewed
    statically; the browser scenarios below remain required.

### 4.3 Verification results

- Initial full PHP run: **913 passed, 4,807 assertions**, 162.75 seconds.
- Final full PHP run: **942 passed, 5,189 assertions, 0 failures**, 163.55 seconds.
  This includes 29 added regression/integration cases beyond the 913-test initial run.
- Targeted integration/legacy/capacity run after the final logic changes: **72 passed,
  512 assertions**. Earlier focused authorization/search/privacy/historical checks also passed.
- `npm test -- --reporter=dot`: **29 passed across 2 files** (existing HTTP retry/workspace merge
  tests). This does not test React browser interactions.
- PostgreSQL 15: executed the actual generated `usedCapacitySql()` and
  `historicallyConfirmedDraftCountSql()` against synthetic CTE rows only. Result: **used capacity
  2, confirmed drafts 1**, correctly excluding a cancelled contract and an unconfirmed direct
  import. Separate read-only checks confirmed the boolean, case-insensitive and literal wildcard
  SQL expressions. No application table rows were read or changed by these probes.
- `git diff --check`: clean (existing CRLF conversion notices only).
- The Linux guide's `/usr/bin/php` is absent in this Windows/WSL workspace. Tests used
  `C:\Projects\php-8.5.12\php.exe`; test configuration uses SQLite in memory. Production PHP
  8.4, a full PostgreSQL/MySQL suite and real concurrent workers were not exercised here.
- Typecheck, lint, client/SSR build and Docker rebuild were deliberately left to the user as
  requested. The already-running Docker image does not verify these latest source changes.

### 4.4 Deployment readiness and remaining manual verification

The automated/source verification pass is complete. Release readiness remains **conditional**,
pending the user's frontend commands and
browser/staging checks. No release or deployment was performed.

- In a browser, run both creation orders through the real XLSX parser and Engineer tools,
  including NORTH/SOUTH/EAST/niche suffixes, historical confirmation checked/unchecked, import
  preview and reconciliation confirm. Confirm Inspector relationships/counts and HUD messages.
- Exercise public landing-search handoff, suggestion selection, automatic cemetery activation,
  progressive grave-detail loading and the displayed walking route. Test rapid selections,
  clearing a query during a request, a detail 404/network failure and search retry. Use request
  interception or synthetic staging fixtures rather than deleting real records.
- Inspect network responses as guest/Engineer/Cemetery Admin/Admin; confirm role denials and payload privacy.
- Rebuild locally after the user's frontend checks and smoke-test the new image. No current
  container health response should be treated as verification of unbuilt source changes.
- Before a later authorized deployment, back up production, review pending migration status and
  apply only the intended pending additive migrations. Phase 11 adds **no new migrations**;
  the three Phase 1–10 migrations remain `2026_11_01_000001` through `000003`. The third backfills
  confirmation only for already-linked imported standalone rows. Backfill tests use disposable
  SQLite schemas, never the application database. Do not use reset/fresh/rollback on live data.
- Run a staging PostgreSQL migration/full-suite rehearsal and simultaneous import/manual
  assignment checks before asserting production concurrency or migration readiness. The locks
  and stale-state regression tests are implemented; SQLite tests cannot prove PostgreSQL's
  multi-connection lock behavior. Production-scale search latency is also unmeasured.

## 5. Focused two-plot acceptance — 2026-11-01

See [the acceptance record](two-plot-automatic-matching-acceptance.md) for the two requested
standalone-import journeys, XLSX files, evidence IDs and precise browser replay instructions.
Exactly two tests passed (243 assertions), sharing one private SQLite in-memory connection:
NMC-NORTH-901 (import first) and NMC-SOUTH-901 (plot first), both 1/2 Occupied with 1 remaining.
Real upload-parser functions, import previews/confirmation, single/bulk Engineer plot creation,
public search/detail/privacy and scoped A* endpoints were exercised. No browser was run.
The focused tests exposed and fixed explicit lot references being coerced to block sequence
numbers (NMC-NORTH-901 → NORTH-1); single/bulk creation now retain nonnumeric references.
No new matching/occupancy mechanism or migration was added. Verdict remains PARTIAL for
browser acceptance; the current preview also lacks separate cemetery/block display columns.
The full suite was not rerun during this two-scenario acceptance task.

## 6. Local MySQL runtime repair — 2026-11-01

The local PHP server's MySQL database had not applied the three `2026_11_01` migrations.
Logs confirmed missing `contracts.historical_occupancy_confirmed` and
`deceased_records.legacy_plot_location`, causing dashboard/report/preview HTTP 500s.
Read-only schema checks confirmed all three new columns absent and zero rows eligible for the
standalone historical backfill. Only those three existing additive migrations were then applied;
no reset, deletion, configuration change or fixture import was performed on that database.

After migrating, strict MySQL exposed an occupancy-summary aggregation error (1140) involving
correlated subqueries. `ReportController::occupancy()` now projects used capacity into a derived
table before aggregating; the existing occupancy rules and filters are unchanged.
Read-only invocations of dashboard, occupancy-report and import-preview controllers against the
local MySQL database all returned status 200 / success true. This verifies the controller paths,
not an authenticated browser session. No browser cookies/credentials were replayed.
Focused occupancy-register regression run: **2 passed, 46 assertions**, using the PHPUnit
SQLite in-memory configuration. Filtering, pagination, derived counts and summary totals passed.

### Registry-format acceptance fixtures

The two acceptance XLSX files now preserve the local NMC-EAST.xlsx registry layout (21 merged
ranges, original column arrangement/styles, one synthetic row at Excel row 6). Filenames use
`TEST_CEMETERY_ADMIN_IMPORT_BEFORE_PLOT.xlsx` and `TEST_CEMETERY_ADMIN_IMPORT_AFTER_PLOT.xlsx`; LOC values are
NMC-NORTH/NMC-SOUTH. `prepare.mjs` now validates existing workbooks instead of replacing them
with the old generic layout. Its real-parser check exposed `Tomb/Lot Size` overwriting the
`Tomb/Lot No.` mapping; the importer now excludes size headers from that mapping.
Both parser checks and both isolated matching tests passed again: **2 tests, 243 assertions**,
both graves 1/2 Occupied, remaining 1. No real-database import or browser run was performed.

## 7. Editable standalone lot-reference matching — requested behavior change

The user explicitly changed the rename policy for reference-bearing standalone deceased records:
the saved Tomb/Lot reference is authoritative, rather than retaining an automatic association
forever after the Engineer renames the plot. Example, with one confirmed standalone occupant:

1. Engineer plot `NMC-01` + Cemetery Admin record reference `NMC-01`: linked, 1/2 Occupied.
2. Engineer renames that plot to `NMC-02`: record retains `NMC-01`, loses its plot link and becomes
   pending; the renamed plot becomes 0/2 Available if it has no other qualifying occupants.
3. Cemetery Admin edits that record's **Tomb/Lot No.** to `NMC-02`: the existing matcher links it back,
   restoring 1/2 Occupied. The historical-confirmation flag is preserved throughout.

The opposite edit order also works: editing the record first leaves it pending until the
Engineer creates/renames the matching plot. Existing matches use the same case/spacing
normalizer; full, ambiguous, deleted or missing target plots are never forced.
Clearing the reference removes the association without deleting the record or its confirmation.

Implementation reuses `PlotMatchingService`'s batch matcher and locked capacity rechecks.
`syncStandaloneReference()` and `syncStandaloneReferencesForPlot()` coordinate edits; the shared
single/bulk plot-update path and record updates run in transactions. Source/destination plot
notifications are emitted through the existing workspace event after reference synchronization
commits. Engineer inspector summaries refresh when the selected plot's occupancy changes.

Cemetery Admin → Contracts → Deceased now exposes a pencil action and Tomb/Lot No. editor for standalone
records, including unmatched imported people. Report rows carry their original reference and
direct plot context; the list shows when a reference is awaiting a plot. No new database column
or migration is needed; `plots.id` stays unchanged. Direct manually attached records without an
explicit lot reference retain their relationship on rename. Contract-backed deceased records
continue following their contract; independently editing their reference is rejected, preventing
conflicting assignments or unintended contract/financial changes. These rules supersede earlier
chronological statements promising rename-preservation for every reference-bearing standalone row.

New `StandaloneLotReferenceSyncTest` coverage: exact rename/relink cycle, reverse edit order,
moving between two existing plots, full target, duplicate-number ambiguity/deleted candidate,
clearing reference, unconfirmed imports, role/input validation, normalized rename/manual-only
attachments and contract-backed consistency. **10 passed, 195 assertions.** A preceding focused
regression run covering matching, occupancy, registers and the two XLSX acceptance journeys also
passed (60 tests). Final full PHP suite: **954 passed, 5,627 assertions, 0 failures**,
232.60 seconds, using the SQLite in-memory test configuration.

TypeScript/TSX syntax transpilation and `git diff --check` passed. Browser execution, the user's
normal typecheck/lint/build commands and multi-connection PostgreSQL concurrency were not run.
No real cemetery database records were modified or automatically reconciled during this work.

## 8. Editable regular plot capacity

Single/Ground plots now default to capacity 10 for new Engineer placements and API single/bulk
creation. Their capacity is editable from 1 through 20, with server validation on every create
and update path. Existing plot capacities are unchanged until explicitly edited. Apartment
stack rules and aggregate capacities remain unchanged. This supersedes earlier regular-plot
default-capacity statements in this chronological tracker.

Saving an increased capacity retries pending automatic matches through the existing matchers;
capacity safeguards remain enforced. The regression reproduces five linked confirmed records
and two blocked records at capacity 5, then saves capacity 10: both pending records link,
confirmed occupancy becomes 7/10, remaining capacity 3, and computed/cached status is Occupied.
Both single and bulk update paths pass this scenario.

Verification: PlotCapacityEditingTest, GisMarkerSplitTest, StandaloneLotReferenceSyncTest,
PlotMatchingServiceStandaloneDeceasedTest and PlotOccupancyContractDrivenTest: **63 passed,
574 assertions**, 40.72 seconds, isolated SQLite in-memory database. TypeScript/TSX syntax
transpilation passed for the changed Engineer page and shared constants. No real database
records were edited. Browser execution and the user's normal typecheck/lint/build remain
unverified for this change.
