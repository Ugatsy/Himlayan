# Himlayan Cemetery Management — Contract Workflow Documentation

> **System:** Laravel + Inertia + React (Himlayan Memorial Park, Solano, Nueva Vizcaya)
> **Form Reference:** MTO.F.004 — Municipal Cemetery Lot Rental Contract

---

## Table of Contents

1. [Overview](#overview)
2. [Path A — Inquirer-Initiated Workflow (Public)](#path-a--inquirer-initiated-workflow-public)
3. [Path B — RCC-Direct Contract Creation (No Inquirer)](#path-b--rcc-direct-contract-contract-creation-no-inquirer)
4. [Single Lot vs Family Lot](#single-lot-vs-family-lot)
5. [Contract Fields — Complete Reference](#contract-fields--complete-reference)
6. [Contract Status Lifecycle](#contract-status-lifecycle)
7. [Manual / Wet-Signature Approval Process](#manual--wet-signature-approval-process)
8. [Plot Assignment & Map Reflection](#plot-assignment--map-reflection)
9. [Deceased Records — Post-Contract Burial Entry](#deceased-records--post-contract-burial-entry)

---

## Overview

The system supports **two entry points** for creating a Lot Rental Contract:

| Path | Trigger | Who starts it |
|------|---------|---------------|
| **A — Inquirer-Initiated** | Public fills out the Inquirer Form on the website | Inquirer (public user) |
| **B — RCC-Direct** | RCC creates a contract directly from the Admin panel | RCC staff |

Both paths converge into the **same contract record** and the same approval workflow.

---

## Path A — Inquirer-Initiated Workflow (Public)

### Step 1: Public Inquirer Submits Form

The inquirer (or their representative) visits the website and fills out one of two forms:

#### Option A1: Inquiry Page (`/inquiry`)
A simpler form, typically accessed from a specific lot's detail page with pre-filled plot info.

**Fields collected:**

| Field | Required | Notes |
|-------|----------|-------|
| Inquirer Last Name | Yes | |
| Inquirer First Name | Yes | |
| Inquirer Middle Initial | No | |
| Inquirer Gender | Yes | `male` / `female` |
| Contact Phone Number | Yes | Primary phone |
| Email Address | No | |
| Deceased Last Name | Yes | |
| Deceased First Name | Yes | |
| Deceased Middle Initial | No | |
| Deceased Gender | Yes | `male` / `female` |
| Requested Burial Date | No | |
| Message / Notes | No | Free-text |

#### Option A2: Inquirer Form (`/inquirer-form`)
The full inquirer form with file upload and cemetery selection.

**Fields collected:**

| Field | Required | Notes |
|-------|----------|-------|
| Inquirer Last Name | Yes | |
| Inquirer First Name | Yes | |
| Inquirer Middle Initial | No | |
| Inquirer Gender | Yes | `male` / `female` |
| Contact Phone Number (up to 3) | Yes (1st) | Additional phones optional |
| Email Address (up to 3) | No | Additional emails optional |
| Cemetery Selection | Yes | Searchable dropdown of engineer-created cemeteries |
| Deceased Last Name | Yes | |
| Deceased First Name | Yes | |
| Deceased Middle Initial | No | |
| Deceased Gender | Yes | `male` / `female` |
| Lot Type | Yes | `single` or `family` |
| Lot Count | Yes | 1–5 (only selectable if `family` type) |
| Message / Notes | No | Free-text |
| Certificate of Death | Yes | PDF/JPG/PNG/WebP, max 10 MB |

**On submission:**
- A `Client` record is auto-created or matched from the contact info
- An `Inquiry` record is created with status `pending`
- The inquiry appears on the RCC's **Inquiries Page** (`/admin/inquiries`)

### Step 2: RCC Reviews the Inquiry

The RCC sees the inquiry on the Inquiries Page and can:

1. **View details** — full inquirer info, deceased info, uploaded certificate
2. **Change status** to `contacted` — after reaching out to the inquirer
3. **Change status** to `approved` — triggers auto-plot reservation + contract creation
4. **Change status** to `rejected` — if the inquiry cannot be fulfilled
5. **Change status** to `closed` — if resolved outside the system

### Step 3: Approval Triggers Automatic Actions

When the RCC sets the inquiry status to **`approved`**, the system automatically:

1. **Reserves the plot** — Sets the plot's status to `reserved`, records burial date, inquirer name, and deceased name on the plot
2. **Creates a draft contract** — Auto-generates a `Contract` record with:

```
Contract Number:  HMC-{YYYY}-{random 4-digit}
Status:           draft
Client:           from the inquiry
Plot:             assigned plot from the inquiry
Inquiry Link:     linked via inquiry_id
Location:         cemetery name from the inquiry
Deceased Name:    from the inquiry
Commencement:     today
Expiration:       today + 10 years
Payment Type:     installment (default)
Total Amount:     plot price
```

### Step 4: RCC Opens the Draft Contract

The RCC navigates to **Contracts Page** (`/admin/contracts`) and opens the draft. The "Deed" button on the InquiriesPage also deep-links directly to the contract edit form.

The RCC then fills in the remaining deed fields (see [Contract Fields](#contract-fields--complete-reference) below) — ordinance period, lot type (individual/family), lot area, dimensions, etc.

---

## Path B — RCC-Direct Contract Creation (No Inquirer)

The RCC can bypass the entire inquirer flow and create a contract directly. This is the **manual walk-in** process.

### Step 1: RCC Clicks "Create Draft Contract"

On the **Contracts Page**, the RCC clicks the "Create Draft Contract" button. A modal form opens with:

#### Client / Owner Selection
| Field | Required | Notes |
|-------|----------|-------|
| Client | Yes | Dropdown of existing clients, OR inline "New Client" form |
| New Client First Name | If new | |
| New Client Last Name | If new | |
| New Client Phone | If new | |
| New Client Email | If new | |
| New Client Address | If new | |

#### Plot Assignment
| Field | Required | Notes |
|-------|----------|-------|
| Plot | Yes | Dropdown + clickable MiniCemeteryMap to pick visually |

#### Contract Details
| Field | Required | Notes |
|-------|----------|-------|
| Contract Type | Yes | `new` or `renewal` |
| Contract Date | Yes | Defaults to today |
| Lot Type | Yes | `individual` or `family` |
| Lot Count | Yes | Number of lots (default: 1) |
| Location | Yes | Physical location text (e.g. "Solano Municipal Cemetery, Brgy. Roxas...") |

#### Deceased Information
| Field | Required | Notes |
|-------|----------|-------|
| Deceased Name (New) | Yes | Person to be interred |
| Date of Death (New) | No | |
| Deceased Name (Old) | No | Previous occupant, if any |
| Date of Death (Old) | No | |

#### Rental Period
| Field | Required | Notes |
|-------|----------|-------|
| Commencement Date | Yes | Rental start |
| Expiration Date | Yes | Rental end (default: commencement + 10 years) |

#### RCC Details (Ordinance & Lot Specs)
| Field | Required | Notes |
|-------|----------|-------|
| Ordinance Period | Yes | `pre_2002`, `2002_2013`, or `2013_present` |
| Lot Area (sqm) | No | e.g. `2.00` |
| Dimension | No | e.g. "1m x 2m" |

#### Payment Information
| Field | Required | Notes |
|-------|----------|-------|
| Total Amount | Yes | Computed from lot_count × ordinance fee |
| Payment Type | Yes | `cash` or `installment` |
| Amount Paid | No | Initial payment, if any |
| OR Number | No | Official Receipt number |
| Date Paid | No | |
| Collected By | No | Cashier/RCC name |

#### Government Documents
| Field | Required | Notes |
|-------|----------|-------|
| Death Certificate Number | No | |
| AF-51 Number | No | Application form number |
| AF-51 Date | No | |

### Step 2: Contract is Created

On submit, the contract is saved with status `draft` (or auto-transitions to `rental_computed` if lot_type + ordinance_period + total_amount are all provided). The RCC can then proceed through the status lifecycle.

### Additional Direct Entry: CSV Import

The RCC can also bulk-import contracts via CSV. For each row:
- Auto-creates a client if one doesn't exist from the contact info
- Creates a contract with all mapped fields

---

## Single Lot vs Family Lot

The system uses **two different lot_type enums** — one on the **Plot** (map geometry) and one on the **Contract** (deed form):

### Plot Lot Type (Map & Catalog)

| Value | Description | Typical Capacity |
|-------|-------------|-----------------|
| `single` | Individual burial plot | 1 burial |
| `family` | Family plot, can hold multiple burials | 2–5 burials |
| `apartment` | Multi-tier columbarium-style | Varies |
| `path` | Walkway / pathway (non-burial) | N/A |
| `border` | Border/edge marker | N/A |
| `entrance` | Gate/entrance marker | N/A |
| `block` | Block section marker | N/A |

### Contract Lot Type (Deed Form — MTO.F.004)

| Value | Description | Used When |
|-------|-------------|-----------|
| `individual` | Single person/lot contract | 1 lot, single burial |
| `family` | Family contract covering multiple lots | 2–5 lots, family burials |

### Key Differences

| Aspect | Individual (Single) Lot | Family Lot |
|--------|------------------------|------------|
| **Lot Count on Contract** | 1 | 2–5 |
| **Total Amount** | 1 × ordinance fee | lot_count × ordinance fee |
| **Deceased Persons** | 1 name on deed | Multiple names possible |
| **Map Representation** | Single plot cell | Cluster of adjacent plot cells |
| **Inquirer Form** | Lot type = `single`, lot_count = 1 | Lot type = `family`, lot_count = 1–5 |
| **Ordinance Fee** | Same per-lot rate | Same per-lot rate, multiplied by count |
| **Typical Size** | ~2 sqm per lot | ~2 sqm per lot × count |
| **Rental Period** | 10 years from commencement | 10 years from commencement |

### Pricing Formula

```
total_amount = lot_count × lot_fee
```

Where `lot_fee` comes from the ordinance settings (default ₱2,000 per lot for the `2013_present` period).

---

## Contract Fields — Complete Reference

These are **all fields** on the `contracts` table, organized by section as they appear in the admin form and printed deed:

### Identification

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | string (UUID) | Auto | Primary key, format: `ctr-{uuid}` |
| `contract_number` | string | Auto | Format: `HMC-{YYYY}-{4-digit random}` |
| `contract_date` | date | Yes | Date the contract is created |
| `contract_type` | enum | Yes | `new` or `renewal` |

### Parties

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `client_id` | string (FK) | Yes | The lot owner / lessee |
| `prepared_by` | string (FK) | Auto | The RCC user who prepared the contract |
| `inquiry_id` | string (FK) | No | Link to the originating inquiry (null if RCC-direct) |

### Lot / Plot Information

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `plot_id` | string (FK) | No | The assigned plot on the cemetery map |
| `lot_type` | enum | Yes | `individual` or `family` |
| `lot_count` | integer | Yes | Number of lots (1–5), default: 1 |
| `lot_area` | decimal(10,2) | No | Area in square meters |
| `dimension` | string | No | e.g. "1m x 2m" |
| `location` | string | Yes | Physical location text (cemetery name + address) |

### Deceased Information

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `deceased_name_new` | string | Yes | Name of person to be interred |
| `died_on_new` | date | No | Date of death of new deceased |
| `deceased_name_old` | string | No | Previous occupant (for renewal/transfer) |
| `died_on_old` | date | No | Date of death of previous occupant |

### Rental Period

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `commencement_date` | date | Yes | Rental start date |
| `expiration_date` | date | Yes | Rental end date (default: +10 years) |

### Ordinance & Pricing

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `ordinance_period` | enum | Yes | `pre_2002`, `2002_2013`, or `2013_present` |
| `total_amount` | decimal(12,2) | Yes | Total rental amount |
| `payment_type` | enum | Yes | `cash` or `installment` |
| `amount_paid` | decimal(12,2) | Auto | Sum of recorded payments |
| `balance_remaining` | decimal(12,2) | Auto | `total_amount - amount_paid` |

### Payment Details

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `or_number` | string | No | Official Receipt number |
| `date_paid` | date | No | Date of payment |
| `collected_by` | string | No | Name of cashier/RCC who collected |

### Government Documents

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `death_certificate_number` | string | No | |
| `af_51_number` | string | No | AF-51 application form number |
| `af_51_date` | date | No | Date of AF-51 |

### Approval Signatures (Wet-Signature Workflow)

| Field | Type | Description |
|-------|------|-------------|
| `approved_by_superadmin_at` | datetime | Super admin approval timestamp |
| `approved_by_treasurer_at` | datetime | Treasurer wet-signature timestamp |
| `approved_by_mayor_at` | datetime | Mayor wet-signature timestamp |

### System References

| Field | Type | Description |
|-------|------|-------------|
| `pre_need_plan_id` | string (FK) | Link to pre-need plan (if applicable) |
| `columbary_niche_id` | string (FK) | Link to columbary niche (if applicable) |

---

## Contract Status Lifecycle

The contract progresses through **7 statuses** in a strict state machine:

```
┌──────────┐
│  DRAFT   │  ← Initial status on creation
└────┬─────┘
     │
     ▼
┌──────────────────┐
│  PERMIT_ISSUED   │  ← Burial permit is issued
└────┬─────────────┘
     │
     ▼
┌──────────────────────┐
│  RENTAL_COMPUTED     │  ← lot_type + ordinance + amount all set
└────┬─────────────────┘
     │
     ▼
┌──────────┐
│  PAID    │  ← Payment(s) recorded
└────┬─────┘
     │
     ▼
┌─────────────────────┐
│  PENDING_APPROVAL   │  ← "Generate Contract" clicked (wet-sig ready)
└────┬────────────────┘
     │
     ▼
┌──────────────┐
│  APPROVED    │  ← Mayor signed (treasurer must sign first)
└────┬─────────┘
     │
     ▼
┌──────────────┐
│  RELEASED    │  ← Final — also creates Burial record
└──────────────┘
```

**Cancelled** can be set from any status.

### Transition Rules (server-enforced)

| Target Status | Can Come From |
|---------------|---------------|
| `permit_issued` | `draft` |
| `rental_computed` | `draft`, `permit_issued` |
| `paid` | `permit_issued`, `rental_computed` |
| `pending_approval` | `rental_computed`, `paid` |
| `approved` | `pending_approval` |
| `released` | `approved` |

### What Triggers Each Transition

| Status Change | Trigger |
|---------------|---------|
| `draft` → `rental_computed` | Auto — when `lot_type`, `ordinance_period`, and `total_amount` are all filled in |
| `→ paid` | When a payment is recorded on the contract |
| `paid` → `pending_approval` | RCC clicks **"Generate Contract"** — copies AF-51 and payment data into the deed |
| `pending_approval` → `approved` | **Mayor signs** the printed contract (after Treasurer has signed) |
| `approved` → `released` | RCC clicks **"Release"** — also creates a Burial record in Deceased Records |

---

## Manual / Wet-Signature Approval Process

After the contract is finalized in the system and printed, the **physical paper-based workflow** begins:

### Step 1: RCC Generates & Prints the Contract

1. RCC opens the contract in the system (status: `paid` or `pending_approval`)
2. RCC clicks **"Generate Contract"** — this:
   - Copies AF-51 number and payment details into the contract
   - Sets status to `pending_approval`
   - Enables the **Print** button
3. RCC clicks **Print** — generates the MTO.F.004 deed PDF with:
   - Contract number, date
   - Client/owner name and address
   - Plot number and location
   - Lot type, lot area, dimensions
   - Deceased name and date of death
   - Commencement and expiration dates
   - Total amount, payment type, amount paid, balance
   - Ordinance period reference
   - Signature lines for: Prepared by (RCC), Treasurer, Mayor

### Step 2: RCC Gives Contract to Informant for Signing

The RCC physically hands the printed contract to the **informant** (the person representing the deceased's family). The informant:
- Reviews the contract terms
- Signs as the contracting party / lessee representative

### Step 3: Contract Goes to the Treasurer

The informant (or RCC) brings the signed contract to the **Municipal Treasurer's Office**. The Treasurer:
- Verifies payment (cash or installment records)
- Signs the contract in the "Approved by Treasurer" line
- Stamps with the official treasury seal

### Step 4: Contract Goes to the Mayor

After the Treasurer signs, the contract goes to the **Mayor's Office**. The Mayor:
- Reviews the contract and Treasurer's approval
- Signs the contract in the "Approved by Mayor" line
- Stamps with the municipal seal

### Step 5: RCC Confirms Approval on System

Once the Mayor has signed, the RCC returns to the system and:

1. Opens the contract (status: `pending_approval`)
2. Records the **Treasurer's signature timestamp** — clicks "Approve Treasurer" → sets `approved_by_treasurer_at`
3. Records the **Mayor's signature timestamp** — clicks "Approve Mayor" → sets `approved_by_mayor_at`
4. System transitions status to `approved`

### Step 6: Contract is Released

The RCC clicks **"Release"** on the approved contract:
- Status transitions to `released`
- A **Burial record** is automatically created in Deceased Records
- The plot status changes to `occupied` on the map
- Deceased person's info is reflected on the cemetery map

---

## Plot Assignment & Map Reflection

### How the Plot is Linked to a Contract

- `contracts.plot_id` → foreign key to `plots.id`
- When a contract is created with a plot, the plot status changes to `reserved`
- When the contract is released, the plot status changes to `occupied`

### Plot Number & Location on the Contract

The contract includes:
- **Plot Number** — from `plots.plot_number` (e.g. "A-12", "B-05")
- **Section** — from `plots.section` (e.g. "Lawn Gardens", "Garden Terraces")
- **Location** — the `contracts.location` free-text field (e.g. "Solano Municipal Cemetery, Brgy. Roxas, Solano, Nueva Vizcaya")

### Map Reflection

Once a contract reaches `released` status:
1. The **plot cell on the memorial map** changes color from `reserved` (yellow) to `occupied` (red/gray)
2. The **deceased person's name** is stored on the plot's `deceased_names` JSON field
3. Clicking the plot on the map shows:
   - Deceased name(s)
   - Burial date
   - Section and plot number
   - Contract reference
4. The plot is no longer available in the public lot catalog

### Occupant Info Shown on Map

From the plot record:
```
deceased_names   — JSON array of names buried in this plot
burial_date      — date of interment
inquirer_name    — name of the person who inquired
deceased_name    — primary deceased name
lease_started_at — from contract commencement_date
lease_expires_at — from contract expiration_date
```

---

## Deceased Records — Post-Contract Burial Entry

When the contract is **released**, a Burial record is auto-created. The RCC can also manually create or edit burial records. These fields are part of the deceased record:

### Burial Identification

| Field | Description |
|-------|-------------|
| `ledger_number` | Excel ledger number |
| `tomb_lot_no` | Tomb/lot number text |
| `tomb_lot_letter` | Sub-letter (e.g. "A", "FL" for apartments) |
| `tomb_size` | Size code (e.g. "L2", "FL") |
| `section` | Cemetery section |

### Deceased Person

| Field | Description |
|-------|-------------|
| `deceased_name` | Primary name (old/previous occupant) |
| `deceased_name_new` | New/current name (person being interred) |
| `date_of_birth` | Birth date |
| `date_of_death` | Old death date |
| `date_of_death_new` | New death date |
| `burial_date` | Interment ceremony date/time |
| `burial_status` | `scheduled` / `completed` / `cancelled` |

### Informant Information

| Field | Description |
|-------|-------------|
| `informant_name` | Full name of informant |
| `informant_address_no` | House/building number |
| `informant_address_street` | Street name |
| `informant_address_brgy` | Barangay |
| `informant_address_town` | Town/municipality |

### Payment & Documents

| Field | Description |
|-------|-------------|
| `date_paid` | Application date |
| `receipt_number` | OR/receipt number |
| `amount_paid` | Amount paid |
| `term_begin` | Rental term start year |
| `term_end` | Rental term end year |
| `death_certificate_number` | |
| `af_number` | AF form number |
| `af_date` | AF form date |

### Links

| Field | Description |
|-------|-------------|
| `plot_id` | FK → plots |
| `contract_id` | FK → contracts |
| `scheduled_by` | FK → users (who scheduled the burial) |

---

## Summary — End-to-End Flow Diagram

```
INQUIRER (Public)                    RCC (Admin)                      TREASURER              MAYOR
       │                                  │                              │                    │
       │  1. Fill inquiry form            │                              │                    │
       ├──────────────────────────────►   │                              │                    │
       │                                  │  2. Review inquiry           │                    │
       │                                  │  3. Approve → auto-reserve   │                    │
       │                                  │     plot + create contract   │                    │
       │                                  │                              │                    │
       │                                  │  4. Fill deed details        │                    │
       │                                  │  5. Record payment           │                    │
       │                                  │  6. Generate contract        │                    │
       │                                  │  7. Print MTO.F.004          │                    │
       │                                  │                              │                    │
       │                                  │  8. Give to informant        │                    │
       │  ◄── 9. Informant signs ─────────┤                              │                    │
       │                                  │                              │                    │
       │                                  │  10. Bring to Treasurer ────►│                    │
       │                                  │                              │  11. Verify & sign │
       │                                  │                              ├──────────────►     │
       │                                  │                              │                    │  12. Sign
       │                                  │  ◄──── 13. Return signed ────┤◄───────────────────┤
       │                                  │                              │                    │
       │                                  │  14. Record on system        │                    │
       │                                  │      (treasurer timestamp)   │                    │
       │                                  │      (mayor timestamp)       │                    │
       │                                  │  15. Status → approved       │                    │
       │                                  │  16. Release                 │                    │
       │                                  │      → status → released     │                    │
       │                                  │      → burial record created │                    │
       │                                  │      → plot → occupied       │                    │
       │                                  │      → map reflects deceased │                    │
```

---

## Key System Files Reference

| Purpose | File |
|---------|------|
| Contract Model | `app/Models/Contract.php` |
| Contract Controller | `app/Http/Controllers/Api/ContractController.php` |
| Inquiry Controller | `app/Http/Controllers/Api/InquiryController.php` |
| Contracts Admin Page | `resources/js/Pages/Admin/ContractsPage.tsx` |
| Inquiries Admin Page | `resources/js/Pages/Admin/InquiriesPage.tsx` |
| Inquirer Form (Public) | `resources/js/Pages/Public/InquirerFormPage.tsx` |
| Inquiry Form (Public) | `resources/js/Pages/Public/InquiryPage.tsx` |
| Deceased Records Page | `resources/js/Pages/Admin/DeceasedRecordsPage.tsx` |
| Memorial Map | `resources/js/Pages/Public/MemorialMapPage.tsx` |
| Contract Migration | `database/migrations/2026_08_01_000006_create_contracts_table.php` |
| TypeScript Types | `resources/js/types/index.ts` |
