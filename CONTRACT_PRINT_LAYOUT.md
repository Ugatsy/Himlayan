# MTO.F.004 — Contract Print Layout Data Guide

> **Template:** `resources/views/contracts/print/individual.blade.php`
> **Controller:** `app/Http/Controllers/Api/ContractController.php` → `printContract()`
> **Config:** `config/officials.php`
> **PDF engine:** `barryvdh/laravel-dompdf` (8.5in × 13in portrait, `isRemoteEnabled: false`)
> **Images:** base64-embedded via inline `imgDataUri()` helper (reads from `public/images/letterhead/`)

---

## 1. Data Flow

```
contracts table (DB)
       ↓
Contract::with(['client', 'plot', 'preparedBy'])->find($id)
       ↓
ContractController::printContract()
  ├─ derived: $lotCount, $isFamily, $perLotRate
  ├─ derived: $preparedByName, $preparedByPosition (from $contract->preparedBy User)
  ├─ derived: $barangay, $municipality, $province (from $contract->client->address)
  └─ passed to view:
       'contract'          → $contract (Eloquent model)
       'lotCount'          → int (1-5)
       'isFamily'          → bool
       'preparedByName'    → string
       'preparedByPosition'→ string
       'barangay'          → string
       'municipality'      → string
       'province'          → string
       'perLotRate'        → string (e.g. 'P 1,113.60')
       'collectedByPosition'→ string (currently '')
       ↓
individual.blade.php → rendered HTML → DomPDF → download PDF
```

---

## 2. Complete Field Mapping

### 2.1 Header (static, no DB data)

| Blade line | Content | Source |
|---|---|---|
| 47 | Solano Municipal Seal + SGPL logos | `imgDataUri('images/letterhead/solano-seal.png')`, `imgDataUri('images/letterhead/seal-of-local-governance.png')` |
| 50-53 | Republic/Province/Municipality text | Hardcoded in template |
| 56 | Bagong Pilipinas + ISO 9001 logos | `imgDataUri('images/letterhead/bagong-pilipinas.png')`, `imgDataUri('images/letterhead/iso9001-tuvnord.png')` |

### 2.2 Office Title & Document Meta

| Blade line | Content | Source |
|---|---|---|
| 60 | "MUNICIPAL TREASURER'S OFFICE" | Hardcoded |
| 61 | Document Code: `MTO.F.004` | Hardcoded |
| 61 | Control Number: `{year}-______` | `$contract->contract_date->format('Y')` (year only; number filled manually) |

### 2.3 Date

| Blade line | Content | Source |
|---|---|---|
| 65 | `August 27, 2026` | `$contract->contract_date` (Carbon date, format `F j, Y`) |

### 2.4 Addressee

| Blade line | Content | Source |
|---|---|---|
| 67 | Mayor name (uppercase) | `config('officials.mayor')` → env `MUNICIPAL_MAYOR` |
| 68 | Mayor title + "Solano, Nueva Vizcaya" | `config('officials.mayor_title')` → env `MUNICIPAL_MAYOR_TITLE` |

### 2.5 Preamble — Lot Count Checkboxes

| Blade line | Content | Source |
|---|---|---|
| 72 | `[ X ]` one / two / three / four / five | `$lotCount` (int 1-5, derived from `$contract->lot_count`) |
| 72 | "FL" marker (family only) | `$isFamily` (bool, `$contract->lot_type === 'family'`) |

**Logic:** If `$lotCount == 1`, first checkbox is `X`, rest are spaces. If `$lotCount >= 5`, fifth checkbox is `X`.

### 2.6 Condition 1 — Dimension / Lot Area

| Blade line | Individual | Family | Source |
|---|---|---|---|
| 75 | "1 x 2 m or 2 sq m" (static) | Dynamic: `$contract->lot_area` formatted as `X.XX sq m`, or `$contract->dimension`, or `'________'` | `$isFamily` conditional |
| 77 | Location value | Same | `$contract->location` (string, nullable) |

### 2.7 Condition 2 — Rental Rate

| Blade line | Individual | Family | Source |
|---|---|---|---|
| 80 | "P 2,000.00" (static) | `$perLotRate` (computed in controller) | `$isFamily` conditional |

**`$perLotRate` computation (controller line 471-472):**
```php
'P ' . number_format((float) $contract->total_amount / $lotCount, 2)
```

### 2.8 Condition 3 — Commencement / Expiration / Deceased

| Blade line | Field | Source |
|---|---|---|
| 83 | Commencement year | `$contract->commencement_date->format('Y')` |
| 83 | Expiration year | `$contract->expiration_date->format('Y')` |
| 83 | Deceased name (New) | `$contract->deceased_name_new` |
| 84 | Deceased name (Old) | `$contract->deceased_name_old` |
| 85 | Died on (New) | `$contract->died_on_new->format('F j, Y')` |
| 86 | Died on (Old) | `$contract->died_on_old->format('F j, Y')` |
| 87 | Remarks — New / Renewal checkbox | `$contract->contract_type` (`'new'` or `'renewal'`) |

