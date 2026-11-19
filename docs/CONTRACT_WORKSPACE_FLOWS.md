# Contract Workspace — Complete Flow Reference

> **Purpose:** Detail-by-detail reference of how contracts enter and move through the
> Contract Workspace (slide-in panel on `/cemetery-admin/contracts`), covering all four entry
> flows (Import, Walk-in, From-Inquiry, Renewal), every piece of data the workspace
> displays, and a root-cause analysis of the **renewal "stuck on Generate" bug**.
>
> **Stack:** Laravel 13 API + React 19/Inertia frontend.
> **Audience:** Meant to be pasted into an external assistant to plan a workspace
> UI/data cleanup and the renewal-bug fix.

---

## 1. File Map

### Frontend

| File | Role |
|---|---|
| `resources/js/Pages/Admin/ContractsPage.tsx` | Contracts list page; owns `openContractId`, fetches contracts/inquiries/plots/aux data, mounts the workspace panel + CreateContractModal. Deep-links `?contract=` / `?workspace=` auto-open a contract. |
| `resources/js/Components/Contracts/ContractWorkspace.tsx` (676 lines) | The slide-in workspace panel itself. Holds all state, all API calls (workspace, payments, fees, generate, approve, finalize, renew, delete, plot assign), all modals, toast. **Exceeds the repo's <400-line rule.** |
| `resources/js/Components/Contracts/workspace/ContractSummaryHeader.tsx` | Header block: contract number, status badge, Import badge, client, plot, contract date, `NextActionBadge`, `ContractStepper`. |
| `resources/js/Components/Contracts/ContractStepper.tsx` | 6-step horizontal stepper (Contract → Plot → Payment → Print → Approval → Release) with Treasurer/Mayor substep chips. |
| `resources/js/Components/Contracts/NextActionBadge.tsx` | Small pill badge. Two modes: workspace mode (uses server `nextAction`) and **legacy mode** (derives from raw `status` client-side — used by the contracts LIST rows). |
| `resources/js/Components/Contracts/workspace/ContractSection.tsx` | "Contract" card: Informant/Lessee, Deceased Record, Previously Interred, Cemetery Admin Details; inline Edit + Full Edit. |
| `resources/js/Components/Contracts/workspace/PlotSection.tsx` | "Plot Assignment" card: no-plot alert or lot details grid + `PlotMinimap`. |
| `resources/js/Components/Contracts/workspace/PlotMinimap.tsx` | Read-only Leaflet minimap (OSM tiles) with plot polygon, context plots, cemetery reference-image overlay. |
| `resources/js/Components/Contracts/workspace/PaymentSection.tsx` | "Payment" card: totals grid, term, OR number, payment history table, additional-fees list, Record Payment button. |
| `resources/js/Components/Contracts/workspace/DocumentSection.tsx` | "Document" card: Print Preview / Download PDF / Generate Contract, depending on stage. |
| `resources/js/Components/Contracts/workspace/ApprovalSection.tsx` + `../ApprovalActions.tsx` | "Approval" card: Treasurer then Mayor Verify buttons, signed rows, or historical block. |
| `resources/js/Components/Contracts/workspace/ReleaseSection.tsx` | "Release" card: Finalize & Release button / released note / historical note. |
| `resources/js/Components/Contracts/workspace/RenewalSection.tsx` | "Renewal" card: term dates + Renew button (only when `can_renew`). |
| `resources/js/Components/Contracts/workspace/WorkspaceSectionCard.tsx` | Generic card shell: title, description, stage pill (Complete / Needs Action / Not Started / Waiting / Historical), header action slot. |
| `resources/js/Components/Contracts/workspace/WorkspaceField.tsx` | Label + value row used inside sections. |
| `resources/js/Components/Contracts/RecordPaymentModal.tsx` | Payment modal: balance summary, amount/date/OR/method/notes, inline "Add Fee" expander. |
| `resources/js/Components/Contracts/CreateContractModal.tsx` | Entry chooser: Walk-in vs From Inquiry (search + select inquiry). |
| `resources/js/Components/Contracts/ContractForm.tsx` (528 lines) | The create form (Informant / Deceased / Cemetery Admin sections), used by both origins. |
| `resources/js/Pages/Admin/ContractCreatePage.tsx` | `/cemetery-admin/contracts/create` page; tabs Walk-in / From Inquiry, static creation stepper, reads `?inquiry_id=`. |
| `resources/js/Pages/Admin/ContractEditPage.tsx` + `ContractEditForm.tsx` | Full Edit destination (`/cemetery-admin/contracts/{id}/edit`). |
| `resources/js/Components/Admin/ContractImportModal.tsx` | Excel import modal (client-side xlsx parse → preview → POST). |
| `resources/js/types/workspace-state.ts` | `StageState`, `WorkspaceStages`, `WorkspaceNextAction`, `ContractWorkspaceData`. |

### Backend

| File | Role |
|---|---|
| `app/Services/ContractWorkspaceService.php` | **Single authoritative computation** of stages + next action. Read-only; never fabricates state. |
| `app/Http/Controllers/Api/ContractController.php` | `workspace` (GET), `store`, `update`, `generate`, `approveTreasurer`, `approveMayor`, `finalize`, `renew`, `storeFee`/`indexFees`/`destroyFee`, `printContract`/`previewContract`, burial permit. |
| `app/Http/Controllers/Api/ImportController.php` | `storeContracts` (bulk legacy import), batch index/show/destroy. |
| `app/Http/Controllers/Api/AssignPlotController.php` | `assign` / `unassign` / `verify` / `history` — with a **separate imported-contract branch**. |
| `app/Http/Controllers/Api/PaymentController.php` | `POST /api/payments` (records payment, refreshes totals, auto-advances status). |
| `app/Http/Requests/StoreContractRequest.php` | Store validation + "inquiry already has a contract" guard. |
| `app/Services/InquiryToContractMapper.php` | Maps Inquiry → contract fields / DeceasedRecord. |
| `app/Models/Contract.php` | Status constants, `TRANSITIONS` map, `autoAdvanceStatus()`, `submitForApproval()`/`markApproved()`/`markReleased()`, `computeTermStatus()`, `addFee()`, `refreshPaymentTotals()`. |
| `app/Observers/ContractObserver.php` | On save: restore soft-deleted plot, relink by space number, recompute **plot** status (never contract status). |
| `routes/web.php:236-268` | All contract/workspace/import/assign-plot/payment routes — all behind `feature_for_role:contracts` (payments behind `feature_for_role:payments`). **A disabled flag returns 404, not 403.** |

