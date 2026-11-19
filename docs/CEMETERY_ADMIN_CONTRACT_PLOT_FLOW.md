# Cemetery Admin Contract and Plot Management Flow

> **Purpose:** This document provides a complete reference for the Cemetery Admin (Records, Contracts & Cemetery) workflow in the Himlayan Cemetery Management System. It describes the current implementation to support future UI/UX improvements and workflow reorganization.
>
> **Last Updated:** September 2026

---

## 1. Purpose

This documentation serves as a system flow reference for future AI-assisted development. It exposes the actual end-to-end flow of the Cemetery Admin side of the cemetery management system, including:

- Cemetery Admin Dashboard
- Contracts management
- Contract creation (walk-in and from inquiry)
- Approval workflow
- Payments
- Plot assignment
- Contract printing
- Contract renewal
- Deceased/interred persons
- Reports
- Related database records, APIs, and frontend components

---

## 2. Cemetery Admin Modules

### Navigation Structure

```
Cemetery Admin (/cemetery-admin)
├── Dashboard (/cemetery-admin/dashboard)
├── Records (/cemetery-admin/records) — Deceased Records
├── Contracts (/cemetery-admin/contracts)
├── Assign Plot (/cemetery-admin/assign-plot)
├── Documents (/cemetery-admin/documents)
├── Burials (/cemetery-admin/burials)
├── Reports (/cemetery-admin/reports)
└── Ordinance (/cemetery-admin/ordinance)
```

### Module Purposes

| Module | Purpose | Key Data Displayed | Actions Available |
|--------|---------|-------------------|-------------------|
| **Dashboard** | Overview of Cemetery Admin operations | Scheduled burials, pending inquiries, active contracts, total collections | Quick links to other modules |
| **Records** | Municipal burial ledger | Deceased persons, burial dates, plot info, payment details | CRUD burial records, CSV import, AF-58 printing |
| **Inquiries** | Public inquiries queue | Inquirer info, deceased info, plot requests, status | View, approve, reject, create contract from inquiry |
| **Contracts** | Contract lifecycle management | Contract status, client info, plot, financials, approvals | Create, edit, approve (treasurer/mayor), generate, release, print, renew |
| **Assign Plot** | Assign plots to imported contracts | Unassigned contracts, available plots | Assign plot to contract |
| **Documents** | Document management | UNKNOWN / NEEDS VERIFICATION | UNKNOWN / NEEDS VERIFICATION |
| **Payments** | Payment collection ledger | Payment records, receipt numbers, AF-51 | Record, edit, delete payments |
| **Burials** | *retired* | `burials` rows are written by contract finalization | (read-only on the map + reports) |
| **Reports** | Analytics and reports | Charts, summaries, date-range filtered | View, print reports |
| **Ordinance** | Fee rate management | Ordinance periods, fee rates | Update fee rates (requires keyword) |

---

## 3. Current System Architecture

### Backend Components

| Component | File Path | Purpose |
|-----------|-----------|---------|
| ContractController | `app/Http/Controllers/Api/ContractController.php` | Contract CRUD, approval, generation, release, renewal, printing |
| PaymentController | `app/Http/Controllers/Api/PaymentController.php` | Payment recording, installment allocation |
| InquiryController | `app/Http/Controllers/Api/InquiryController.php` | Inquiry management, public submissions |
| AssignPlotController | `app/Http/Controllers/Api/AssignPlotController.php` | Plot assignment to contracts |
| BurialController | `app/Http/Controllers/Api/BurialController.php` | `GET /api/burials` only (scheduling/approval retired) |
| (retired) | `app/Http/Controllers/Api/LotLedgerController.php` | Lot ledger entries - **removed** |
| ContractCreateController | `app/Http/Controllers/ContractCreateController.php` | Inertia render for contract creation page |
| ContractEditController | `app/Http/Controllers/ContractEditController.php` | Inertia render for contract edit page |
| RentalComputationService | `app/Services/RentalComputationService.php` | Ordinance fee calculations |
| InquiryToContractMapper | `app/Services/InquiryToContractMapper.php` | Maps inquiry data to contract fields |

### Frontend Components

| Component | File Path | Purpose |
|-----------|-----------|---------|
| ContractsPage | `resources/js/Pages/Admin/ContractsPage.tsx` | Main contracts management page |
| ContractCreatePage | `resources/js/Pages/Admin/ContractCreatePage.tsx` | Contract creation form |
| ContractEditPage | `resources/js/Pages/Admin/ContractEditPage.tsx` | Contract edit form |
| (retired) | � | Plot Assignment page removed; assign/unassign happens in the Contract workspace |
| (retired) | � | Payments page removed; payment collection lives in the Contract workspace |
| (retired) | � | Burial scheduling page removed |
| DeceasedRecordsContent | `resources/js/Components/Admin/DeceasedRecordsContent.tsx` | Municipal burial ledger (rendered in ContractsPage) |
| (retired) | � | Inquiries page removed; the Contracts module picks up inquiries |
| ReportsPage | `resources/js/Pages/Admin/ReportsPage.tsx` | Analytics and reports |
| CemeteryAdminDashboardPage | `resources/js/Pages/CemeteryAdmin/CemeteryAdminDashboardPage.tsx` | Cemetery Admin workspace dashboard |
| PlotPickerModal | `resources/js/Components/Admin/PlotPickerModal.tsx` | Plot selection modal |
| MiniCemeteryMap | `resources/js/Components/Admin/MiniCemeteryMap.tsx` | Mini map for plot selection |

### Models

| Model | Table | Key Relationships |
|-------|-------|-------------------|
| Contract | `contracts` | belongsTo Client, Plot, Inquiry; hasMany Payments, Burials, InstallmentSchedules; hasOne DeceasedRecord, BurialPermit |
| Plot | `plots` | hasMany Contracts, Burials; computed occupancy from contracts |
| Client | `clients` | hasMany Contracts, Inquiries |
| Inquiry | `inquiries` | belongsTo Client, Plot; hasOne Contract |
| Payment | `payments` | belongsTo Contract |
| Burial | `burials` | belongsTo Plot, Contract |
| DeceasedRecord | `deceased_records` | belongsTo Contract, Inquiry |
| InstallmentSchedule | `installment_schedules` | belongsTo Contract |
| BurialPermit | `burial_permits` | belongsTo Contract |

---

## 4. Main Transaction Flow

### Current End-to-End Flow

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         ENTRY POINTS                                    │
├─────────────────────────────────────────────────────────────────────────┤
│  Path A: Public Inquirer Form (/inquirer-form)                         │
│  Path B: Public Inquiry Form (/inquiry)                                │
│  Path C: Cemetery Admin Walk-in (Contracts → Create Contract)                     │
│  Path D: CSV Import (Contracts → Import)                               │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         INQUIRY QUEUE                                   │
│  (if Path A or B)                                                       │
│  - Cemetery Admin reviews inquiry in Inquiries page                               │
│  - Can approve → creates contract                                      │
│  - Can reject or close                                                  │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    CONTRACT CREATION                                    │
│  - Status: draft                                                        │
│  - Client linked                                                        │
│  - Plot optionally linked (or later via Assign Plot)                    │
│  - Deceased information captured                                        │
│  - Term dates set (10 years default)                                    │
│  - Payment type set (cash/installment)                                  │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                 RENTAL COMPUTATION                                      │
│  Auto-triggered when lot_type + ordinance_period + total_amount set     │
│  Status: draft → rental_computed                                        │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      PAYMENT                                            │
│  - Record payment in Payments page                                      │
│  - For installment: allocate to schedule                                │
│  - When amount_paid >= total_amount: status → paid                      │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                 GENERATE CONTRACT                                       │
│  - Cemetery Admin clicks "Generate Contract" in contract preview                  │
│  - Copies AF-51 and payment data to contract                           │
│  - Status: paid → pending_approval                                      │
│  - Enables printing                                                    │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    PRINT CONTRACT                                       │
│  - Generates MTO.F.004 PDF (legal-size 8.5x13)                        │
│  - Includes: client, plot, deceased, term, payment, approval lines      │
│  - Print preview with editable signatories                              │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│              WET-SIGNATURE APPROVAL WORKFLOW                            │
│  1. Informant signs printed contract                                    │
│  2. Treasurer verifies payment and signs                                │
│  3. Mayor reviews and signs                                             │
│  4. Cemetery Admin records signatures in system:                                  │
│     - Approve Treasurer → approved_by_treasurer_at                      │
│     - Approve Mayor → approved_by_mayor_at + status → approved          │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                   FINALIZE / RELEASE                                    │
│  - Cemetery Admin clicks "Finalize" (creates Burial record in Deceased Records)   │
│  - Status: approved → released                                          │
│  - Plot status: occupied/full                                           │
│  - Client notified                                                      │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    ACTIVE CEMETERY RECORD                               │
│  - Contract contributes to plot occupancy                               │
│  - Deceased info on cemetery map                                        │
│  - Term status tracked (active/expiring_soon/expired/renewed)           │
│  - Can be renewed (extends 10 years, optionally adds deceased)          │
└─────────────────────────────────────────────────────────────────────────┘
```

### Branch: Assign Plot (for Imported Contracts)

```
CSV Import → Status: for_plot_assignment
                    │
                    ▼
            Assign Plot Page
            (Cemetery Admin selects plot)
                    │
                    ▼
            Status → approved
            (plot linked, contract active)
