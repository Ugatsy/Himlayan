<?php

namespace App\Console\Commands;

use App\Models\ActivityLog;
use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Services\RentalComputationService;
use Closure;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use SplFileObject;

class ImportRelationalLedger extends Command
{
    protected $signature = 'cemetery:import-relational
                            {path : Path to the .xls/.ods/.csv ledger file}
                            {--sheet=* : Restrict to specific sheet names}
                            {--dry-run : Parse and report without writing}';

    protected $description = 'Import the Cemetery Admin cemetery ledger into clients, contracts, and deceased_records (relational).';

    /**
     * Corrected column mapping based on the actual XLS layout.
     *
     * Consol sheet (0-based column indices → Excel letters):
     *   A(0)=name2, B(1)=name, ...,
     *   D(3)=died_1, E(4)=died_2, ...,
     *   J(9)=date_contract, K(10)=OR_no, L(11)=amount_paid,
     *   M(12)=term_begin, N(13)=term_end,
     *   O(14)=informant_name, P(15)=address_no, Q(16)=street,
     *   R(17)=brgy, S(18)=town
     */
    private const SHEET_LAYOUTS = [
        'Consol' => ['ledger' => null, 'name' => 1, 'name2' => 0, 'born' => null, 'died' => 3, 'died2' => 4, 'loc' => 6, 'tomb' => 7, 'date_contract' => 9, 'or_number' => 10, 'amount' => 11, 'term_begin' => 12, 'term_end' => 13, 'informant' => 14, 'address' => [15, 16, 17, 18]],
    ];

    private const SKIP_MARKERS = ['VACANT', 'NO NAME', 'NO NAME ', 'N/A', ''];

    private const HEADER_MARKERS = ['MUNICIPAL CEMETERY', 'NAME OF DECEASED', 'INFORMANT', 'OLD', 'NEW', 'NO.', 'BORN', 'DIED', 'DATE', 'TOMB/LOT', 'LOC.'];

    private array $skipped = [];

    private array $columns = [];

    private int $imported = 0;

    private int $clientsCreated = 0;

    private int $contractsCreated = 0;

    private int $deceasedRecordsCreated = 0;

    /** Cached active ordinance price for individual plots. */
    private ?float $activeOrdinancePrice = null;

    /** Cached active ordinance ID for traceability. */
    private ?int $activeOrdinanceId = null;

