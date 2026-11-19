# How Plots, Contracts, Burials, and Deceased Records Connect (Map "Occupied" Status)

Reference doc for planning changes to occupancy/status logic. Describes the actual schema, model relationships, and the three parallel places occupancy is computed, as of the current codebase.

## 1. The four tables

### `plots`
Migration: `database/migrations/2026_10_01_000006_create_plots_table.php`

| Column | Notes |
|---|---|
| `id` (string PK) | not auto-increment |
| `plot_number`, `section`, `name` | |
| `lat`, `lng` (decimal 10,7) | map position |
| `lot_type` enum | `single`, `family`, `apartment` (default `single`) |
| `lot_kind` enum | `individual`, `family` |
| `lot_view` enum | `single`, `ground`, `apartment` |
| `capacity` (uint, default 1) | max occupants |
| `stacks_count` (tiny uint, nullable) | |
| **`status` enum** | `available`, `occupied`, `full` (default `available`) — **denormalized cache, not authoritative** |
| `price`, `ordinance_price`, `ordinance_reference`, `ordinance_id` (FK → `ordinances`) | |
| `nearest_path_node_id` (FK → `path_nodes.id`, nullOnDelete) | pathfinding |
| `cemetery_id`, `block_id` (FK → `blocks.id`) | |
| `width`, `height`, `rotation`, `color` | map geometry |
| `actual_width_m`, `actual_length_m`, `actual_area_sqm` | |
| `lease_started_at`, `lease_expires_at`, `last_renewed_at` | |
| soft deletes, timestamps | |

Indexes: `['section','status']`, `plot_number`, `block_id`.

### `contracts`
Migration: `database/migrations/2026_10_01_000012_create_contracts_table.php`
(`status` later converted enum → `varchar(32)` by `2026_10_15_160159_change_contracts_status_to_string.php`, for Postgres-safety.)

| Column | Notes |
|---|---|
| `id` (string PK) | |
| `client_id` (FK → `clients`) | |
| **`plot_id` (FK → `plots`, nullOnDelete)** | the link that makes a contract "claim" a plot |
| `space_number`, `inquiry_id` | |
| `contract_type` enum | `new`, `renewal` |
| `commencement_date`, `expiration_date` | |
| `total_amount`, `payment_type` enum (`cash`, `installment`), `lot_type` enum (`individual`, `family`) | |
| **`status` varchar(32)** (default `draft`) | lifecycle — see §2 |
| `term_status`, `renewal_count` | |
| `assignment_status` (string(20), nullable) | `Contract::ASSIGNMENT_ASSIGNED` / `ASSIGNMENT_UNASSIGNED` / `ASSIGNMENT_VERIFIED` |
| `assigned_at`, `assigned_by`, `verified_at`, `verified_by` | |
| `deceased_name_new`/`deceased_name_old`, `died_on_new`/`died_on_old` | legacy/import denormalized deceased info |
| `amount_paid`, `balance_remaining`, `additional_fees_total` | |

### `burials`
Migration: `database/migrations/2026_10_01_000013_create_burials_table.php`

| Column | Notes |
|---|---|
| `id`, `ledger_number` | |
| `plot_id` (FK → `plots`, nullOnDelete) | |
| `contract_id` (FK → `contracts`, nullOnDelete) | |
| `deceased_name`, `deceased_name_new` | burials store their **own** deceased fields — no FK to `deceased_records` |
| `date_of_birth`, `date_of_death`/`date_of_death_new`, `death_certificate_number` | |
| `af_number`, `af_date` | |
| `burial_date` (required datetime), `date_paid`, `receipt_number`, `amount_paid` | |
| `term_begin`, `term_end` | |
| **`burial_status` enum** | `scheduled`, `completed`, `cancelled` (default `scheduled`) |
| `scheduled_by` (FK → `users`) | |
| `tomb_lot_no`, `tomb_lot_letter`, `tomb_size`, `informant_*`, `remarks`, `section` | |

This table is the permanent interment ledger. Per AGENTS.md, it's written exclusively by `ContractController::finalize()` now (the old Cemetery Admin burial-scheduling UI is retired); `GET /api/burials` remains a public read used by the map markers and reports.

### `deceased_records`
Migrations: base `2026_10_01_000027_create_deceased_records_table.php`, plus `2026_10_20_000001_add_partial_record_fields_...` and `2026_10_27_000001_add_plot_id_to_deceased_records_table.php`.