```

---

## 5. Contract Creation

### 5.1 Walk-in (Path C)

**Entry Point:** Cemetery Admin → Contracts → "Create Contract" button → `/cemetery-admin/contracts/create`

**Page:** `ContractCreatePage.tsx`

**Flow:**

1. Cemetery Admin navigates to `/cemetery-admin/contracts/create`
2. Form opens with sections:
   - **Client Selection:** Dropdown of existing clients OR inline "New Client" form
   - **Plot Selection:** PlotPickerModal with MiniCemeteryMap (shows available plots)
   - **Contract Details:** Contract type (new/renewal), contract date, lot type, lot count, location
   - **Deceased Information:** New deceased name, dates; Old deceased (for renewals)
   - **Rental Period:** Commencement date, expiration date (default: +10 years)
   - **Cemetery Admin Details:** Ordinance period, lot area, dimension
   - **Payment Information:** Total amount, payment type, amount paid, OR number, date paid
   - **Government Documents:** Death certificate number, AF-51 number/date

3. On submit:
   - API: `POST /api/contracts`
   - Controller: `ContractController::store`
   - Creates Contract with status `draft`
   - If lot_type + ordinance_period + total_amount present → auto-transitions to `rental_computed`
   - If payment_type is `installment` → creates InstallmentSchedule records
   - If deceased info provided → creates DeceasedRecord
   - Plot status recomputed by ContractObserver

**Data Created Immediately:**
- Contract record (status: `draft` or `rental_computed`)
- Client record (if new client)
- DeceasedRecord (if deceased info provided)
- InstallmentSchedule records (if installment)

### 5.2 From Inquiry (Path A/B)

**Entry Point:** Cemetery Admin → Inquiries → Review inquiry → "Create Contract" button

**Flow:**

1. Public submits inquiry via `/inquiry` or `/inquirer-form`
2. Inquiry appears in the Contracts inquiry picker (`ContractsPage.tsx`)
3. Cemetery Admin reviews inquiry details
4. Cemetery Admin clicks "Create Contract" button (CheckCircle2 icon)
   - Navigates to `/cemetery-admin/contracts/create?inquiry_id=<id>`
5. ContractCreatePage loads with pre-filled data from inquiry:
   - Client info
   - Deceased info
   - Cemetery/location
   - Lot type/count
   - Quoted price
6. Cemetery Admin selects plot, completes remaining fields
7. On submit:
   - API: `POST /api/contracts` with `inquiry_id`
   - Controller creates Contract
   - Creates DeceasedRecord from inquiry data (via `InquiryToContractMapper::toDeceasedRecord`)
   - Syncs updated fields back to inquiry
   - Inquiry now has a linked contract (excluded from inquiry queue)

**Inquiry Status Flow:**
- `pending` → `contacted` (after Cemetery Admin reaches out)
- `pending`/`contacted` → `approved` (triggers contract creation)
- `pending`/`contacted` → `rejected` / `closed`

**Key Behavior:** The `InquiryController::index` filters out inquiries that already have a contract (`whereDoesntHave('contract')`).

### 5.3 CSV Import (Path D)

**Entry Point:** Contracts page → Import button

**Flow:**
1. Cemetery Admin uploads CSV file
2. System processes each row:
   - Creates or matches client
   - Creates contract with all mapped fields
   - Status: `for_plot_assignment` (if no plot_id in CSV)
3. Contracts appear in Assign Plot page for plot assignment

---

## 6. Contract Lifecycle

### Status Constants (from `app/Models/Contract.php`)

```php
STATUS_DRAFT = 'draft'
STATUS_FOR_PLOT_ASSIGNMENT = 'for_plot_assignment'
STATUS_PERMIT_ISSUED = 'permit_issued'
STATUS_RENTAL_COMPUTED = 'rental_computed'
STATUS_PAID = 'paid'
STATUS_PENDING_APPROVAL = 'pending_approval'
STATUS_APPROVED = 'approved'
STATUS_RELEASED = 'released'
STATUS_CANCELLED = 'cancelled'
```

### State Transition Diagram

```
                    ┌──────────────────┐
                    │   for_plot_      │ ← CSV import (no plot)
                    │   assignment     │
                    └────────┬─────────┘
                             │ assign plot
                             ▼
┌──────────┐         ┌──────────────────┐
│  DRAFT   │◄────────│  PERMIT_ISSUED   │
└────┬─────┘         └──────────────────┘
     │                       │
     │ lot_type + ordinance   │
     │ + amount set           │
     ▼                       ▼
┌──────────────────┐         │
│ RENTAL_COMPUTED  │◄────────┘
└────┬─────────────┘
     │
     │ payment recorded
     │ (amount_paid >= total_amount)
     ▼
┌──────────┐
│   PAID   │
└────┬─────┘
     │
     │ "Generate Contract" clicked
     ▼
┌─────────────────────┐
│ PENDING_APPROVAL    │
└────┬────────────────┘
     │
     │ Mayor approves (after Treasurer)
     ▼
┌──────────────┐
│   APPROVED   │
└────┬─────────┘
     │
     │ "Release" or "Finalize" clicked
     ▼
┌──────────────┐
│   RELEASED   │
└──────────────┘