**Remarks checkbox logic:**
- If `contract_type !== 'renewal'` → `[ X ]` New, `[   ]` Renewal
- If `contract_type === 'renewal'` → `[   ]` New, `[ X ]` Renewal

### 2.9 Lessee (Client)

| Blade line | Field | Source |
|---|---|---|
| 98 | Lessee name (uppercase) | `$contract->client->full_name` (via `client()` BelongsTo relationship) |
| 100 | Address (Barangay, Municipality, Province) | Parsed from `$contract->client->address` — split by comma, trimmed |

**Address parsing (controller line 464-467):**
```php
$addressParts = array_map('trim, explode(',', $contract->client?->address ?? ''));
$barangay     = $addressParts[0] ?? '';
$municipality = $addressParts[1] ?? '';
$province     = $addressParts[2] ?? '';
```

### 2.10 Prepared By

| Blade line | Field | Source |
|---|---|---|
| 104 | Preparer name (uppercase) | `$preparedByName` — from `$contract->preparedBy->full_name` (User relationship) |
| 105 | Preparer position | `$preparedByPosition` — from `$contract->preparedBy->department` (default `'Cemetery Admin'`) |

### 2.11 Collection (Payment Receipt)

| Blade line | Field | Source |
|---|---|---|
| 108 | Collected by | `$contract->collected_by` (string, nullable) |
| 108 | Collected by position | `$collectedByPosition` (currently hardcoded `''` in controller) |
| 109 | Amount Paid | `$contract->amount_paid` → `'P' . number_format(value, 2)` |
| 110 | OR Number | `$contract->or_number` |
| 111 | Date Paid | `$contract->date_paid->format('F j, Y')` |

### 2.12 Approval Signatures

| Blade line | Field | Source |
|---|---|---|
| 115 | Recommending Approval — Treasurer name | `config('officials.treasurer')` → env `MUNICIPAL_TREASURER` |
| 115 | Treasurer title | `config('officials.treasurer_title')` → env `MUNICIPAL_TREASURER_TITLE` |
| 116 | Approved by — Mayor name | `config('officials.mayor')` |
| 116 | Mayor title | `config('officials.mayor_title')` |

### 2.13 Footer

| Blade line | Content | Source |
|---|---|---|
| 120 | oneSolano banner | `imgDataUri('images/letterhead/onesolano-footer-banner.png')` (height: 28px) |
| 121 | Contact info (Mobile, Email, Website, FB pages) | Hardcoded in template |

---

## 3. Contract Model Schema (all columns)

From `create_contracts_table` + additional migrations:

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `id` | string (PK) | no | UUID |
| `contract_number` | string | yes | e.g. `HMC-2026-4349` |
| `client_id` | string (FK) | no | → `clients.id` |
| `plot_id` | string (FK) | yes | → `plots.id` |
| `pre_need_plan_id` | string (FK) | yes | → `pre_need_plans.id` |
| `columbary_niche_id` | string (FK) | yes | → `columbary_niches.id` |
| `inquiry_id` | string (FK) | yes | → `inquiries.id` |
| `lot_count` | integer | no | default `1`, clamped to 1-5 in print |
| `location` | string | yes | e.g. `NMC- North #361` |
| `deceased_name_new` | string | yes | |
| `deceased_name_old` | string | yes | |
| `died_on_new` | date | yes | |
| `died_on_old` | date | yes | |
| `born_on_new` | date | yes | |
| `contract_date` | date | no | Cast to Carbon |
| `contract_type` | enum(`new`,`renewal`) | no | default `new` |
| `commencement_date` | date | yes | Cast to Carbon |
| `expiration_date` | date | yes | Cast to Carbon |
| `total_amount` | decimal(12,2) | no | Cast to float |
| `payment_type` | enum(`cash`,`installment`) | no | default `cash` |
| `ordinance_period` | enum(`pre_2002`,`2002_2013`,`2013_present`) | yes | |
| `lot_type` | enum(`individual`,`family`) | yes | Drives `$isFamily` |
| `lot_view` | string | yes | Single / apartment / ground |
| `lot_area` | decimal(10,2) | yes | Cast to float; used for family lot dimension |
| `dimension` | string | yes | Fallback if `lot_area` null |
| `status` | enum | no | draft / permit_issued / rental_computed / paid / pending_approval / approved / released / cancelled |
| `term_status` | string | yes | active / expiring_soon / expired / renewed |
| `prepared_by` | string (FK) | yes | → `users.id` |
| `prepared_by_name` | string | yes | Free-text name override |
| `approved_by_superadmin_at` | datetime | yes | |
| `death_certificate_number` | string | yes | |
| `af_51_number` | string | yes | |
| `af_51_date` | date | yes | |
| `approved_by_treasurer_at` | datetime | yes | |
| `approved_by_mayor_at` | datetime | yes | |
| `amount_paid` | decimal(12,2) | no | default `0`; computed from payments |
| `balance_remaining` | decimal(12,2) | no | default `0`; computed from payments |
| `or_number` | string | yes | Official Receipt number |
| `date_paid` | date | yes | |
| `collected_by` | string | yes | Name of collector |
| `created_at` | timestamp | no | |
| `updated_at` | timestamp | no | |

