# Two-plot automatic matching acceptance record

Date: 2026-11-01. Verdict: **PARTIAL — Automated integration passed but browser steps remain unverified.**

## Scope and isolation

Exactly two tests run sequentially against one private SQLite `:memory:` connection, so the
second test also checks both completed plots together. The test refuses any environment other
than `testing` with an in-memory SQLite configuration before executing migrations or writes.
It runs ordinary `migrate` on a newly created private PDO connection; it does not use
`RefreshDatabase`, `migrate:fresh`, reset, rollback, seeders, or an application database.
The connection disappears at process exit. Evidence is a snapshot, not persistent application data.

No isolated cemetery was preloaded in this empty connection. Minimal synthetic map metadata,
two block polygons, two staff accounts and a three-node/two-edge walkway were provided as test
context. Only the two grave plots and two imported deceased records were created. No clients,
contracts, payments or burial-ledger rows were created. No existing local/production database was
read or changed. No browser automation package/tool was available; no browser session was run.

## XLSX fixtures and actual importer

Files, relative to the repository root:

- `tests/Fixtures/two-plot-matching/TEST_CEMETERY_ADMIN_IMPORT_BEFORE_PLOT.xlsx`
- `tests/Fixtures/two-plot-matching/TEST_CEMETERY_ADMIN_IMPORT_AFTER_PLOT.xlsx`

Both files now use `C:\Users\Jameson\Downloads\NMC-EAST.xlsx` as their layout reference:
21 original merged ranges, original 21-column arrangement, multi-row headers, column widths
and cell styles. Only the sheet/title identify NORTH or SOUTH instead of EAST. Original registry
data rows were removed. Each workbook has one sheet and one synthetic data row at Excel row 6.

| File | B6 — Name of Deceased (Old) | G6 — Loc. | H6 — Tomb/Lot No. |
| --- | --- | --- | --- |
| Before plot | TEST NORTH PERSON | NMC-NORTH | NMC-NORTH-901 |
| After plot | TEST SOUTH PERSON | NMC-SOUTH | NMC-SOUTH-901 |

A6 is the synthetic sequence number 1; all other data fields are blank. No date is required.
The before-plot filename has been corrected from the earlier `RRC` typo to `Cemetery Admin`.

No death/birth/burial date, client, phone, receipt, amount or payment
is included: the standalone importer requires only a name and lot reference. Explicit
`historical_occupancy_register: true` proves physical occupancy for these synthetic cases.
LOC is the supplementary NMC-NORTH/NMC-SOUTH section prefix; Tomb/Lot No. remains authoritative.
The existing prefix comparison accepts these as consistent, so no disagreement warning is expected.

`prepare.mjs` validates the saved XLSX files without overwriting them, then extracts and executes the current
`handleFileChange` and `buildImportRows` functions using the installed TypeScript/XLSX packages.
Only React state/preview callbacks are captured; parsing and payload mapping are the actual
application functions, not a second parser. Both parser checks passed. `parsed-imports.json`
contains their one-row standalone requests plus workbook/parser SHA-256 hashes. The PHP tests
verify those hashes before using the requests through the authenticated real import endpoints.
This is headless parser/API integration, not a rendered UI/file-picker test.

## TEST 1 — Cemetery Admin IMPORT FIRST

- Imported record created: **PASS** (1 created, 0 skipped).
- Initially unassigned: **PASS** (`plot_id` and `contract_id` null, historical confirmation true).
- Engineer created plot: **PASS**, via authenticated `POST /api/plots`.
- Automatically linked: **PASS**, exact deceased ID in `auto_matched`, assigned true.
- Correct deceased: **PASS**, TEST NORTH PERSON, original NMC-NORTH-901 reference preserved.
- Final occupancy: **1 / 2**, remaining **1**, reserved/allocated-only count **0**.
- Final status: **occupied**, both computed and cached.

Before import, global queries included soft-deleted plots and pending contract/deceased references;
NMC-NORTH-901 was unused and unreserved, and the Engineer list endpoint contained no such plot.
Preview returned `UNMATCHED` and wrote no deceased record. Import remained unassigned until
Engineer creation. No assignment/reconciliation endpoint was used.

## TEST 2 — ENGINEER PLOT FIRST

- Empty plot created: **PASS**, via authenticated single-row `POST /api/plots/bulk` (workspace save path).
- Initially Available: **PASS**, 0 occupants, capacity 2, remaining 2.
- Cemetery Admin import preview matched: **PASS**, NMC-SOUTH-901, `MATCHED`, projected allocation 0 → 1.
- Automatically linked: **PASS**, import reports `matched_deceased: 1` immediately.
- Correct deceased: **PASS**, TEST SOUTH PERSON, original NMC-SOUTH-901 reference preserved.
- Final occupancy: **1 / 2**, remaining **1**, reserved/allocated-only count **0**.
- Final status: **occupied**, both computed and cached.

The second reference was globally unused/unreserved before its plot was created. NORTH already
existed while SOUTH was matched; both final relationships and both polygon-derived block IDs
were checked together. No extra grave was introduced to simulate another cemetery collision.