CANCELLED can be set from any status
```

### Valid Transitions (server-enforced)

| Target Status | Can Come From |
|---------------|---------------|
| `for_plot_assignment` | `draft` |
| `draft` | `for_plot_assignment`, `permit_issued`, `rental_computed` |
| `permit_issued` | `draft` |
| `rental_computed` | `draft`, `permit_issued` |
| `paid` | `permit_issued`, `rental_computed` |
| `pending_approval` | `rental_computed`, `paid` |
| `approved` | `pending_approval`, `for_plot_assignment` |
| `released` | `approved` |

### What Triggers Each Transition

| Status Change | Trigger | Location |
|---------------|---------|----------|
| `draft` → `for_plot_assignment` | Import without plot_id | `ImportController` |
| `for_plot_assignment` → `approved` | Plot assigned | `AssignPlotController::assign` |
| `draft` → `rental_computed` | Auto when lot_type + ordinance_period + total_amount present | `ContractController::store/update` |
| `→ paid` | Payment recorded and amount_paid >= total_amount | `PaymentController::store` |
| `paid` → `pending_approval` | "Generate Contract" clicked | `ContractController::generate` |
| `pending_approval` → `approved` | Mayor approves (after Treasurer) | `ContractController::approveMayor` |
| `approved` → `released` | "Release" or "Finalize" clicked | `ContractController::release/finalize` |
| Any → `cancelled` | Cancel action | UNKNOWN / NEEDS VERIFICATION |

### Term Status (computed from dates)

```php
// From Contract::computeTermStatus()
'active'        — within contract term
'expiring_soon' — within 5 months of expiration
'expired'       — past expiration date
'renewed'       — expiration date is more than 1 year past
```

---

## 7. Contract Data Structure

### Contract Table Schema

| Field | Type | Required | Source | Purpose |
|-------|------|----------|--------|---------|
| `id` | string (UUID) | Auto | System | Primary key, format: `ctr-{uuid}` |
| `contract_number` | string | Auto | System | Format: `HMC-2026-{random 4-digit}` |
| `client_id` | string (FK) | Yes | Client | Contract owner/lessee |
| `plot_id` | string (FK) | No | Plot | Assigned cemetery plot |
| `space_number` | string | No | Form | Apartment stack space number |
| `inquiry_id` | string (FK) | No | Inquiry | Link to originating inquiry |
| ~~`pre_need_plan_id`~~ | � | � | **Dropped** (column never fillable; table removed) |
| ~~`columbary_niche_id`~~ | � | � | **Dropped** (column never fillable; table removed) |
| `contract_date` | date | Yes | Form | Date contract created |
| `contract_type` | enum | Yes | Form | `new` or `renewal` |
| `commencement_date` | date | Yes | Form | Rental start date |
| `expiration_date` | date | Yes | Form/Calc | Rental end date (default: +10 years) |
| `total_amount` | decimal(12,2) | Yes | Calc | Total rental amount |
| `payment_type` | enum | Yes | Form | `cash` or `installment` |
| `ordinance_period` | enum | Yes | Form | `pre_2002`, `2002_2013`, or `2013_present` |
| `lot_type` | enum | Yes | Form | `individual` or `family` |
| `lot_view` | string | No | Form | `single`, `apartment`, or `ground` |
| `lot_area` | decimal(10,2) | No | Form | Area in square meters |
| `dimension` | string | No | Form | e.g., "1m x 2m" |
| `lot_count` | integer | Yes | Form | Number of lots (1-5), default: 1 |
| `location` | string | Yes | Form | Physical location text |
| `deceased_name_new` | string | Yes | Form | Name of person to be interred |
| `deceased_name_old` | string | No | Form | Previous occupant (renewal) |
| `died_on_new` | date | No | Form | Date of death (new) |
| `died_on_old` | date | No | Form | Date of death (old) |
| `born_on_new` | date | No | Form | Date of birth (new) |
| `status` | enum | Yes | System | Contract lifecycle status |
| `term_status` | string | Auto | System | `active`, `expiring_soon`, `expired`, `renewed` |
| `prepared_by` | string (FK) | No | Form | Cemetery Admin staff user ID |
| `prepared_by_name` | string | No | Form | Free-text preparer name |
| `prepared_by_title` | string | No | Form | Preparer title |
| `approved_by_superadmin_at` | datetime | No | System | Super admin approval timestamp |
| `approved_by_treasurer_at` | datetime | No | Action | Treasurer signature timestamp |
| `approved_by_mayor_at` | datetime | No | Action | Mayor signature timestamp |
| `death_certificate_number` | string | No | Form | Death certificate reference |
| `af_51_number` | string | No | Form/Payment | AF-51 form number |
| `af_51_date` | date | No | Form/Payment | AF-51 form date |
| `amount_paid` | decimal(12,2) | Auto | System | Sum of payments |
| `balance_remaining` | decimal(12,2) | Auto | System | total_amount - amount_paid |
| `or_number` | string | No | Form | Official Receipt number |
| `date_paid` | date | No | Form | Date of payment |
| `collected_by` | string | No | Form | Cashier/Cemetery Admin name |

### Important Relationships

```
Contract
  ├── belongsTo Client (client_id)
  ├── belongsTo Plot (plot_id)
  ├── belongsTo Inquiry (inquiry_id)
  ├── belongsTo User as preparedBy (prepared_by)
  ├── hasMany Payments
  ├── hasMany Burials
  ├── hasMany InstallmentSchedules
  ├── hasOne DeceasedRecord
  └── hasOne BurialPermit
```

---

## 8. Payment Flow

### End-to-End Payment Process

```
Contract (status: rental_computed or paid or pending_approval)
        │
        ▼
Payments Page (Cemetery Admin → Payments)
        │
        ▼
Record Payment
  - contract_id
  - amount
  - payment_method (cash/installment)
  - receipt_number (OR number)
  - af_51_number
        │
        ▼
PaymentController::store
  - Creates Payment record
  - Refreshes contract payment totals
  - Allocates to installment schedules (if installment)
  - If amount_paid >= total_amount → status → paid
        │
        ▼
Contract updated
  - amount_paid: sum(payments.amount)
  - balance_remaining: total_amount - amount_paid
  - status: paid (if fully paid)
```

### Payment Fields

| Field | Type | Source | Purpose |
|-------|------|--------|---------|
| `id` | string (UUID) | Auto | Primary key, format: `pay-{uuid}` |
| `contract_id` | string (FK) | Form | Associated contract |
| `amount` | decimal(12,2) | Form | Payment amount |
| `payment_date` | date | Auto (now) | Date of payment |
| `payment_method` | string | Form | `cash` or `installment` |
| `receipt_number` | string | Form | OR number, format: `OR-2026-{random}` |
| `af_51_number` | string | No | AF-51 form number |
| `collected_by` | string (FK) | Auto | Cemetery Admin user who recorded payment |
| `notes` | text | No | Additional notes |

### Installment Allocation Logic

```php
// From PaymentController::allocateToInstallmentSchedules()
- Gets unpaid/partial schedules ordered by due_date
- Allocates payment to oldest unpaid first
- Marks schedule as 'paid' if amount_paid >= amount_due
- Marks schedule as 'partial' if partially paid
```

### Payment Status Flow

```
Contract (rental_computed)
    │
    │ Record payment
    ▼
Payment created
    │
    │ Refresh contract totals
    ▼
Contract.amount_paid updated
    │
    │ If amount_paid >= total_amount
    ▼
Contract.status → paid
```

---

## 9. Term Calculation

### Default Term

- **Duration:** 10 years from commencement_date
- **Commencement:** Usually today or payment date
- **Expiration:** commencement_date + 10 years

### Calculation Logic

```php
// From ContractController::store()
$commencementDate = $data['commencement_date'] ?? now()->toDateString();
$contract->expiration_date = Carbon::parse($commencementDate)->addYears(10)->toDateString();
```

### Renewal Term Calculation

```php
// From ContractController::renew()
$newCommencement = $contract->expiration_date; // Extends from previous expiration
$newExpiration = Carbon::parse($newCommencement)->addYears(10)->toDateString();
```

### Term Status Computation

```php
// From Contract::computeTermStatus()
$now = Carbon::now();
$expiresAt = $this->expiration_date;

if ($now->gt($expiresAt->copy()->addYear())) {
    $status = 'renewed';      // More than 1 year past expiration
} elseif ($now->gt($expiresAt)) {
    $status = 'expired';      // Past expiration
} elseif ($now->copy()->addMonths(5)->gte($expiresAt)) {
    $status = 'expiring_soon'; // Within 5 months
} else {
    $status = 'active';       // Within term
}
```

---

## 10. Plot Assignment

### Assign Plot Page

**Entry Point:** Cemetery Admin → Assign Plot (`/cemetery-admin/assign-plot`)

**Purpose:** Assign plots to imported legacy contracts that have `plot_id = null`

**Page:** `ContractWorkspace.tsx` (the standalone Plot Assignment page was removed)

**Flow:**

1. Page loads contracts with `plot_id = null` from API
   - API: `GET /api/assign-plot`
   - Controller: `AssignPlotController::index`
   - Query: `Contract::whereNull('plot_id')`

2. Cemetery Admin searches/filters contracts by:
   - Contract number
   - OR number
   - Location
   - Deceased name
   - Client name

3. Cemetery Admin clicks "Assign Plot" button on a contract
   - Opens PlotPickerModal with available plots

4. Cemetery Admin selects a plot from the map
   - API: `POST /api/assign-plot/{contract_id}/assign`
   - Controller: `AssignPlotController::assign`

5. Backend validation:
   - Contract must not already have a plot
   - Plot must exist and not be full (`computed_status !== 'full'`)
   - Plot must not be soft-deleted

6. On success:
   - Contract.plot_id is updated
   - If contract was `for_plot_assignment` → status changes to `approved`
   - Activity log recorded

### Plot Selection in Contract Creation

When creating/editing a contract, Cemetery Admin can select a plot via:

1. Click "Select Plot" button
2. PlotPickerModal opens with MiniCemeteryMap
3. Available plots shown in green
4. Clicking a plot stages it
5. Plot details auto-fill form fields (lot_type, price, area, dimension)
6. For apartments: stacks shown for space selection

### Server-Side Plot Validation

```php
// From ContractController::store()
if (! empty($data['plot_id'])) {
    $stagedPlot = Plot::find($data['plot_id']);
    if (! $stagedPlot || $stagedPlot->remaining_capacity <= 0) {
        return error: 'PLOT_UNAVAILABLE';
    }
}
```

---

## 11. Contract ↔ Plot Relationship

### How Plot Connects to Contract

```
plots.id ←── contracts.plot_id (foreign key)
```

### Key Concept: Occupancy is Contract-Driven

The plot's status is **NOT** manually set. It is **computed from contracts**:

```php
// From ContractObserver::recomputePlotStatus()
$occupyingCount = Contract::query()
    ->where('plot_id', $plot->id)
    ->whereNotIn('status', [
        Contract::STATUS_DRAFT,
        Contract::STATUS_CANCELLED,
    ])
    ->count();