---

## 2. Workspace State Model (the engine)

`GET /api/contracts/{id}/workspace` → `ContractWorkspaceService::build()` returns:

```jsonc
{
  "stages": {
    "contract": "complete | not_started",        // client+deceased data present?
    "plot":     "complete | needs_action",        // plot_id + plot loaded?
    "payment":  "complete | needs_action | not_started",
    "print":    "complete | historical | not_started",
    "approval": "complete | needs_action | waiting | historical",
    "release":  "complete | needs_action | waiting | historical"
  },
  "nextAction": { "key", "label", "description", "icon", "color" } | null,
  "is_imported": bool,          // import_batch_id !== null
  "import_source": string|null, // import_batches.source_file
  "imported_on": iso8601|null,  // import_batches.created_at
  "imported_by": string|null,   // importer's full_name
  "has_payments": bool,
  "has_deceased_record": bool,
  "balance": number,            // contracts.balance_remaining
  "total_amount": number,
  "amount_paid": number,
  "can_edit": bool,             // status !== cancelled
  "can_renew": bool,            // (approved|released OR (imported && plot assigned)) AND contract_date + 10y <= today
  "renewal_available_at": string | null  // contract_date + 10 years (10-year renewal gate)
}
```

### 2.1 Stage rules (detail)

| Stage | `complete` when | `needs_action` when | `historical` when | else |
|---|---|---|---|---|
| **contract** | ANY of: client full name, client address, deceased name, date of death is non-empty | — (never) | — | `not_started` |
| **plot** | `plot_id` set and plot loads | no plot | — | — |
| **payment** | ANY of: `or_number` non-empty, `amount_paid > 0`, `date_paid` set | plot assigned (even if total is 0 — deliberately avoids a buttonless dead-end) | — | `not_started` |
| **print** | status ∈ `pending_approval, approved, released` | — | status ∈ `pending_approval, approved, released` **and** imported+released+no system approvals; **OR any imported contract at an earlier status** | `not_started` |
| **approval** | both `approved_by_treasurer_at` + `approved_by_mayor_at` | status = `pending_approval` | imported + plot assigned (assumes legacy approval); OR imported + approved/released with no approval timestamps | `waiting` (also `complete` if approved/released with ≥1 timestamp) |
| **release** | status `released` + any system approval timestamp | status = `approved` | status `released` + imported + no system approvals | `waiting` |

### 2.2 Next-action priority (first match wins)

1. `contract` not complete → **`edit_contract`** ("Complete Contract")
2. `plot` needs_action → **`assign_plot`** (description shows `legacy_plot_location` for imports)
3. `payment` needs_action → **`record_payment`**
4. `print` = `not_started` **AND** `payment` complete **AND `import_batch_id === null`** → **`generate_contract`**
5. `approval` needs_action → **`approve_treasurer`** (if no treasurer timestamp) else **`approve_mayor`**
6. `release` needs_action → **`finalize_release`**
7. status `released` AND `term_status ∈ {active, expired, expiring_soon}` → **`renew`**
8. otherwise → `null`

> ⚠️ Priority 4 explicitly excludes imported contracts. Combined with the
> `historical` rules above, this is the root of the renewal bug (§5).

### 2.3 Status lifecycle (contract.status)

```
for_plot_assignment ──(plot assigned, normal)──► draft
draft ──(contract+plot stages complete, autoAdvance)──► rental_computed
rental_computed ──(payment recorded, autoAdvance)──► paid
paid ──(POST /generate → submitForApproval)──► pending_approval
pending_approval ──(treasurer then mayor verify → markApproved)──► approved
approved ──(POST /finalize → markReleased)──► released

for_plot_assignment ──(plot assigned, IMPORTED branch)──► approved   [skips payment/generate/approval]
released ──(POST /renew, direct update() — bypasses TRANSITIONS)──► paid   [new renewal cycle]
```

`autoAdvanceStatus()` (called by store/payment/assign flows, **not** by renew/generate):
- `for_plot_assignment → draft` when plot assigned
- `draft → rental_computed` when contract + plot stages complete
- `rental_computed → paid` when contract + plot + payment stages complete

`term_status` (separate field, recomputed by `computeTermStatus()`):
`active` → `expiring_soon` (≤5 months to expiry) → `expired` → `renewed` (>1 yr past expiry).

---

## 3. Flow A — Imported (Legacy Excel) Contracts

### 3.1 Entry

Contracts list → Import button → `ContractImportModal` (`resources/js/Components/Admin/ContractImportModal.tsx`).

### 3.2 Client-side parsing (modal)

1. File input accepts `.xls .xlsx .csv`; read via SheetJS (`xlsx` package, lazy-loaded).
2. Header-row detection: scans first 6 rows for a cell containing `informant` or `name of deceased`.
3. Column mapping from header row (case-insensitive contains):
   - `name of deceased` → `name`; `official receipt`/`or no` → `or_number`
   - `amount paid` → `amount_paid`; `amount` → `amount`; `informant` → `informant`
   - `loc` → `loc`; `tomb`/`lot` → `tomb`; `payment`/`paid` → `date_contract` (fallback index 9)
4. Sub-header row (+1): `old`→name, `new`→name_new, `born`→born, `died`→died/died2, `name`→informant_name.
5. Sub-header row (+2): `no.`→addr_no, `street`→addr_street, `barangay`→addr_brgy, `town`→addr_town.
6. Data starts at `headerRow + 3`. Each row is normalized:
   - Dates coerced to `YYYY-MM-DD` (Date objects, Excel serial numbers 40000–300000 using 1899-12-30 epoch, or date strings).
   - `term_begin`/`term_end` both set to the detected column-J date.
   - Rows without a deceased name are skipped.