## Evidence and final cross-check

Machine-readable evidence with actual generated record/import IDs:
`tests/Fixtures/two-plot-matching/evidence.json`. Rerunning replaces this snapshot with new IDs.

| Property | AUTO-MATCH-001 | AUTO-MATCH-002 |
| --- | --- | --- |
| Plot number | NMC-NORTH-901 | NMC-SOUTH-901 |
| Cemetery ID | acceptance-two-plot-cemetery | acceptance-two-plot-cemetery |
| Block ID | block-acceptance-north | block-acceptance-south |
| Deceased | TEST NORTH PERSON | TEST SOUTH PERSON |
| Preview | UNMATCHED | MATCHED |
| Import result | 1 created; initially 0 matched | 1 created; immediately 1 matched |
| Auto-match trigger | Engineer plot create | Cemetery Admin import confirm |
| Confirmed occupants / capacity | 1 / 2 | 1 / 2 |
| Remaining | 1 | 1 |
| Computed / cached status | occupied / occupied | occupied / occupied |
| Historical confirmation | true | true |
| Duplicate persons/assignments | 0 | 0 |
| Outcome (API/database) | PASS | PASS |

The final database has exactly 2 plot rows (including soft-deleted), 2 deceased rows, and 0 rows
in clients/contracts/payments/burials. There are 2 plots in the computed occupied SQL scope.
Each person has exactly one direct link to their intended plot. Repeated Engineer detail GETs
return the same saved associations and occupancy summaries; they do not trigger reconciliation.
These are fresh database/model/API reads, not marker-color assertions or hardcoded status writes.

## PUBLIC MAP CHECK

**PASS through public APIs for both names; browser navigation NOT VERIFIED.**

- Each exact name search returns one correct plot number, plot ID and cemetery ID.
- The lightweight guest marker list reports `occupied` and omits the deceased relation tree.
- On-demand detail returns the correct name, 1 occupant and 1 remaining slot.
- Search/list/detail contain no client ID, contact number, amount paid, balance, contract number
  or contract ID. The two standalone people are intentionally public under the existing policy;
  no visibility rule or feature flag was bypassed.
- A* receives the cemetery from the matched plot and the actual saved grave coordinates. NORTH
  routes `acceptance-gate → acceptance-path-north`; SOUTH routes
  `acceptance-gate → acceptance-path-south`. All route nodes belong to the test cemetery.

## AUTOMATED TEST RESULTS

Commands executed:

```powershell
node tests/Fixtures/two-plot-matching/prepare.mjs
& 'C:\Projects\php-8.5.12\php.exe' artisan test --colors=never tests/Feature/TwoPlotAutomaticMatchingAcceptanceTest.php
git diff --check
```

Exact tests:

1. `test_import_before_engineer_plot_creation_auto_matches_and_updates_occupancy`
2. `test_engineer_plot_before_import_auto_matches_and_updates_occupancy`

Latest registry-layout result: **2 passed, 0 failed, 243 assertions**, 3.70 seconds. Both real XLSX parser checks
passed. `git diff --check` passed (pre-existing CRLF notices only). No broad suite was rerun or
extra synthetic grave scenario added for this focused acceptance run. The earlier 942-test suite
result remains historical, not a claim of a new full-suite run.

**Confirmed defect fixed:** the initial acceptance failed because a full NMC-NORTH-901 reference
inside a block labelled NORTH was coerced to integer 0, then saved as NORTH-1. Single and bulk
plot creation now preserve explicitly supplied nonnumeric references. Existing numeric block
sequence calculation is unchanged. The two tests cover both creation endpoints. The matching
and occupancy engines, authorization, feature flags and business verification rules were unchanged.

**Registry-parser defect fixed during fixture conversion:** the original registry has both
`Tomb/Lot No.` and a later `Tomb/Lot Size` column. The generic tomb/lot header matcher let the
size column overwrite the identifier column, yielding a blank reference for these records.
The parser now excludes size headers from that identifier mapping. Both current workbook/parser
checks and both isolated import/matching scenarios pass with the preserved reference layout.

## MANUAL TESTING REQUIRED

The in-memory test environment has been disposed. Do not import these files into the normal
localhost site unless its database is independently verified as disposable. No persistent browser
environment was prepared and no normal Docker image was restarted. Use a separately configured
isolated UI environment; do not reset or seed an existing cemetery database.

### Preconditions in an isolated UI environment

1. Sign in as Engineer and select an existing isolated test cemetery; record its `cemetery_id`.
   Use its existing NORTH/SOUTH blocks. If no such isolated environment exists, stop the manual
   write steps until one is available; do not create an entire cemetery for this checklist.
2. Verify both exact numbers, including soft-deleted and reserved references, globally using
   the read-only queries below and inspect the Engineer plot list. A collision requires two new
   consistent test identifiers and regenerated fixtures; do not reuse/delete existing records.
3. Record the actual cemetery/block IDs. Choose points inside their polygons (the automated
   fixture coordinates are only appropriate for its synthetic polygons). Keep browser Network open.

### TEST 1 in the browser

