# Records & Reports — Import/Export & Nav Merge Notes

> Status: **implemented** — Cemetery Admin uses a single **Reports Center** at `/cemetery-admin/reports` (tabs, no sub-sidebar).  
> Records and Documents are **redirects** into Reports Center. See §7 for the shipped IA.  
> Related: `docs/CONTRACT_WORKSPACE_FLOWS.md`.

---

## 1. Why this note

The Cemetery Admin sidebar has two adjacent entries:

| Label   | Route            | Page                              | Flag                 |
|---------|------------------|-----------------------------------|----------------------|
| Records | `/cemetery-admin/records`   | redirect → Reports (former `DeceasedRecordsPage.tsx` removed) | `feature_for_role:reports` |
| Reports | `/cemetery-admin/reports`   | `ReportsPage.tsx`                 | `feature_for_role:reports` |

They are **almost the same concern** (tabular operational data + import history + spreadsheet export) split across two destinations, while a third page (**Documents**, `/cemetery-admin/documents`) has **no nav item** yet also does export + import-batch history. Goal of this doc: capture how import/export actually works today, where it duplicates, and the open questions for merging into **one Reports-only nav** with a clearer report catalog and filter → export flow.

---

## 2. Navigation (today)

### Cemetery Admin sidebar — `resources/js/Layouts/CemeteryAdminLayout.tsx`

| Label    | href             | Icon         | Module flag  |
|----------|------------------|--------------|--------------|
| Dashboard| `/cemetery-admin/dashboard` | LayoutDashboard | `dashboard` |
| Contracts| `/cemetery-admin/contracts` | FileText     | `contracts`  |
| **Records** | `/cemetery-admin/records` | ScrollText   | `records`    |
| **Reports** | `/cemetery-admin/reports` | Briefcase    | `reports`    |
| Ordinance| `/cemetery-admin/ordinance` | Scale        | `ordinance`  |

- Visibility: `moduleEnabled()` + `super_admin` always true; routes still require `role:cemetery_admin`.
- **No sidebar links** to Documents, Payments, Burials, Inquiries — those pages exist but are unlinked (deep-link / tab-only).

### Routes — `routes/web.php`

| Nav / page     | Path              | Middleware |
|----------------|-------------------|------------|
| Records (redirect) | `GET /cemetery-admin/records`    | `role:cemetery_admin`, `feature_for_role:reports` |
| Reports        | `GET /cemetery-admin/reports`    | `role:cemetery_admin`, `feature_for_role:reports` |
| Documents (redirect, no nav) | `GET /cemetery-admin/documents` | `role:cemetery_admin`, `feature_for_role:reports` |
| ~~Payments~~ (removed) | � | route + flag retired |
| Burials (no nav)   | `GET /cemetery-admin/burials`   | `role:cemetery_admin`, `feature_for_role:burials` |
| Contracts      | `GET /cemetery-admin/contracts`  | `role:cemetery_admin`, `feature_for_role:contracts` |

Legacy unprefixed paths (`/records`, `/reports`, …) redirect to `cemetery_admin.*`.

**Flags:** `FeatureService` modules `records`, `reports`, `contracts` (import APIs + Documents ride on `contracts`). Defaults in `SettingSeeder` (`role.cemetery_admin.records|reports|contracts = 1`). Cache key `features.config`.

---

## 3. What each page does today

### 3.1 Records — `/cemetery-admin/records` (redirects to the Reports Center)

The former `resources/js/Pages/Admin/DeceasedRecordsPage.tsx` was removed; its
contents now live in two places:

1. **Deceased Records CRUD** → `resources/js/Pages/Admin/ContractsPage.tsx` tab → `Components/Admin/DeceasedRecordsContent.tsx`
   - Table of deceased records; search + gender filters.
   - **“Export to Excel”** actually emits **CSV** (`Deceased_Records_Export.csv`) via data-URI; filters applied = search + gender.
2. **Import History** → `resources/js/Pages/Admin/ReportsPage.tsx` → `Components/Admin/ImportBatchList.tsx`
   - Lists `ImportBatch` rows, detail/logs, delete batch.

### 3.2 Reports — `/cemetery-admin/reports`

`resources/js/Pages/Admin/ReportsPage.tsx` — “Cemetery Analytics & Reports”:

- **Report category** select: `occupancy` | `revenue` | `burials`.
- **Start/End date** fields — **display-only** (period label); **not applied** to data. Data = `GET /api/dashboard` + `GET /api/burials`.
- Summary cards per category.
- **Lot Rental Ledger — Combined Report**: paginated 21-col table, client **search**, `window.print()`, **Export Official Excel (.xlsx)** (MTO layout, browser `xlsx` package; exports `filteredLedger` after search).