7. Preview table shows first 4 rows (deceased / client / amount) → **Confirm & Import**.

### 3.3 Server-side import (`ImportController::storeContracts`, route `POST /api/import/contracts`)

Per request:
1. Validates `rows[]` (client_name, phone, address, deceased_name, amounts, or_number, dates, loc/tomb/legacy location, ordinance/lot type…).
2. Creates one `ImportBatch` (`imp-{uuid}`, source_file, file_type, user, rows_total, status `completed`).
3. **Each row in its own DB transaction:**
   - **Client** (only if `client_name` non-empty) with `import_batch_id`.
   - **Contract**: new `HMC-2026-####` number, `plot_id = null`, **`status = for_plot_assignment`**, `import_batch_id` set, `legacy_plot_location` normalized from `legacy_plot_location`/`loc`/`tomb`, dates coalesced (`contractDate` from date_paid → commencement → term_begin → *today fallback with warning log*; `expiration_date` from term_end/expiry else commencement + 10 years), `total_amount`, `amount_paid` (falls back to total), `balance_remaining = max(0, total − paid)`.
   - **Payment** (only if `amount_paid > 0`): amount, date_paid, method `cash`, `receipt_number` from OR column or generated `OR-IMP-#####`, `import_batch_id`; then `refreshPaymentTotals()`.
   - **DeceasedRecord** (only if deceased name): full_name, DOB, DOD, `import_batch_id`.
   - Every entity write appends an `ImportBatchLog` audit row.
4. Batch updated: `rows_imported`, `rows_skipped`, `errors[]`, status `partial` if any skip.
5. Response: `{ success, batch_id, created, skipped, errors }`.

**Key design point:** *Import is data migration, not workflow replay* — imported records never receive fabricated approval/payment/print history; the workspace marks those stages `historical` instead.

### 3.4 Imported contract in the workspace (after import, before plot)

- Blue **Legacy Import** banner: `Source: {file}`, `Imported by: {name}` (note: `imported_on` is returned by the API but **not displayed**).
- Header shows an extra **Import** pill next to the status badge.
- Stages: contract `complete` (data came in) · plot `needs_action` · payment `complete` (paid data) or `not_started` · print `historical` · approval `waiting` · release `waiting`.
- **Next action: `assign_plot`** — description = *"Legacy location: {legacy_plot_location} — assign the correct cemetery plot."*

### 3.5 Plot assignment for imported records (`AssignPlotController::assign`, imported branch)

When `import_batch_id` is set:
1. Capacity re-check inside a `lockForUpdate` transaction.
2. Sets `plot_id`, `assignment_status`, `assigned_at/by`.
3. Back-fills `ordinance_period` from commencement year (pre_2002 / 2002_2013 / 2013_present) and `lot_type` from plot, **only if missing**.
4. **Transitions directly `for_plot_assignment → approved`** (`markApproved()` via `TRANSITIONS` — approved is reachable from `for_plot_assignment`). Comment: *"The imported contract is historically complete and only needs release."*
5. Creates `PlotAssignment` history row.

> Note: several tests in `LegacyPlotAssignmentTest` currently **fail** expecting status
> to remain `for_plot_assignment` after import-assign (they assert "must NOT transition"
> but the code now goes to `approved`). The workspace test comment documents the
> `approved` behavior as intended. This inconsistency should be resolved when fixing
> the renewal bug.

### 3.6 Imported contract after plot assigned — workspace outcome

- Stages: plot `complete` · payment `complete` (if paid data) · print `historical` · approval **`historical`** (imported + plot rule) · release **`needs_action`** (status approved).
- **Next action: `finalize_release`** → POST `/finalize` (imported contracts **skip** the both-approvals requirement) → creates a `Burial` record → `markReleased()`.
- After release: next action becomes `renew` (if term_status allows); `can_renew = true`.
- **Imported contracts never pass through generate or treasurer/mayor approval** — those stages render as read-only "Historical" blocks.

### 3.7 What the workspace shows for imported/historical stages

- Document: *"Historical Contract — Legacy contract existed before import. Current system has no print-generation metadata."* + Print Preview / Download PDF (only when plot assigned).
- Approval: *"Historical Approval — Approval was completed in the legacy record. Source: {file}. Treasurer/Mayor approval metadata is not available."* (no buttons).
- Release (once released): *"Historical Release — imported as an existing legacy record. System release metadata is unavailable."*

---

## 4. Flow B — Walk-in Contract

### 4.1 Entry

Contracts list → **Create** button → `CreateContractModal` → **Walk-in** → `router.visit('/cemetery-admin/contracts/create')` → `ContractCreatePage` (tab `walkin`).

(The modal also has **From Inquiry** — see Flow C. The page itself has both tabs and honors `?inquiry_id=`.)

### 4.2 Form data collected (`ContractForm`, origin `walkin`)

Static creation stepper shown: Contract = `needs_action`, all others `not_started`.

**Section 1 — Informant / Lessee** (all client-side state):
- Last Name *, First Name *, Middle Initial, Gender * (male/female)
- Address No., Street, Municipality * (fetched from `GET /api/inquirer/municipalities`), Barangay * (fetched from `GET /api/inquirer/barangays?municipality=`, disabled until municipality chosen)
- Contact Phone * — up to 3 numbers (primary required, 11-digit `pattern`)
- Email — up to 3 (optional)

**Section 2 — Deceased Record:**
- Last Name *, First Name *, Middle Initial, Gender
- Date of Birth, Date Died *

**Section 3 — Cemetery Admin Details:**
- Preparer – Staff select (options from `GET /api/users/cemetery_admin-staff`, or `__manual__` "Other")
- Preparer Name, Title (auto-filled when a staff member is picked)

### 4.3 Submit sequence (`handleSubmit`)

1. Compose `full_name = "Last, First M."` and `address = "No, Street, Brgy. X, Town"`.
2. `POST /api/clients` → creates client, returns `client_id`.
3. `POST /api/contracts` with:
   ```
   client_id, contract_type: 'new',
   commencement_date: today, expiration_date: today + 10y,
   prepared_by (staff id | null), prepared_by_name, prepared_by_title,
   deceased_first/last/middle_initial/gender, died_on_new, born_on_new,
   inquiry_id: null
   ```