| Column | Notes |
|---|---|
| `id`, `import_batch_id` (FK → `import_batches`) | |
| `full_name`, `first_name`, `last_name`, `middle_initial`, `gender` | |
| `date_of_birth`, `date_of_death` | |
| `contract_id` (FK → `contracts`, nullOnDelete, nullable) | |
| **`plot_id` (FK → `plots`, nullOnDelete, nullable)** | added later — lets a deceased record attach straight to a plot with **no contract** |
| `sort_order` | |
| `inquiry_id` (FK → `inquiries`, nullOnDelete) | |
| `data_status` (default `partial`), `is_verified`, `verified_at`, `verified_by`, `notes` | auto-derived, see below |

`DeceasedRecord::deriveStatus()` computes `data_status` (`complete` / `partial` / `missing`) and `is_verified` from whether name/DOB/DOD are present — this runs on every `creating`/`updating` model event, so client-supplied values for those two fields are ignored.

## 2. How the tables link together

```
blocks ──belongsTo──< plots >──hasMany── contracts >──hasMany── deceased_records
                        │                    │                        │
                        │                    └──hasMany── burials ────┘ (burials has its OWN
                        └──────────────hasMany─────────────> burials      deceased_name fields,
                        │                                                  not an FK here)
                        └──hasMany── deceased_records (direct, contract_id IS NULL)

contracts >──belongsTo── clients
contracts >──belongsTo── inquiries
contracts ──hasOne────── burial_permits
```

Key relationship methods (`app/Models/Plot.php`, `app/Models/Contract.php`, `app/Models/Burial.php`, `app/Models/DeceasedRecord.php`):

- `Plot::contracts()` → `hasMany(Contract::class)` (FK `plot_id`)
- `Plot::deceasedRecords()` → `hasMany(DeceasedRecord::class, 'plot_id')`
- `Plot::directDeceasedRecords()` → `deceasedRecords()->whereNull('contract_id')` — a deceased record attached to the plot with **no** contract in between
- `Plot::occupyingContracts()` → `hasMany(Contract::class)->whereNotIn('status', [DRAFT, CANCELLED, FOR_PLOT_ASSIGNMENT])` — this is the "does this contract count toward occupancy" relation
- `Plot::burials()` → `hasMany(Burial::class)`
- `Contract::plot()` → `belongsTo(Plot::class)` (FK `plot_id`)
- `Contract::deceasedRecords()` → `hasMany(DeceasedRecord::class)->orderBy('sort_order')`; `Contract::deceasedRecord()` → `hasOne(...)->latest('sort_order')` (the "primary" one)
- `Contract::burials()` → `hasMany(Burial::class)`
- `Burial::plot()` → `belongsTo(Plot::class)`; `Burial::contract()` → `belongsTo(Contract::class)`
- `DeceasedRecord::contract()` → `belongsTo(Contract::class)`; `DeceasedRecord::plot()` → `belongsTo(Plot::class)`

**Two ways a plot ends up "occupied":**
1. A `Contract` with `plot_id` pointing at it, in a non-excluded status (the normal path — assign a lot, sign a contract).
2. A `DeceasedRecord` with `plot_id` set and `contract_id` NULL (the "direct" path — a deceased person recorded against a plot with no contract paperwork, e.g. historical/imported data).

A deceased record linked through a contract is *not* double-counted as "direct" — `Plot::getHasDirectDeceasedAttribute()` only counts rows where `contract_id IS NULL`.

## 3. Contract status lifecycle (what counts as "occupying")

`app/Models/Contract.php` status constants:

```
STATUS_DRAFT               = 'draft'
STATUS_FOR_PLOT_ASSIGNMENT = 'for_plot_assignment'
STATUS_PERMIT_ISSUED       = 'permit_issued'
STATUS_RENTAL_COMPUTED     = 'rental_computed'
STATUS_PAID                = 'paid'
STATUS_PENDING_APPROVAL    = 'pending_approval'
STATUS_APPROVED            = 'approved'
STATUS_RELEASED            = 'released'
STATUS_CANCELLED           = 'cancelled'
```

Typical flow: `draft → for_plot_assignment → draft (plot assigned) → rental_computed → paid → pending_approval → approved → released`, or `cancelled` at any point. (Legacy/imported data may also carry `active`/`completed`.)

**The occupancy rule, used identically in three places:** a contract counts toward occupying its plot unless its status is `draft`, `cancelled`, or `for_plot_assignment`. Everything else (`permit_issued`, `rental_computed`, `paid`, `pending_approval`, `approved`, `released`, …) counts.