1. As Cemetery Admin, open Reports Center → Import Contracts → Open import dialog.
2. Enable **historical deceased records only** and **verified historical grave-occupancy register**.
3. Upload `TEST_CEMETERY_ADMIN_IMPORT_BEFORE_PLOT.xlsx`. Expect exactly one row: TEST NORTH PERSON,
   reference NMC-NORTH-901, `UNMATCHED`; LOC should read NMC-NORTH.
4. Confirm once. Check one created, zero matched, historical flag true and null plot ID. There
   must be no client/contract/payment created.
5. As Engineer, select the test cemetery/NORTH block and the Ground tool (key 3). Place exactly
   one lot inside the block. The normal placement UI initially generates a number; open this
   same lot's Details editor, set Plot Number **NMC-NORTH-901**, Ground and capacity **2**, then
   **Save Details**. Do not create a second lot or use manual Assign/Reconcile. This final identity
   save should trigger matching; the API acceptance instead submits the final values on create.
6. Inspect the save's `auto_matched` response/HUD notification, then reopen the relationship
   panel: TEST NORTH PERSON, direct records 1, occupied 1, capacity 2, remaining 1, Occupied.
7. Refresh, reopen the lot, pan and zoom. The relationship must persist without a matching action.

### TEST 2 in the browser

1. As Engineer, place exactly one Ground lot inside SOUTH; edit this same lot to number
   **NMC-SOUTH-901**, capacity **2**, then Save Details. Verify **0 / 2, Available**, remaining 2.
2. As Cemetery Admin, open a new import dialog, enable both options again and upload
   `TEST_CEMETERY_ADMIN_IMPORT_AFTER_PLOT.xlsx`. Expect one TEST SOUTH PERSON row, reference NMC-SOUTH-901,
   `MATCHED`, correct matched plot and projected 0/2 → 1/2. LOC should read NMC-SOUTH.
3. Confirm once. Expect one created/one matched; no manual reconciliation or Engineer save.
4. Return to Engineer, reopen SOUTH, then refresh/reopen again: TEST SOUTH PERSON, **1 / 2,
   Occupied**, remaining 1. Verify NORTH is still linked only to TEST NORTH PERSON.

The current matching-preview table shows lot reference/name/matched number/capacity/result; it
does **not** have separate Cemetery/Block columns. Their identity passed database/Engineer-detail
checks, but the requested display in the preview itself is not available. This focused pass did
not redesign the table. Record that display limitation instead of marking those columns PASS.

### Public browser checks and read-only evidence

1. Sign out/use a guest window. Search each exact TEST name on the Public Interactive Memorial Map.
2. Select each suggestion; check the intended cemetery, grave number and Occupied status.
3. Confirm detail enrichment, correct person and walking-route destination; switch between names
   and verify NORTH/SOUTH do not exchange details/routes. Capture Network responses and inspect
   absence of private client/payment/contract fields.
4. Capture the following targeted reads from the isolated UI database. Do not run write SQL.

```sql
-- Before either manual journey: check active/soft-deleted plots and held references globally.
SELECT id, plot_number, cemetery_id, block_id, deleted_at
FROM plots WHERE plot_number IN ('NMC-NORTH-901', 'NMC-SOUTH-901');
SELECT id, plot_id, legacy_plot_location, status
FROM contracts WHERE legacy_plot_location IN ('NMC-NORTH-901', 'NMC-SOUTH-901');
SELECT id, full_name, plot_id, contract_id, legacy_plot_location,
       historical_occupancy_confirmed
FROM deceased_records
WHERE legacy_plot_location IN ('NMC-NORTH-901', 'NMC-SOUTH-901')
   OR full_name IN ('TEST NORTH PERSON', 'TEST SOUTH PERSON');

-- After both journeys: links, confirmation and cached status (read the live summary API too).
SELECT p.id AS plot_id, p.plot_number, p.cemetery_id, p.block_id, p.capacity,
       p.status AS cached_status, d.id AS deceased_id, d.full_name,
       d.contract_id, d.historical_occupancy_confirmed
FROM plots p LEFT JOIN deceased_records d ON d.plot_id = p.id AND d.contract_id IS NULL
WHERE p.plot_number IN ('NMC-NORTH-901', 'NMC-SOUTH-901')
ORDER BY p.plot_number;
```

For each resulting plot ID, inspect authenticated `GET /api/plots/{id}` → `occupancy_summary`:
`occupying_direct_deceased_count=1`, `qualifying_contract_count=0`,
`allocated_or_reserved_spaces=0`, `used_capacity=1`, `remaining_capacity=1`, `computed_status=occupied`.
The SQL cached value must agree. Never manually set status or link plot IDs to make a check pass.

## FINAL VERDICT

**PARTIAL — Automated integration passed but browser steps remain unverified.**

Both requested graves automatically become Occupied from the real import/matching/occupancy
flows, including explicit physical confirmation with no death date. Rendered UI notifications,
Inspector visuals, page reload interaction and browser path rendering remain unexecuted. No
push, deployment, production configuration change or real cemetery record mutation occurred.