4. On success: dispatch `himlayan_plots_updated` event + localStorage stamp → toast →
   `router.visit('/cemetery-admin/contracts?workspace={id}')` → ContractsPage deep-link opens the workspace.

### 4.4 Server-side store (`ContractController::store` + `StoreContractRequest`)

Validation: `client_id` required/exists; `contract_type ∈ new|renewal`; optional plot/inquiry/ordinance/lot fields; deceased fields; `total_amount`, `payment_type ∈ cash|installment`, installments 2–60; OR/date_paid/collected_by; prepared_by fields. Guard: an `inquiry_id` may only be used once.

In a DB transaction:
1. Re-validates staged plot availability server-side (`PLOT_UNAVAILABLE` 422 if capacity raced to 0).
2. Creates contract: new `HMC-2026-####`, **`status = draft`**, `amount_paid = 0`, `balance_remaining = total_amount`, `term_status = null`, expiration default commencement + 10y.
3. `computeTermStatus()` then **`autoAdvanceStatus()`** — with client+deceased data present the contract stage is already complete, but plot is missing, so status stays `draft` until a plot is assigned.
4. If `payment_type = installment`: creates N monthly `InstallmentSchedule` rows.
5. If no `inquiry_id` but deceased fields present → creates a `DeceasedRecord`.
6. `ContractObserver` recomputes plot occupancy.

### 4.5 Workspace progression (walk-in)

| Step | Stage / status | Action → API |
|---|---|---|
| Open workspace | contract `complete`, plot `needs_action`, status `draft` | next action **Assign Plot** |
| Assign plot | PlotPickerModal → `POST /api/assign-plot/{id}/assign` | normal branch: `for_plot_assignment→draft` skipped (already draft); derives ordinance_period, lot_type; **computes `total_amount` via `RentalComputationService::computeLotPrice` when total ≤ 0**; `refreshPaymentTotals()`; observer → `autoAdvanceStatus()` → `rental_computed` (contract+plot complete) |
| Record payment | RecordPaymentModal → `POST /api/payments` {contract_id, amount, payment_date, receipt_number, payment_method, notes} | PaymentController refreshes `amount_paid`/`balance_remaining`, sets `or_number`/`date_paid`, `autoAdvanceStatus()` → **`paid`**; payment stage now `complete` |
| Generate | next action **Generate Contract** → `POST /api/contracts/{id}/generate` | requires `status = paid` + ≥1 payment row; recomputes balance; `submitForApproval()` → **`pending_approval`**; print stage → `complete` |
| Treasurer | `POST /approve-treasurer` | only from `pending_approval`; sets `approved_by_treasurer_at`; notifies client |
| Mayor | `POST /approve-mayor` | requires treasurer timestamp; sets `approved_by_mayor_at`; `markApproved()` → **`approved`** |
| Release | `POST /finalize` | only from `approved`; requires both timestamps (unless imported); creates `Burial`; `markReleased()` → **`released`** |
| Renew | see Flow D | |

---

## 5. Flow C — From Inquiry Contract

### 5.1 How inquiries are created (upstream)

- Public page `/inquiry` (feature flag `inquiry`) → `POST /api/inquiries`.
- Public form `/inquirer-form` (flag `inquirer_form`) → `POST /api/inquirer-inquiries` (lot-quote/cemeteries helpers under `/api/inquirer/*`).
- Cemetery Admin Inquiries page `/cemetery-admin/inquiries` (flag+role `inquiries`) — list/update/delete.

### 5.2 Entry into contract creation

Contracts list → **Create** → `CreateContractModal` → **From Inquiry** mode:
- Search box filters inquiries by inquirer name, deceased name, or contact.
- Each row: name, `Deceased: …`, contact · inquiry date; click to select (toggleable).
- **Use Inquiry** → `router.visit('/cemetery-admin/contracts/create?inquiry_id={id}')`.

Alternatively the ContractCreatePage "From Inquiry" tab has an inline search dropdown (only inquiries **without** an existing contract — `inq.contract` falsy).

### 5.3 Auto-fill (`ContractForm`, origin `inquiry`)

On mount with a preselected inquiry, `handlePickInquiry(inq)` fills:

| Form field | Inquiry source |
|---|---|
| client last/first/MI/gender | `inquirer_last_name`, `inquirer_first_name`, `inquirer_middle_initial`, `inquirer_gender` |
| contact numbers / emails | `contact_number`, `email` |
| address no / street / barangay / town | `informant_address_no/street/brgy/town` |
| deceased first/last/MI/gender | `deceased_first_name`, `deceased_last_name`, `deceased_middle_initial`, `deceased_gender` |
| born_on_new / died_on_new | `deceased_date_of_birth`, `deceased_date_of_death` |

A blue "Selected Inquiry" strip shows the name with a **Change** button that clears everything back to blank (town resets to `Solano`). Cemetery Admin Details section is identical to walk-in.

### 5.4 Submit + server-side linkage

Same two POSTs as walk-in, plus `inquiry_id` on the contract. Then in `store()`:

1. `StoreContractRequest::withValidator` rejects if the inquiry already has a contract.
2. `InquiryToContractMapper::toDeceasedRecord($inquiry, $contractId)` creates the DeceasedRecord (full name combined as `"First M.I. Last"`, linked to both contract and inquiry) — only when inquiry has deceased name parts.
3. Selected form fields are **synced back onto the inquiry** (`contact_number`, `lot_type`, `lot_count`, all `deceased_*`, DOB from `born_on_new`, DOD from `died_on_new`) — only non-null values.
4. Inquiries page later shows the inquiry as consumed (`inq.contract` set → excluded from pickers).

After that, the workspace progression is **identical to Flow B** (assign plot → payment → generate → approvals → finalize).

---

## 6. Flow D — Renewal Contract ⚠️ (includes the stuck-on-Generate bug)

### 6.1 Where renewal can be triggered