### 3.3 Documents (removed) — `/cemetery-admin/documents` redirects to the Reports Center

Former `resources/js/Pages/Admin/DocumentsPage.tsx` (deleted in cleanup) used to:

- Reimplements **the same import-batch list** as Records → Import History (same 3 APIs, different styling).
- Empty state mentions an Import button that **does not exist** on this page.
- **Export to Excel** for **all** contracts (`.xlsx`, MTO-style headers) — **no filters**.
- Also used for printed contract term display (current-cycle dates).

### 3.4 Contracts page overlap

`ContractsPage.tsx` tab **“Deceased Records”** re-renders the **same** `DeceasedRecordsContent` as Records (including Export CSV).

---

## 4. How IMPORT works

There are **four** import paths; only one is the Cemetery Admin spreadsheet flow.

### A. Contract / ledger spreadsheet (main Cemetery Admin flow)

**Client:** `Components/Admin/ContractImportModal.tsx`

1. File input: `.xls|.xlsx|.csv` (no server upload).
2. Browser parse via `import('xlsx')`: header auto-detect, multi-row column map, Excel serial dates → preview rows.
3. Template download: `Contracts_Import_Template.csv`.
4. Confirm → `POST /api/import/contracts` with `{ rows, source_file }`.

**Server:** `app/Http/Controllers/Api/ImportController.php`

- `storeContracts()` (~51–291): validate `rows`; create `ImportBatch`; **per-row transaction**: `Client` → `Contract` (`for_plot_assignment`) → optional `Payment` → optional `DeceasedRecord` + `ImportBatchLog` audit; failures → skipped count.
- Response: `{ success, batch_id, created, skipped, errors }`.
- Batch APIs: `GET /api/import-batches`, `GET /api/import-batches/{id}`, `DELETE /api/import-batches/{id}` (cascading cleanup).
- Routes gated by `feature_for_role:contracts`.

**Entry points:** Import History tab (Records) via `ImportBatchList`; **not** on Documents (despite copy).

### B. CLI ledger import

`php cemetery:import-relational {path}` — CSV/XLS/XLSX/ODS, column auto-detect, dedupe on OR number, `--dry-run`, skip-report CSV. Creates Client/Contract/Deceased; **no** ImportBatch linkage.

### C. GIS map JSON restore

`POST /api/cemetery-data/import` (`DataTransferController::import`) — full map bundle (plots, blocks, paths, reference images). Engineer/map_editor, not Cemetery Admin Reports.

### D. CAD/DXF (client-only)

`CadLayoutImportButton` → `parseCadLayout.ts` → plot APIs. Engineer workspace only.

---

## 5. How EXPORT works

### Server-side

| Endpoint | Format | Data |
|----------|--------|------|
| `GET /api/cemetery-data/export` | JSON bundle | Map/GIS tables + embedded images |
| `GET /api/contracts/{id}/print` | PDF (DomPDF) | Single contract MTO form |
| `GET /api/contracts/{id}/preview` | HTML | Same preview |

**No** generic server-side CSV/XLSX streaming for records/ledger/reports.

### Client-side (browser build + download)

| Surface | Handler | Format | Dataset | Filters used |
|---------|---------|--------|---------|--------------|
| Reports | `handleExportLedgerXlsx` | `.xlsx` MTO | `/api/burials` combined ledger | search only |
| Reports | `window.print()` | print/PDF | same | — |
| Documents | `handleExportAll` | `.xlsx` MTO | `/api/contracts?per_page=99999` | none |
| Records | `DeceasedRecordsContent` | **CSV** (label says Excel) | deceased records | search + gender |

| Engineer | map/GeoJSON download | JSON / GeoJSON | GIS bundle | per cemetery |
| Import modal | template | CSV | sample | — |

**Typical export flow:** button → already-loaded API JSON → AOA → `XLSX.utils.aoa_to_sheet` + `writeFile` **or** CSV string + data-URI anchor. **Nothing** round-trips a dedicated export API.

**Duplication:** MTO workbook builder was hand-copied between `ReportsPage.tsx` and `DocumentsPage.tsx` (the latter since removed); ledger CSV logic also on Payments; deceased CSV also embedded in Contracts tab via shared component.

---

## 6. Overlap map — why two navs feel unnecessary