if ($occupyingCount === 0) {
    $status = 'available';
} elseif ($occupyingCount >= $plot->capacity) {
    $status = 'full';
} else {
    $status = 'occupied';
}
```

### Multiple Contracts per Plot

A single plot can have **multiple contracts**:

```
Plot A-001 (capacity: 5)
  ├── Contract 1 (deceased: Maria Dela Cruz)
  ├── Contract 2 (deceased: Juan Dela Cruz)
  └── Contract 3 (deceased: Pedro Dela Cruz)
```

**Rules:**
- Each contract represents one burial space
- Plot remains "available" until `occupyingCount >= capacity`
- Plot becomes "full" when capacity reached
- Full plots cannot accept new contracts

### Plot Status Computation

```
computed_status = 
  if (occupyingContracts count == 0) → 'available'
  if (occupyingContracts count >= capacity) → 'full'
  else → 'occupied'
```

**Excluded from occupancy count:**
- `draft` status contracts
- `cancelled` status contracts
- `for_plot_assignment` status contracts

---

## 12. Plot Occupancy and Capacity

### Source of Truth

**Occupancy is computed from contracts, not from `plots.status` column.**

The `plots.status` column is a **denormalized cache** that may be stale. The authoritative source is:

```php
// From Plot::getComputedStatusAttribute()
$count = $this->occupyingContracts()->count();
```

### Occupancy Calculation

```
Plot.capacity (e.g., 5)
    │
    ▼
Count of occupyingContracts (non-draft, non-cancelled)
    │
    ├─ 0 → 'available'
    ├─ 1..capacity-1 → 'occupied'
    └─ >= capacity → 'full'
```

### How Plot Becomes Partially Occupied

```
1. Contract created with plot_id = A-001
2. ContractObserver fires
3. occupyingContracts count = 1
4. Plot.capacity = 5
5. computed_status = 'occupied' (1 < 5)
```

### How Plot Becomes Full

```
5 contracts assigned to plot with capacity=5
    │
    ▼
occupyingContracts count = 5
    │
    ▼
computed_status = 'full' (5 >= 5)
    │
    ▼
No new contracts can be assigned to this plot
```

### Preventing Assignment to Full Plots

```php
// From AssignPlotController::assign()
if ($plot->computed_status === 'full') {
    return error: "Plot #{$plot->plot_number} is already at full capacity.";
}

// From ContractController::store()
if ($stagedPlot->remaining_capacity <= 0) {
    return error: 'PLOT_UNAVAILABLE';
}
```

### Apartment Stacks (Special Case)

For apartment plots, occupancy is tracked at the **stack level**:

```
Apartment Plot APT-01
  ├── Stack 1 (space_number: APT-01-01, capacity: 8)
  ├── Stack 2 (space_number: APT-01-02, capacity: 8)
  └── Stack 3 (space_number: APT-01-03, capacity: 8)
```

Each stack is an assignable unit with its own capacity.

---

## 13. Deceased / Interment Data

### Where Deceased Information is Stored

**Primary storage:** `deceased_records` table (via `DeceasedRecord` model)

**Secondary storage (denormalized):** `contracts.deceased_name_new`, `contracts.deceased_name_old`

### How Deceased Data Enters the System

1. **From Inquiry:** Auto-mapped via `InquiryToContractMapper::toDeceasedRecord()`
2. **From Contract Creation:** Created in `ContractController::store()` if deceased info provided
3. **From Contract Update:** Updated in `ContractController::update()` via `updateOrCreate()`
4. **From Renewal:** New deceased record created in `ContractController::renew()`

### DeceasedRecord Fields

| Field | Type | Purpose |
|-------|------|---------|
| `id` | string (UUID) | Primary key, format: `dr-{uuid}` |
| `full_name` | string | Computed full name |
| `first_name` | string | First name |
| `last_name` | string | Last name |
| `middle_initial` | string | Middle initial |
| `gender` | string | `male` or `female` |
| `date_of_birth` | date | Birth date |
| `date_of_death` | date | Death date |
| `contract_id` | string (FK) | Associated contract |
| `inquiry_id` | string (FK) | Associated inquiry (if from inquiry) |

### How Deceased Connects to Plot

```
DeceasedRecord
    │
    ├── contract_id → Contract
    │                    │
    │                    └── plot_id → Plot
    │
    └── Plot contains deceased via contract relationship
```

**To find all deceased on a plot:**

```php
// From Plot::getOccupantsListAttribute()
$contracts = $this->occupyingContracts()->with('deceasedRecord')->get();

foreach ($contracts as $contract) {
    $name = $contract->deceasedRecord?->full_name
        ?? $contract->deceased_name_new
        ?? $contract->deceased_name_old
        ?? 'Unknown';
    // ...
}
```

### Multiple Deceased on Same Plot

When multiple contracts share the same `plot_id`, each has its own DeceasedRecord:

```
Plot A-001
  ├── Contract 1 → DeceasedRecord (Maria Dela Cruz)
  ├── Contract 2 → DeceasedRecord (Juan Dela Cruz)
  └── Contract 3 → DeceasedRecord (Pedro Dela Cruz)
```

### Printing: Collecting Deceased Names for Same Plot

```php
// From ContractController::printContract()
$siblingContracts = Contract::where('plot_id', $contract->plot_id)
    ->where('id', '!=', $contract->id)
    ->with('deceasedRecord')
    ->get();

foreach ($siblingContracts as $sibling) {
    $name = $sibling->deceasedRecord?->full_name ?? $sibling->deceased_name_new;
    if ($name) {
        $existingDeceasedNames[] = $name;
    }
}
```

---

## 14. Approval Workflow

### Wet-Signature Process

The approval is a **physical paper-based process** recorded in the system:

```
1. Cemetery Admin generates and prints contract (MTO.F.004)
2. Informant signs printed contract
3. Treasurer verifies payment and signs
4. Mayor reviews and signs
5. Cemetery Admin records signatures in system
```

### Recording Approvals

**Step 1: Treasurer Approval**
- Action: Cemetery Admin clicks "Verify Treasurer" button
- API: `POST /api/contracts/{id}/approve-treasurer`
- Effect: Sets `approved_by_treasurer_at` timestamp
- Notification: Client notified (`ContractApproved` with 'treasurer')
- No status change (can be recorded at any lifecycle stage)

**Step 2: Mayor Approval**
- Action: Cemetery Admin clicks "Verify Mayor" button
- API: `POST /api/contracts/{id}/approve-mayor`
- Prerequisite: Treasurer must be verified first
- Effect: Sets `approved_by_mayor_at` timestamp
- Status change: If contract is `pending_approval` → `approved`
- Notification: Client notified (`ContractApproved` with 'mayor')

### Status Transitions

```
pending_approval
    │
    │ Treasurer verifies
    ▼
approved_by_treasurer_at set
    │
    │ Mayor verifies
    ▼
approved_by_mayor_at set
    │
    │ If status is pending_approval
    ▼
status → approved
```

### Important: Approval Can Be Recorded at Any Stage

The system allows recording approval timestamps even if the contract hasn't reached `pending_approval` yet. This supports the real-world scenario where the physical contract is signed before the system status catches up.

```php
// From ContractController::approveTreasurer()
// The Cemetery Admin physically carries the printed contract to the Treasurer's office;
// this records that the wet signature was seen, from any lifecycle status.
$contract->update(['approved_by_treasurer_at' => now()]);
```

---

## 15. Contract Printing

### Print Flow

```
Contract (status: pending_approval or later)
    │
    │ Cemetery Admin clicks "Print Preview"
    ▼
GET /api/contracts/{id}/preview
    │
    │ Generates HTML with Blade template
    ▼
Browser opens print preview
    │
    │ Cemetery Admin clicks "Print" button
    ▼