1. **Next Action banner** — `nextAction.key === 'renew'` (server rule: status `released` AND `term_status ∈ active|expired|expiring_soon` AND 10-year gate passed).
2. **RenewalSection card** button — gated by `workspace.can_renew` =
   `status ∈ {approved, released}` **OR** (`is_imported` AND plot assigned),
   **AND `contract_date + 10 years <= today`** (`Contract::isRenewalUnlocked`).
   (So imported contracts can renew from `approved` before finalizing release too.)
3. **10-year gate**: renewal is blocked before `contract_date + 10y` everywhere —
   `can_renew`/`nextAction` report it via `renewal_available_at`, the RenewalSection
   shows "Renewal available on {date}", and `POST /renew` returns 422. `renew()`
   resets `contract_date` to the payment date, so the gate re-applies 10 years
   after every renewal cycle.

### 6.2 Renewal modal — data gathered (all client state in `ContractWorkspace.tsx`)

| Block | Fields | Defaults / behavior |
|---|---|---|
| **Term preview** (info) | current term = `commencement_date` → `expiration_date`; new term = `payment_date` → `max(payment_date, expiration_date) + 10 years` | live-updates as payment date changes |
| **Renewal type** (radio) | `Renew Only` (`add_deceased=false`) vs `Renew + New Deceased` (`true`) | default Renew Only |
| **Existing client** (read-only card) | client name, contact, email, address | from `contract.client` |
| **Informant(s) for this renewal** (repeatable, optional) | per informant: Last/First/MI name grid, Gender, Contact Phone, Email, Address No., Street, Municipality (select from `GET /api/inquirer/municipalities`), Barangay (select fetched per-index from `GET /api/inquirer/barangays`) | "Add Informant" / remove (×) buttons; barangay disabled until municipality chosen; empty rows filtered out before submit |
| **Renewal payment** | Amount ₱ *, Payment Date *, OR Number *, Payment Method * (cash/check/bank_transfer/gcash/other) | amount defaults to `contract.total_amount`; date defaults to today; **button disabled unless amount + date + OR are all filled** |
| **New deceased** (only if Renew + New Deceased) | First Name *, Last Name *, Middle Initial, Gender, Date of Birth, Date of Death * | button additionally requires first + last + DOD |

### 6.3 Submit → `POST /api/contracts/{id}/renew`

Payload: `add_deceased`, `payment_amount`, `payment_date`, `receipt_number`, `payment_method`, optional `informants[]`, optional `deceased_*`.

**Server (`ContractController::renew`, lines 1069–1218):**

1. **Eligibility:** `status ∈ {approved, released}` **OR** (imported AND plot assigned); otherwise 422 *"Only approved or released contracts can be renewed."*
2. **Validation:** payment amount/date/receipt required; deceased fields `required_if:add_deceased`; informants array shape.
3. **Capacity guard:** if adding a deceased, plot `remaining_capacity` must be > 0 → else 422 `PLOT_FULL`.
4. **DB transaction:**
   1. Optionally create a new `DeceasedRecord` (`sort_order = max + 1`).
   2. Create a `Payment` row (amount, date, method, receipt, `collected_by` = current user, `informants` JSON, notes `"Renewal payment"` / `"Renewal: {notes}"`).
   3. Recompute `totalPaid` (sum of payments) and `totalAmount` (total + fees) **manually** (skips `autoAdvanceStatus` — status is set explicitly below).
   4. **First renewal only:** stash `original_commencement_date` / `original_expiration_date`.
   5. New term: `commencement = payment_date`, `expiration = max(payment_date, current expiration) + 10 years` (early renew of 2026→2036 in 2026 becomes 2026→2046).
   6. **Update the contract in place (same row — renewal is a new cycle on the SAME contract, not a new record):**
      ```
      contract_type      = 'renewal'
      commencement_date  = payment_date
      expiration_date    = +10y
      contract_date      = payment_date
      renewal_count     += 1
      or_number          = receipt_number
      date_paid          = payment_date
      collected_by        = user
      amount_paid         = totalPaid
      balance_remaining   = max(0, totalAmount − totalPaid)
      status              = PAID          ◄── resets lifecycle
      term_status         = 'active'
      approved_by_treasurer_at    = NULL  ┐
      approved_by_mayor_at        = NULL  ├ cleared for the new cycle
      reapproved_by_treasurer_at  = NULL  │
      reapproved_by_mayor_at      = NULL  ┘
      ```
      (`import_batch_id` is **NOT** cleared — this matters, see §6.5.)
5. Logs `RENEW_CONTRACT` activity.
6. Responds: `{ success, message: "Contract renewed. Next: Generate Contract → Approval → Release.", data: contract }`.

### 6.4 Frontend after renewal succeeds

`handleRenew` → close modal → `resetRenewState()` → `handleActionComplete(message)` which:
1. `GET /api/contracts/{id}/workspace` (silently swallows errors — **stale state possible on failure**),
2. `GET /api/contracts` and finds the contract by id → `setContract` + `onContractUpdated` (list badge refresh),
3. refetches payments + fees,
4. shows the success toast (which literally says *"Next: Generate Contract"*).

### 6.5 ⚠️ THE BUG — "on renewal it gets stuck on Next Action: Generate"

Reproduced empirically with feature tests (SQLite in-memory) covering both contract kinds:

#### Case 1 — Normal (non-imported) renewal: **backend works end-to-end**

```
before:  nextAction = renew (status released)
renew →  status = paid, type = renewal, import_batch = NULL
stages:  contract=complete, plot=complete, payment=complete,
         print=not_started, approval=waiting, release=waiting
nextAction = generate_contract          ✓ banner + Document section both offer Generate
POST /generate → 200 → status = pending_approval
nextAction = approve_treasurer          ✓ chain continues normally
```

So for a clean walk-in/inquiry contract, generate after renewal succeeds **when called directly**. If the UI still appears stuck here, the causes are frontend fragilities (§6.6).

#### Case 2 — Imported (legacy) renewal: **hard-stuck, no Generate anywhere**

```
renew →  status = paid, import_batch STILL SET
stages:  contract=complete, plot=complete, payment=complete,
         print=HISTORICAL, approval=HISTORICAL, release=waiting
nextAction = NULL                        ✗ no banner at all
```

Why every door closes:

| # | Rule that fires | Effect |
|---|---|---|
| 1 | `printStage()`: `if (import_batch_id !== null) return 'historical'` (status `paid` is below `pending_approval`) | Document card renders the **Historical** block — Print/Download only, **no Generate button** (`DocumentSection` only shows Generate when `stageState==='not_started' && status==='paid' && !isImported`). |
| 2 | `approvalStage()`: imported + plot assigned → `'historical'` **checked before** considering that renewal just nulled the approval timestamps | Approval card renders the static Historical block — **no Verify buttons** (and `status=paid` ≠ `pending_approval` anyway). |
| 3 | `computeNextAction()` priority 4 requires `print === 'not_started'` **and `import_batch_id === null`** | Generate never becomes the next action for imported rows. |
| 4 | Priority 5 needs `approval === 'needs_action'` → it's `historical`. Priority 6 needs `release === 'needs_action'` → status is `paid`, so release is `waiting`. Priority 7 needs `status === 'released'`. | Nothing matches → **`nextAction = null`**. |

Net result for a renewed imported contract:

- Toast says **"Contract renewed. Next: Generate Contract → Approval → Release."**
- The contracts **list badge says "Generate"** (legacy client-side derivation in `NextActionBadge.deriveFromLegacy`: `status === 'paid' → {key:'generate'}`).
- The workspace itself offers **no Generate action anywhere** — banner absent, Document = Historical, Approval = Historical, Release = "Waiting for approval".
- Contract is frozen at `status = paid` forever through the UI.
- **The generate API actually works if called directly** (`POST /generate` → 200 → `pending_approval`) — proven by test — but **no UI affordance ever reaches it**. Also note `renew()` cleared the approval timestamps, so approval *should* be a fresh `needs_action` cycle, not `historical` — the imported-ness rules don't know a renewal happened.

**Root cause in one sentence:** renewal resets the lifecycle (status→`paid`, approvals→`null`) but leaves `import_batch_id` set, and every stage/next-action rule treats "imported" as *permanently historical*, so the fresh cycle can never surface a Generate action.

**Candidate fixes (for planning):**
- Distinguish "legacy historical" from "system renewal cycle": e.g. treat `renewal_count > 0` (or a `workflow_reset_at` timestamp set by `renew()`) as a signal that print/approval must run through the system again — override the `historical` shortcuts in `printStage()` / `approvalStage()` and allow priority 4 to fire regardless of `import_batch_id` for that cycle.
- Or: `renew()` clears/archives import provenance (keep `import_batch_id` for audit but add `import_superseded_at`), and stage rules check it.
- Frontend: after renew, if `nextAction === null` but `status === 'paid'`, fall back to offering `generate_contract` (defense in depth).
- Also surface the real server error instead of the generic toast (§6.6).

#### 6.6 Secondary frontend fragilities that can also look like "stuck on Generate"

Even on normal contracts, these make the symptom ambiguous and should be cleaned up:

1. **Swallowed server errors** — `handleGenerateContract` is `catch { showToast('error', 'Failed to generate contract.'); }`. The real 422/404 message (e.g. *"Contract must be paid before…"*, feature-flag 404) never reaches the user. Same pattern on approve/finalize buttons.
2. **`fetchWorkspace()` fails silently** (`catch { /* fallback */ }`) and **does not clear** the previous `workspace` state → the Next Action banner can keep showing **"Generate Contract"** after it already succeeded, because the stale object survives. Clicking it again then 422s → generic error → appears permanently stuck.
3. **`handleActionComplete` order** — workspace refetch first, then `GET /api/contracts` *without* its own try/catch; if the list call throws after a successful generate, the outer catch shows *"Failed to generate contract."* even though generation worked.
4. **List badge uses legacy derivation** — contracts list rows call `NextActionBadge` with raw `status` (not workspace data), so any `paid` contract (including freshly renewed imported ones that can never generate) shows a **"Generate"** pill that lies.
5. **Doubled/duplicated calls to action** — Generate appears in the banner AND in the Document card; Record Payment appears twice inside PaymentSection (header button + full-width bottom button) plus the banner.

---

## 7. Complete Data Inventory of the Workspace UI (cleanup reference)

Everything the panel currently renders, top to bottom, with its source. Useful for deciding what to keep / merge / drop.

### 7.1 Sticky top bar
- Eyebrow "Contract Workspace", Close (×) button.

### 7.2 `ContractSummaryHeader`
| Element | Source |
|---|---|
| Contract number (fallback `#` + first 8 of id) | `contract.contract_number` |
| Status pill (8 color variants: draft/for_plot_assignment/rental_computed/paid/pending_approval/approved/released/cancelled) | `contract.status` |
| **Import** pill (blue) | `workspace.is_imported` |
| Client name (with Tag icon) | `contract.client.full_name` |
| Plot number (MapPin, emerald) | `contract.plot.plot_number` |
| Contract date | `contract.contract_date` |
| `NextActionBadge` (top-right) | `workspace.nextAction` (workspace mode) |
| `ContractStepper` — 6 steps + Treasurer/Mayor substep chips when Approval active; historical steps get grey + "H" suffix | `workspace.stages`, `contract.approved_by_treasurer_at`, `contract.approved_by_mayor_at` |

### 7.3 Legacy Import banner (conditional)
- "Legacy Import", `Source: {import_source}`, `Imported by: {imported_by}`.
- **Available but not shown:** `imported_on`.
- **Statuses already covered by header:** import-ness is shown twice (banner + Import pill).

### 7.4 Next Action banner (conditional on `nextAction != null`)
- Eyebrow "Next Action Required", `label`, `description`, single action button (color amber/sky/violet/emerald/slate by `nextAction.color`).
- Duplicates the header `NextActionBadge` (same label, two places).

### 7.5 Section cards (all use `WorkspaceSectionCard` — title + stage pill + optional header action)

