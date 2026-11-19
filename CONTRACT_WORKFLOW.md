# Contract Workspace — Complete Workflow Guide

> After plot assignment, the system directs you to **Complete Contract**. This document explains every section, field, button, and database connection you'll encounter from that point through to release.

---

## Table of Contents

1. [What Happens After Plot Assignment](#1-what-happens-after-plot-assignment)
2. [The Workspace View](#2-the-workspace-view)
3. [Stage 1 — Contract (Complete Contract)](#3-stage-1--contract)
4. [Stage 2 — Plot (Assign Plot)](#4-stage-2--plot)
5. [Stage 3 — Payment (Record Payment)](#5-stage-3--payment)
6. [Stage 4 — Print (Generate Contract)](#6-stage-4--print)
7. [Stage 5 — Approval (Treasurer & Mayor)](#7-stage-5--approval)
8. [Stage 6 — Release (Finalize)](#8-stage-6--release)
9. [The Next Action Button](#9-the-next-action-button)
10. [Database Connections](#10-database-connections)
11. [Status Flow Diagram](#11-status-flow-diagram)
12. [All Buttons Reference](#12-all-buttons-reference)

---

## 1. What Happens After Plot Assignment

When you assign a plot to a contract, the status transitions:

| Contract Type | From Status | To Status |
|---|---|---|
| New | `for_plot_assignment` | `draft` |
| Imported (legacy) | `for_plot_assignment` | `for_plot_assignment` (stays) |

The workspace then shows a **"Next Action"** card pointing you to **"Complete Contract"** — this means you need to fill in the remaining contract information (deceased details, terms, etc.) before proceeding.

---

## 2. The Workspace View

When you open a contract workspace, you see:

### Header
- Contract number (e.g., `CTR-2026-00001`)
- Client full name
- Plot number/location (if assigned)
- Status badge (color-coded)
- Close button (X)

### ContractStepper (Progress Bar)
Six stages displayed horizontally:

| Step | Icon | Label |
|------|------|-------|
| 1 | 📄 FileText | Contract |
| 2 | 📍 MapPin | Plot |
| 3 | 💳 CreditCard | Payment |
| 4 | 🖨️ Printer | Print |
| 5 | ✅ BadgeCheck | Approval |
| 6 | ✔️ CheckCircle2 | Release |

**Stage colors:**
- **Green circle** = complete (or historical for imported records)
- **Amber circle** = active (needs action now)
- **Grey circle** = not started / waiting

**Historical indicator:** Imported contracts show an **"H"** badge on stages that were completed outside the system (e.g., approval done on paper).

### Import Metadata Banner
If the contract was imported from a legacy file, a yellow banner shows:
- Source file name
- Import date
- Imported by (staff name)

---

## 3. Stage 1 — Contract

This is where you fill in all contract details. Clicking **"Complete Contract"** navigates to the edit page.

### Section: Client Information
| Field | Display | Database Column |
|-------|---------|----------------|
| Client Name | Read-only | `clients.full_name` |
| Address | Read-only | `clients.address` |
| Contact | Read-only | `clients.contact_number` |
| Email | Read-only | `clients.email` |

### Section: Deceased Record
| Field | Input Type | Database Column | Table |
|-------|-----------|----------------|-------|
| Last Name | Text | `deceased_records.last_name` | `deceased_records` |
| First Name | Text | `deceased_records.first_name` | `deceased_records` |
| Middle Initial | Text | `deceased_records.middle_initial` | `deceased_records` |
| Gender | Select (male/female) | `deceased_records.gender` | `deceased_records` |
| Date of Birth | Date picker | `deceased_records.date_of_birth` | `deceased_records` |
| Date Died | Date picker | `deceased_records.date_of_death` | `deceased_records` |

**Previously Interred on Plot:** A read-only table showing old deceased records from the same plot (fetched via `/api/inquiries/by-plot/{plotId}`).

### Section: Plot Details
| Field | Input Type | Database Column | Table |
|-------|-----------|----------------|-------|
| Cemetery Map | Select | `plots.cemetery_id` | `plots` |
| Plot | Visual picker (MiniCemeteryMap) | — | — |
| Plot Type | Select | `contracts.lot_view` | `contracts` |
| Ordinance Period | Select | `contracts.ordinance_period` | `contracts` |
| Lot Type | Toggle (individual/family) | `contracts.lot_type` | `contracts` |
| Plot Height (m) | Number (family only) | `plots.actual_length_m` | `plots` |
| Plot Width (m) | Number (family only) | `plots.actual_width_m` | `plots` |
| Total Price | Display (auto-computed) | `contracts.total_amount` | `contracts` |

### Section: Contract Type
| Field | Input Type | Database Column |
|-------|-----------|----------------|
| Contract Type | Toggle (new/renewal) | `contracts.contract_type` |

### Section: Term of Contract
| Field | Input Type | Database Column | Notes |
|-------|-----------|----------------|-------|
| OR No. | Text | `contracts.or_number` | Official receipt number |
| Date Paid | Date | `contracts.date_paid` | |
| Commencement Date | Date | `contracts.commencement_date` | |
| Due Date | Display (auto) | `contracts.expiration_date` | Computed: commencement + 10 years |
| Term Status | Display (auto) | `contracts.term_status` | active/expiring_soon/expired |
| Rental Price | Display | `contracts.total_amount` | |
| Amount Paid | Number | `contracts.amount_paid` | |
| Balance | Display (auto) | `contracts.balance_remaining` | |

### Section: Cemetery Admin Details
| Field | Input Type | Database Column |
|-------|-----------|----------------|
| Preparer | Select (from `cemeteryAdminStaff`) | `contracts.prepared_by` |
| Preparer Name | Text (auto-filled) | `contracts.prepared_by_name` |
| Title | Text | `contracts.prepared_by_title` |

### Submit
- **Button:** "Save Changes"
- **API:** `PUT /api/contracts/{id}`
- **On success:** If `lot_type + ordinance_period + total_amount` are all set, status auto-transitions to `rental_computed`. Returns to workspace.

---

## 4. Stage 2 — Plot

If no plot is assigned yet, the workspace shows an **"Assign Plot"** button.

### Assign Plot Flow
1. Click **"Assign Plot"** → opens `PlotPickerModal`
2. Select a cemetery map → visual plot picker appears
3. Click an available (green) plot → confirms selection
4. **API:** `POST /api/assign-plot/{contractId}/assign` with `{ plot_id }`
5. **Database changes:**
   - `contracts.plot_id` = selected plot
   - `contracts.status` = `draft` (normal) or stays `for_plot_assignment` (imported)
   - `plots.status` = `occupied` or `full` (depending on lot_type and capacity)
6. Workspace re-fetches; Plot stage turns green

### Plot Stage Completion
- **Complete:** `plot_id` is set AND the `plot` relation exists
- **Needs Action:** `plot_id` is null or plot relation missing

---

## 5. Stage 3 — Payment

The workspace displays a **"Record Payment"** button and a table of existing payments.

### Payment History Table
| Column | Source |
|--------|--------|
| Date | `payments.payment_date` |
| Amount | `payments.amount` |
| Method | `payments.payment_method` |
| OR # | `payments.receipt_number` |
| Notes | `payments.notes` |

### Record Payment Modal
| Field | Input Type | Database Column | Required |
|-------|-----------|----------------|----------|
| Amount (₱) | Number | `payments.amount` | Yes |
| Payment Date | Date | `payments.payment_date` | Yes |
| OR Number | Text | `payments.receipt_number` | No |
| Payment Method | Select | `payments.payment_method` | Yes |
| Notes | Text | `payments.notes` | No |

**Balance Display in Modal:**
| Label | Calculation |
|-------|-------------|
| Total | `contracts.total_amount + contracts.additional_fees_total` |
| Paid | `contracts.amount_paid` |
| Balance | `max(0, Total - Paid)` |

**API:** `POST /api/payments` with:
```json
{
  "contract_id": "ctr-xxx",
  "amount": 5000.00,
  "payment_date": "2026-09-19",
  "payment_method": "cash",
  "receipt_number": "OR-2026-001",
  "notes": ""
}
```

**What happens after payment:**
1. `Payment` record created in `payments` table
2. `refreshPaymentTotals()` called → rewrites `amount_paid` and `balance_remaining` on the contract
3. If `amount_paid >= total_amount + additional_fees_total` → status transitions to `paid`
4. Workspace re-fetches; Payment stage turns green

### Additional Fees
| Button | API | Effect |
|--------|-----|--------|
| **Add Fee** | `POST /api/contracts/{id}/fees` | Creates `ContractAdditionalFee`, may revert status to `rental_computed` |
| **Delete Fee** | `DELETE /api/contracts/{id}/fees/{feeId}` | Removes fee, recalculates totals |

**Fee fields:**
| Field | DB Column | Table |
|-------|-----------|-------|
| Fee Type | `fee_type` | `contract_additional_fees` |
| Amount | `amount` | `contract_additional_fees` |
| Description | `description` | `contract_additional_fees` |

---

## 6. Stage 4 — Print

After payment is complete, the workspace shows **"Generate Contract"** as the next action.

### Generate Contract
- **Button:** "Generate Contract"
- **API:** `POST /api/contracts/{id}/generate`
- **Requires:** status = `paid`
- **Transition:** `paid → pending_approval`
- **Effect:** Contract is submitted for approval; Print stage turns green

### Print Options (after approval)
| Button | Action | Endpoint |
|--------|--------|----------|
| **Print Preview** | Opens HTML in new tab | `GET /api/contracts/{id}/preview` |
| **Download PDF** | Triggers PDF download | `GET /api/contracts/{id}/print` |

---

## 7. Stage 5 — Approval

Approval requires two signatories: **Treasurer** first, then **Mayor**.

### Approval Section Layout

**When status is `pending_approval`:**

| Role | Button | API Endpoint | DB Change |
|------|--------|-------------|-----------|
| Treasurer | "Verify" (green) | `POST /api/contracts/{id}/approve-treasurer` | `approved_by_treasurer_at = NOW()` |
| Mayor | "Verify" (sky-blue) | `POST /api/contracts/{id}/approve-mayor` | `approved_by_mayor_at = NOW()` |

**Rules:**
- Treasurer must approve first
- Mayor button is disabled until Treasurer approves
- No status change on Treasurer approval (timestamp only)
- Mayor approval triggers `markApproved()` → `pending_approval → approved`

**When both approved:**
- Two green "Signed" badges with timestamps
- No buttons visible

**When imported (historical):**
- "Historical Approval" message with import source
- No buttons — approval happened outside the system

---

## 8. Stage 6 — Release

After both approvals, the workspace shows **"Finalize & Release"**.

### Finalize & Release
- **Button:** "Finalize & Release"
- **API:** `POST /api/contracts/{id}/finalize`
- **Requires:** status = `approved` + both approvals present
- **What it does:**
  1. Creates a `Burial` record with:
     - `deceased_name` from `deceased_records`
     - `plot_id` and `plot` details
     - `contract_id` link
     - Payment info
     - Term dates
  2. Calls `markReleased()` → `approved → released`
  3. Logs `FINALIZE_CONTRACT` activity
- **Release stage turns green;** contract is complete

### For Imported Records (Historical Release)
- Shows "Historical Release" notice with import source
- No buttons — release happened outside the system

---

## 9. The Next Action Button

The workspace has a single **"Next Action"** card at the top. It shows the ONE thing you need to do next.

**Priority order (highest first):**

| Priority | Condition | Action Button | What Happens |
|----------|-----------|---------------|--------------|
| 1 | Contract info incomplete | "Complete Contract" | Opens edit page |
| 2 | No plot assigned | "Assign Plot" | Opens plot picker |
| 3 | Payment needed | "Record Payment" | Opens payment modal |
| 4 | Ready to generate | "Generate Contract" | Submits for approval |
| 5a | Needs Treasurer approval | "Treasurer Approval" | Calls approve-treasurer API |
| 5b | Needs Mayor approval | "Mayor Approval" | Calls approve-mayor API |
| 6 | Approved, ready to release | "Finalize & Release" | Calls finalize API |
| 7 | Released + 10-year gate passed | "Renew Contract" | Opens renewal modal (before `contract_date` + 10y the action is hidden and the Renewal card shows the available date) |
| — | Nothing to do | (hidden) | Contract is complete |

**How it works:**
- The backend (`ContractWorkspaceService::computeNextAction()`) evaluates all 7 stages and returns a single `{ key, label, stage }` object
- The frontend (`ContractWorkspace.tsx`) renders a button based on the `key`
- After every action (payment, approval, etc.), the workspace re-fetches from `GET /api/contracts/{id}/workspace` to get the updated next action

---

## 10. Database Connections

### Tables Involved

```
contracts ─────────────────────────────────────────────┐
  ├── clients (client_id)                              │
  ├── plots (plot_id)                                  │
  ├── deceased_records (contract_id, HasOne)           │
  ├── payments (contract_id, HasMany)                  │
  ├── contract_additional_fees (contract_id, HasMany)  │
  ├── burials (contract_id, HasMany)                   │
  ├── burial_permits (contract_id, HasOne)             │
  ├── import_batches (import_batch_id, BelongsTo)      │
  ├── users (prepared_by, BelongsTo)                   │
  ├── inquiries (inquiry_id, BelongsTo)                │
  └── installment_schedules (contract_id, HasMany)     │
```

### Key Relationships
| Relationship | Table | FK | Type |
|---|---|---|---|
| Client | `clients` | `contracts.client_id` | BelongsTo |
| Plot | `plots` | `contracts.plot_id` | BelongsTo |
| Deceased Record | `deceased_records` | `deceased_records.contract_id` | HasOne |
| Payments | `payments` | `payments.contract_id` | HasMany |
| Additional Fees | `contract_additional_fees` | `contract_additional_fees.contract_id` | HasMany |
| Burials | `burials` | `burials.contract_id` | HasMany |
| Burial Permit | `burial_permits` | `burial_permits.contract_id` | HasOne |
| Import Batch | `import_batches` | `contracts.import_batch_id` | BelongsTo |
| Prepared By (Staff) | `users` | `contracts.prepared_by` | BelongsTo |

### How Data Flows

```
User fills form → ContractEditForm.tsx
  → PUT /api/contracts/{id}
    → ContractController::update()
      → Updates contracts table columns
      → Creates/updates deceased_records row
      → Auto-derives expiration_date, ordinance_period, lot_type
      → If all fields present → status = 'rental_computed'

User records payment → RecordPaymentModal.tsx
  → POST /api/payments
    → PaymentController::store()
      → Creates payments row
      → refreshPaymentTotals() on contract
        → amount_paid = SUM(payments.amount)
        → balance_remaining = max(0, total + fees - paid)
      → If fully paid → status = 'paid'

User approves → ApprovalActions.tsx
  → POST /api/contracts/{id}/approve-treasurer (or /approve-mayor)
    → ContractController::approveTreasurer() / approveMayor()
      → Sets approved_by_treasurer_at / approved_by_mayor_at
      → Mayor approval → markApproved() → status = 'approved'

User releases → ContractWorkspace.tsx
  → POST /api/contracts/{id}/finalize
    → ContractController::finalize()
      → Creates burials row
      → markReleased() → status = 'released'
```

---

## 11. Status Flow Diagram

### Normal Contract Lifecycle
```
draft
  │ (assign plot)
  ▼
rental_computed  ←── auto when lot_type + ordinance_period + total_amount set
  │ (record payment)
  ▼
paid              ←── auto when amount_paid >= total_amount + additional_fees
  │ (generate contract)
  ▼
pending_approval
  │ (treasurer + mayor approve)
  ▼
approved
  │ (finalize & release)
  ▼
released
```

### Imported Contract Lifecycle
```
for_plot_assignment
  │ (assign plot)
  ▼
draft
  │ (complete contract)
  ▼
rental_computed
  │ (record payment)
  ▼
paid
  │ (generate contract)
  ▼
pending_approval
  │ (approvals)
  ▼
approved
  │ (finalize)
  ▼
released
```

### Imported as Already Released (Historical)
```
for_plot_assignment
  │ (assign plot)
  ▼
released (historical)  ←── no system actions, all stages marked "historical"
```

### Renewal Flow
```
released (or approved)
  │ (renew)
  ▼
approved (new term, 10 years extended)
  │ (finalize & release)
  ▼
released
```

---

## 12. All Buttons Reference

| Button | Location | Handler | API Call | Effect |
|--------|----------|---------|----------|--------|
| **Complete Contract** | Next Action Card | `router.get(/cemetery-admin/contracts/{id}/edit)` | — | Navigates to edit page |
| **Assign Plot** | Plot Section / Next Action | `handleAssignPlot(plotId)` | `POST /api/assign-plot/{id}/assign` | Sets plot_id, transitions status |
| **Change Plot** | Plot Section | Opens PlotPickerModal | Same as above | Replaces plot assignment |
| **Record Payment** | Payment Section / Next Action | Opens RecordPaymentModal | `POST /api/payments` | Creates payment, updates totals |
| **Generate Contract** | Next Action Card | `handleGenerate()` | `POST /api/contracts/{id}/generate` | `paid → pending_approval` |
| **Treasurer Verify** | Approval Section | `handleTreasurerApprove()` | `POST /api/contracts/{id}/approve-treasurer` | Sets `approved_by_treasurer_at` |
| **Mayor Verify** | Approval Section | `handleMayorApprove()` | `POST /api/contracts/{id}/approve-mayor` | Sets `approved_by_mayor_at`, `pending_approval → approved` |
| **Finalize & Release** | Release Section / Next Action | `handleFinalize()` | `POST /api/contracts/{id}/finalize` | Creates Burial, `approved → released` |
| **Print Preview** | Print Section | `window.open()` | `GET /api/contracts/{id}/preview` | Opens HTML in new tab |
| **Download PDF** | Print Section | `window.open()` | `GET /api/contracts/{id}/print` | Triggers PDF download |
| **Add Fee** | Additional Fees | `handleAddFee()` | `POST /api/contracts/{id}/fees` | Adds penalty/surcharge |
| **Delete Fee** | Additional Fees | `handleDeleteFee(id)` | `DELETE /api/contracts/{id}/fees/{id}` | Removes fee, recalculates |
| **Delete Contract** | Footer | `handleDelete()` | `DELETE /api/contracts/{id}` | Soft-deletes contract |
| **Renew** | Next Action Card | Opens Renew modal | `POST /api/contracts/{id}/renew` | Extends term 10 years; only after `contract_date` + 10 years (else 422) |
| **Edit** | Under Client Info | `router.get(/cemetery-admin/contracts/{id}/edit)` | — | Navigates to edit page |

---

## Quick Reference: What to Do at Each Stage

| You See... | Do This |
|---|---|
| "Complete Contract" button | Click → fill in deceased info, plot details, term dates → Save |
| "Assign Plot" button | Click → pick a plot from the map → Confirm |
| "Record Payment" button | Click → enter payment amount → Confirm |
| "Generate Contract" button | Click → contract submitted for approval |
| "Treasurer Verify" button | Click → treasurer signs off |
| "Mayor Verify" button | Click → mayor signs off |
| "Finalize & Release" button | Click → burial record created, contract released |
| "Renew" button | Click → new 10-year term starts |