`assignment_status` (`Contract::ASSIGNMENT_ASSIGNED` / `ASSIGNMENT_UNASSIGNED` / `ASSIGNMENT_VERIFIED`) is a separate field tracking whether a specific plot has been assigned to the contract yet (written by `POST /api/assign-plot/{contract}/assign|unassign`) — it is not itself read by the occupancy computation, but a contract with `plot_id = NULL` (unassigned) obviously can't occupy anything.

## 4. Where "occupied" is actually computed — three parallel implementations

This is the part to understand before changing anything: **`plots.status` is a cached column, not the source of truth.** There are three independent computations that are kept in agreement by tests and observers, each used in a different context.

### (a) PHP accessor — `Plot::getComputedStatusAttribute()` → JSON key `computed_status`
`app/Models/Plot.php`. This is what the **public API and the Memorial Map frontend read**.

```php
public function getComputedStatusAttribute(): string
{
    $contracts = $this->relationLoaded('occupyingContractsWithDeceased')
        ? $this->getRelation('occupyingContractsWithDeceased')
        : $this->occupyingContracts()->select('id')->get();

    $count = $contracts->count();

    if ($count === 0 && ! $this->has_direct_deceased) {
        return 'available';
    }
    if ($count >= (int) $this->capacity) {
        return 'full';
    }
    return 'occupied';
}
```

Rule: 0 occupying contracts **and** no direct deceased record → `available`; count ≥ `capacity` → `full`; otherwise → `occupied`.

`Plot::$appends` includes `computed_status`, `occupant_count`, `remaining_capacity`, `occupying_contracts`, `held_contracts`, `has_direct_deceased`, `direct_deceased_records` — these are what actually ship in the JSON payload, not raw relation names.

### (b) SQL scope — `Plot::wherePlotStatus()` + `Plot::activeContractCountSql()`
Used for bulk filtering (`GET /api/plots?status=`) and reports, where firing the PHP accessor per row would mean one query per row.

```php
public static function activeContractCountSql(): string
{
    return '(SELECT COUNT(*) FROM contracts WHERE contracts.plot_id = plots.id
             AND contracts.status NOT IN (\'draft\', \'cancelled\', \'for_plot_assignment\'))';
}

public function scopeWherePlotStatus($query, string $status): void
{
    $countSql = self::activeContractCountSql();
    match ($status) {
        'available' => $query->whereRaw("{$countSql} = 0"),
        'occupied'  => $query->whereRaw("{$countSql} > 0 AND {$countSql} < plots.capacity"),
        'full'      => $query->whereRaw("{$countSql} >= plots.capacity"),
        default => null,
    };
}
```

**Caveat:** this SQL version does *not* factor in `has_direct_deceased` the way the PHP accessor does (direct deceased records aren't contracts, so they can't appear in a `contracts` subquery). For a plot with a direct deceased record and zero contracts, (a) says `occupied`/`full`-equivalent (not `available`) while (b) would count it as `available`. In practice this only matters for legacy/imported plots that have a deceased record but no contract row at all — worth deciding explicitly if you touch this.

Used by `ReportController::occupancy()` (`app/Http/Controllers/Api/ReportController.php`):

```php
$countSql = Plot::activeContractCountSql();
$query = Plot::query()->selectRaw("plots.*, ({$countSql}) as active_contract_count")->...;
```

and shaped per row by `occupancyRow()`:

```php
$active = (int) ($p->active_contract_count ?? 0);
$capacity = (int) $p->capacity;
$status = $active === 0 ? 'available' : ($active >= $capacity ? 'full' : 'occupied');
// returns both 'status' (raw cached column, reference only) and 'computed_status' (authoritative)
```

### (c) Cached column — `plots.status`
Kept in sync by two observers, **never read by the map UI or API filters**, kept only as a denormalized fallback for any raw-SQL consumer:

- `app/Observers/ContractObserver.php` — hooks `created`/`saved`/`deleted` on `Contract`, recomputes the plot's `status` column using the same `0 / ≥capacity / else` rule, and also recomputes the *old* plot when `plot_id` is reassigned on an existing contract.
- `app/Observers/PlotObserver.php` — hooks `saved` on `Plot`, same idea. **Minor existing inconsistency:** its exclusion list is only `[draft, cancelled]` (missing `for_plot_assignment`), unlike `ContractObserver`/`activeContractCountSql()`. In practice this rarely bites because a `for_plot_assignment` contract always has `plot_id = NULL`.

`PlotController` deliberately excludes `status` from its updatable fields list, with the comment: *"status is deliberately excluded: plot availability is derived from contracts by the ContractObserver/PlotObserver. The map editor has no business mutating it."*

## 5. API → frontend map wiring

