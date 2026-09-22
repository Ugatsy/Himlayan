# Contract Workspace & Records Import Documentation

## Table of Contents

1. [Contract Workspace Lifecycle](#contract-workspace-lifecycle)
2. [Contract Statuses](#contract-statuses)
3. [Status Transition Map](#status-transition-map)
4. [Detailed Transition Triggers](#detailed-transition-triggers)
5. [Workspace UI Stages](#workspace-ui-stages)
6. [Database Schema](#database-schema)
7. [Records Import Process](#records-import-process)
8. [Import Data Flow](#import-data-flow)
9. [Import Database Impact](#import-database-impact)
10. [Key File Paths](#key-file-paths)

---

## Contract Workspace Lifecycle

The contract workspace manages the full lifecycle of a cemetery lot contract from creation to release. The system uses a state-machine pattern where contracts transition through defined statuses.

### The Normal Forward Flow

```
for_plot_assignment --> draft --> rental_computed --> paid --> pending_approval --> approved --> released
```

Imported legacy contracts start at `for_plot_assignment` (no plot assigned yet).
Manually created contracts start at `draft`.

---

## Contract Statuses

| Status | Value | Description |
|--------|-------|-------------|
| **Draft** | `draft` | Contract is being prepared; plot may or may not be assigned yet |
| **For Plot Assignment** | `for_plot_assignment` | Imported legacy contract waiting for a cemetery plot to be assigned |
| **Permit Issued** | `permit_issued` | A burial permit (AF 58) has been issued for this contract |
| **Rental Computed** | `rental_computed` | Contract details complete (lot_type, ordinance_period, total_amount); ready for payment |
| **Paid** | `paid` | Full payment has been recorded (amount_paid >= total_amount + additional_fees) |
| **Pending Approval** | `pending_approval` | Printable contract generated; awaiting Treasurer and Mayor wet signatures |
| **Approved** | `approved` | Both Treasurer and Mayor have signed; contract is fully approved |
| **Released** | `released` | Contract finalized, burial record created, released to client |
| **Cancelled** | `cancelled` | Contract cancelled (terminal state) |

### Term Status (Separate Field)

The `term_status` field tracks contract maturity independently of workflow status:

- `active` - within the contract term
- `expiring_soon` - within 5 months of expiration
- `expired` - past expiration
- `renewed` - more than 1 year past expiration (already renewed)

---

## Status Transition Map

Defined in `app/Models/Contract.php` (lines 225-233):

| Target Status | Allowed Source Statuses |
|---------------|------------------------|
| `draft` | `for_plot_assignment`, `permit_issued`, `rental_computed` |
| `for_plot_assignment` | `draft`, `released` |
| `permit_issued` | `rental_computed`, `paid` |
| `rental_computed` | `draft`, `paid`, `pending_approval`, `approved`, `released` |
| `paid` | `rental_computed`, `pending_approval` |
| `pending_approval` | `paid` |
| `approved` | `pending_approval`, `released` |
| `released` | `approved` |

### Backward Transitions

- `rental_computed` -> `draft`: Via plot unassignment
- `rental_computed` -> `permit_issued`: Via burial permit issuance
- `paid` -> `rental_computed`: When additional fees create a new balance
- `approved` -> `pending_approval`: Via renewal flow (reset)

---

## Detailed Transition Triggers

### 1. `for_plot_assignment` -> `draft`

- **Trigger:** Plot is assigned to the contract
- **Controller:** `app/Http/Controllers/Api/AssignPlotController.php:171`
- **Also:** `app/Services/LegacyPlotMatcher.php:115`
- **Condition:** Contract must be in `for_plot_assignment` status and a plot is assigned

### 2. `draft` -> `rental_computed`

- **Trigger:** Auto-detection when contract has `lot_type`, `ordinance_period`, and `total_amount` all set
- **Controller:** `app/Http/Controllers/Api/ContractController.php:112` (create) and `:319` (update)
- **Condition:** `$contract->canTransitionTo(Contract::STATUS_RENTAL_COMPUTED)`

### 3. `rental_computed` -> `paid`

- **Trigger:** Payment recording when `amount_paid >= total_amount + additional_fees_total`
- **Controller:** `app/Http/Controllers/Api/PaymentController.php:73`
- **Also:** `app/Http/Controllers/Api/ContractController.php:326` (imported records with full payment data)

### 4. `paid` -> `pending_approval`

- **Trigger:** "Generate Contract" action (`POST /api/contracts/{id}/generate`)
- **Controller:** `app/Http/Controllers/Api/ContractController.php:521-555`
- **Requires:** Contract in `paid` status AND at least one payment record exists
- **Method:** `$contract->submitForApproval()`

### 5. `pending_approval` -> `approved`

- **Trigger:** Mayor verification (`POST /api/contracts/{id}/approve-mayor`)
- **Controller:** `app/Http/Controllers/Api/ContractController.php:460-515`
- **Requires:** Treasurer signature already recorded (`approved_by_treasurer_at` is set), AND contract in `pending_approval` status
- **Method:** `$contract->markApproved()`

### 6. `approved` -> `released`

- **Trigger:** "Finalize & Release" action (`POST /api/contracts/{id}/finalize`)
- **Controller:** `app/Http/Controllers/Api/ContractController.php:892-959`
- **Requires:** Contract in `approved` status, both Treasurer and Mayor signatures present
- **Side effect:** Creates a Burial record in the Deceased Records table
- **Also:** `POST /api/contracts/{id}/release` (simpler release, `:853-886`) for RCC-only

### 7. Additional Fee Reversal

When an additional fee is added to a contract that is already `paid`, `approved`, or `released`, if the fee creates a new balance (`balance_remaining > 0`), the contract is **reverted back to `rental_computed`** so the user must record the additional payment again before re-approving.

- **Logic:** `app/Models/Contract.php:200-223`

---

## Workspace UI Stages

The `ContractStepper` component defines **6 visual stages**:

```
[Contract] -- [Plot] -- [Payment] -- [Print] -- [Approval] -- [Release]
```

### Stage 1: Contract

- **Active when:** Status is `draft` without complete details
- **User action:** Fill in contract details (lot_type, ordinance_period, total_amount)
- **Auto-transition:** When all three fields are set, backend auto-transitions to `rental_computed`

### Stage 2: Plot

- **Active when:** Status is `for_plot_assignment` or `draft` without a plot
- **User action:** Click "Assign Plot" -> opens `PlotPickerModal`
- **API call:** `POST /api/assign-plot/{id}/assign`
- **Auto-transition:** `for_plot_assignment` -> `draft`
- **Note:** Imported complete contracts skip directly to `released`

### Stage 3: Payment

- **Active when:** Status is `rental_computed` or `permit_issued`
- **User action:** Click "Record Payment" -> opens `RecordPaymentModal`
- **API call:** `POST /api/payments`
- **Auto-transition:** When `amount_paid >= total + fees`, status -> `paid`

### Stage 4: Print

- **Active when:** Status is `paid`
- **User action:** Click "Generate Contract"
- **API call:** `POST /api/contracts/{id}/generate`
- **Transition:** `paid` -> `pending_approval`
- **Preview:** `GET /api/contracts/{id}/preview`

### Stage 5: Approval

- **Active when:** Status is `pending_approval`
- **User action:**
  1. Treasurer signs via `POST /api/contracts/{id}/approve-treasurer`
  2. Mayor signs via `POST /api/contracts/{id}/approve-mayor`
- **Transition:** Mayor's verify auto-transitions `pending_approval` -> `approved`

### Stage 6: Release

- **Active when:** Status is `approved`
- **User action:** Click "Finalize & Release"
- **API call:** `POST /api/contracts/{id}/finalize`
- **Side effect:** Creates a Burial record in Deceased Records
- **Transition:** `approved` -> `released`
- **Notification:** Sends `ContractReleased` to client

### Renewal (Available when `approved` or `released`)

- Extends the contract term by 10 years
- Optionally adds a new deceased person
- Increments `renewal_count`, sets `contract_type = 'renewal'`
- Resets status back to `approved`

---

## Database Schema

### Core Tables

#### `contracts`

| Column | Type | Description |
|--------|------|-------------|
| `id` | string (PK) | UUID-based (`ctr-{uuid}`) |
| `contract_number` | string, nullable | Display number (`HMC-2026-XXXX`) |
| `client_id` | string (FK) | Links to `clients` table |
| `plot_id` | string, nullable (FK) | Links to `plots` table |
| `space_number` | string, nullable | Physical space reference |
| `inquiry_id` | string, nullable (FK) | Links to `inquiries` |
| `contract_date` | date, nullable | Date contract was created |
| `contract_type` | enum | `new` or `renewal` |
| `commencement_date` | date, nullable | Term start |
| `expiration_date` | date, nullable | Term end (auto-set to +10 years) |
| `original_commencement_date` | date, nullable | Preserved on first renewal |
| `total_amount` | decimal(12,2) | Total contract amount |
| `payment_type` | enum | `cash` or `installment` |
| `ordinance_period` | enum, nullable | `pre_2002`, `2002_2013`, `2013_present` |
| `lot_type` | enum, nullable | `individual` or `family` |
| `lot_view` | string, nullable | `single`, `apartment`, `ground` |
| `lot_area` | decimal(10,2), nullable | Square meters |
| `dimension` | string, nullable | Physical dimensions |
| `lot_count` | unsigned int | Number of lots (1-5), default 1 |
| `status` | enum | Lifecycle status (see above) |
| `term_status` | string, nullable | `active`, `expiring_soon`, `expired`, `renewed` |
| `amount_paid` | decimal(12,2) | Computed from SUM(payments.amount) |
| `balance_remaining` | decimal(12,2) | `total_amount + additional_fees_total - amount_paid` |
| `additional_fees_total` | decimal(12,2) | Sum of additional fees |
| `prepared_by` | string, nullable (FK) | User who prepared the contract |
| `approved_by_treasurer_at` | datetime, nullable | Treasurer signature timestamp |
| `approved_by_mayor_at` | datetime, nullable | Mayor signature timestamp |
| `reapproved_by_treasurer_at` | datetime, nullable | Re-approval (after renewal) |
| `reapproved_by_mayor_at` | datetime, nullable | Re-approval (after renewal) |
| `death_certificate_number` | string, nullable | From deceased records |
| `deceased_name_new` | string, nullable | Current deceased person |
| `deceased_name_old` | string, nullable | Previously interred names |
| `died_on_new` | date, nullable | Current deceased date of death |
| `died_on_old` | date, nullable | Previous deceased date of death |
| `born_on_new` | date, nullable | Current deceased date of birth |
| `or_number` | string, nullable | Official receipt number |
| `date_paid` | date, nullable | Date payment was received |
| `collected_by` | string, nullable | Who collected payment |
| `location` | string, nullable | Contract location field |
| `legacy_plot_location` | string, nullable | From import -- old plot reference |
| `import_batch_id` | string, nullable (FK) | Links to `import_batches` |
| `renewal_count` | integer | Number of times renewed |
| `assignment_status` | string(20), nullable | `assigned` or `verified` |
| `assigned_at` | datetime, nullable | When plot was assigned |
| `assigned_by` | string, nullable (FK) | Who assigned the plot |
| `verified_at` | datetime, nullable | When assignment was verified |
| `verified_by` | string, nullable (FK) | Who verified the assignment |

#### Related Tables

| Table | Relationship | Key Columns |
|-------|-------------|-------------|
| `payments` | `hasMany` via `contract_id` | `amount`, `payment_date`, `payment_method`, `receipt_number`, `collected_by` |
| `burials` | `hasMany` via `contract_id` | `deceased_name`, `date_of_death`, `burial_date`, `burial_status`, `tomb_lot_no` |
| `burial_permits` | `hasOne` via `contract_id` | `permit_number`, `deceased_name`, `death_certificate_number`, `status` |
| `installment_schedules` | `hasMany` via `contract_id` | `due_date`, `amount_due`, `amount_paid`, `status` |
| `deceased_records` | `hasOne` via `contract_id` | `full_name`, `first_name`, `last_name`, `date_of_birth`, `date_of_death` |
| `plot_assignments` | `hasMany` via `contract_id` | `plot_id`, `status`, `reason`, `assigned_by`, `verified_by` |
| `contract_additional_fees` | `hasMany` via `contract_id` | `fee_type`, `amount`, `description`, `added_by` |
| `clients` | `belongsTo` via `client_id` | Client/lessee information |
| `plots` | `belongsTo` via `plot_id` | Cemetery plot details |

### Plot Status Sync

The `ContractObserver` (`app/Observers/ContractObserver.php`) recomputes the Plot's status whenever a contract is created, saved with `plot_id` or `status` changes, or deleted. The plot status is **derived** from the count of non-draft, non-cancelled, non-for_plot_assignment contracts occupying it.

---

## Records Import Process

**URL:** `http://127.0.0.1:8000/rcc/records`

The import system handles legacy deed contract data from Excel spreadsheets (`.xls`, `.xlsx`, `.csv`). The page has two tabs:

1. **Deceased Records** -- searchable/filterable/exportable table of deceased records
2. **Import History** -- list of all past import batches with an "Import Contracts" button

### Frontend Flow

```
/rcc/records -> Import History tab -> "Import Contracts"
    |
    v
ContractImportModal opens
  - Drag & drop / file picker
  - Select .xls/.xlsx/.csv
    |
    v
Client-side XLSX parsing (xlsx library, no server hit)
  1. Header detection (rows 1-6)
  2. Column auto-mapping:
     - name -> deceased name
     - informant -> client name
     - amount_paid -> payment
     - loc/tomb -> plot location
     - born -> date of birth
     - died -> date of death
     - addr_* -> address parts
  3. Sub-header parsing
  4. Row extraction (header+3)
  5. Date normalization
    |
    v
Preview table of parsed rows (user reviews before confirming)
    |
    v  "Confirm & Import"
    |
    v
POST /api/import/contracts
  Body: { rows: [...], source_file: "..." }
```

### Backend Flow

**Controller:** `app/Http/Controllers/Api/ImportController.php`

#### `storeContracts` Method (lines 51-291)

1. **Validation** (lines 53-78): Validates the `rows` array with field-level nullable rules.

2. **Batch creation** (lines 80-90): Creates an `ImportBatch` record with:
   - UUID-based ID (`imp-{uuid}`)
   - Source filename and file extension
   - User ID and total row count

3. **Row processing** (lines 96-275): Each row is processed inside its own DB transaction:

   **a. Client** (lines 99-122): If `client_name` is present:
   - Creates a `Client` record with `import_batch_id`
   - Logs creation as `ImportBatchLog`

   **b. Contract** (lines 126-201): Creates a `Contract` record:
   - Auto-generated contract number (`HMC-2026-{random}`)
   - Date resolution: coalesces `date_paid` -> `commencement_date` -> `term_begin` for `contract_date` and `commencement_date`
   - Auto-calculated expiration: `commencement_date + 10 years` when missing
   - Fallback to today's date if no date detected (with log warning)
   - Status set to `for_plot_assignment` (no plot assigned yet)
   - Payment type validation (`cash`/`installment`)
   - Contract type validation (`new`/`renewal`)
   - Legacy location normalization via `normalizeLegacyLocation()` -- filters out "undefined", "n/a", "unknown", etc.

   **c. Payment** (lines 217-244): If `amount_paid > 0`:
   - Creates a `Payment` record linked to the contract
   - Calls `$contract->refreshPaymentTotals()` to recalculate `amount_paid` and `balance_remaining`

   **d. DeceasedRecord** (lines 246-267): If `deceased_name` is present:
   - Creates a `DeceasedRecord` linked to the contract

4. **Batch finalization** (lines 277-282): Updates batch with final counts (imported/skipped/errors), sets status to `completed` or `partial`.

5. **Response** (lines 284-290): Returns JSON with `batch_id`, `created`, `skipped`, and `errors`.

---

## Import Data Flow

### From a single spreadsheet row, up to four database entities are created:

```
Spreadsheet Row
    |
    +---> Client (if informant name present)
    |       Table: clients
    |       Fields: name, address components, contact
    |
    +---> Contract (always created)
    |       Table: contracts
    |       Fields: contract_number, dates, amounts, type, lot info
    |       Status: for_plot_assignment
    |
    +---> Payment (if amount_paid > 0)
    |       Table: payments
    |       Fields: amount, payment_date, method, receipt_number
    |       Triggers: refreshPaymentTotals() on contract
    |
    +---> DeceasedRecord (if deceased name present)
            Table: deceased_records
            Fields: full_name, first_name, last_name, dob, dod
```

### Batch Tracking

Every entity receives an `import_batch_id` foreign key, enabling:
- **Batch-level deletion:** Delete one batch -> cascading remove of all linked entities
- **Import history audit:** Who imported what, when
- **Differentiation:** Imported vs. manually-created contracts (`Contract::isImportedComplete()`)

---

## Import Database Impact

### Tables Affected

| Table | Role in Import |
|-------|---------------|
| `import_batches` | Tracks each import operation (source file, row counts, status, errors) |
| `import_batch_logs` | Audit trail: every create/delete action per entity within a batch |
| `clients` | Stores informant/client data from the spreadsheet |
| `contracts` | Stores the deed contract data |
| `payments` | Stores payment records when amount_paid > 0 |
| `deceased_records` | Stores deceased person data linked to contracts |

### Batch Deletion (lines 339-412)

Deletes in reverse-dependency order within a single transaction:
1. Logs the batch deletion action
2. Deletes all `DeceasedRecord` records for this batch
3. Deletes all `Contract` records (payments FK is `nullOnDelete`)
4. Deletes all `Client` records
5. Deletes the `ImportBatch` itself (cascades to `ImportBatchLog`)

---

## Key File Paths

### Contract Workspace

| File | Path |
|------|------|
| Contract Model | `app/Models/Contract.php` |
| ContractController (API) | `app/Http/Controllers/Api/ContractController.php` |
| PaymentController | `app/Http/Controllers/Api/PaymentController.php` |
| AssignPlotController | `app/Http/Controllers/Api/AssignPlotController.php` |
| ContractObserver | `app/Observers/ContractObserver.php` |
| LegacyPlotMatcher | `app/Services/LegacyPlotMatcher.php` |
| ContractWorkspace (UI) | `resources/js/Components/Contracts/ContractWorkspace.tsx` |
| ContractStepper (UI) | `resources/js/Components/Contracts/ContractStepper.tsx` |
| NextActionBadge (UI) | `resources/js/Components/Contracts/NextActionBadge.tsx` |
| ApprovalActions (UI) | `resources/js/Components/Contracts/ApprovalActions.tsx` |
| RecordPaymentModal (UI) | `resources/js/Components/Contracts/RecordPaymentModal.tsx` |
| ContractsPage (UI) | `resources/js/Pages/Admin/ContractsPage.tsx` |

### Import System

| File | Path |
|------|------|
| ImportController | `app/Http/Controllers/Api/ImportController.php` |
| DeceasedRecordController | `app/Http/Controllers/Api/DeceasedRecordController.php` |
| ImportBatch Model | `app/Models/ImportBatch.php` |
| ImportBatchLog Model | `app/Models/ImportBatchLog.php` |
| DeceasedRecord Model | `app/Models/DeceasedRecord.php` |
| ContractImportModal (UI) | `resources/js/Components/Admin/ContractImportModal.tsx` |
| ImportBatchList (UI) | `resources/js/Components/Admin/ImportBatchList.tsx` |
| DeceasedRecordsContent (UI) | `resources/js/Components/Admin/DeceasedRecordsContent.tsx` |
| DeceasedRecordsPage (UI) | `resources/js/Pages/Admin/DeceasedRecordsPage.tsx` |

### Routes

| Route | Controller/View | File:Line |
|-------|----------------|-----------|
| `GET /rcc/contracts` | `Admin/ContractsPage` | `routes/web.php:137` |
| `GET /rcc/contracts/create` | `ContractCreateController` | `routes/web.php:139` |
| `GET /rcc/contracts/{id}/edit` | `ContractEditController` | `routes/web.php:141` |
| `GET /rcc/records` | `Admin/DeceasedRecordsPage` | `routes/web.php:135` |
| `POST /api/import/contracts` | `ImportController::storeContracts` | `routes/web.php:257` |
| `GET /api/import-batches` | `ImportController::index` | `routes/web.php:258` |
| `GET /api/import-batches/{id}` | `ImportController::show` | `routes/web.php:259` |
| `DELETE /api/import-batches/{id}` | `ImportController::destroy` | `routes/web.php:260` |
| `GET /api/deceased-records` | `DeceasedRecordController::index` | `routes/web.php:185` |
| `GET /api/contracts/{id}/generate` | `ContractController::generate` | `routes/web.php:250` |
| `POST /api/contracts/{id}/finalize` | `ContractController::finalize` | `routes/web.php:252` |
| `POST /api/contracts/{id}/approve-mayor` | `ContractController::approveMayor` | `routes/web.php:248` |

### Migrations

| Migration | Purpose |
|-----------|---------|
| `2026_08_01_000010_create_contracts_table.php` | Core contracts schema |
| `2026_08_01_000011_create_burials_table.php` | Burials schema |
| `2026_08_01_000012_create_payments_table.php` | Payments schema |
| `2026_08_01_000017_create_burial_permits_table.php` | Burial permits schema |
| `2026_09_03_000001_create_deceased_records_table.php` | Deceased records schema |
| `2026_09_10_000001_create_import_batches_table.php` | Import batches schema |
| `2026_09_10_000002_create_import_batch_logs_table.php` | Import audit logs schema |
| `2026_09_10_000003_add_import_batch_id_to_entities.php` | Adds FK to clients, contracts, deceased_records, payments |
| `2026_09_10_000001_add_for_plot_assignment_to_contracts_status.php` | Adds for_plot_assignment enum value |
| `2026_09_15_000001_add_assignment_fields_to_contracts.php` | Adds assignment tracking fields |
| `2026_09_15_000002_create_plot_assignments_table.php` | Plot assignments schema |
| `2026_09_17_000002_create_contract_additional_fees_table.php` | Additional fees schema |

### Notifications

| Notification | Trigger |
|-------------|---------|
| `app/Notifications/ContractApproved.php` | Treasurer or Mayor signs |
| `app/Notifications/ContractReleased.php` | Contract is released |