window.print() → PDF/Physical print
```

### Print Template

**Template:** `resources/views/contracts/print/individual.blade.php`

**Format:** MTO.F.004 — Municipal Cemetery Lot Rental Contract (legal-size 8.5x13)

**Data Sources:**

| Section | Data Source |
|---------|-------------|
| Contract Number | `contracts.contract_number` |
| Contract Date | `contracts.contract_date` |
| Client/Owner | `clients.full_name`, `clients.address` |
| Plot Number | `plots.plot_number` |
| Section | `plots.section` |
| Location | `contracts.location` or `plots.location` |
| Lot Type | `contracts.lot_type` (individual/family) |
| Lot Area | `contracts.lot_area` |
| Dimension | `contracts.dimension` |
| Deceased Name (New) | `deceased_records.full_name` or `contracts.deceased_name_new` |
| Deceased Name (Old) | Sibling contracts' deceased + `contracts.deceased_name_old` |
| Commencement | `contracts.commencement_date` |
| Expiration | `contracts.expiration_date` |
| Total Amount | `contracts.total_amount` |
| Payment Type | `contracts.payment_type` |
| Amount Paid | `contracts.amount_paid` |
| Balance | `contracts.balance_remaining` |
| Ordinance Period | `contracts.ordinance_period` |
| Prepared By | `contracts.prepared_by_name` or `users.full_name` |
| Treasurer | Editable in print preview |
| Mayor | Editable in print preview |

### Print Preview Features

- Toolbar with "Print" and "Close" buttons
- "Edit Names" panel to override signatory names
- Signatories are editable client-side before printing

### PDF Download

```php
// From ContractController::printContract()
$pdf = Pdf::loadHTML($html)
    ->setPaper([0, 0, 8.5 * 72, 13 * 72], 'portrait')
    ->setOptions([...]);

return $pdf->download("MTO.F.004-{$contract->contract_number}.pdf");
```

---

## 16. Contract Renewal

### Renewal Flow

```
Contract (status: approved or released)
    │
    │ Cemetery Admin clicks "Renew" button
    ▼
Renewal Modal opens
    │
    │ Options:
    │ - Renewal only (no new deceased)
    │ - Renewal + add new deceased
    ▼
POST /api/contracts/{id}/renew
    │
    │ Backend processing:
    │ 1. Move current new deceased to old
    │ 2. If add_deceased: create new deceased record
    │ 3. Extend term: expiration_date → +10 years from old expiration
    │ 4. Set status → approved
    │ 5. Set term_status → active
    ▼
Contract renewed
```

### Renewal Payload

```json
{
    "add_deceased": true|false,
    "deceased_first_name": "...",  // required if add_deceased
    "deceased_last_name": "...",   // required if add_deceased
    "deceased_middle_initial": "...",
    "deceased_gender": "...",
    "deceased_date_of_birth": "...",
    "deceased_date_of_death": "..."  // required if add_deceased
}
```

### Backend Logic

```php
// From ContractController::renew()

// 1. Move current new deceased to old
$contract->deceased_name_old = $contract->deceased_name_new
    ? ($contract->deceased_name_old
        ? $contract->deceased_name_old.', '.$contract->deceased_name_new
        : $contract->deceased_name_new)
    : $contract->deceased_name_old;

// 2. If adding new deceased
if ($validated['add_deceased'] && $validated['deceased_last_name']) {
    // Create DeceasedRecord
    // Set contract.deceased_name_new to new name
} else {
    // Renewal only - clear new deceased fields
    $contract->deceased_name_new = null;
}

// 3. Extend term
$newCommencement = $contract->expiration_date;
$newExpiration = Carbon::parse($newCommencement)->addYears(10);

// 4. Update contract
$contract->contract_type = 'renewal';
$contract->commencement_date = $newCommencement;
$contract->expiration_date = $newExpiration;
$contract->status = Contract::STATUS_APPROVED;
$contract->term_status = 'active';
```

### Renewal + Capacity Check

**Current Implementation:** The renewal endpoint does **NOT** check plot capacity before adding a new deceased.

```php
// From ContractController::renew()
// No capacity check exists here
// This is a potential issue if plot is already full
```

**Risk:** If a plot is at capacity and a renewal adds another deceased, the plot could exceed its capacity.

**Recommendation:** Add capacity validation before allowing renewal with new deceased.

---

## 17. Contracts Page

### Main Table Columns

| Column | Data Source | Purpose |
|--------|-------------|---------|
| Status | `contract.status` | Visual badge showing lifecycle stage |
| Contract # | `contract.contract_number` | Unique identifier |
| Person/Client | `client.full_name`, `client.contact_number` | Owner information |
| Plot | `plot.plot_number`, `plot.section` | Cemetery location |
| Cemetery | `plot.cemetery_id` → CemeteryMap | Which cemetery |
| Financial | `total_amount`, `amount_paid`, `balance_remaining` | Payment status |
| Term | `commencement_date`, `expiration_date`, `term_status` | Lease period |
| Approvals | `approved_by_treasurer_at`, `approved_by_mayor_at` | Signature status |
| Actions | Various buttons | Available operations |

### Status Tabs

| Tab | Filter |
|-----|--------|
| All | Everything |
| Inquiry | Inquiries without contracts |
| Processing | Contracts not yet approved/released |
| Approved | Approved + released contracts |

### Available Actions by Status

| Status | Available Actions |
|--------|-------------------|
| `draft` | Edit, Delete, Print Preview |
| `rental_computed` | Edit, Record Payment, Print Preview |
| `paid` | Edit, Generate Contract, Print Preview |
| `pending_approval` | Print Preview, Verify Treasurer, Verify Mayor |
| `approved` | Print Preview, Renew, Finalize/Release |
| `released` | Print Preview, Renew |
| `for_plot_assignment` | Edit, Assign Plot, Print Preview |

### Inquiry Row Actions

- **Create Contract:** Navigates to `/cemetery-admin/contracts/create?inquiry_id={id}`
- **Delete:** Removes inquiry

---

## 18. Assign Plot Page

### Page Purpose

Assign cemetery plots to **imported legacy contracts** that were created without a plot assignment (status: `for_plot_assignment`).

### API Endpoints

| Action | Endpoint | Method |
|--------|----------|--------|
| List unassigned contracts | `GET /api/assign-plot` | GET |
| Assign plot | `POST /api/assign-plot/{contract_id}/assign` | POST |

### AssignPlotController::index

```php
// Returns contracts where plot_id IS NULL
$query = Contract::with(['client', 'deceasedRecord'])
    ->whereNull('plot_id')
    ->orderByDesc('created_at');
```

### AssignPlotController::assign

```php
// Validation:
// 1. Contract must not have plot_id
// 2. Plot must exist
// 3. Plot computed_status must not be 'full'
// 4. Plot must not be soft-deleted

// Action:
$contract->update(['plot_id' => $plot->id]);

// If contract was for_plot_assignment → approve it
if ($contract->status === Contract::STATUS_FOR_PLOT_ASSIGNMENT) {
    $contract->markApproved();
}
```

### Plot Selection

Uses `PlotPickerModal` component:
- Shows MiniCemeteryMap
- Available plots highlighted in green
- Full plots shown but not selectable
- Clicking a plot assigns it to the contract

---

## 19. Reports

### Reports Page

**Entry Point:** Cemetery Admin → Reports (`/cemetery-admin/reports`)

**API:** `GET /api/dashboard`

**Data Displayed:**
- Charts and visualizations (recharts)
- Date-range filtered analytics
- Summary statistics

**Reports may include:**
- Total contracts by status
- Revenue summaries
- Occupancy rates
- Burial statistics
- Payment collection trends

### Data Sources

Reports consume the same underlying data as other modules:
- Contracts
- Payments
- Burials
- Plots

### Print Support

Reports can be printed via `window.print()`.

---

## 20. Database Relationships

### Entity Relationship Diagram

```
┌──────────────┐
│    Users     │
└──────┬───────┘
       │ hasMany
       ▼
┌──────────────┐    ┌──────────────┐
│   Clients    │◄───│  Contracts   │
└──────────────┘    └──────┬───────┘
                           │
          ┌────────────────┼────────────────┐
          │                │                │
          ▼                ▼                ▼
   ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
   │    Plots     │ │   Payments   │ │  Burials     │
   └──────────────┘ └──────────────┘ └──────────────┘
          │
          ▼
   ┌──────────────┐
   │ Inquiries    │
   └──────────────┘
          │
          ▼
   ┌──────────────┐
   │DeceasedRecs  │
   └──────────────┘
```

### Key Foreign Keys

| Table | Column | References |
|-------|--------|------------|
| `contracts` | `client_id` | `clients.id` |
| `contracts` | `plot_id` | `plots.id` |
| `contracts` | `inquiry_id` | `inquiries.id` |
| `contracts` | `prepared_by` | `users.id` |
| `payments` | `contract_id` | `contracts.id` |
| `burials` | `plot_id` | `plots.id` |
| `burials` | `contract_id` | `contracts.id` |
| `deceased_records` | `contract_id` | `contracts.id` |
| `deceased_records` | `inquiry_id` | `inquiries.id` |
| `installment_schedules` | `contract_id` | `contracts.id` |
| `burial_permits` | `contract_id` | `contracts.id` |
| `inquiries` | `client_id` | `clients.id` |
| `inquiries` | `plot_id` | `plots.id` |

---

## 21. API / Controller / Service Flow

### Contract Creation Flow

```
POST /api/contracts
    │
    ▼