    public function handle(): int
    {
        ini_set('memory_limit', '512M');

        $path = $this->argument('path');

        if (! file_exists($path)) {
            $this->error("File not found: {$path}");

            return self::FAILURE;
        }

        $this->cacheActiveOrdinance();

        $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));

        if ($ext === 'csv') {
            return $this->importCsv($path);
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
        $this->info("Done. {$this->contractsCreated} contracts imported".($dryRun ? ' (dry-run, no writes)' : '').', '.count($this->skipped).' skipped.');
        $this->info("  Clients created: {$this->clientsCreated}");
        $this->info("  Deceased records created: {$this->deceasedRecordsCreated}");
        $this->info('Skip report: '.storage_path('app/relational_import_skips.csv'));

        ActivityLog::record(
            'IMPORT_RELATIONAL_LEDGER',
            'Contracts',
            "Imported {$this->contractsCreated} legacy contracts from {$this->argument('path')} — plot assignment pending",
        );

        return self::SUCCESS;
    }

    /**
     * Cache the active ordinance's individual plot price for use as default.
     */
    private function cacheActiveOrdinance(): void
    {
        $result = RentalComputationService::computeLotPrice('individual');
        $this->activeOrdinancePrice = $result['price'];
        $this->activeOrdinanceId = $result['ordinance_id'];
    }

    private function importCsv(string $path): int
    {
        $dryRun = (bool) $this->option('dry-run');

        $file = new SplFileObject($path);
        $file->setFlags(SplFileObject::READ_CSV | SplFileObject::SKIP_EMPTY | SplFileObject::READ_AHEAD | SplFileObject::DROP_NEW_LINE);

        $headers = $file->fgetcsv();

        if ($headers === false || $headers === [null]) {
            $this->error('CSV file is empty or has no headers.');

            return self::FAILURE;
        }

        $headerMap = [];
        foreach ($headers as $i => $h) {
            $headerMap[strtolower(trim($h))] = $i;
        }

        $this->info('CSV headers: '.implode(', ', $headers));

        if (! $dryRun) {
            DB::beginTransaction();
        }

        $lineNo = 1;

        try {
            while (($row = $file->fgetcsv()) !== false) {
                $lineNo++;

                if ($row === [null] || count($row) < 2) {
                    continue;
                }

                $get = function (string $field) use ($row, $headerMap): string {
                    $idx = $headerMap[strtolower($field)] ?? null;

                    return $idx !== null ? trim((string) ($row[$idx] ?? '')) : '';
                };

                $this->importRowFromFields($get, $lineNo, 'csv');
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
        $this->info("Done. {$this->contractsCreated} contracts imported".($dryRun ? ' (dry-run, no writes)' : '').', '.count($this->skipped).' skipped.');
        $this->info("  Clients created: {$this->clientsCreated}");
        $this->info("  Deceased records created: {$this->deceasedRecordsCreated}");
        $this->info('Skip report: '.storage_path('app/relational_import_skips.csv'));

        ActivityLog::record(
            'IMPORT_RELATIONAL_LEDGER',
            'Contracts',
            "Imported {$this->contractsCreated} legacy contracts from {$this->argument('path')} — plot assignment pending",
        );

        return self::SUCCESS;
    }

    private function importRowFromFields(Closure $get, int $lineNo, string $sheet): void
    {
        $deceasedName = $this->normalizeName($get('deceased_name') ?: ($get('name') ?: $get('name_of_deceased')));

        if ($deceasedName === '' || in_array(strtoupper($deceasedName), self::SKIP_MARKERS, true) || $this->isHeaderRow($deceasedName, $get)) {
            $this->skipped[] = [$sheet, $lineNo, $deceasedName ?: '(empty)', 'no deceased name'];

            return;
        }

        $orNumber = $get('or_number') ?: ($get('receipt') ?: $get('receipt_number'));

        if ($orNumber !== '' && Contract::where('or_number', $orNumber)->exists()) {
            $this->skipped[] = [$sheet, $lineNo, $deceasedName, "OR number '{$orNumber}' already exists"];

            return;
        }

        $informantName = $this->normalizeName($get('informant') ?: ($get('informant_name') ?: $get('client_name')));
        $addressParts = array_filter([
            $get('address'),
            $get('address_1'),
            $get('address_2'),
            $get('barangay'),
            $get('municipality'),
        ]);
        $address = implode(', ', $addressParts) ?: null;

        $contractDate = $this->parseDate($get('contract_date') ?: ($get('date_paid') ?: $get('date')));
        $commencementDate = $this->parseDate($get('commencement_date') ?: ($get('term_begin') ?: $get('beginning')));
        $expirationDate = $this->parseDate($get('expiration_date') ?: ($get('term_end') ?: ($get('termination') ?: $get('term_end_date'))));
        $datePaid = $this->parseDate($get('date_paid'));
        $totalAmount = $this->parseMoney($get('total_amount') ?: ($get('amount') ?: ($get('amount_paid') ?: $get('price'))));
        $amountPaid = $this->parseMoney($get('amount_paid') ?: $get('amount'));
        $location = $get('location') ?: ($get('loc') ?: $get('section'));
        $ordinancePeriod = $this->normalizeOrdinancePeriod($get('ordinance_period'));
        $deceasedBorn = $this->parseDate($get('date_of_birth') ?: ($get('born') ?: $get('birth_date')));
        $deceasedDied = $this->parseDate($get('date_of_death') ?: ($get('died') ?: ($get('death_date') ?: $get('died_on'))));

        if ($this->option('dry-run')) {
            $this->imported++;
            $this->contractsCreated++;
            $this->clientsCreated++;
            $this->deceasedRecordsCreated++;

            return;
        }

        $clientId = $this->createClient($informantName, $address);

        $contractId = 'ctr-'.Str::uuid();
        Contract::create([
            'id' => $contractId,
            'contract_number' => 'LEG-'.Str::upper(Str::random(8)),
            'client_id' => $clientId,
            'plot_id' => null,
            'contract_date' => $contractDate,
            'contract_type' => 'new',
            'commencement_date' => $commencementDate,
            'expiration_date' => $expirationDate,
            'total_amount' => $totalAmount,
            'amount_paid' => $amountPaid,
            'balance_remaining' => 0,
            'payment_type' => 'cash',
            'ordinance_period' => $ordinancePeriod,
            'lot_type' => null,
            'location' => $location,
            'or_number' => $orNumber !== '' ? $orNumber : null,
            'date_paid' => $datePaid,
            'status' => 'active',
            'deceased_name_new' => $deceasedName,
        ]);

        DeceasedRecord::create([
            'id' => 'dr-'.Str::uuid(),
            'full_name' => $deceasedName,
            'date_of_birth' => $deceasedBorn,
            'date_of_death' => $deceasedDied,
            'contract_id' => $contractId,
        ]);

        $this->clientsCreated++;
        $this->contractsCreated++;
        $this->deceasedRecordsCreated++;
        $this->imported++;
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
        $zip = new \ZipArchive();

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

                if ($repeat > 1 && array_filter($cells) === []) {
                    continue;
                }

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

    private function detectColumns(array $rows, string $sheetName): array
    {
        $label = $this->sheetSectionLabel($rows, $sheetName);
        $upper = strtoupper($sheetName);

        $matched = match (true) {
            str_contains($upper, 'CONSOL') => 'Consol',
            default => null,
        };

        if ($matched !== null && isset(self::SHEET_LAYOUTS[$matched])) {
            $layout = self::SHEET_LAYOUTS[$matched];
            $layout['label'] = $label;

            return $layout;
        }

        $header = array_slice($rows, 0, 4);

        $labels = [
            'ledger' => ['No.', 'NEW', 'New'],
            'name' => ['Name of Deceased', 'Name of Deceased '],
            'born' => ['BORN', 'Born'],
            'died' => ['DIED', 'Died'],
            'loc' => ['LOC.', 'Loc.', 'Location'],
            'tomb' => ['TOMB/LOT NO.', 'Tomb/Lot No.', 'No. ofTomb/lot'],
            'date_contract' => ['DATE PAID', 'Date Paid', 'DATE', 'Date of contract and receipts', 'Date Contract Processed'],
            'or_number' => ['OFFICIAL RECEIPT NO.', 'Official Receipt No.', 'OR No.', 'OR Number'],
            'amount' => ['AMOUNT PAID', 'Amount Paid'],
            'term_begin' => ['BEGINNING', 'Beginning', 'Commencement'],
            'term_end' => ['TERMINATION', 'Termination', 'Due Date', 'Expiration'],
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

    private function sheetSectionLabel(array $rows, string $sheetName): string
    {
        $byName = $this->sectionForString($sheetName);

        if ($byName !== null) {
            return $byName;
        }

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
            str_contains($upper, 'CONSOL') => 'Consol',
            default => null,
        };
    }

    private function importRow(array $row, int $lineNo, string $sheet): void
    {
        $get = function (string $field, int $offset = 0) use ($row): string {
            if (! isset($this->columns[$field])) {
                return '';
            }

            return trim((string) ($row[(int) $this->columns[$field] + $offset] ?? ''));
        };

        $name = $this->normalizeName($get('name')) ?: $this->normalizeName($get('name2'));

        if ($name === '' || in_array(strtoupper($name), self::SKIP_MARKERS, true) || $this->isHeaderRow($name, $get)) {
            $this->skipped[] = [$sheet, $lineNo, $name ?: '(empty)', 'no deceased name'];

            return;
        }

        $orNumber = $get('or_number');

        if ($orNumber !== '' && Contract::where('or_number', $orNumber)->exists()) {
            $this->skipped[] = [$sheet, $lineNo, $name, "OR number '{$orNumber}' already exists"];

            return;
        }

        $died = $this->parseDate($get('died')) ?? $this->parseDate($get('died2'));
        $contractDate = $this->parseDate($get('date_contract'));

        $nameNew = $this->normalizeName($get('name', 1));

        $informant = $this->normalizeName($get('informant'));
        $address = trim(implode(', ', array_filter([$get('address'), $get('address', 1), $get('address', 2), $get('address', 3)])));

        $amount = $this->parseMoney($get('amount'));
        $section = $this->normalizeSection($get('loc'), $this->columns['label']);
        $tomb = $get('tomb');
        $location = $section !== '' ? $section : ($tomb !== '' ? $tomb : null);

        $commencementDate = $this->parseDate($get('term_begin'));
        $expirationDate = $this->parseDate($get('term_end'));

        if ($this->option('dry-run')) {
            $this->imported++;
            $this->contractsCreated++;
            $this->clientsCreated++;
            $this->deceasedRecordsCreated++;

            return;
        }

        $clientId = $this->createClient($informant, $address !== '' ? $address : null);

        $contractId = 'ctr-'.Str::uuid();
        Contract::create([
            'id' => $contractId,
            'contract_number' => 'LEG-'.Str::upper(Str::random(8)),
            'client_id' => $clientId,
            'plot_id' => null,
            'contract_date' => $contractDate ?: null,
            'contract_type' => 'new',
            'commencement_date' => $commencementDate,
            'expiration_date' => $expirationDate,
            'total_amount' => $amount,
            'amount_paid' => $amount,
            'balance_remaining' => 0,
            'payment_type' => 'cash',
            'ordinance_period' => null,
            'lot_type' => null,
            'location' => $location,
            'or_number' => $orNumber !== '' ? $orNumber : null,
            'date_paid' => $contractDate,
            'status' => 'active',
            'deceased_name_new' => $nameNew !== '' ? $nameNew : null,
        ]);

        $deceasedName = $nameNew !== '' ? $nameNew : $name;

        DeceasedRecord::create([
            'id' => 'dr-'.Str::uuid(),
            'full_name' => $deceasedName,
            'date_of_birth' => null,
            'date_of_death' => $died,
            'contract_id' => $contractId,
        ]);

        $this->clientsCreated++;
        $this->contractsCreated++;
        $this->deceasedRecordsCreated++;
        $this->imported++;
    }

    private function createClient(?string $name, ?string $address): string
    {
        $client = Client::create([
            'id' => 'cli-'.Str::uuid(),
            'full_name' => $name !== '' ? $name : null,
            'address' => $address,
            'contact_number' => null,
        ]);

        return $client->id;
    }

    private function parseDate(string $value): ?string
    {
        $value = trim($value);

        if ($value === '') {
            return null;
        }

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

        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})$/', $value, $m)) {
            return sprintf('%04d-%02d-%02d', (int) $m[1], (int) $m[2], (int) $m[3]);
        }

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
     * "Lastname, Firstname M." → "Firstname M. Lastname" with first-letter cap.
     */
    private function normalizeName(string $raw): string
    {
        $raw = trim($raw);

        if ($raw === '') {
            return '';
        }

        if (str_contains($raw, ',')) {
            [$last, $rest] = array_map('trim', explode(',', $raw, 2));

            $parts = preg_split('/\s+/', $rest);
            $parts = array_map(fn ($p) => ucfirst(strtolower($p)), $parts);

            return implode(' ', $parts).' '.ucfirst(strtolower($last));
        }

        $parts = preg_split('/\s+/', $raw);
        $parts = array_map(fn ($p) => ucfirst(strtolower($p)), $parts);

        return implode(' ', $parts);
    }

    private function parseMoney(string $value): ?float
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
        ];

        $match = $map[$loc] ?? '';

        if ($match !== '') {
            return $match;
        }

        return $fallback !== '' ? $fallback : 'UNKNOWN';
    }

    private function normalizeOrdinancePeriod(?string $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        $upper = strtoupper(trim($value));

        return match (true) {
            str_contains($upper, 'PRE') || str_contains($upper, 'BEFORE 2002') => 'pre_2002',
            str_contains($upper, '2002') && str_contains($upper, '2013') => '2002_2013',
            str_contains($upper, '2013') || str_contains($upper, 'PRESENT') => '2013_present',
            default => null,
        };
    }

    private function writeSkipReport(): void
    {
        $file = new SplFileObject(storage_path('app/relational_import_skips.csv'), 'w');
        $file->fputcsv(['sheet', 'line', 'deceased', 'reason']);

        foreach ($this->skipped as $row) {
            $file->fputcsv($row);
        }
    }
}
