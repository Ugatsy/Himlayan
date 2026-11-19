# Replicating MTO.F.004 in Himlayan — Recommended Approach

## Short answer
**Don't try to replicate the Excel grid pixel-for-pixel.** Excel's print
layout is a spreadsheet pretending to be a form (merged cells, a formula
layer pulling from a data-entry block). The right target for a web app
is an **HTML/Blade template styled with CSS to *look* like the printed
form**, fed by your `contracts` table instead of Excel formulas. That's
what `contract-print.blade.php` in this folder does.

## What I did to check this
1. Opened your `.xls`, found the actual print areas (`individual!CI2538:DS2605`,
   `famlot!CE2543:DP2612`) — confirms what's in your notes: a formatted,
   print-scoped layout sitting far below the raw data block.
2. Rendered those print areas to PDF/PNG with LibreOffice so you can see
   exactly what Excel produces on paper (`reference-render.pdf`).
3. Extracted the 5 embedded logos at full resolution from the file's
   internal media store (`logos/` folder) — these are the real assets
   Excel was drawing, not screenshots.
4. Built `contract-print.blade.php`: a working replica using those logos,
   `@page { size: 8.5in 13in; }` for your long-bond print size, and
   Blade variables (`$contract->deceased_name_new`, `$contract->or_number`,
   etc.) instead of Excel formulas.
5. Rendered it with sample data to confirm the layout holds up (see the
   preview image in this conversation) — text, spacing, and structure
   match the original.

## Files in this folder
- `logos/` — solano-seal.png, seal-of-good-local-governance.png,
  iso9001-tuvnord.png, bagong-pilipinas.png, onesolano-footer-banner.png.
  Copy these into `public/images/letterhead/` in your Laravel project.
- `contract-print.blade.php` — the individual/single-lot layout. Save as
  `resources/views/contracts/print.blade.php`.
- `reference-render.pdf` — what your original Excel file prints, for
  side-by-side comparison as you tune spacing.

## Wiring it into Himlayan
1. Copy the logos into `public/images/letterhead/`.
2. Add a route + controller method, e.g.:
   ```php
   Route::get('/contracts/{contract}/print', [ContractController::class, 'print']);

   public function print(Contract $contract)
   {
       return view('contracts.print', ['contract' => $contract->load('plot', 'burial')]);
   }
   ```
3. Map your real column names onto the `$contract->...` fields used in
   the template (they're placeholders — rename to match your schema,
   e.g. `deceased_name_new` might really be `burial.deceased_name`).
4. For the **family lot** variant, duplicate the file as
   `print-family.blade.php` and add the plot-size + total-price row
   your famlot sheet shows (dimension "6.96", location "RW # 702" in
   the reference render) — same shell, one extra data row.
5. For actual PDF output (vs. browser print-to-PDF), use `barryvdh/laravel-dompdf`
   or `spatie/browsershot` (Browsershot gives the most faithful
   rendering since it uses headless Chrome — recommended given you
   already have logos/CSS this precise).

## Why this beats trying to "port" the spreadsheet
- Excel's checkbox cells (`[ X ]`, `[ # ]`) are just conditional text —
  replicated here as `{{ $condition ? 'X' : '#' }}`, no Excel needed at runtime.
- Merged-cell layout doesn't translate to HTML directly; CSS
  flex/table gets you the same visual result without fighting Excel's
  coordinate system.
- You get real print-CSS control (`@page`, exact margins for 8.5×13)
  instead of relying on Excel's print-area/print-scaling quirks.
- One template, driven by your `contracts` table, replaces both the
  Excel file and the manual Cemetery Admin transcription step.