- `PlotController::index()`/`show()` (`app/Http/Controllers/Api/PlotController.php`) eager-load `occupyingContractsWithDeceased`, `nonOccupyingContractsWithDeceased`, `directDeceasedRecordsEagerLoad` so the `$appends` accessors don't N+1. For guests, `presentPublic()` strips contract/deceased PII but **always keeps `computed_status`** — so the public Memorial Map payload always carries it.
- `resources/js/lib/plotIcon.ts` reads `plot.computed_status` directly to pick marker color:
  - `available` → green `#00c853`
  - `occupied` → red `#ff1744`
  - `full` → amber `#f59e0b`
  - (gray `#94a3b8` when the "show available" toggle is off)
  The icon cache key also includes `computed_status`, so a status change invalidates the cached marker.
- `resources/js/Pages/Public/MemorialMapPage.tsx` filters (`plot.computed_status !== filterStatus`) and labels (`'Occupied'` / `'Full'` / etc.) all read `computed_status`. **The raw `plots.status` DB column is never read by the map UI.**

## 6. Where a `Burial` row actually gets created

`ContractController::finalize()` (`app/Http/Controllers/Api/ContractController.php`), gated on the contract being `approved` (plus treasurer/mayor approval timestamps unless it's a historical import):

```php
$dr = $contract->deceasedRecord;
Burial::create([
    'contract_id'   => $contract->id,
    'plot_id'       => $contract->plot_id,
    'deceased_name' => $dr?->full_name ?? $contract->deceased_name_old ?? $contract->client?->full_name ?? 'Unknown',
    'burial_date'   => now(),
    'burial_status' => 'completed',
    'tomb_lot_no'   => $contract->plot?->plot_number,
    'section'       => $contract->plot?->section,
    // ...
]);

$contract->markReleased(); // status -> 'released'
```

Important: **`finalize()` does not itself flip plot occupancy.** The contract was already in an "occupying" status (`approved`) before `finalize()` runs, so `computed_status` already read `occupied`/`full`. `markReleased()` just saves the contract with `status = 'released'` (still an occupying status), which re-triggers `ContractObserver` and updates the cached `plots.status` column as a side effect. `finalize()`'s real job is writing the permanent burial ledger row and advancing the contract to its terminal state.

## 7. Tests that pin this behavior

`tests/Feature/PlotOccupancyContractDrivenTest.php` is the authoritative spec:

```php
test_empty_plot_is_available()            // 0 contracts -> status 'available', occupant_count 0
test_full_capacity_makes_plot_full()      // capacity contracts in 'approved' -> status 'full'
test_contract_observer_recomputes_both_plots_on_plot_reassignment()
test_contract_store_rejects_full_plot()   // POST /api/contracts -> 422 PLOT_UNAVAILABLE
```

It also asserts draft/cancelled contracts never occupy a plot, and that `held_contracts` (includes drafts) is distinct from `occupying_contracts`.

## 8. Summary — the one picture to plan against

```
Contract.status NOT IN (draft, cancelled, for_plot_assignment)   ─┐
                                                                    ├─► occupying this plot
DeceasedRecord.plot_id SET and contract_id NULL                   ─┘

count_occupying == 0  AND no direct deceased  →  computed_status = 'available'
count_occupying >= plots.capacity             →  computed_status = 'full'
otherwise                                     →  computed_status = 'occupied'
```

- **Source of truth for display:** `Plot::computed_status` (PHP accessor) — read by the public API and the map/legend/markers.
- **Source of truth for bulk filtering/aggregation:** `Plot::wherePlotStatus()` / `activeContractCountSql()` SQL — used by `/api/plots?status=`, `/api/reports/occupancy`, help-bot counts. Does **not** account for direct-deceased-without-contract plots the same way the PHP accessor does.
- **Not a source of truth, just a cache:** `plots.status` column, maintained by `ContractObserver`/`PlotObserver`. Don't read it for anything occupancy-related; don't let new code write it directly either (that's exactly what `PlotController` avoids).
- **Burials are a ledger, not a trigger.** A `burials` row records that an interment happened; it doesn't drive occupancy. Occupancy is driven purely by contract status + direct deceased-record linkage.

If your plan involves changing occupancy semantics (e.g. adding a new contract status, or changing what counts as "occupying"), you need to update the exclusion list (`draft`, `cancelled`, `for_plot_assignment`) consistently in **all three** places: the PHP accessor's `occupyingContracts()` relation, `activeContractCountSql()`, and both observers — plus the `PlotOccupancyContractDrivenTest` suite.