---

## 4. Related Models

### Client (`clients` table)
| Field | Used in print |
|---|---|
| `full_name` | Lessee name (line 98) |
| `address` | Parsed into Barangay / Municipality / Province (lines 464-467) |

### User (`users` table, via `preparedBy` relationship)
| Field | Used in print |
|---|---|
| `full_name` | Preparer name (line 104) |
| `department` | Preparer position (line 105, default `'Cemetery Admin'`) |

### Plot (`plots` table, via `plot` relationship)
Loaded but not directly used in print template (lot info stored on contract).

---

## 5. Logo Files

All embedded as base64 data URIs via `imgDataUri()`.

| File | Size | Used in |
|---|---|---|
| `public/images/letterhead/solano-seal.png` | ~1.1 MB | Header left (86px height) |
| `public/images/letterhead/seal-of-good-local-governance.png` | ~1.9 MB | Header left (80px height) |
| `public/images/letterhead/bagong-pilipinas.png` | ~46 KB | Header right (56px height) |
| `public/images/letterhead/iso9001-tuvnord.png` | ~258 KB | Header right (56px height) |
| `public/images/letterhead/onesolano-footer-banner.png` | ~455 KB | Footer left (28px height) |

**Header layout (3-column table):**
```
Left (160px)                  Center                    Right (130px)
┌──────────────────┐  ┌──────────────────────┐  ┌──────────────────┐
│ [seal] [SGPL]    │  │ Republic of the Phil  │  │ [Bagong] [ISO]   │
│                  │  │ Province of N.V.      │  │                  │
│                  │  │ MUNICIPALITY OF SOLANO│  │                  │
│                  │  │ National Hwy, Bgy...  │  │                  │
└──────────────────┘  └──────────────────────┘  └──────────────────┘
```

---

## 6. PDF Configuration

| Setting | Value |
|---|---|
| Paper size | 8.5in × 13in (long bond) |
| Margins | 0.5in top/bottom, 0.6in left/right |
| `isRemoteEnabled` | `false` (all images must be base64) |
| Font | Times New Roman, 11.5pt, color `#1f2d5c` |
| Output | `->download("MTO.F.004-{contract_number}.pdf")` |

---

## 7. Variable Dependencies Checklist

For the blade to render without errors, these must be provided:

| Variable | Type | Required |
|---|---|---|
| `$contract` | Contract model (with `client`, `plot`, `preparedBy` relations loaded) | yes |
| `$lotCount` | int (1-5) | yes |
| `$isFamily` | bool | yes |
| `$preparedByName` | string | yes |
| `$preparedByPosition` | string | yes |
| `$barangay` | string | yes |
| `$municipality` | string | yes |
| `$province` | string | yes |
| `$perLotRate` | string | yes (empty string for individual) |
| `$collectedByPosition` | string | yes (can be empty) |
| `config('officials.mayor')` | string | yes |
| `config('officials.mayor_title')` | string | yes |
| `config('officials.treasurer')` | string | yes |
| `config('officials.treasurer_title')` | string | yes |

**Contract model properties accessed in blade:**

| Property | Format | Nullable fallback |
|---|---|---|
| `contract_number` | string | `''` |
| `contract_date` | Carbon → `F j, Y` | `'_______________'` |
| `location` | string | `''` |
| `lot_area` | float → `number_format(,2)` | Falls back to `dimension`, then `'________'` |
| `dimension` | string | `'________'` |
| `commencement_date` | Carbon → `Y` | `'________'` |
| `expiration_date` | Carbon → `Y` | `'________'` |
| `deceased_name_new` | string | `''` |
| `deceased_name_old` | string | `''` |
| `died_on_new` | Carbon → `F j, Y` | `''` |
| `died_on_old` | Carbon → `F j, Y` | `''` |
| `contract_type` | `'new'` / `'renewal'` | — |
| `client->full_name` | string | `''` |
| `collected_by` | string | `''` |
| `amount_paid` | float → `'P' . number_format(,2)` | `''` |
| `or_number` | string | `''` |
| `date_paid` | Carbon → `F j, Y` | `''` |