ContractController::store()
    │
    ├── Validate input (StoreContractRequest)
    ├── Check plot availability
    ├── Create Contract record
    ├── Compute term status
    ├── Auto-transition to rental_computed (if conditions met)
    ├── Create installment schedules (if installment)
    ├── Create DeceasedRecord (if deceased info)
    ├── Link to inquiry (if from inquiry)
    └── Return contract with relations
```

### Payment Recording Flow

```
POST /api/payments
    │
    ▼
PaymentController::store()
    │
    ├── Validate input
    ├── Check contract status
    ├── Create Payment record
    ├── Refresh contract payment totals
    ├── Allocate to installment schedules
    ├── Check if fully paid → markPaid()
    └── Notify client
```

### Plot Assignment Flow

```
POST /api/assign-plot/{contract_id}/assign
    │
    ▼
AssignPlotController::assign()
    │
    ├── Find contract
    ├── Validate no existing plot
    ├── Find plot
    ├── Validate plot not full
    ├── Update contract.plot_id
    ├── If for_plot_assignment → markApproved()
    └── Return updated contract
```

### Approval Flow

```
POST /api/contracts/{id}/approve-treasurer
    │
    ▼
ContractController::approveTreasurer()
    │
    ├── Set approved_by_treasurer_at
    └── Notify client

POST /api/contracts/{id}/approve-mayor
    │
    ▼
ContractController::approveMayor()
    │
    ├── Validate treasurer approved first
    ├── Set approved_by_mayor_at
    ├── If pending_approval → markApproved()
    └── Notify client
```

### Release/Finalize Flow

```
POST /api/contracts/{id}/finalize
    │
    ▼
ContractController::finalize()
    │
    ├── Validate both approvals present
    ├── Create Burial record in Deceased Records
    ├── Copy contract data to burial
    └── Set contract status → released
```

---

## 22. Complete Example Transaction

### Scenario

**Client:** Juan Dela Cruz
**Deceased:** Maria Dela Cruz
**Plot:** A-001 (capacity: 5)
**Price:** ₱2,000 (individual, 2013_present ordinance)

### Step-by-Step Walkthrough

#### Step 1: Inquiry/Walk-in

**UI:** Cemetery Admin clicks "Create Contract" on Contracts page

**Action:** Navigate to `/cemetery-admin/contracts/create`

**Backend:** `ContractCreateController::index` renders form with clients, plots, cemetery maps

**Database:** No changes yet

**Next:** Fill out contract form

---

#### Step 2: Contract Creation

**UI:** Cemetery Admin fills form:
- Client: Juan Dela Cruz (new or existing)
- Plot: A-001 (selected from map)
- Contract Type: new
- Lot Type: individual
- Deceased: Maria Dela Cruz
- Total Amount: ₱2,000
- Payment Type: cash

**Action:** Submit form

**Backend:** `POST /api/contracts`
- Creates Contract (id: `ctr-xxx`, number: `HMC-2026-xxxx`)
- Status: `draft` → auto-transitions to `rental_computed`
- Creates DeceasedRecord (id: `dr-xxx`)

**Database Changes:**
- `contracts`: 1 new record
- `deceased_records`: 1 new record

**Next:** Record payment

---

#### Step 3: Payment

**UI:** Cemetery Admin navigates to Payments page, records payment

**Action:** `POST /api/payments`

**Backend:** `PaymentController::store`
- Creates Payment (id: `pay-xxx`)
- Amount: ₱2,000
- Receipt: OR-2026-xxxxx

**Database Changes:**
- `payments`: 1 new record
- `contracts.amount_paid`: 0 → 2,000
- `contracts.balance_remaining`: 2,000 → 0
- `contracts.status`: `rental_computed` → `paid`

**Next:** Generate contract for approval

---

#### Step 4: Generate Contract

**UI:** Cemetery Admin opens contract preview, clicks "Generate Contract"

**Action:** `POST /api/contracts/{id}/generate`

**Backend:** `ContractController::generate`
- Copies AF-51 data from payment
- Status: `paid` → `pending_approval`
- Enables print button

**Database Changes:**
- `contracts.status`: `paid` → `pending_approval`
- `contracts.af_51_number`: updated from payment

**Next:** Print and get approvals

---

#### Step 5: Print Contract

**UI:** Cemetery Admin clicks "Print Preview"

**Action:** `GET /api/contracts/{id}/preview`

**Backend:** `ContractController::previewContract`
- Renders Blade template with contract data
- Includes deceased names from sibling contracts
- Returns HTML with print toolbar

**Database Changes:** None (read-only)

**Next:** Physical signing process

---

#### Step 6: Treasurer Approval

**UI:** Cemetery Admin clicks "Verify Treasurer" button

**Action:** `POST /api/contracts/{id}/approve-treasurer`

**Backend:** `ContractController::approveTreasurer`
- Sets `approved_by_treasurer_at` timestamp
- Notifies client

**Database Changes:**
- `contracts.approved_by_treasurer_at`: null → now()

**Next:** Get Mayor approval

---

#### Step 7: Mayor Approval

**UI:** Cemetery Admin clicks "Verify Mayor" button (enabled after Treasurer)

**Action:** `POST /api/contracts/{id}/approve-mayor`

**Backend:** `ContractController::approveMayor`
- Sets `approved_by_mayor_at` timestamp
- Status: `pending_approval` → `approved`
- Notifies client

**Database Changes:**
- `contracts.approved_by_mayor_at`: null → now()
- `contracts.status`: `pending_approval` → `approved`

**Next:** Finalize/Release

---

#### Step 8: Finalize/Release

**UI:** Cemetery Admin clicks "Finalize" button

**Action:** `POST /api/contracts/{id}/finalize`

**Backend:** `ContractController::finalize`
- Creates Burial record in Deceased Records
- Copies contract data to burial
- Status: `approved` → `released`

**Database Changes:**
- `burials`: 1 new record
- `contracts.status`: `approved` → `released`

**Next:** Active cemetery record

---

#### Step 9: Active Cemetery Record

**Result:**
- Contract is `released`
- Plot A-001: `computed_status` = `occupied` (1/5 capacity)
- Deceased Maria Dela Cruz shown on cemetery map
- Term: 10 years from commencement
- Term status: `active`

**Next:** Monitor for renewal

---

#### Step 10: Renewal

**UI:** Cemetery Admin clicks "Renew" button on released contract

**Action:** `POST /api/contracts/{id}/renew`

**Payload:**
```json
{
    "add_deceased": true,
    "deceased_first_name": "Juan",
    "deceased_last_name": "Dela Cruz",
    "deceased_date_of_death": "2036-01-15"
}
```

**Backend:** `ContractController::renew`
- Moves Maria to `deceased_name_old`
- Creates new DeceasedRecord for Juan
- Extends term: old expiration → +10 years
- Status: `approved`
- Term status: `active`

**Database Changes:**
- `contracts.deceased_name_old`: null → "Maria Dela Cruz"
- `contracts.deceased_name_new`: null → "Juan Dela Cruz"
- `contracts.commencement_date`: old expiration
- `contracts.expiration_date`: +10 years
- `contracts.contract_type`: `new` → `renewal`
- `deceased_records`: 1 new record

**Result:**
- Plot A-001: `computed_status` = `occupied` (2/5 capacity)
- Two deceased persons on same plot
- New 10-year term active

---

## 23. Current Scattered / Confusing Functionality

### Problem 1: Contract Creation Split Across Multiple Pages

**Current Location:** 
- `/cemetery-admin/contracts/create` (ContractCreatePage)
- ContractsPage modal (editing)

**Current Behavior:**
- New contracts created via dedicated page
- Editing happens in modal on ContractsPage
- Different UI patterns for same data

**Why Confusing:** Users must know which page to use for creation vs editing.

**Expected Logical Flow:** Single interface for contract management.

**Suggested Future Improvement:** Unify contract creation and editing in one interface.

---

### Problem 2: Plot Assignment Separated from Contract Creation

**Current Location:**
- Contract creation: Optional plot selection
- Assign Plot page: For imported contracts only

**Current Behavior:**
- Walk-in contracts: Plot can be selected during creation
- Imported contracts: Must use separate Assign Plot page
- No clear indication of which contracts need plots

**Why Confusing:** Users may not understand why some contracts appear in Assign Plot but not others.

**Expected Logical Flow:** All unassigned contracts should be visible in one place.

**Suggested Future Improvement:** Add "Unassigned Plot" status to Contracts page with action button.

---

### Problem 3: Approval Can Be Recorded at Any Stage

**Current Location:** ContractController::approveTreasurer/approveMayor

**Current Behavior:**
- Treasurer/Mayor approval can be recorded before contract is `pending_approval`
- Timestamps are set but status doesn't change until `pending_approval`

**Why Confusing:** Users may record approval, then wonder why contract isn't approved.

**Expected Logical Flow:** Approval should only be recordable when contract is ready.

**Suggested Future Improvement:** Disable approval buttons until contract reaches `pending_approval`.

---

### Problem 4: Two Different "Release" Actions

**Current Location:**
- `ContractController::release` (status → released)
- `ContractController::finalize` (creates burial + status → released)

**Current Behavior:**
- `release`: Only changes status
- `finalize`: Creates burial record AND changes status
- Users may use wrong one

**Why Confusing:** Which one should be used? What's the difference?

**Expected Logical Flow:** Single "Finalize" action that does everything.

**Suggested Future Improvement:** Remove `release` action, keep only `finalize`.

---

### Problem 5: Deceased Information Scattered

**Current Location:**
- Contract form: `deceased_name_new`, `deceased_name_old`
- Deceased Records page: `DeceasedRecord` model
- Contract printing: Collects from sibling contracts

**Current Behavior:**
- Deceased info entered in contract form
- Stored in both contracts table AND deceased_records table
- Printing collects from multiple sources

**Why Confusing:** Users may not understand where deceased data lives.

**Expected Logical Flow:** Single source of truth for deceased information.

**Suggested Future Improvement:** Use DeceasedRecord as primary, keep contract fields as reference only.

---

### Problem 6: No Capacity Check on Renewal

**Current Location:** `ContractController::renew`

**Current Behavior:**
- Renewal with new deceased doesn't check plot capacity
- Could exceed plot capacity

**Why Confusing:** System allows adding deceased when plot is full.

**Expected Logical Flow:** Capacity should always be checked.

**Suggested Future Improvement:** Add capacity validation to renewal endpoint.

---

### Problem 7: Term Status Computed vs Stored

**Current Location:** `Contract::computeTermStatus()`

**Current Behavior:**
- Term status is computed from dates
- Stored in `term_status` column
- May be stale if not refreshed

**Why Confusing:** Term status badge may not match actual state.

**Expected Logical Flow:** Term status should always be current.

**Suggested Future Improvement:** Compute term status on every read, don't store.

---

## 24. Missing Workflow Guidance

### Missing Step Indicators

The system lacks visual indicators showing:
- Where user is in the workflow
- What step comes next
- What prerequisites are missing

### Missing "Next Step" Buttons

After certain actions, users must manually navigate to the next step:
- After creating contract → No prompt to record payment
- After recording payment → No prompt to generate contract
- After printing → No prompt to get approvals

### Missing Status Badges

Some statuses don't have clear visual differentiation:
- `draft` vs `rental_computed` vs `paid` look similar
- No progress indicator showing workflow stage

### Missing Prerequisite Validation

Users can attempt actions without required prerequisites:
- Can try to print before generating contract
- Can try to approve before payment recorded

### Missing Contextual Actions

Actions are available regardless of context:
- "Generate Contract" available even when not all fields filled
- "Print" available before contract is ready

### Missing Confirmation Dialogs

Destructive actions lack confirmation:
- Delete contract
- Delete payment
- Cancel contract

### Missing Empty States

Pages show blank when no data:
- No guidance on what to do first
- No call-to-action for next steps

---

## 25. Proposed Future Cemetery Admin Workflow

### Logical Workflow Model

```
┌─────────────────────────────────────────────────────────────────────────┐
│ STEP 1: Client Intake                                                   │
│ - Find existing client OR create new                                    │
│ - Record contact information                                           │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STEP 2: Contract Creation                                               │
│ - Select client                                                         │
│ - Select plot (or mark for later assignment)                            │
│ - Enter deceased information                                            │
│ - Set contract type (new/renewal)                                       │
│ - Set ordinance period                                                  │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STEP 3: Payment                                                         │
│ - Record payment amount                                                 │
│ - Enter OR number                                                       │
│ - Enter AF-51 number                                                    │
│ - System computes total if installment                                  │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STEP 4: Review & Generate                                               │
│ - Review all contract details                                           │
│ - Generate printable contract                                           │
│ - Print MTO.F.004                                                       │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STEP 5: Approval                                                        │
│ - Informant signs                                                       │
│ - Treasurer verifies and signs                                          │
│ - Mayor reviews and signs                                               │
│ - Cemetery Admin records all signatures in system                                  │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STEP 6: Finalize                                                        │
│ - Create burial record in Deceased Records                              │
│ - Mark contract as released                                             │
│ - Plot status updates to occupied/full                                  │
│ - Deceased appears on cemetery map                                      │
└─────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ ACTIVE CEMETERY RECORD                                                  │
│ - Contract contributes to plot occupancy                                │
│ - Term tracked (10 years)                                               │
│ - Can be renewed when expiring                                          │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 26. Recommended Cemetery Admin User Journey

