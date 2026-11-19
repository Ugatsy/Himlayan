# Contract Print Layout — Implementation Plan

Execute all three tasks below, in order. All open decision points from
planning have already been resolved — do not re-ask, just implement.
Reference materials are in `print_layout/` at the project root
(`contract-print.blade.php`, `reference-render.pdf`, logo PNGs,
`README.md`).

---

## Pre-Task: Baseline Snapshot

Before touching any file:

1. Find or create one `individual` contract and one `family` contract
   with realistic fixture data.
2. Render each through the current `ContractController::printContract`
   logic exactly as it stands today.
3. Save the output as `tests/baseline/individual-pre.pdf` and
   `tests/baseline/family-pre.pdf` (or `.png` via Browsershot/DomPDF
   image export if PDF diffing isn't convenient).

Re-render and diff against this baseline after **every** task below,
not just at the end — a regression introduced in Task 1 should be
caught before Task 2 or 3 builds on top of it.

---

## Task 1: Apply Missing CSS Rules (Correctness Fix)

**Goal:** Remove dead CSS, remove redundant inline styles. Visual
output must be byte-identical to current output.

**Files:**
- `resources/views/contracts/print/individual.blade.php`
- `resources/views/contracts/print/family.blade.php`

**Steps:**
1. Remove dead CSS class definitions from both `<style>` blocks:
   `.cel`, `.bold`, `.center`, `.dotted`, `.doc-code-row`, `.title-row`,
   `.sig-line`, `.sig-line-long`, `img.logo` (individual has 9 dead
   rules, family has 4).
2. Remove redundant `style="font-size:10pt;"` from every `<td>` that
   already inherits it from `table.grid td` (~50 cells per file). Keep
   any other inline properties on those cells (e.g.
   `font-weight:bold`, `text-align:center`, `padding-left:12pt`).
3. Add `.condition` class to condition-text `<td>` elements currently
   missing it (deceased table rows, closing statement — not just
   conditions 1–3 and 4–7).
4. Replace `style="font-weight:bold"` with `class="bold"` on: title
   row, mayor name, signer names, "Prepared by:" label, "Recommending
   Approval:" / "Approved by:" labels.
5. Replace `style="text-align:center"` on the title `<td>` with
   `class="center"`.
6. Replace redundant `style="text-align:right"` on doc-code/control
   number rows with `class="right"` where a `.right` class already
   exists for this purpose.
7. Re-render both PDFs and diff against baseline — output must be
   visually identical to pre-change state.

**Risk:** Very low. Inline styles were overriding the classes anyway.

---

## Task 2: Refactor to Semantic Layout, Merge Templates, Add Letterhead/Footer

**Goal:** Replace the 37-column grid-table approach with clean
semantic HTML matching `print_layout/contract-print.blade.php`. Merge
`individual` and `family` into one template. Add the full letterhead
and footer that are currently missing.

### Resolved decisions (do not re-litigate these):

| Point | Decision |
|---|---|
| Header | Use the full letterhead — seals + "Republic of the Philippines / Province of Nueva Vizcaya / MUNICIPALITY OF SOLANO" block — not just Doc Code + Control #. Cross-check exact content/order against `print_layout/reference-render.pdf`. |
| Footer | Add it (oneSolano banner + contact block), matching the partial/reference template. Currently missing entirely. |
| Title font size, prepared-by/collection line style, signature-block style | Render current partials AND current templates to PDF, compare both side-by-side against `reference-render.pdf` (the actual source-of-truth form). Whichever matches the reference render wins for each property individually — do not assume the template is authoritative by default. |
| Individual vs. family | **Merge into a single template** using `$isFamily` conditionals (matching the pattern already used in `body-text.blade.php` / `conditions.blade.php`). Delete `family.blade.php` after merging. |
| Page setup | `@page { size: 8.5in 13in; margin: 0.5in 0.6in; }` |
| Body font/color | 11.5pt, `#1f2d5c` (navy) — matches reference, not the current 10pt/black. |
| Title font size | 13.5pt (pending the side-by-side check above — reference render is the tiebreaker) |
| Checkboxes | `[X]` checked / `[#]` unchecked, per reference. |
| Date formats | Verbose `F j, Y` (e.g. "August 27, 2026") for Died On and Date Paid — per reference, not `m/d/Y`. |
| Amount format | `P2,000.00` — peso letter prefix, comma-formatted, two decimals, no currency symbol glyph. |
| Signature spacing | Use margin-based spacing (`margin-top: 36px` for approval signatures, `margin-top: 18px` for prepared-by), not fixed-height spacer rows. |

### ⚠️ Do not hardcode officials' names as permanent constants

The reference template hardcodes `ATTY. PHILIP A. DACAYO` (mayor) and
`ROGELIO A. BALANGATAN` (treasurer) directly in markup — this matches
the legacy Excel file, but bakes in whoever currently holds those
offices. Since `preparerName`/`preparerPosition` are already resolved
dynamically for the Cemetery Admin preparer, do the same here:
- Pull mayor name/treasurer name from a config value, settings table,
  or `.env` entry rather than a literal string in the Blade file.
- If a proper settings mechanism doesn't exist yet, at minimum put
  these in a single `config/officials.php` file so a name change is a
  one-line edit, not a template edit.
- This is not a hard blocker for merging the layout, but implement it
  in this same pass if it's low-effort — don't leave it as a follow-up
  that gets forgotten.

### Steps:

1. **Copy logos** into `public/images/letterhead/`:
   `solano-seal.png`, `bagong-pilipinas.png`, `iso9001-tuvnord.png`,
   `onesolano-footer-banner.png`, `seal-of-good-local-governance.png`
   (source: `print_layout/logos/`).

2. **Rewrite `individual.blade.php`** based on
   `print_layout/contract-print.blade.php`, adapted to the current
   controller's actual variable names:

   | Reference variable | Current variable | Source |
   |---|---|---|
   | `$contract->control_number` | `$contract->contract_number` | Model field |
   | `$contract->date_prepared` | `$contract->contract_date` | Model field (date cast) |
   | `$contract->mayor_name` | config/settings value (see note above) | — |
   | `$contract->lot_count` | `$lotCount` | Controller-computed |
   | `$contract->rental_price` | `$contract->total_amount` | Model field |
   | `$contract->rental_commence_date` | `$contract->commencement_date` | Model field (date cast) |
   | `$contract->rental_due_date` | `$contract->expiration_date` | Model field (date cast) |
   | `$contract->deceased_name_new` | `$contract->deceased_name_new` | Model field |
   | `$contract->deceased_name_old` | `$contract->deceased_name_old` | Model field |
   | `$contract->date_died_new` | `$contract->died_on_new` | Model field (date cast) |
   | `$contract->date_died_old` | `$contract->died_on_old` | Model field (date cast) |
   | `$contract->is_new` | `$contract->contract_type !== 'renewal'` | Derived |
   | `$contract->is_renewal` | `$contract->contract_type === 'renewal'` | Derived |
   | `$contract->plot_location` | `$contract->location` | Model field |
   | `$contract->lessee_name` | `$contract->client->full_name` | Relation |
   | `$contract->lessee_address_line` | `$barangay` | Controller-parsed |
   | `$contract->lessee_municipality` | `$municipality` | Controller-parsed |
   | `$contract->lessee_province` | `$province` | Controller-parsed |
   | `$contract->preparer_name` | `$preparedByName` | Controller-resolved |
   | `$contract->preparer_position` | `$preparedByPosition` | Controller-resolved |
   | `$contract->collector_name` | `$contract->collected_by` | Model field |
   | `$contract->collector_position` | `$collectedByPosition` | Controller (currently blank) |
   | `$contract->treasurer_name` | config/settings value (see note above) | — |

3. **Merge family-specific content** using `@if($isFamily)`
   conditionals in three places:
   - **Preamble:** append `FL` marker when `$isFamily`.
   - **Condition 1 (dimension):** family shows
     `$contract->lot_area` (formatted sq m) or `$contract->dimension`;
     individual shows the fixed "1 x 2 m or 2 sq m" text. Both show
     `Location: {{ $contract->location }}`.
   - **Condition 2 (rate):** family shows `$perLotRate`; individual
     shows the fixed "P2,000.00" text.

4. **Delete `family.blade.php`** once the merge is verified.

5. **Update `ContractController::printContract()`** to always
   resolve to the single merged view (e.g.
   `contracts.print.individual`) regardless of `$isFamily` — drop the
   `family` view branch.

6. **Delete the unused `resources/views/contracts/print/partials/`**
   directory once its content has been folded into the merged
   template (it was never actually included anywhere, so nothing else
   depends on it).

7. **Add the footer** (`onesolano-footer-banner.png` + contact block)
   to the merged template — currently missing from both variants.

8. Re-render both individual and family test contracts, diff against
   the Task 1 baseline. Layout should now match
   `reference-render.pdf`'s structure while still reflecting live
   contract data.

**Risk:** Medium — changes template architecture. Test both
individual and family paths explicitly.

---

## Task 3: Align React Preview with PDF

**File:** `resources/js/Components/Admin/CemeteryLotRentalContract.tsx`

Only proceed with this task after Tasks 1–2 are verified against
`reference-render.pdf`.

**Changes:**

1. **Page size** — change `@page { margin: 12mm; size: letter portrait; }`
   to `@page { margin: 0.5in 0.6in; size: 8.5in 13in; }`.
2. **Body styling** — `fontFamily: "'Times New Roman', Georgia, serif"`,
   `color: '#1f2d5c'`, `fontSize: '11.5pt'`, `lineHeight: '1.35'`.
3. **Letterhead** — replace the current centered-text header with the
   full Republic/Province/Municipality block, matching the Blade
   template. Logos may not load reliably in the React preview context
   — use a text-only fallback if needed rather than broken image
   icons.
4. **Office title** — add bottom border:
   `text-center text-[14pt] border-b-2 border-[#1f2d5c] pb-1.5 my-2.5`.
5. **Doc Code / Control Number** — right-aligned block, `text-[9.5pt]`.
6. **Title font size** — 13.5pt (match whatever Task 2's side-by-side
   check determined).
7. **Add missing Date row** between title and addressee.
8. **Checkboxes** — monospace (`Courier New`), `[X]`/`[#]` format,
   matching Blade.
9. **Condition 3** — show year only (not full date) for commence/due.
10. **Condition 7** — add missing trailing period.
11. **Address** — parse into 3 comma-separated parts (barangay,
    municipality, province) instead of one raw string.
12. **Prepared-by position** — use `contract.preparedBy?.department`
    with `'Cemetery Admin'` fallback — match that string exactly, not a typo'd variant.
13. **Amount format** — drop the ₱ symbol, use
    `toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })`.
14. **Date formats** — add an `fmtShort` helper producing `m/d/Y`,
    used for `died_on_new`, `died_on_old`, `date_paid` — matching
    Blade's actual output (confirm against Task 2's resolved date
    format decision; don't assume `m/d/Y` if Task 2 ended up using
    verbose `F j, Y` instead).
15. **Collected-by** — add empty position field for structural parity.
16. Manually open the contract preview in-browser and compare against
    a freshly rendered PDF for the same contract.

**Risk:** Low — preview-only, does not touch PDF generation.

---

## Verification Checklist (all tasks)

- [ ] Baseline PDFs captured before any change
- [ ] Task 1: PDF output unchanged after CSS cleanup
- [ ] Task 2: individual contract PDF matches `reference-render.pdf` structure
- [ ] Task 2: family contract PDF matches `reference-render.pdf` structure
- [ ] Task 2: mayor/treasurer names sourced from config, not hardcoded in Blade
- [ ] Task 2: `family.blade.php` and unused `partials/` removed
- [ ] Task 3: React preview visually matches PDF for a sample contract
