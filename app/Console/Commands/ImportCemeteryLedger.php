<?php

namespace App\Console\Commands;

use App\Models\Burial;
use App\Models\CemeterySection;
use App\Models\Client;
use Closure;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use SplFileObject;
use ZipArchive;

class ImportCemeteryLedger extends Command
{
    protected $signature = 'cemetery:import-ledger
                            {path : Path to the .xls/.ods ledger file}
                            {--sheet=* : Restrict to specific sheet names}
                            {--dry-run : Parse and report without writing}
                            {--skip-clients : Do not create clients from informants}';

    protected $description = 'Import the Cemetery Admin lot-rental Excel ledger into the burials registry (best-effort with skip report).';

    /**
     * Per-sheet column layouts (0-based) for the Cemetery Admin workbook. These were
     * verified against the actual file; sheet names are matched by keyword.
     */
    private const SHEET_LAYOUTS = [
        'Consol' => ['ledger' => 0, 'name' => 1, 'born' => 3, 'died' => 4, 'loc' => 6, 'tomb' => 7, 'size' => 9, 'date_paid' => 10, 'receipt' => 11, 'amount' => 12, 'term_begin' => 13, 'term_end' => 14, 'informant' => 15, 'address' => 18],
        'NMC-MLT' => ['ledger' => 1, 'name' => 2, 'born' => 4, 'died' => 5, 'loc' => 7, 'tomb' => 8, 'size' => 9, 'date_paid' => 11, 'receipt' => 12, 'amount' => 13, 'term_begin' => 14, 'term_end' => 15, 'informant' => 16, 'address' => 18],
        'NMC-LOT' => ['ledger' => 0, 'name' => 1, 'born' => 3, 'died' => 4, 'loc' => 6, 'tomb' => 7, 'size' => 9, 'date_paid' => 10, 'receipt' => 11, 'amount' => 12, 'term_begin' => 13, 'term_end' => 14, 'informant' => 15, 'address' => 17],
        'NMC-EAST' => ['ledger' => 0, 'name' => 1, 'born' => 3, 'died' => 4, 'loc' => 6, 'tomb' => 7, 'size' => 9, 'date_paid' => 10, 'receipt' => 11, 'amount' => 12, 'term_begin' => 13, 'term_end' => 14, 'informant' => 15, 'address' => 17],
        'CURIFANG' => ['name' => 0, 'born' => 2, 'died' => 3, 'loc' => 5, 'tomb' => 6, 'size' => 8, 'date_paid' => 9, 'receipt' => 10, 'amount' => 11, 'term_begin' => 12, 'term_end' => 13, 'informant' => 14, 'address' => 16],
    ];

    private const SKIP_MARKERS = ['VACANT', 'NO NAME', 'NO NAME ', 'N/A', ''];

    private const HEADER_MARKERS = ['MUNICIPAL CEMETERY', 'NAME OF DECEASED', 'INFORMANT', 'OLD', 'NEW', 'NO.', 'BORN', 'DIED', 'DATE', 'TOMB/LOT', 'LOC.'];

    private array $skipped = [];

    private array $columns = [];

    private int $imported = 0;

    public function handle(): int
    {
        ini_set('memory_limit', '512M');

        $path = $this->argument('path');

        if (! file_exists($path)) {
            $this->error("File not found: {$path}");

            return self::FAILURE;
        }

        $ods = $this->ensureOds($path);

        if (! $ods) {
            $this->error('Could not obtain an .ods version of the ledger.');

            return self::FAILURE;
        }

        $sheets = $this->readSheets($ods);

        if (empty($sheets)) {
            $this->error('No readable sheets found in the ledger.');

            return self::FAILURE;
        }

        $dryRun = (bool) $this->option('dry-run');

        if (! $dryRun) {
            DB::beginTransaction();
        }

        try {
            foreach ($sheets as $sheetName => $rows) {
                if (! $this->sheetAllowed($sheetName)) {
                    continue;
                }

                $this->columns = $this->detectColumns($rows, $sheetName);
                $this->info("Sheet [{$sheetName}] — layout: {$this->columns['label']} (data rows: ".count($rows).')');

                foreach ($rows as $index => $row) {
                    $this->importRow($row, $index + 1, $sheetName);
                }
            }

            if (! $dryRun) {
                DB::commit();
            }
        } catch (\Throwable $e) {
            if (! $dryRun) {
                DB::rollBack();
            }

            $this->error('Import aborted: '.$e->getMessage());

            return self::FAILURE;
        }

        $this->writeSkipReport();

        $this->newLine();
        $this->info("Done. {$this->imported} burials imported".($dryRun ? ' (dry-run, no writes)' : '').', '.count($this->skipped).' skipped.');
        $this->info('Skip report: '.storage_path('app/import_skips.csv'));

        return self::SUCCESS;
    }