**① Contract** (`ContractSection`) — header actions: Edit / Full Edit
- *Informant / Lessee*: Full Name, Contact, Address (inline-editable: full_name, contact_number, address → `POST /api/clients` with existing id, then `PUT /api/contracts/{id}` for deceased edits).
- *Deceased Record*: Name, Date of Birth, Date of Death (edit writes `deceased_name_new`, `born_on_new`, `died_on_new`).
- *Previously Interred* (conditional): `contract.deceased_name_old`.
- *Cemetery Admin Details*: Prepared By (`preparedBy.full_name || prepared_by_name`), Title.
- Card description becomes "Imported record" when imported.
- **Not shown though available:** death certificate number, contract_type (new vs renewal), ordinance_period (shown in Plot card instead), renewal_count, term dates (shown in Payment + Renewal cards).

**② Plot Assignment** (`PlotSection`) — header actions: Assign/Change Plot, Full Edit
- Empty state: amber alert + Assign Plot button.
- Assigned state: **Lot {plot_number}, Section {section}** heading, **a second status pill** (same status colors as header — third status-ish display overall), grid of: Lot Type (`lot_kind || lot_type`), Lot View, Dimensions (`actual_width_m × actual_length_m`), Capacity (`occupant_count/capacity`), Ordinance Period (from **contract**), Rental Amount (`contract.total_amount`, ₱ whole-peso), then `PlotMinimap` (only if `plot.lat/lng`).
- Minimap loads `GET /api/plots?limit=200` (context polygons within ±0.002°) + `GET /api/reference-images?cemetery_id=` per render.

**③ Payment** (`PaymentSection`) — header action: Record Payment (emerald)
- Summary grid: **Total Due** (with "₱base + ₱fees" footnote when fees > 0), **Amount Paid** (emerald), **Balance** (amber if > 0 else emerald; prefers `workspace.balance`), **Status** pill (stage label: Paid/Outstanding/Not Started/Pending/Historical — *fourth* status-ish display), **Term** (`commencement → expiration`), **OR Number** (conditional).
- **Payment History** table: OR No., Date, Amount, Method — from `GET /api/payments` filtered client-side by `contract_id`.
- **Additional Fees** list: fee_type, amount, description, delete (only when `workspace.can_edit`) — from `GET /api/contracts/{id}/fees`; total row.
- **Second Record Payment button** (full-width, bottom) — duplicate of header action.

**④ Document** (`DocumentSection`)
- `complete`: form name "Cemetery Lot Rental Contract / Official MTO.F.004 form" + Print Preview (`GET …/preview`) + Download PDF (`GET …/print`).
- `historical`: legacy note + same two buttons (if plot assigned).
- `not_started` + status `paid` + not imported: "Contract document not yet generated" + **Generate Contract** button (violet) → `POST …/generate`.
- otherwise: generic "will be available after finalized and payment confirmed".

**⑤ Approval** (`ApprovalSection` → `ApprovalActions`) — rendered **only** when stage ∈ needs_action | complete | historical
- `historical`: static "Historical Approval" block incl. `importSource`.
- `complete` + both timestamps: two signed rows with formatted dates.
- else (status `pending_approval`): Treasurer row (Verify button → `POST …/approve-treasurer`), then Mayor row (enabled only after treasurer; `POST …/approve-mayor`); local `error` string on failure (does surface server error, unlike the banner buttons).
- Stepper substep chips ("✓ Treasurer", "Mayor") duplicate this state again.

**⑥ Release** (`ReleaseSection`)
- `needs_action` + approved: explanation + **Finalize & Release** → `POST …/finalize`.
- `complete`: "Contract Released" success block.
- `historical`: legacy note.
- else: "Waiting for approval".

**⑦ Renewal** (`RenewalSection`)
- `can_renew`: term dates row + **Renew Contract** button (blue) → opens renew modal (§6.2).
- else: "Not currently available". Term row always shows current cycle dates; when `renewal_count > 0` a **N× renewed** badge sits beside the dates (always visible, not only when renew is unavailable).

### 7.6 Sticky footer
- Trash icon (left) → Delete confirm modal → `DELETE /api/contracts/{id}`.
- Close button (right).

### 7.7 Modals & overlays
| Modal | Data shown / collected |
|---|---|
| **RecordPaymentModal** | Client + status; Plot Price / Fees / Total Due / Paid / Balance grid; Amount* (capped at balance, shows "Remaining after"), Payment Date*, OR Number, Payment Method, Notes; collapsible **Add Fee** (fee_type penalty/surcharge/adjustment/other, amount*, description → `POST /api/contracts/{id}/fees`); success interstitial for 1.2s. |
| **PlotPickerModal** (lazy `React.lazy`) | full-screen map picker → `handlePlotAssigned`: unassigns old plot first (`POST …/unassign`) then assigns (`POST …/assign`). |
| **Renew modal** | see §6.2 — z-60 overlay above the panel. |
| **Delete confirm** | warning icon, "Delete Contract?", Cancel/Delete. |
| **Toast** | top-right, success (emerald check) / error (rose), 3.5s auto-dismiss. |

### 7.8 Workspace API fields — used vs unused in the UI

| Field | Used? |
|---|---|
| `stages`, `nextAction` | yes (banner, stepper, section pills) |
| `is_imported`, `import_source`, `imported_by` | yes (banner, pills, historical blocks) |
| `imported_on` | **no** — returned but never rendered |
| `balance` | yes (PaymentSection fallback) |
| `can_edit` | yes (fee delete button) |
| `can_renew` | yes (RenewalSection) |
| `has_payments`, `has_deceased_record`, `total_amount`, `amount_paid` | **no** — UI reads these off `contract.*` instead |

### 7.9 Props passed into `ContractWorkspace` but never used

`ContractsPage` passes `contracts`, `plots`, `cemeteryMaps`, `cemeteryAdminStaff`, `individualRates`, `familyRates`, `familyLotRate`, `newLotFee` — **none are referenced inside `ContractWorkspace.tsx`** (leftovers from before sections were extracted; PlotPickerModal only receives show/onConfirm/onCancel). Dead prop plumbing worth removing.

### 7.10 Duplication / consistency issues to pitch in the cleanup