```
Records (/cemetery-admin/records)
├── Deceased table + filters + CSV export          ──┐
├── Import Contracts (modal) + Import History      ──┼── operational “records work”
└── (same deceased content also on Contracts tab)  ──┘

Reports (/cemetery-admin/reports)
├── Category summaries (occupancy/revenue/burials)
├── Date range UI (NOT wired to queries)
├── Combined ledger table + search
├── Print + official .xlsx export                  ──┐
└── (intended home for “generated reports”)        ──┘

Documents (/cemetery-admin/documents) — NO NAV
├── Contracts .xlsx export (unfiltered)            ──┬── export + import history again
├── Import batch list/detail/delete (duplicate UI) ──┘
└── Copy references a missing Import button
```

**Shared concepts split across three pages:** import batches (Records + Documents), spreadsheet export (Records + Reports + Documents + Payments), deceased tables (Records + Contracts), official MTO ledger (Reports vs Documents contracts book).

**Conclusion:** Records and Reports are not complementary product areas — Records is a **data operations** view (import + CRUD tables) and Reports is a **read-only publish** view (summaries + official export). Almost every export the Cemetery Admin needs already exists in one of the two, gated by two flags (`records` vs `reports`) with almost no shared filter model.

---

## 7. Shipped Reports Center (implemented)

**Sidebar:** Dashboard | Contracts | **Reports** | Ordinance (Records removed).

**Page:** `/cemetery-admin/reports` (`Admin/ReportsPage.tsx`) — one page, two tab levels:

```
[ Reports ] [ Import Contracts ] [ Import History ]

Reports:
[ Occupancy ] [ Financial ] [ Burials ] [ Deceased ] [ Contracts ]
→ shared filters → summary cards → filtered table → Export Excel | Export CSV | Print
```

**URL:** `?tab=import|history` and `?report=occupancy|ledger|burials|deceased|contracts`.

**Redirects:** `/cemetery-admin/records` → Reports + Deceased; `/cemetery-admin/documents` → Reports + Contracts.

**Shared code:** `resources/js/Components/Reports/*` (ReportFrame, reportFilters, report components), `resources/js/lib/reportExport.ts`, MTO exporters in `exportMtoLedger.ts` / `exportMtoContracts.ts`.

**Rules enforced:** filtered rows drive Excel/CSV/print; Excel is `.xlsx`; CSV is `.csv`; date filters use real fields (`date_paid`, `burial_date`, `date_of_death`, `contract_date`); import reuses `ContractImportModal` + `ImportBatchList`.

### Consolidation checklist

- [x] One nav item **Reports**; Records removed from `CemeteryAdminLayout`
- [x] Deceased + Import History under Reports tabs
- [x] Documents export/history folded into Contract Register / Import History; routes redirect
- [x] Date filters wired to row fields (not cosmetic period labels only)
- [x] Shared export helpers; CSV labeled CSV; Excel `.xlsx`
- [x] MTO ledger/contract workbooks extracted (no page-local duplicates for reports)
- [ ] Optional: collapse `records` feature flag into `reports` only (Control Panel)
- [ ] Optional: server-side pagination for very large datasets (plots API already paginates)

### Open questions (if revisiting filter/export design)

1. Server-side report endpoints vs client filter (current: client-side on full list APIs; occupancy uses `/api/plots` pagination params).
2. Whether Contracts page’s Deceased Records tab should link only to Reports.
3. Flag collapse `role.cemetery_admin.records` → `reports`.

---

## 8. File index (quick reference)

| Concern | Path |
|---------|------|
| Cemetery Admin nav | `resources/js/Layouts/CemeteryAdminLayout.tsx` |
| Records CRUD | `resources/js/Pages/Admin/ContractsPage.tsx` (Deceased Records tab) |
| Deceased table + CSV | `resources/js/Components/Admin/DeceasedRecordsContent.tsx` |
| Import history UI | `resources/js/Components/Admin/ImportBatchList.tsx` |
| Import modal | `resources/js/Components/Admin/ContractImportModal.tsx` |
| Reports page | `resources/js/Pages/Admin/ReportsPage.tsx` |
| Contracts page (dup tab) | `resources/js/Pages/Admin/ContractsPage.tsx` |
| Import API | `app/Http/Controllers/Api/ImportController.php` |
| CLI import | `app/Console/Commands/ImportRelationalLedger.php` |
| Map JSON import/export | `app/Http/Controllers/Api/DataTransferController.php` |
| Feature flags | `app/Services/FeatureService.php`, `database/seeders/SettingSeeder.php` |
| Routes | `routes/web.php` |
| ~~Payments CSV export~~ (removed with the Lot Rental Ledger) | � |

---

## 9. Next step

- Confirm merge target (**Reports only**) and whether Documents dies or becomes a Reports tab.
- Get filter/export recommendations (§7 open questions) from the second design pass.
- Then draft the concrete restructure PR (nav + page IA + shared export helper + date-range wiring) — **no code changes in this note**.