    /**
     * Ensure an .ods file exists: if the path is a binary .xls/.xlsx, convert it
     * with LibreOffice headless; otherwise use the file as-is.
     */
    private function ensureOds(string $path): ?string
    {
        $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));

        if ($ext === 'ods') {
            return $path;
        }

        $this->info('Converting '.$ext.' to .ods with LibreOffice...');

        $outDir = storage_path('app/import-tmp');
        if (! is_dir($outDir)) {
            mkdir($outDir, 0777, true);
        }

        $cmd = sprintf(
            'soffice --headless --convert-to ods --outdir %s %s 2>&1',
            escapeshellarg($outDir),
            escapeshellarg($path)
        );

        $output = shell_exec($cmd);
        $ods = $outDir.'/'.pathinfo($path, PATHINFO_FILENAME).'.ods';

        if (! file_exists($ods)) {
            $this->error($output ?: 'LibreOffice conversion produced no .ods file.');

            return null;
        }

        return $ods;
    }

    /**
     * Unzip content.xml and stream through every sheet with XMLReader so the
     * whole (large) workbook never sits in memory. Returns rows per sheet.
     *
     * @return array<string, array<int, array<int, string>>>
     */
    private function readSheets(string $ods): array
    {
        $zip = new ZipArchive();

        if ($zip->open($ods) !== true) {
            $this->error('Cannot open ODS archive.');

            return [];
        }

        $xml = $zip->getFromName('content.xml');
        $zip->close();

        if ($xml === false) {
            $this->error('content.xml missing from ODS.');

            return [];
        }

        // Write content.xml to a temp file so XMLReader can stream it.
        $tmp = tempnam(sys_get_temp_dir(), 'ledger').'.xml';
        file_put_contents($tmp, $xml);

        $nsTable = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
        $nsText = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';

        $reader = new \XMLReader();
        $reader->open($tmp);

        $sheets = [];
        $currentSheet = null;

        while ($reader->read()) {
            if ($reader->nodeType !== \XMLReader::ELEMENT) {
                continue;
            }

            if ($reader->localName === 'table' && $reader->namespaceURI === $nsTable) {
                $name = $reader->getAttribute('table:name');

                if (str_starts_with((string) $name, 'Excel_BuiltIn')) {
                    $currentSheet = null;
                    continue;
                }

                $currentSheet = $name;
                $sheets[$name] ??= [];
                continue;
            }

            if ($currentSheet === null) {
                continue;
            }

            if ($reader->localName === 'table-row' && $reader->namespaceURI === $nsTable) {
                $repeat = (int) $reader->getAttribute('table:number-rows-repeated');
                $repeat = max(1, $repeat);

                $cells = $this->readRowCells($reader, $nsTable, $nsText);

                // A fully-empty repeated row is LibreOffice's way of padding the
                // grid (often number-rows-repeated=1048576). Store nothing so we
                // don't blow up memory; blank rows are skipped at import anyway.
                if ($repeat > 1 && array_filter($cells) === []) {
                    continue;
                }

                // Cap pathological repeats to a sane bound.
                $repeat = min($repeat, 1000);

                for ($i = 0; $i < $repeat; $i++) {
                    $sheets[$currentSheet][] = $cells;
                }
            }
        }

        $reader->close();
        @unlink($tmp);

        return $sheets;
    }

    /**
     * Read the cells of the row currently open on the reader.
     *
     * @return array<int, string>
     */
    private function readRowCells(\XMLReader $reader, string $nsTable, string $nsText): array
    {
        $cells = [];
        $inRow = true;

        while ($inRow && $reader->read()) {
            if ($reader->nodeType === \XMLReader::END_ELEMENT && $reader->localName === 'table-row') {
                $inRow = false;
                continue;
            }

            if ($reader->nodeType !== \XMLReader::ELEMENT) {
                continue;
            }

            if ($reader->localName === 'table-cell' && $reader->namespaceURI === $nsTable) {
                $repeat = (int) $reader->getAttribute('table:number-columns-repeated');
                $repeat = max(1, min(100, $repeat));

                $text = $this->readCellText($reader, $nsTable, $nsText);

                for ($i = 0; $i < $repeat; $i++) {
                    $cells[] = $text;
                }

                continue;
            }

            if ($reader->localName === 'covered-table-cell' && $reader->namespaceURI === $nsTable) {
                $repeat = (int) $reader->getAttribute('table:number-columns-repeated');
                $repeat = max(1, min(100, $repeat));

                for ($i = 0; $i < $repeat; $i++) {
                    $cells[] = '';
                }

                continue;
            }
        }

        return $cells;
    }

    private function readCellText(\XMLReader $reader, string $nsTable, string $nsText): string
    {
        $node = $reader->expand();

        if (! $node instanceof \DOMElement) {
            return '';
        }

        $parts = [];

        foreach ($node->getElementsByTagNameNS($nsText, 'p') as $p) {
            $parts[] = $p->textContent;
        }

        return trim(implode(' ', $parts));
    }

    private function sheetAllowed(string $name): bool
    {
        $only = $this->option('sheet');

        if (empty($only)) {
            return true;
        }

        return in_array($name, $only, true);
    }

    /**
     * Detect the ledger column layout for a sheet. Prefers the verified
     * hardcoded layout keyed by sheet name, falling back to header sniffing.
     *
     * @param  array<int, array<int, string>>  $rows
     * @return array<string, string>
     */
    private function detectColumns(array $rows, string $sheetName): array
    {
        $label = $this->sheetSectionLabel($rows, $sheetName);
        $upper = strtoupper($sheetName);

        $matched = match (true) {
            str_contains($upper, 'CONSOL') => 'Consol',
            str_contains($upper, 'MLT') => 'NMC-MLT',
            str_contains($upper, 'LOT') => 'NMC-LOT',
            str_contains($upper, 'EAST') => 'NMC-EAST',
            str_contains($upper, 'CURIFANG') => 'CURIFANG',
            default => null,
        };

        if ($matched !== null && isset(self::SHEET_LAYOUTS[$matched])) {
            $layout = self::SHEET_LAYOUTS[$matched];
            $layout['label'] = $label;

            return $layout;
        }

        // Fallback: sniff header block labels.
        $header = array_slice($rows, 0, 4);

        $labels = [
            'ledger' => ['No.', 'NEW', 'New'],
            'name' => ['Name of Deceased', 'Name of Deceased '],
            'born' => ['BORN', 'Born'],
            'died' => ['DIED', 'Died'],
            'loc' => ['LOC.', 'Loc.', 'Location'],
            'tomb' => ['TOMB/LOT NO.', 'Tomb/Lot No.', 'No. ofTomb/lot'],
            'size' => ['TOMB/LOT SIZE', 'Tomb/Lot Size', 'Tomb/Lot Size-sqm'],
            'date_paid' => ['DATE PAID', 'Date Paid', 'DATE', 'Date of contract and receipts'],
            'receipt' => ['OFFICIAL RECEIPT NO.', 'Official Receipt No.'],
            'amount' => ['AMOUNT PAID', 'Amount Paid'],
            'term_begin' => ['BEGINNING', 'Beginning'],
            'term_end' => ['TERMINATION', 'Termination'],
            'informant' => ['INFORMANT', 'Informant'],
            'address' => ['ADDRESS', 'Barangay', 'Street', 'Town'],
        ];

        $found = [];

        foreach ($labels as $field => $needles) {
            $column = $this->findColumn($header, $needles);

            if ($column !== null) {
                $found[$field] = (string) $column;
            }
        }

        $found['label'] = $label;

        return $found;
    }

    /**
     * @param  array<int, array<int, string>>  $header
     * @param  array<int, string>  $needles
     */
    private function findColumn(array $header, array $needles): ?int
    {
        foreach ($header as $row) {
            foreach ($row as $i => $cell) {
                $cell = trim((string) $cell);
                if ($cell === '') {
                    continue;
                }

                foreach ($needles as $needle) {
                    if (strcasecmp($cell, $needle) === 0 || str_contains(strtoupper($cell), strtoupper($needle))) {
                        return $i;
                    }
                }
            }
        }

        return null;
    }

    /**
     * Map a sheet to a cemetery section label (best-effort). Checks the sheet
     * name first, then the title row.
     *
     * @param  array<int, array<int, string>>  $rows
     */
    private function sheetSectionLabel(array $rows, string $sheetName): string
    {
        $byName = $this->sectionForString($sheetName);

        if ($byName !== null) {
            return $byName;
        }

        // The sheet's first row usually carries the cemetery name.
        $title = '';
        foreach (array_slice($rows, 0, 1) as $row) {
            foreach ($row as $cell) {
                $cell = trim((string) $cell);
                if ($cell !== '') {
                    $title = $cell;
                    break 2;
                }
            }
        }

        return $this->sectionForString($title) ?? '';
    }

    private function sectionForString(string $value): ?string
    {
        $upper = strtoupper($value);

        return match (true) {
            str_contains($upper, 'CURIFANG') => 'Curifang',
            str_contains($upper, 'NMC-EAST'), str_contains($upper, 'NMC EAST') => 'NMC-East',
            str_contains($upper, 'NMC-MLT'), str_contains($upper, 'MLT') => 'MLT',
            str_contains($upper, 'NMC-LOT'), str_contains($upper, 'NMC NORTH'), str_contains($upper, 'NORTH') => 'NMC-North',
            str_contains($upper, 'R-L'), str_contains($upper, 'LEFT'), str_contains($upper, 'WING') => 'LW',
            default => null,
        };
    }

    /**
     * @param  array<int, string>  $row
     */
    private function importRow(array $row, int $lineNo, string $sheet): void
    {
        $get = function (string $field, int $offset = 0) use ($row): string {
            if (! isset($this->columns[$field])) {
                return '';
            }

            return trim((string) ($row[(int) $this->columns[$field] + $offset] ?? ''));
        };

        $name = $get('name');

        if ($name === '' || in_array(strtoupper($name), self::SKIP_MARKERS, true) || $this->isHeaderRow($name, $get)) {
            $this->skipped[] = [$sheet, $lineNo, $name ?: '(empty)', 'no deceased name'];

            return;
        }

        $born = $this->parseDate($get('born'));
        $died = $this->parseDate($get('died'));
        $datePaid = $this->parseDate($get('date_paid'));

        // The Cemetery Admin ledger carries a second ("new") name/death beside the old one.
        // In every verified sheet layout it sits exactly one column to the right
        // of the old name / old death date.
        $nameNew = $get('name', 1);
        $diedNew = $this->parseDate($get('died', 1));

        $section = $this->normalizeSection($get('loc'), $this->columns['label']);

        $amount = $this->parseMoney($get('amount'));

        $address = trim(implode(', ', array_filter([$get('address'), $get('address', 1), $get('address', 2)])));

        $data = [
            'id' => 'bur-'.Str::uuid(),
            'deceased_name' => $name,
            'deceased_name_new' => $nameNew !== '' ? $nameNew : null,
            'date_of_birth' => $born,
            'date_of_death' => $died,
            'date_of_death_new' => $diedNew,
            'burial_date' => $datePaid ? $datePaid.' 10:00:00' : now(),
            'burial_status' => 'completed',
            'ledger_number' => $get('ledger') !== '' ? $get('ledger') : null,
            'tomb_lot_no' => $get('tomb') !== '' ? $get('tomb') : null,
            'tomb_size' => $get('size') !== '' ? $get('size') : null,
            'section' => $section,
            'date_paid' => $datePaid,
            'receipt_number' => $get('receipt') !== '' ? $get('receipt') : null,
            'amount_paid' => $amount,
            'term_begin' => $get('term_begin') !== '' ? $get('term_begin') : null,
            'term_end' => $get('term_end') !== '' ? $get('term_end') : null,
            'informant_name' => $get('informant') !== '' ? $get('informant') : null,
            'informant_address' => $address !== '' ? $address : null,
            'remarks' => null,
            'notes' => 'Imported from Cemetery Admin lot-rental ledger.',
            'created_at' => now(),
            'updated_at' => now(),
        ];

        if ($this->option('dry-run')) {
            $this->imported++;

            return;
        }

        Burial::insert($data);

        $informant = $get('informant');
        if ($informant !== '' && ! $this->option('skip-clients')) {
            $this->createClientFromInformant($informant, $address);
        }

        $this->imported++;
    }

    /**
     * @return string|null
     */
    private function parseDate(string $value)
    {
        $value = trim($value);

        if ($value === '') {
            return null;
        }

        // m/d/yyyy | m/d/yy (the Cemetery Admin ledger uses US month/day order)
        if (preg_match('/^(\d{1,2})[-\\/](\d{1,2})[-\\/](\d{2,4})$/', $value, $m)) {
            $month = (int) $m[1];
            $day = (int) $m[2];
            $year = (int) $m[3];

            if ($year < 100) {
                $year += $year > 30 ? 1900 : 2000;
            }

            if ($month < 1 || $month > 12 || $day < 1 || $day > 31) {
                return null;
            }

            return sprintf('%04d-%02d-%02d', $year, $month, $day);
        }

        // yyyy-mm-dd
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})$/', $value, $m)) {
            return sprintf('%04d-%02d-%02d', (int) $m[1], (int) $m[2], (int) $m[3]);
        }

        // yyyy (term year only)
        if (preg_match('/^\d{4}$/', $value)) {
            return null;
        }

        $ts = strtotime($value);

        if ($ts === false) {
            return null;
        }

        return date('Y-m-d', $ts);
    }

    /**
     * @return float|null
     */
    private function parseMoney(string $value)
    {
        $value = trim(str_replace(',', '', $value));

        if ($value === '' || ! is_numeric($value)) {
            return null;
        }

        return (float) $value;
    }

    private function isHeaderRow(string $name, Closure $get): bool
    {
        $name = strtoupper(trim($name));

        foreach (self::HEADER_MARKERS as $marker) {
            if (str_starts_with($name, $marker) || $name === $marker) {
                return true;
            }
        }

        // Title row like "CURIFANG MUNICIPAL CEMETERY" does not start with the
        // "MUNICIPAL CEMETERY" marker but is still a header.
        if (str_contains($name, 'MUNICIPAL CEMETERY')) {
            return true;
        }

        return false;
    }

    private function normalizeSection(string $loc, string $fallback): string
    {
        $loc = strtoupper(trim($loc));

        $map = [
            'LW' => 'LW',
            'RW' => 'RW',
            'NMC-MLT' => 'MLT',
            'MLT' => 'MLT',
            'NMC-NORTH' => 'NMC-North',
            'NMC-SOUTH' => 'NMC-South',
            'NMC-EAST' => 'NMC-East',
            'NMC EAST' => 'NMC-East',
            'CURIFANG' => 'Curifang',
        ];

        $match = $map[$loc] ?? '';

        if ($match !== '') {
            return $match;
        }

        return $fallback !== '' ? $fallback : 'UNKNOWN';
    }

    private function createClientFromInformant(string $name, string $address): void
    {
        $normalized = strtolower(preg_replace('/\s+/', ' ', $name));

        $existing = Client::whereRaw('LOWER(full_name) = ?', [$normalized])->first();

        if ($existing) {
            return;
        }

        Client::create([
            'id' => 'cli-'.Str::uuid(),
            'full_name' => $name,
            'address' => $address !== '' ? $address : null,
        ]);
    }

    private function writeSkipReport(): void
    {
        $file = new SplFileObject(storage_path('app/import_skips.csv'), 'w');
        $file->fputcsv(['sheet', 'line', 'deceased', 'reason']);

        foreach ($this->skipped as $row) {
            $file->fputcsv($row);
        }
    }
}