1. **Status shown ≥4 ways:** header pill, PlotSection pill, PaymentSection "Status" stage chip, RecordPaymentModal text, plus list-page badge — colors differ slightly between maps.
2. **Next action shown twice:** header `NextActionBadge` + full banner (same label/button).
3. **Generate offered twice** (banner + Document card) — and **zero times** for renewed imports (the bug).
4. **Record Payment offered 3×** (banner, PaymentSection header, PaymentSection footer).
5. **Import info twice** (banner + header pill); `imported_on` never shown.
6. **Stepper vs section pills** largely redundant (same stage data, two visual systems).
7. **`ContractWorkspace.tsx` is 676 lines** (rule: <400) — the renew modal (~210 lines) and delete/toast/action handlers are prime extraction candidates (e.g. `RenewContractModal.tsx`, `useContractWorkspace.ts` hook).
8. Micro-typography: heavy use of `text-[9px]`/`text-[10px]` labels — borderline unreadable; consider a consistent type scale.
9. `ContractForm.tsx` (528 lines) similarly oversized for the create flow.
10. Stage vocabulary mixing: section pills say "Complete/Needs Action/Not Started/Waiting/Historical"; PaymentSection remaps them to "Paid/Outstanding/…"; status pills say "draft/paid/…"; stepper says "H" for historical — four vocabularies for overlapping concepts.

---

## 8. API Quick Reference (workspace-related)

All under session auth + `feature_for_role:contracts` (payments: `feature_for_role:payments`). Disabled flag ⇒ **404**.

| Method & path | Purpose | Key guards |
|---|---|---|
| `GET /api/contracts` | List (workspace refresh reads it back) | — |
| `GET /api/contracts/{id}/workspace` | Stage/next-action computation | — |
| `POST /api/contracts` | Create (walk-in or inquiry) | StoreContractRequest; inquiry used once |
| `PUT /api/contracts/{id}` | Update (inline contract edits, full edit) | — |
| `DELETE /api/contracts/{id}` | Delete | — |
| `POST /api/assign-plot/{id}/assign` \| `/unassign` \| `/verify` \| `/history` | Plot lifecycle | capacity re-check; imported branch → `approved` |
| `POST /api/payments` | Record payment → totals + autoAdvance | — |
| `GET/POST/DELETE /api/contracts/{id}/fees[/{fee}]` | Additional fees | — |
| `POST /api/contracts/{id}/generate` | paid → pending_approval | requires `status=paid` + ≥1 payment |
| `POST /api/contracts/{id}/approve-treasurer` | sets treasurer timestamp | only from `pending_approval`; once (or re-approval) |
| `POST /api/contracts/{id}/approve-mayor` | sets mayor timestamp → `markApproved` | treasurer first; only from `pending_approval` |
| `POST /api/contracts/{id}/finalize` | approved → released + Burial row | both timestamps unless imported |
| `POST /api/contracts/{id}/renew` | **Flow D** — new 10-yr cycle in place | approved/released or imported+plot; **contract_date + 10y <= today**; capacity if adding deceased |
| `GET /api/contracts/{id}/print` \| `/preview` | PDF / HTML of MTO.F.004 | — |
| `POST /api/import/contracts` | Bulk legacy import | — |
| `GET /api/import-batches[/{id}]`, `DELETE /api/import-batches/{id}` | Batch audit/rollback | — |

---

## 9. Summary of Confirmed Issues

| # | Issue | Severity | Evidence |
|---|---|---|---|
| 1 | **Renewed imported contracts are stuck at `paid` with `nextAction=null` and no Generate/Approve UI**, while the success toast and list badge both say "Generate". Stage rules (`printStage`, `approvalStage`, priority-4 gate) don't know a renewal reset the cycle. | **High — blocks core flow** | Reproduced by feature test: imported renew → `print=historical, approval=historical, release=waiting, nextAction=null`; direct `POST /generate` succeeds (200) but UI never offers it. |
| 2 | Generate/approve/finalize error handlers swallow the real server message (generic toast only). | Medium | `ContractWorkspace.tsx` bare `catch` blocks. |
| 3 | `fetchWorkspace()` silently keeps stale state on failure → banner can show "Generate" after success; clicking again 422s. | Medium | `fetchWorkspace` catch doesn't clear `workspace`. |
| 4 | Contracts **list** NextActionBadge uses legacy `status`-only derivation → any `paid` row shows "Generate" even when workspace can't. | Medium | `NextActionBadge.deriveFromLegacy`. |
| 5 | `LegacyPlotAssignmentTest` asserts imported assign must NOT transition status (`for_plot_assignment`), but code/tests-comment say it goes to `approved` — 5 tests failing on this. | Medium | Full suite: 30 failures + 29 errors overall (suite baseline is also affected by missing `contract_date` in several test factories). |
| 6 | `ContractBackendHardeningTest::test_renewal_with_deceased_on_occupied_plot_succeeds` asserts `status === 'approved'` **after renew**, but `renew()` sets `paid` — stale expectation (test currently errors earlier on `contract_date` NOT NULL, masking it). | Low | Code vs test line 191. |
| 7 | Workspace UI: 676-line component, dead props, duplicated status/next-action/payment controls, four overlapping status vocabularies, `imported_on`/`has_*` API fields unused. | Low (UX/maintainability) | §7.8–7.10. |

---

## 10. Suggested Asks for the Cleanup Plan

1. **Fix renewal stage computation first** (issue 1): define how `import_batch_id` + `renewal_count > 0` interact with `printStage`/`approvalStage`/`computeNextAction`, then cover with feature tests for: imported renew → generate → approve → finalize, and second renewal.
2. **Error surfacing:** replace bare catches with `axiosErr.response?.data?.error` (pattern already used elsewhere in the same file); clear or refetch `workspace` on failure.
3. **Single source for next action** in list + workspace (list should not use legacy derivation once workspace data is cheap to fetch, or derive consistently).
4. **UI consolidation:** one status presentation, one next-action call-to-action, one payment entry point; move term/OR info to a single "Contract terms" area; show `imported_on`.
5. **Refactor:** extract renew modal + workspace data hook to bring `ContractWorkspace.tsx` under 400 lines; drop the 8 unused props; unify stage/status label vocabulary.
6. **Reconcile the failing tests** (issues 5–6) so the renewal fix lands on a green baseline.