### "I have a customer in front of me. What do I do?"

#### Scenario A: New Walk-in Customer

1. **Find or create client**
   - Go to Contracts page
   - Click "Create Contract"
   - Search for existing client or create new one

2. **Determine inquiry status**
   - Is this from an existing inquiry? Check Inquiries page
   - If yes, click "Create Contract" from inquiry row
   - If no, proceed with walk-in creation

3. **Create contract**
   - Fill client information
   - Select plot from map (or skip for later assignment)
   - Enter deceased information
   - Set contract type: new
   - Select ordinance period
   - System auto-computes total amount

4. **Record payment**
   - Go to Payments page
   - Select contract
   - Enter amount, OR number, AF-51 number
   - Submit payment

5. **Generate contract**
   - Go back to Contracts page
   - Open contract preview
   - Click "Generate Contract"
   - Print MTO.F.004

6. **Get approvals**
   - Give printed contract to informant to sign
   - Take to Treasurer for verification
   - Take to Mayor for approval
   - Return to system and record each signature

7. **Finalize**
   - Click "Finalize" button
   - Burial record created
   - Contract marked as released
   - Plot status updated

8. **Done!**
   - Active cemetery record created
   - Deceased appears on map
   - Term tracked for renewal

#### Scenario B: Renewal Customer

1. **Find existing contract**
   - Go to Contracts page
   - Search by client name or contract number
   - Click on contract to open

2. **Check eligibility**
   - Contract must be `approved` or `released`
   - Term must be expiring or expired

3. **Renew contract**
   - Click "Renew" button
   - Choose: renewal only OR renewal + new deceased
   - If new deceased: enter information
   - Submit renewal

4. **Print renewed contract**
   - Open contract preview
   - Print updated MTO.F.004

5. **Get approvals (if needed)**
   - Follow same approval process

6. **Done!**
   - Contract extended 10 years
   - New deceased added (if applicable)
   - Plot occupancy updated

---

## 27. Known Issues / Uncertainties

### Issue 1: for_plot_assignment Status Handling

The `for_plot_assignment` status was added via migration but its exact trigger conditions are unclear:

```php
// From migration: 2026_10_01_000012_create_contracts_table.php (for_plot_assignment status value folded in)
// Adds 'for_plot_assignment' to the enum
```

**Uncertainty:** When exactly is this status set? Only during CSV import?

### Issue 2: Documents Page (resolved)

`/cemetery-admin/documents` now redirects to the Reports Center contract report
(`routes/web.php:149`); the former `Admin/DocumentsPage` render was removed.

```php
// Former route, since replaced by a redirect to cemetery-admin.reports:
Route::get('/documents', fn () => Inertia::render('Admin/DocumentsPage'))
    ->middleware('feature_for_role:contracts')->name('cemetery-admin.documents');
```

### Issue 3: Lot Ledger Controller — RESOLVED (removed)

The Lot Rental Ledger (`LotLedgerController`, `/api/lot-ledger`, `Admin/PaymentsPage`) was a second UI over the `burials` table. It has been removed; `burials` rows are written by contract finalization and read by the public map and Reports.

### Issue 4: Pre-need Plans and Columbary Niches — RESOLVED (removed)

`pre_need_plans` / `columbary_niches` were only ever written by `ReserveController::store()`, and neither id was in `Contract::$fillable`, so the reservation never actually persisted its resource. The whole `/reserve` flow, both pages and both tables (plus `contracts.pre_need_plan_id` / `contracts.columbary_niche_id`) are removed by `database/migrations/2026_10_01_000038_drop_retired_feature_tables.php`.

### Issue 5: Burial Permit vs Deceased Records

There are two systems for deceased information:
1. `deceased_records` table (linked to contracts)
2. `burials` table (linked to plots and contracts)

**Uncertainty:** What's the difference? When is each used?

---

## 28. Files and Code References

### Backend Files

| Feature | Controller | Model | Service | Migration |
|---------|-----------|-------|---------|-----------|
| Contract CRUD | `app/Http/Controllers/Api/ContractController.php` | `app/Models/Contract.php` | — | `database/migrations/2026_10_01_000012_create_contracts_table.php` |
| Contract Create Page | `app/Http/Controllers/ContractCreateController.php` | — | — | — |
| Contract Edit Page | `app/Http/Controllers/ContractEditController.php` | — | — | — |
| Payment Recording | `app/Http/Controllers/Api/PaymentController.php` | `app/Models/Payment.php` | — | `database/migrations/2026_10_01_000014_create_payments_table.php` |
| Inquiry Management | `app/Http/Controllers/Api/InquiryController.php` | `app/Models/Inquiry.php` | `app/Services/InquiryToContractMapper.php` | `database/migrations/2026_10_01_000007_create_inquiries_table.php` |
| Plot Assignment | `app/Http/Controllers/Api/AssignPlotController.php` | `app/Models/Plot.php` | — | `database/migrations/2026_10_01_000006_create_plots_table.php` |
| Burial Scheduling | `app/Http/Controllers/Api/BurialController.php` | `app/Models/Burial.php` | — | `database/migrations/2026_10_01_000013_create_burials_table.php` |
| Deceased Records | `app/Http/Controllers/Api/DeceasedRecordController.php` | `app/Models\DeceasedRecord.php` | — | `database/migrations/2026_10_01_000027_create_deceased_records_table.php` |
| Ordinance Fees | `app/Http/Controllers/Api/OrdinanceController.php` | — | `app/Services/RentalComputationService.php` | `database/migrations/2026_10_01_000002_create_ordinances_table.php` |
| Plot Observer | `app/Observers/ContractObserver.php` | — | — | — |
| Plot Observer | `app/Observers/PlotObserver.php` | — | — | — |

### Frontend Files

| Feature | Page | Component |
|---------|------|-----------|
| Contracts Management | `resources/js/Pages/Admin/ContractsPage.tsx` | — |
| Contract Creation | `resources/js/Pages/Admin/ContractCreatePage.tsx` | `PlotPickerModal`, `MiniCemeteryMap` |
| Contract Edit | `resources/js/Pages/Admin/ContractEditPage.tsx` | `PlotPickerModal`, `MiniCemeteryMap` |
| Assign Plot | `resources/js/Components/Contracts/ContractWorkspace.tsx` | `PlotPickerModal` |
| Payments | `resources/js/Components/Contracts/RecordPaymentModal.tsx` | — |
| Inquiries | `resources/js/Pages/Admin/ContractsPage.tsx` | — |
| Burial Scheduling | (retired — contract finalization writes the burial record) | — |
| Deceased Records | `resources/js/Pages/Admin/ContractsPage.tsx` | `DeceasedRecordsContent` |
| Reports | `resources/js/Pages/Admin/ReportsPage.tsx` | — |
| Cemetery Admin Dashboard | `resources/js/Pages/CemeteryAdmin/CemeteryAdminDashboardPage.tsx` | — |
| Print Template | — | `resources/views/contracts/print/individual.blade.php` |

### API Endpoints

| Feature | Endpoint | Method | Controller |
|---------|----------|--------|------------|
| List Contracts | `GET /api/contracts` | GET | `ContractController::index` |
| Create Contract | `POST /api/contracts` | POST | `ContractController::store` |
| Update Contract | `PUT /api/contracts/{id}` | PUT | `ContractController::update` |
| Delete Contract | `DELETE /api/contracts/{id}` | DELETE | `ContractController::destroy` |
| Generate Contract | `POST /api/contracts/{id}/generate` | POST | `ContractController::generate` |
| Print Contract | `GET /api/contracts/{id}/print` | GET | `ContractController::printContract` |
| Preview Contract | `GET /api/contracts/{id}/preview` | GET | `ContractController::previewContract` |
| Release Contract | `POST /api/contracts/{id}/release` | POST | `ContractController::release` |
| Finalize Contract | `POST /api/contracts/{id}/finalize` | POST | `ContractController::finalize` |
| Renew Contract | `POST /api/contracts/{id}/renew` | POST | `ContractController::renew` |
| Approve Treasurer | `POST /api/contracts/{id}/approve-treasurer` | POST | `ContractController::approveTreasurer` |
| Approve Mayor | `POST /api/contracts/{id}/approve-mayor` | POST | `ContractController::approveMayor` |
| Burial Permit | `POST /api/contracts/{id}/burial-permit` | POST | `ContractController::storeBurialPermit` |
| List Payments | `GET /api/payments` | GET | `PaymentController::index` |
| Record Payment | `POST /api/payments` | POST | `PaymentController::store` |
| Update Payment | `PUT /api/payments/{id}` | PUT | `PaymentController::update` |
| Delete Payment | `DELETE /api/payments/{id}` | DELETE | `PaymentController::destroy` |
| List Inquiries | `GET /api/inquiries` | GET | `InquiryController::index` |
| Update Inquiry | `PUT /api/inquiries/{id}` | PUT | `InquiryController::update` |
| Delete Inquiry | `DELETE /api/inquiries/{id}` | DELETE | `InquiryController::destroy` |
| List Unassigned | `GET /api/assign-plot` | GET | `AssignPlotController::index` |
| Assign Plot | `POST /api/assign-plot/{id}/assign` | POST | `AssignPlotController::assign` |
| List Plots | `GET /api/plots` | GET | `PlotController::index` |
| List Clients | `GET /api/clients` | GET | `ClientController::index` |
| Create Client | `POST /api/clients` | POST | `ClientController::store` |
| Dashboard Stats | `GET /api/dashboard` | GET | `DashboardController::show` |
| Ordinance Fees | `GET /api/ordinance` | GET | `OrdinanceController::index` |

---

## Code Reference Table

| Feature | Frontend | Route/API | Controller | Service | Model | Tables |
|---------|----------|-----------|------------|---------|-------|--------|
| Contract Creation | `ContractCreatePage.tsx` | `POST /api/contracts` | `ContractController` | — | `Contract` | `contracts` |
| Inquiry → Contract | `ContractsPage.tsx` | `POST /api/contracts` | `ContractController` | `InquiryToContractMapper` | `Contract`, `Inquiry`, `DeceasedRecord` | `contracts`, `inquiries`, `deceased_records` |
| Plot Assignment | `ContractWorkspace.tsx` | `POST /api/assign-plot/{id}/assign` | `AssignPlotController` | — | `Contract`, `Plot` | `contracts`, `plots` |
| Payment | `RecordPaymentModal.tsx` | `POST /api/payments` | `PaymentController` | — | `Payment`, `Contract` | `payments`, `contracts` |
| Approval | `ContractsPage.tsx` | `POST /api/contracts/{id}/approve-*` | `ContractController` | — | `Contract` | `contracts` |
| Printing | `ContractsPage.tsx` | `GET /api/contracts/{id}/preview` | `ContractController` | — | `Contract` | `contracts` |
| Renewal | `ContractsPage.tsx` | `POST /api/contracts/{id}/renew` | `ContractController` | — | `Contract`, `DeceasedRecord` | `contracts`, `deceased_records` |
| Occupancy | `PlotPickerModal` | `GET /api/plots` | `PlotController` | — | `Plot`, `Contract` | `plots`, `contracts` |
| Burial Record | (auto) | `POST /api/contracts/{id}/finalize` | `ContractController::finalize` | — | `Burial` | `burials` |
| Reports | `ReportsPage.tsx` | `GET /api/dashboard` | `DashboardController` | — | — | — |

---

*This document describes the current implementation as of September 2026. For proposed future improvements, see Section 25.*
