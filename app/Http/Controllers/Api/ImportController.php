<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\ImportBatch;
use App\Models\ImportBatchLog;
use App\Models\Payment;
use App\Services\PlotMatchingService;
use App\Support\Money;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

class ImportController extends Controller
{
    /** Hard ceiling on rows accepted in one import request. */
    private const MAX_ROWS = 20000;

    /** Source rows per bulk-insert transaction. */
    private const CHUNK_SIZE = 250;

    /** Cap on per-row error entries kept in memory and in the batch JSON column. */
    private const MAX_ERRORS = 2000;

    /** A 2,000-row ledger does not fit in PHP's default 30 seconds. */
    private const TIME_LIMIT_SECONDS = 600;

    /**
     * Problems that did not stop a row from being imported (an unreadable
     * date, a missing lot reference): the row is kept with that field
     * empty so the clerk can fill it in later. Reset per request.
     *
     * @var array<int, array{row: int|string, warning: string}>
     */
    private static array $rowWarnings = [];

    /**
     * Normalize a legacy plot location value from imported Excel data.
     *
     * Trims whitespace and filters out placeholder/invalid values.
     * Does NOT aggressively transform (e.g. "01" and "1" remain distinct).
     */
    /**
     * Resolve one row's authoritative lot reference — `tomb`/`lot` is the
     * primary grave identifier for this cemetery's historical records;
     * `loc` is secondary/descriptive and is used only when no tomb/lot
     * number is present. (Previously this preferred `loc` over `tomb`,
     * which was backwards — see
     * docs/automatic-plot-matching-implementation.md Task 2, second
     * follow-up session.) An explicit `legacy_plot_location` field (not
     * produced by the current frontend, but honoured for any future direct
     * caller) always wins outright over both.
     *
     * When both tomb and loc are present and materially disagree, the tomb
     * value is still used (it is authoritative), but a non-fatal warning is
     * returned alongside it so the discrepancy is reported for review
     * rather than silently linking against whichever column happened to be
     * read first.
     *
     * @return array{0: ?string, 1: ?string} [resolved reference, warning or null]
     */
    private static function resolveLotReference(array $row): array
    {
        $explicit = self::normalizeLegacyLocation(self::cleanString($row['legacy_plot_location'] ?? null));
        if ($explicit !== null) {
            return [$explicit, null];
        }

        $tomb = self::normalizeLegacyLocation(self::cleanString($row['tomb'] ?? null));
        $loc = self::normalizeLegacyLocation(self::cleanString($row['loc'] ?? null));

        if ($tomb === null) {
            return [$loc, null];
        }

        if ($loc === null) {
            return [$tomb, null];
        }

        $normalizedTomb = PlotMatchingService::normalizePlotNumber($tomb);
        $normalizedLoc = PlotMatchingService::normalizePlotNumber($loc);

        $agree = $normalizedTomb === $normalizedLoc
            || ($normalizedTomb !== null && $normalizedLoc !== null
                && (str_contains($normalizedTomb, $normalizedLoc) || str_contains($normalizedLoc, $normalizedTomb)));

        if ($agree) {
            return [$tomb, null];
        }

        return [$tomb, "Tomb/Lot No. (\"{$tomb}\") and LOC (\"{$loc}\") disagree — used the Tomb/Lot No. as authoritative; review the LOC value."];
    }

    private static function normalizeLegacyLocation(?string $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $trimmed = trim($value);

        if ($trimmed === '') {
            return null;
        }

        $invalid = ['undefined', 'n/a', 'unknown', 'na', '-', 'none', 'n a'];

        if (in_array(strtolower($trimmed), $invalid, true)) {
            return null;
        }

        return $trimmed;
    }
    /**
     * Bulk-import legacy contracts from the web UI drag-and-drop parser.
     *
     * Designed for ledger-scale files (thousands of rows) in a single request:
     *
     *   1. Shape-only validation (not per-field rules for every row — validating
     *      22 rules across 5000 rows was blowing the 120s limit inside
     *      ValidationRuleParser before a single row was written).
     *   2. Every row normalized in PHP, so the insert path never has to guess.
     *   3. Rows bulk-inserted in chunked transactions (250 at a time) instead
     *      of one transaction and ~5 separate INSERTs per row, which exhausted
     *      the 512MB memory limit mid-loop.
     *   4. On a chunk failure the chunk is replayed row-by-row, so one bad row
     *      no longer discards its neighbours and every skip reports a real reason.
     *
     * Each created entity is logged back to the ImportBatch; the batch records
     * the overall outcome (counts, capped errors) and ends as completed/partial.
     */
    public function storeContracts(Request $request): JsonResponse
    {
        $data = $request->validate([
            'rows' => ['required', 'array', 'min:1', 'max:'.self::MAX_ROWS],
            'rows.*' => ['array'],
            'source_file' => ['nullable', 'string', 'max:255'],
        ]);

        set_time_limit(self::TIME_LIMIT_SECONDS);
        self::$rowWarnings = [];

        $rawRows = $data['rows'];
        $sourceFile = $request->input('source_file') ?: 'unknown';
        $userId = $request->user()->id;
        $now = Carbon::now();

        $batchId = 'imp-'.Str::uuid();
        $batch = ImportBatch::create([
            'id' => $batchId,
            'source_file' => $sourceFile,
            'file_type' => pathinfo($sourceFile, PATHINFO_EXTENSION) ?: 'xlsx',
            'user_id' => $userId,
            'rows_total' => count($rawRows),
            'rows_imported' => 0,
            'rows_skipped' => 0,
            'status' => 'processing',
        ]);

        // A fatal error (timeout, out of memory) skips everything below, so
        // record what was really saved instead of leaving "processing / 0".
        register_shutdown_function(static function () use ($batchId): void {
            $stuck = ImportBatch::where('id', $batchId)->where('status', 'processing')->first();
            $stuck?->update([
                'status' => 'failed',
                'rows_imported' => Contract::where('import_batch_id', $batchId)->count()
                    + DeceasedRecord::where('import_batch_id', $batchId)->whereNull('contract_id')->count(),
                'errors' => [['row' => null, 'error' => 'The import stopped before it finished. Delete this batch and import the file again.']],
            ]);
        });

        // Distinguishes contract numbers generated by this batch; unique per
        // (batch, row) so a 5000-row import can never collide with itself.
        $batchSeq = strtoupper(substr($batchId, -6));

        $errors = [];
        $skipped = 0;
        $prepared = [];
        $position = 0;

        // ── Phase 1: normalize every row in PHP. A row that cannot become a
        // contract is rejected here with an actionable message instead of
        // failing later as a raw SQL error.
        foreach ($rawRows as $idx => $row) {
            try {
                $prepared[] = [
                    'index' => $idx,
                    'data' => $this->normalizeImportRow($row, $idx, $batchSeq, $position),
                ];
            } catch (\Throwable $e) {
                $skipped++;
                if (count($errors) < self::MAX_ERRORS) {
                    $errors[] = ['row' => $idx, 'error' => $e->getMessage()];
                }
            }

            $position++;
        }

        // ── Phase 1.5: reject duplicate rows — both inside this file and
        // against records already in the database. Shared with
        // previewContracts() so the preview can never disagree with what
        // confirmation would actually do.
        $prepared = $this->dedupePreparedRows($prepared, $errors, $skipped);

        // Same deceased on the same lot, but a different OR number: likely a
        // renewal recorded as a fresh row rather than a new person. Flagged,
        // never auto-merged — see detectRenewalCollisions()'s docblock.
        $renewalCollisionWarnings = $this->detectRenewalCollisions($prepared);

        // ── Phase 1.6: merge rows that are one real-world receipt split
        // across several deceased (a family lot) — see
        // groupSharedReceiptRows()'s docblock.
        $prepared = $this->groupSharedReceiptRows($prepared);

        // A tomb/lot-vs-LOC disagreement (Task 2) is advisory, not fatal —
        // the row is still imported (tomb/lot wins as authoritative), but
        // the discrepancy must be reported rather than silently resolved.
        $warnings = self::$rowWarnings;
        foreach ($renewalCollisionWarnings as $rowIndex => $warning) {
            $warnings[] = ['row' => $rowIndex, 'warning' => $warning];
        }
        foreach ($prepared as $item) {
            if (($item['data']['lot_reference_warning'] ?? null) !== null) {
                $warnings[] = ['row' => $item['index'], 'warning' => $item['data']['lot_reference_warning']];
            }
        }

        $created = 0;
        $createdContractIds = [];
        $createdDeceasedRecordIds = [];

        // ── Phase 2: bulk-insert, chunk by chunk.
        foreach (array_chunk($prepared, self::CHUNK_SIZE) as $chunk) {
            try {
                \DB::transaction(function () use ($chunk, $batchId, $userId, $now, &$createdContractIds, &$createdDeceasedRecordIds): void {
                    $this->insertChunk($chunk, $batchId, $userId, $now, $createdContractIds, $createdDeceasedRecordIds);
                });

                $created += count($chunk);
            } catch (\Throwable) {
                // The chunk failed as a unit — replay it row-by-row so the good
                // rows still land and each bad row reports its own reason.
                foreach ($chunk as $item) {
                    try {
                        \DB::transaction(function () use ($item, $batchId, $userId, $now, &$createdContractIds, &$createdDeceasedRecordIds): void {
                            $this->insertChunk([$item], $batchId, $userId, $now, $createdContractIds, $createdDeceasedRecordIds);
                        });

                        $created++;
                    } catch (\Throwable $e) {
                        $skipped++;
                        if (count($errors) < self::MAX_ERRORS) {
                            $errors[] = ['row' => $item['index'], 'error' => $e->getMessage()];
                        }
                    }
                }
            }
        }

        // ── Phase 2.5: link an imported row explicitly tagged
        // contract_type: 'renewal' to the one earlier, not-yet-superseded
        // contract on the same lot reference — see linkImportedRenewals().
        // Must run BEFORE Phase 3 and excludes these rows from its capacity-
        // gated matching entirely (see the $newContracts query below): a
        // renewal cycle shares its predecessor's slot rather than consuming
        // a second one, which the normal plot-matching capacity check has
        // no way to know — it would otherwise reject the renewal outright
        // on a capacity-1 (individual) plot once its predecessor already
        // holds the one slot. inheritRenewalPlots() (Phase 3.5, after
        // Phase 3) gives it the predecessor's plot_id directly instead,
        // exactly as ContractRenewalService::createCycle() already does for
        // a system-created renewal.
        foreach ($this->linkImportedRenewals($createdContractIds) as $warning) {
            $warnings[] = ['row' => null, 'warning' => $warning];
        }

        // ── Phase 3: match the newly-inserted contracts/deceased records
        // against existing plots, transactionally, through the one
        // authoritative matching policy (PlotMatchingService) — not a
        // second matching implementation living in the importer. Scoped to
        // exactly this batch's new rows, not every pending record
        // system-wide (that is Phase 6's bulk-reconciliation job).
        //
        // $sharedCounts: one running occupancy ledger passed into BOTH
        // calls, so a contract row and a standalone-deceased row in the same
        // file that target the same plot cannot both be linked when only one
        // slot remains — see docs/automatic-plot-matching-implementation.md
        // Task 2. Contracts are matched first; the deceased batch's own
        // seeding would see them anyway via a fresh query once committed,
        // but sharing the counter explicitly makes that not depend on call
        // order.
        $matchedContracts = 0;
        $matchedDeceased = 0;
        $sharedCounts = [];

        if ($createdContractIds !== []) {
            $newContracts = Contract::query()->whereIn('id', $createdContractIds)
                ->whereNull('plot_id')
                ->where('status', Contract::STATUS_FOR_PLOT_ASSIGNMENT)
                ->whereNotNull('legacy_plot_location')
                // A linked renewal (Phase 2.5) is handled by
                // inheritRenewalPlots() below, never by capacity-gated
                // matching — see the Phase 2.5 comment above.
                ->whereNull('renewed_from_contract_id')
                ->get();

            foreach (\App\Services\PlotMatchingService::matchPendingContractsBatch($newContracts, false, $sharedCounts) as $result) {
                if ($result['assigned']) {
                    $matchedContracts++;
                }
            }

            // ── Phase 3.5: give each linked renewal row its predecessor's
            // plot directly (no capacity check — it shares the slot, see
            // Phase 2.5). Only takes effect once the predecessor itself has
            // a plot, whether from an earlier import or from Phase 3 above;
            // otherwise the renewal stays unassigned like any other pending
            // row and a later reconciliation pass on the predecessor is
            // needed to pick it up.
            $matchedContracts += $this->inheritRenewalPlots($createdContractIds);
        }

        if ($createdDeceasedRecordIds !== []) {
            $newStandaloneRecords = DeceasedRecord::query()->whereIn('id', $createdDeceasedRecordIds)
                ->whereNull('plot_id')
                ->whereNull('contract_id')
                ->whereNotNull('legacy_plot_location')
                ->get();

            foreach (\App\Services\PlotMatchingService::matchStandaloneDeceasedRecordsBatch($newStandaloneRecords, false, $sharedCounts) as $result) {
                if ($result['assigned']) {
                    $matchedDeceased++;
                }
            }
        }

        if ($skipped > count($errors)) {
            $errors[] = [
                'row' => null,
                'error' => sprintf('%d further row error(s) omitted.', $skipped - count($errors)),
            ];
        }

        $batch->update([
            'rows_imported' => $created,
            'rows_skipped' => $skipped,
            'errors' => $errors === [] ? null : $errors,
            'status' => $skipped > 0 ? 'partial' : 'completed',
        ]);

        ActivityLog::record(
            'IMPORT_CONTRACTS',
            'Contracts',
            "Imported legacy contracts from {$batch->source_file}: {$created} created, {$skipped} skipped, "
                ."{$matchedContracts} contract(s) and {$matchedDeceased} standalone deceased record(s) auto-matched to existing plots.",
            $request,
        );

        return response()->json([
            'success' => true,
            'batch_id' => $batchId,
            'created' => $created,
            'skipped' => $skipped,
            'errors' => $errors,
            'warnings' => $warnings,
            'matched_contracts' => $matchedContracts,
            'matched_deceased' => $matchedDeceased,
        ]);
    }

    /**
     * Reject duplicate rows — both inside this file and against records
     * already in the database. Without this, re-feeding a ledger that was
     * imported before silently doubles every contract (the tables carry no
     * unique constraint, so the DB never objects). Shared by storeContracts()
     * and previewContracts() so confirmation can never disagree with what
     * the preview showed.
     *
     * Contract and standalone-deceased rows use different fingerprint shapes
     * (different element counts once JSON-encoded, so the two can never
     * collide) but share one $seenInFile map for simplicity.
     *
     * @param  array<int, array{index: int|string, data: array<string, mixed>}>  $prepared
     * @param  array<int, array{row: mixed, error: string}>  $errors
     * @return array<int, array{index: int|string, data: array<string, mixed>}>
     */
    private function dedupePreparedRows(array $prepared, array &$errors, int &$skipped): array
    {
        $existingFingerprints = $this->loadExistingFingerprints();
        $existingDeceasedFingerprints = $this->loadExistingStandaloneDeceasedFingerprints();
        $seenInFile = [];
        $unique = [];

        foreach ($prepared as $item) {
            $data = $item['data'];
            $isStandaloneDeceased = ($data['record_type'] ?? 'contract') === 'deceased_only';

            if ($isStandaloneDeceased) {
                $fingerprint = self::standaloneDeceasedFingerprint(
                    $data['deceased_name'],
                    $data['date_of_birth'],
                    $data['date_of_death'],
                    $data['legacy_plot_location'],
                );
                $duplicateInDb = isset($existingDeceasedFingerprints[$fingerprint]);
                $duplicateMessage = 'Duplicate record: an identical standalone deceased record already exists (same name, dates of birth/death and lot reference).';
            } else {
                $fingerprint = self::duplicateFingerprint(
                    $data['client_name'],
                    $data['deceased_name'],
                    $data['or_number'],
                    $data['date_paid'],
                    $data['total_amount'],
                );
                $duplicateInDb = isset($existingFingerprints[$fingerprint]);
                $duplicateMessage = 'Duplicate record: an identical contract already exists (same client, deceased, OR number, date paid and amount).';
            }

            if ($duplicateInDb) {
                $skipped++;
                if (count($errors) < self::MAX_ERRORS) {
                    $errors[] = ['row' => $item['index'], 'error' => $duplicateMessage];
                }

                continue;
            }

            if (isset($seenInFile[$fingerprint])) {
                $skipped++;
                if (count($errors) < self::MAX_ERRORS) {
                    $errors[] = [
                        'row' => $item['index'],
                        'error' => 'Duplicate record: an identical row appears earlier in this file.',
                    ];
                }

                continue;
            }

            $seenInFile[$fingerprint] = true;
            $unique[] = $item;
        }

        return $unique;
    }

    /**
     * Flag (never merge) rows that name the SAME deceased person on the SAME
     * lot but under a DIFFERENT OR number — almost always a renewal paid
     * years later and recorded as a fresh ledger row rather than against the
     * existing lease. groupSharedReceiptRows() only merges rows that share
     * one OR number (one receipt), so these stay separate contracts, both
     * targeting the same plot: whichever one Phase 3 matches first claims
     * it, and the other is stranded unassigned — which can mean the
     * original (possibly expired) row wins the plot over a later, currently
     * valid renewal. That ordering risk is exactly why this is a warning for
     * staff to reconcile by hand (merge the payment history, pick which
     * term is current), not an automatic merge: unlike a shared OR number, a
     * mere name+lot match is not strong enough evidence to safely decide
     * that on its own — a reused lot number after an actual exhumation
     * would look identical.
     *
     * @param  array<int, array{index: int|string, data: array<string, mixed>}>  $prepared
     * @return array<int|string, string> warning message keyed by row index
     */
    private function detectRenewalCollisions(array $prepared): array
    {
        $byKey = [];

        foreach ($prepared as $item) {
            $data = $item['data'];

            if (($data['record_type'] ?? 'contract') !== 'contract'
                || empty($data['legacy_plot_location'])
                || $data['deceased_name'] === null) {
                continue;
            }

            $key = mb_strtolower(trim($data['legacy_plot_location'])).'|'.mb_strtolower(trim($data['deceased_name']));
            $byKey[$key][] = $item;
        }

        $warnings = [];

        foreach ($byKey as $items) {
            if (count($items) < 2) {
                continue;
            }

            $orNumbers = array_unique(array_map(fn (array $i): string => (string) ($i['data']['or_number'] ?? ''), $items));
            if (count($orNumbers) < 2) {
                // Same OR too — that is the family-lot case groupSharedReceiptRows() merges, not a collision.
                continue;
            }

            $rowRefs = implode(', ', array_map(fn (array $i): string => '#'.$i['index'], $items));

            foreach ($items as $i) {
                $warnings[$i['index']] = "Possible renewal, not merged: \"{$i['data']['deceased_name']}\" on lot "
                    ."\"{$i['data']['legacy_plot_location']}\" appears on multiple rows ({$rowRefs}) with different "
                    .'OR numbers. Only one can hold the plot — reconcile which term is current after import.';
            }
        }

        return $warnings;
    }

    /**
     * Merge contract rows that share one OR number, lot/tomb reference, and
     * informant into a single contract carrying every deceased named
     * against that receipt. A legacy ledger records a family interment as
     * one row per deceased, each repeating the SAME "Amount Paid" value for
     * the shared receipt — one real receipt, not one per row. Importing
     * each row as its own contract+payment would multiply that one payment
     * by the family size. The representative row (the first one seen for
     * the group) supplies every contract-level field, including
     * total_amount/amount_paid, so the receipt's money is counted once;
     * every deceased in the group becomes its own DeceasedRecord on that
     * one contract, in file order (sort_order).
     *
     * Rows with no OR number or no lot reference are never merged — without
     * both, there is no reliable signal that two rows are the same
     * transaction, so each stays its own standalone contract exactly as
     * before. `record_type: 'deceased_only'` rows (no client/contract at
     * all) pass through untouched.
     *
     * One contract can only ever carry one plot_id, so this does not (and
     * must not) merge rows whose OR number repeats across two DIFFERENT
     * lot references — those are kept as separate groups, one per lot.
     *
     * @param  array<int, array{index: int|string, data: array<string, mixed>}>  $prepared
     * @return array<int, array{index: int|string, data: array<string, mixed>, deceased?: array<int, array{name: string, dob: ?string, dod: ?string}>}>
     */
    private function groupSharedReceiptRows(array $prepared): array
    {
        $groups = [];
        $groupIndexByKey = [];

        foreach ($prepared as $item) {
            $data = $item['data'];

            if (($data['record_type'] ?? 'contract') !== 'contract') {
                $groups[] = $item;

                continue;
            }

            $person = $data['deceased_name'] !== null ? [
                'name' => $data['deceased_name'],
                'dob' => $data['date_of_birth'],
                'dod' => $data['date_of_death'],
            ] : null;

            $canGroup = ! empty($data['or_number']) && ! empty($data['legacy_plot_location']);
            $key = $canGroup
                ? $data['or_number'].'|'.$data['legacy_plot_location'].'|'.mb_strtolower(trim((string) $data['client_name']))
                : null;

            if ($key !== null && isset($groupIndexByKey[$key])) {
                if ($person !== null) {
                    $groups[$groupIndexByKey[$key]]['deceased'][] = $person;
                }

                continue;
            }

            $groups[] = ['index' => $item['index'], 'data' => $data, 'deceased' => $person !== null ? [$person] : []];

            if ($key !== null) {
                $groupIndexByKey[$key] = count($groups) - 1;
            }
        }

        return $groups;
    }

    /**
     * Read-only dry-run preview of what storeContracts() would do: parse,
     * normalize, dedupe, then classify each surviving row's plot match
     * through PlotMatchingService's batch matchers in dry-run mode — no
     * database write of any kind. Confirmation (storeContracts()) revalidates
     * the actual database state itself rather than trusting this preview's
     * snapshot, since real time may pass between preview and confirm.
     */
    public function previewContracts(Request $request): JsonResponse
    {
        $data = $request->validate([
            'rows' => ['required', 'array', 'min:1', 'max:'.self::MAX_ROWS],
            'rows.*' => ['array'],
        ]);

        set_time_limit(self::TIME_LIMIT_SECONDS);
        self::$rowWarnings = [];

        $rawRows = $data['rows'];
        $batchSeq = 'PREVIEW';
        $errors = [];
        $skipped = 0;
        $prepared = [];
        $position = 0;

        foreach ($rawRows as $idx => $row) {
            try {
                $prepared[] = [
                    'index' => $idx,
                    'data' => $this->normalizeImportRow($row, $idx, $batchSeq, $position),
                ];
            } catch (\Throwable $e) {
                $skipped++;
                if (count($errors) < self::MAX_ERRORS) {
                    $errors[] = ['row' => $idx, 'error' => $e->getMessage()];
                }
            }

            $position++;
        }

        $prepared = $this->dedupePreparedRows($prepared, $errors, $skipped);

        // Task 2: tomb/lot-vs-LOC disagreements, keyed by row index, so they
        // can be attached to the matching result row below. Merged with any
        // renewal-collision warning (same deceased+lot, different OR) so
        // the preview never disagrees with what confirmation would report.
        $lotReferenceWarnings = $this->detectRenewalCollisions($prepared);
        foreach ($prepared as $item) {
            if (($item['data']['lot_reference_warning'] ?? null) !== null) {
                $lotReferenceWarnings[$item['index']] = isset($lotReferenceWarnings[$item['index']])
                    ? $lotReferenceWarnings[$item['index']].' '.$item['data']['lot_reference_warning']
                    : $item['data']['lot_reference_warning'];
            }
        }

        // Build transient (unsaved) model instances so PlotMatchingService's
        // batch matchers — which only read a handful of attributes — can
        // classify each row exactly as confirmation would, without writing
        // anything. dryRun: true guarantees neither matcher calls ->update().
        $contractRows = [];
        $deceasedRows = [];

        foreach ($prepared as $item) {
            $rowData = $item['data'];

            if (($rowData['record_type'] ?? 'contract') === 'deceased_only') {
                $deceasedRows[$item['index']] = new DeceasedRecord([
                    'id' => 'preview-dr-'.$item['index'],
                    'full_name' => $rowData['deceased_name'],
                    'legacy_plot_location' => $rowData['legacy_plot_location'],
                ]);
            } else {
                $contractRows[$item['index']] = new Contract([
                    'id' => 'preview-ctr-'.$item['index'],
                    'legacy_plot_location' => $rowData['legacy_plot_location'],
                    'deceased_name_new' => $rowData['deceased_name'],
                ]);
            }
        }

        // One shared ledger across both calls (Task 2) so a contract row and
        // a standalone-deceased row targeting the same plot in this same
        // file cannot both preview as eligible when only one slot remains.
        $sharedCounts = [];

        $contractMatches = $contractRows === []
            ? []
            : \App\Services\PlotMatchingService::matchPendingContractsBatch(collect($contractRows), true, $sharedCounts);
        $deceasedMatches = $deceasedRows === []
            ? []
            : \App\Services\PlotMatchingService::matchStandaloneDeceasedRecordsBatch(collect($deceasedRows), true, $sharedCounts);

        // Re-key each result back to its original row index (the transient
        // ids above are '<prefix>-<index>', not real database ids).
        $rows = [];
        $summary = [
            'total_rows' => count($rawRows),
            'matched_contracts' => 0,
            'matched_deceased' => 0,
            'unmatched' => 0,
            'ambiguous' => 0,
            'capacity_conflicts' => 0,
            'invalid_reference' => 0,
            'rows_rejected' => $skipped,
        ];

        foreach ($contractMatches as $result) {
            $index = (int) str_replace('preview-ctr-', '', $result['contract_id']);
            $rows[$index] = [
                'row' => $index,
                'record_type' => 'contract',
                'original_lot_reference' => $result['legacy_plot_location'],
                'deceased_name' => $result['deceased_name'],
                'matched_plot_number' => $result['plot_number'] ?? null,
                'capacity' => $result['capacity'] ?? null,
                'current_capacity_used' => $result['used_capacity_before'] ?? null,
                'projected_capacity_used' => $result['used_capacity_after'] ?? null,
                'result' => $result['result'],
                'reason' => $result['reason'] ?? null,
                'lot_reference_warning' => $lotReferenceWarnings[$index] ?? null,
            ];
            if ($result['result'] === 'MATCHED') {
                $summary['matched_contracts']++;
            } else {
                self::tallyPreviewSummary($summary, $result['result']);
            }
        }

        foreach ($deceasedMatches as $result) {
            $index = (int) str_replace('preview-dr-', '', $result['deceased_record_id']);
            $rows[$index] = [
                'row' => $index,
                'record_type' => 'deceased_only',
                'original_lot_reference' => $result['legacy_plot_location'],
                'deceased_name' => $result['deceased_name'],
                'matched_plot_number' => $result['plot_number'] ?? null,
                'capacity' => $result['capacity'] ?? null,
                'current_capacity_used' => $result['used_capacity_before'] ?? null,
                'projected_capacity_used' => $result['used_capacity_after'] ?? null,
                'result' => $result['result'],
                'reason' => $result['reason'] ?? null,
                'lot_reference_warning' => $lotReferenceWarnings[$index] ?? null,
            ];
            if ($result['result'] === 'MATCHED') {
                $summary['matched_deceased']++;
            } else {
                self::tallyPreviewSummary($summary, $result['result']);
            }
        }

        ksort($rows);

        return response()->json([
            'success' => true,
            'preview' => true,
            'summary' => $summary,
            'rows' => array_values($rows),
            'rejected_rows' => $errors,
        ]);
    }

    /** Called only for a non-MATCHED result — MATCHED is tallied by the caller, which knows whether it was a contract or a standalone deceased row. */
    private static function tallyPreviewSummary(array &$summary, string $result): void
    {
        match ($result) {
            'UNMATCHED' => $summary['unmatched']++,
            'AMBIGUOUS' => $summary['ambiguous']++,
            'CAPACITY_EXCEEDED' => $summary['capacity_conflicts']++,
            'INVALID_REFERENCE' => $summary['invalid_reference']++,
            default => null,
        };
    }

    /**
     * Link each newly-inserted row explicitly tagged contract_type: 'renewal'
     * to the one earlier, not-yet-superseded contract on the same lot
     * reference, via renewed_from_contract_id — the same link
     * ContractRenewalService uses for a system-created renewal. Without
     * this, an imported original and its imported renewal are two
     * unrelated rows that can each independently pass canRenew() and race
     * to claim the same (capacity-constrained) plot — exactly the risk
     * detectRenewalCollisions() warns about for the ambiguous (no explicit
     * contract_type) case.
     *
     * Only links when exactly one candidate exists on the lot; an ambiguous
     * lot (more than one un-superseded prior contract) is left for staff to
     * reconcile by hand, same philosophy as the existing collision warning
     * — a lot match alone is not strong enough evidence to guess between
     * two candidates.
     *
     * Processes oldest-dated renewal first so a lot with two imported
     * renewals chains them in order (second links to the first, not to the
     * original) instead of both racing for the same predecessor.
     *
     * @param  array<int, string>  $createdContractIds
     * @return array<int, string> warning messages, for an ambiguous lot
     */
    private function linkImportedRenewals(array $createdContractIds): array
    {
        if ($createdContractIds === []) {
            return [];
        }

        $warnings = [];

        $renewalRows = Contract::query()
            ->whereIn('id', $createdContractIds)
            ->where('contract_type', 'renewal')
            ->whereNull('renewed_from_contract_id')
            ->whereNotNull('legacy_plot_location')
            ->orderBy('contract_date')
            ->get(['id', 'legacy_plot_location', 'contract_date', 'contract_number']);

        foreach ($renewalRows as $row) {
            $candidates = Contract::query()
                ->where('id', '!=', $row->id)
                ->where('status', '!=', Contract::STATUS_CANCELLED)
                ->whereRaw('LOWER(legacy_plot_location) = ?', [mb_strtolower((string) $row->legacy_plot_location)])
                ->whereDoesntHave('successors', fn ($s) => $s->where('status', '!=', Contract::STATUS_CANCELLED))
                ->get(['id']);

            if ($candidates->count() === 1) {
                $row->update(['renewed_from_contract_id' => $candidates->first()->id]);
            } elseif ($candidates->count() > 1) {
                $warnings[] = "Imported renewal contract {$row->contract_number} matches {$candidates->count()} prior "
                    ."contracts on lot \"{$row->legacy_plot_location}\" — link renewed_from_contract_id to the correct one by hand.";
            }
        }

        return $warnings;
    }

    /**
     * Give each newly-linked renewal row (see linkImportedRenewals()) its
     * predecessor's plot_id directly, once the predecessor has one —
     * mirroring ContractRenewalService::createCycle(), which copies
     * `$source->plot_id` onto a system-created renewal with no capacity
     * check, because the renewal shares its predecessor's slot rather than
     * consuming a second one. Syncs the renewal's own DeceasedRecord/Burial
     * plot_id the same way PlotMatchingService::linkContractToPlot() does.
     *
     * @param  array<int, string>  $createdContractIds
     * @return int  number of renewal rows that inherited a plot
     */
    private function inheritRenewalPlots(array $createdContractIds): int
    {
        if ($createdContractIds === []) {
            return 0;
        }

        $inherited = 0;

        $pendingRenewals = Contract::query()
            ->whereIn('id', $createdContractIds)
            ->where('contract_type', 'renewal')
            ->whereNotNull('renewed_from_contract_id')
            ->whereNull('plot_id')
            ->get(['id', 'renewed_from_contract_id']);

        foreach ($pendingRenewals as $renewal) {
            $predecessorPlotId = Contract::where('id', $renewal->renewed_from_contract_id)->value('plot_id');

            if ($predecessorPlotId === null) {
                continue;
            }

            $renewal->update([
                'plot_id' => $predecessorPlotId,
                'assignment_status' => Contract::ASSIGNMENT_ASSIGNED,
                'assigned_at' => now(),
            ]);

            DeceasedRecord::query()->where('contract_id', $renewal->id)->whereNull('plot_id')
                ->update(['plot_id' => $predecessorPlotId]);
            \App\Models\Burial::query()->where('contract_id', $renewal->id)->whereNull('plot_id')
                ->update(['plot_id' => $predecessorPlotId]);

            $renewal->refresh();
            if ($renewal->commencement_date && $renewal->expiration_date) {
                $renewal->computeTermStatus();
            }

            $inherited++;
        }

        return $inherited;
    }

    /**
     * Turn one raw spreadsheet row into a fully-normalized import payload.
     *
     * Dispatches on an explicit `record_type` field: 'deceased_only' (opt-in
     * only — never inferred from a merely-blank client_name, which stays a
     * rejected row exactly as before, pinned by
     * test_row_without_client_name_is_skipped_with_an_actionable_reason) for
     * a standalone historical deceased record with no contract; anything
     * else (including an absent field) is the existing contract row path,
     * unchanged.
     *
     * @param  array<int|string, mixed>  $row
     * @return array<string, mixed>
     *
     * @throws \InvalidArgumentException when the row cannot become a contract
     *     or standalone deceased record
     */
    private function normalizeImportRow(mixed $row, int|string $idx, string $batchSeq, int $position): array
    {
        if (! is_array($row)) {
            throw new \InvalidArgumentException("Row {$idx}: expected an object, got ".gettype($row).'.');
        }

        if (self::cleanString($row['record_type'] ?? null) === 'deceased_only') {
            return $this->normalizeStandaloneDeceasedRow($row, $idx);
        }

        $clientName = self::cleanString($row['client_name'] ?? null);
        if ($clientName === null) {
            // contracts.client_id is NOT NULL, so a row with no informant can
            // never become a contract. Reject it here with a reason the Cemetery Admin can
            // act on rather than surfacing a SQLSTATE integrity error.
            throw new \InvalidArgumentException('Missing client/informant name — every contract row needs one.');
        }

        $totalAmount = self::toAmount($row['total_amount'] ?? null) ?? 0.0;
        $amountPaid = self::toAmount($row['amount_paid'] ?? null) ?? $totalAmount;

        $datePaid = self::parseDate($row['date_paid'] ?? null, 'date_paid', $idx);
        $termBegin = self::parseDate($row['term_begin'] ?? null, 'term_begin', $idx);

        $commencementDate = self::parseDate($row['commencement_date'] ?? null, 'commencement_date', $idx)
            ?? $datePaid
            ?? $termBegin;
        $expirationDate = self::parseDate($row['expiration_date'] ?? null, 'expiration_date', $idx)
            ?? self::parseDate($row['term_end'] ?? null, 'term_end', $idx);

        $contractDate = $datePaid ?? $commencementDate;
        if ($contractDate === null) {
            // Satisfies the NOT NULL contract_date column. Logged so rows where
            // date detection failed stay visible instead of silently invented.
            $contractDate = Carbon::now()->toDateString();
            \Log::warning("Import row {$idx}: no date detected – falling back to today ({$contractDate}).");
        }

        $commencementDate ??= $contractDate;
        $expirationDate ??= Carbon::parse($commencementDate)->addYears(10)->toDateString();

        [$legacyPlotLocation, $lotReferenceWarning] = self::resolveLotReference($row);

        return [
            'client_name' => $clientName,
            'address' => self::cleanString($row['address'] ?? null),
            'client_phone' => self::cleanString($row['client_phone'] ?? null),
            'deceased_name' => self::cleanString($row['deceased_name'] ?? null),
            'date_of_birth' => self::parseDate($row['date_of_birth'] ?? null, 'date_of_birth', $idx),
            'date_of_death' => self::parseDate($row['date_of_death'] ?? null, 'date_of_death', $idx),
            // Honour a contract number carried in the spreadsheet; otherwise mint
            // one that is unique within this batch.
            'contract_number' => self::cleanString($row['contract_number'] ?? null)
                ?? sprintf('HMC-IMP-%s-%05d', $batchSeq, $position),
            'contract_type' => self::pickOne($row['contract_type'] ?? null, ['new', 'renewal'], 'new'),
            'payment_type' => self::pickOne($row['payment_type'] ?? null, ['cash', 'installment'], 'cash'),
            'ordinance_period' => self::cleanString($row['ordinance_period'] ?? null),
            'lot_type' => self::cleanString($row['lot_type'] ?? null),
            'location' => self::cleanString($row['location'] ?? null),
            'legacy_plot_location' => $legacyPlotLocation,
            'lot_reference_warning' => $lotReferenceWarning,
            'contract_date' => $contractDate,
            'commencement_date' => $commencementDate,
            'expiration_date' => $expirationDate,
            'total_amount' => $totalAmount,
            'amount_paid' => $amountPaid,
            'or_number' => self::cleanString($row['or_number'] ?? null),
            'date_paid' => $datePaid,
            'record_type' => 'contract',
        ];
    }

    /**
     * Normalize a standalone historical deceased row — no client, no
     * contract. Opt-in only via `record_type: 'deceased_only'`.
     *
     * Requires both a deceased name AND a lot/location reference: a record
     * with no reference could never be matched or reconciled later by
     * anything other than its name, which Phase 5 explicitly disallows
     * ("do not match standalone records by deceased name alone") — so
     * rather than create an orphan nobody can ever find again, the row is
     * rejected the same way a contract row with no client is.
     *
     * @param  array<int|string, mixed>  $row
     * @return array<string, mixed>
     *
     * @throws \InvalidArgumentException when the row has no name or no
     *     lot reference
     */
    private function normalizeStandaloneDeceasedRow(array $row, int|string $idx): array
    {
        $deceasedName = self::cleanString($row['deceased_name'] ?? null);
        if ($deceasedName === null) {
            throw new \InvalidArgumentException('Missing deceased name — every standalone deceased row needs one.');
        }

        [$legacyLocation, $lotReferenceWarning] = self::resolveLotReference($row);

        if ($legacyLocation === null) {
            self::$rowWarnings[] = ['row' => $idx, 'warning' => "No Tomb/Lot No. for \"{$deceasedName}\" — imported without a plot; add the lot reference to link it."];
        }

        return [
            'record_type' => 'deceased_only',
            'deceased_name' => $deceasedName,
            'date_of_birth' => self::parseDate($row['date_of_birth'] ?? null, 'date_of_birth', $idx),
            'date_of_death' => self::parseDate($row['date_of_death'] ?? null, 'date_of_death', $idx),
            'legacy_plot_location' => $legacyLocation,
            'lot_reference_warning' => $lotReferenceWarning,
        ];
    }

    /**
     * Bulk-insert one chunk of normalized rows inside the caller's transaction.
     *
     * Imported contracts always start unassigned (plot_id null), so the
     * ContractObserver plot recomputation is a no-op here and skipping model
     * events for the mass insert changes nothing downstream. A
     * `record_type: 'deceased_only'` row skips the client/contract/payment
     * writes entirely and becomes a bare, contract-less DeceasedRecord that
     * preserves its legacy_plot_location for later matching (Phase 5).
     *
     * $createdContractIds / $createdDeceasedRecordIds are appended to (by
     * reference) so the caller can run PlotMatchingService against exactly
     * the rows this call just created, without a second query to rediscover
     * them.
     *
     * @param  array<int, array{index: int|string, data: array<string, mixed>}>  $chunk
     * @param  array<int, string>  $createdContractIds
     * @param  array<int, string>  $createdDeceasedRecordIds
     */
    private function insertChunk(
        array $chunk,
        string $batchId,
        string $userId,
        Carbon $now,
        array &$createdContractIds = [],
        array &$createdDeceasedRecordIds = [],
    ): void {
        $clientRows = [];
        $contractRows = [];
        $paymentRows = [];
        $deceasedRows = [];
        $logRows = [];
        $today = $now->toDateString();

        foreach ($chunk as $item) {
            $row = $item['data'];

            if (($row['record_type'] ?? 'contract') === 'deceased_only') {
                $deceasedId = 'dr-'.Str::uuid();
                $deceasedRows[] = [
                    'id' => $deceasedId,
                    'full_name' => $row['deceased_name'],
                    'date_of_birth' => $row['date_of_birth'],
                    'date_of_death' => $row['date_of_death'],
                    'contract_id' => null,
                    'plot_id' => null,
                    'legacy_plot_location' => $row['legacy_plot_location'],
                    'import_batch_id' => $batchId,
                    // An imported burial-register row is a burial: it
                    // occupies its plot as soon as it is matched to one.
                    'historical_occupancy_confirmed' => true,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $logRows[] = self::logRow($batchId, $userId, DeceasedRecord::class, $deceasedId, "Created standalone deceased record \"{$row['deceased_name']}\"", $now);
                $createdDeceasedRecordIds[] = $deceasedId;

                continue;
            }

            // Normally one deceased per contract; a merged family-lot group
            // (see groupSharedReceiptRows()) carries several, each its own
            // DeceasedRecord on this same contract, in file order.
            $people = $item['deceased'] ?? ($row['deceased_name'] !== null ? [[
                'name' => $row['deceased_name'],
                'dob' => $row['date_of_birth'],
                'dod' => $row['date_of_death'],
            ]] : []);

            $clientId = 'cli-'.Str::uuid();
            $contractId = 'ctr-'.Str::uuid();
            $createdContractIds[] = $contractId;

            $clientRows[] = [
                'id' => $clientId,
                'full_name' => $row['client_name'],
                'address' => $row['address'],
                'contact_number' => $row['client_phone'],
                'import_batch_id' => $batchId,
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $logRows[] = self::logRow($batchId, $userId, Client::class, $clientId, "Created client \"{$row['client_name']}\"", $now);

            $contractRows[] = [
                'id' => $contractId,
                'contract_number' => $row['contract_number'],
                'client_id' => $clientId,
                'plot_id' => null,
                'contract_date' => $row['contract_date'],
                'contract_type' => $row['contract_type'],
                'ordinance_period' => $row['ordinance_period'],
                'lot_type' => $row['lot_type'],
                'location' => $row['location'],
                'legacy_plot_location' => $row['legacy_plot_location'],
                'commencement_date' => $row['commencement_date'],
                'expiration_date' => $row['expiration_date'],
                'total_amount' => $row['total_amount'],
                'amount_paid' => $row['amount_paid'],
                'balance_remaining' => max(0.0, $row['total_amount'] - $row['amount_paid']),
                'payment_type' => $row['payment_type'],
                'or_number' => $row['or_number'],
                'date_paid' => $row['date_paid'],
                'status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT,
                'deceased_name_new' => $row['deceased_name'],
                'import_batch_id' => $batchId,
                // A row that names a deceased records a burial, so it occupies
                // its plot once matched — with or without a date of death. A
                // payment-only row (no deceased) is never counted as one.
                'historical_occupancy_confirmed' => $people !== [],
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $logRows[] = self::logRow($batchId, $userId, Contract::class, $contractId, "Created contract #{$row['contract_number']}", $now);

            if ($row['amount_paid'] > 0) {
                $paymentId = 'pay-'.Str::uuid();
                $paymentRows[] = [
                    'id' => $paymentId,
                    'contract_id' => $contractId,
                    'amount' => $row['amount_paid'],
                    'payment_date' => $row['date_paid'] ?? $today,
                    'payment_method' => 'cash',
                    'receipt_number' => $row['or_number'] ?? 'OR-IMP-'.random_int(10000, 99999),
                    'collected_by' => $userId,
                    'import_batch_id' => $batchId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $logRows[] = self::logRow(
                    $batchId,
                    $userId,
                    Payment::class,
                    $paymentId,
                    'Created payment record ('.Money::format($row['amount_paid']).") for contract #{$row['contract_number']}",
                    $now
                );
            }

            foreach ($people as $sortOrder => $person) {
                $deceasedId = 'dr-'.Str::uuid();
                $deceasedRows[] = [
                    'id' => $deceasedId,
                    'full_name' => $person['name'],
                    'date_of_birth' => $person['dob'],
                    'date_of_death' => $person['dod'],
                    'contract_id' => $contractId,
                    'sort_order' => $sortOrder,
                    'import_batch_id' => $batchId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $logRows[] = self::logRow($batchId, $userId, DeceasedRecord::class, $deceasedId, "Created deceased record \"{$person['name']}\"", $now);
            }
        }

        if ($clientRows !== []) {
            Client::insert($clientRows);
        }
        if ($contractRows !== []) {
            Contract::insert($contractRows);
        }
        if ($paymentRows !== []) {
            Payment::insert($paymentRows);
        }
        if ($deceasedRows !== []) {
            DeceasedRecord::insert($deceasedRows);
        }
        if ($logRows !== []) {
            ImportBatchLog::insert($logRows);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private static function logRow(
        string $batchId,
        string $userId,
        string $entityType,
        string $entityId,
        string $summary,
        Carbon $now,
    ): array {
        return [
            'id' => 'ibl-'.Str::uuid(),
            'import_batch_id' => $batchId,
            'user_id' => $userId,
            'action' => 'created',
            'entity_type' => $entityType,
            'entity_id' => $entityId,
            'summary' => $summary,
            'performed_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ];
    }

    /** Trim and null-out blank strings so DB defaults apply. */
    private static function cleanString(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $trimmed = trim((string) $value);

        return $trimmed === '' ? null : $trimmed;
    }

    /**
     * Coerce an amount column to float, tolerating ledger formatting
     * ("15,000.00", "₱15000"). Non-numeric input becomes null rather than 0,
     * so a typo is reported as absent instead of silently wiping an amount.
     */
    private static function toAmount(mixed $value): ?float
    {
        if (is_int($value) || is_float($value)) {
            return (float) $value;
        }

        $string = self::cleanString($value);
        if ($string === null) {
            return null;
        }

        $digits = preg_replace('/[^0-9.\-]/', '', $string);

        return ($digits !== null && $digits !== '' && is_numeric($digits)) ? (float) $digits : null;
    }

    /**
     * @param  array<int, string>  $allowed
     */
    private static function pickOne(mixed $value, array $allowed, string $default): string
    {
        $string = self::cleanString($value);

        return $string !== null && in_array($string, $allowed, true) ? $string : $default;
    }

    /**
     * Parse a date column to Y-m-d. A value that cannot be read leaves the
     * date empty and is reported as a warning — one bad cell must not cost
     * the whole record.
     */
    private static function parseDate(mixed $value, string $field, int|string $idx): ?string
    {
        $string = self::cleanString($value);
        if ($string === null) {
            return null;
        }

        try {
            return Carbon::parse($string)->toDateString();
        } catch (\Throwable) {
            self::$rowWarnings[] = ['row' => $idx, 'warning' => "Unreadable {$field} \"{$string}\" — left blank."];

            return null;
        }
    }

    /**
     * Build the identity used to decide whether two contract rows are the same
     * record.
     *
     * The five parts are what a human would compare on a ledger: who bought it,
     * who is buried there, the OR number, when it was paid, and how much. None
     * of the four tables carry a unique constraint, so without this check
     * re-feeding a previously imported file doubles every contract.
     *
     * Normalisation (lower-case, trimmed, fixed-precision amount) keeps a
     * re-typed or re-exported spreadsheet from slipping past as "different".
     * json_encode() is used as the separator so a value can never accidentally
     * forge a match by containing a delimiter.
     */
    private static function duplicateFingerprint(
        ?string $clientName,
        ?string $deceasedName,
        ?string $orNumber,
        ?string $datePaid,
        float $totalAmount,
    ): string {
        return json_encode([
            self::fingerprintText($clientName),
            self::fingerprintText($deceasedName),
            self::fingerprintText($orNumber),
            self::fingerprintDate($datePaid),
            sprintf('%.2F', $totalAmount),
        ]);
    }

    /**
     * Lower-case, trim and collapse internal whitespace so cosmetic
     * reformatting of a re-exported spreadsheet is not treated as new data.
     *
     * Collapsing matters: a ledger re-typed with double spaces between name
     * parts ("Cassandra   Webb") must still match "Cassandra Webb". This mirrors
     * ImportCemeteryLedger::createClientFromInformant(), which normalises the
     * same way before its client existence check.
     */
    private static function fingerprintText(?string $value): string
    {
        if ($value === null) {
            return '';
        }

        return strtolower(trim((string) preg_replace('/\s+/u', ' ', $value)));
    }

    /** Normalise a date column to Y-m-d (or '' when absent) for comparison. */
    private static function fingerprintDate(?string $value): string
    {
        $string = self::cleanString($value);
        if ($string === null) {
            return '';
        }

        try {
            return Carbon::parse($string)->toDateString();
        } catch (\Throwable) {
            return strtolower($string);
        }
    }

    /**
     * Load a fingerprint for every contract already in the database, keyed by
     * fingerprint, so the import can reject a row in O(1) instead of running a
     * per-row EXISTS query against an unindexed column.
     *
     * Client name is read straight off the clients.full_name column (no Eloquent
     * accessor) because the import writes exactly that value — matching the raw
     * column keeps the two sides of the comparison identical.
     *
     * @return array<string, true>
     */
    private function loadExistingFingerprints(): array
    {
        $rows = \DB::table('contracts')
            ->leftJoin('clients', 'clients.id', '=', 'contracts.client_id')
            ->get([
                'contracts.deceased_name_new as deceased_name',
                'contracts.or_number',
                'contracts.date_paid',
                'contracts.total_amount',
                'clients.full_name as client_name',
            ]);

        $fingerprints = [];

        foreach ($rows as $row) {
            $fingerprints[self::duplicateFingerprint(
                $row->client_name,
                $row->deceased_name,
                $row->or_number,
                $row->date_paid,
                isset($row->total_amount) ? (float) $row->total_amount : 0.0,
            )] = true;
        }

        return $fingerprints;
    }

    /**
     * Identity for a standalone (contract-less) deceased row: name, both
     * dates, and the lot reference — there is no client/OR-number/amount to
     * compare for these. A 4-element JSON array can never collide with
     * duplicateFingerprint()'s 5-element one, so both share one
     * $seenInFile map in storeContracts() safely.
     */
    private static function standaloneDeceasedFingerprint(
        ?string $deceasedName,
        ?string $dateOfBirth,
        ?string $dateOfDeath,
        ?string $legacyPlotLocation,
    ): string {
        return json_encode([
            self::fingerprintText($deceasedName),
            self::fingerprintDate($dateOfBirth),
            self::fingerprintDate($dateOfDeath),
            self::fingerprintText($legacyPlotLocation),
        ]);
    }

    /**
     * Mirrors loadExistingFingerprints() for standalone deceased records
     * already in the database (contract_id IS NULL).
     *
     * @return array<string, true>
     */
    private function loadExistingStandaloneDeceasedFingerprints(): array
    {
        $rows = \DB::table('deceased_records')
            ->whereNull('contract_id')
            ->get(['full_name', 'date_of_birth', 'date_of_death', 'legacy_plot_location']);

        $fingerprints = [];

        foreach ($rows as $row) {
            $fingerprints[self::standaloneDeceasedFingerprint(
                $row->full_name,
                $row->date_of_birth,
                $row->date_of_death,
                $row->legacy_plot_location,
            )] = true;
        }

        return $fingerprints;
    }

    /**
     * List all import batches with summary info.
     */
    public function index(Request $request): JsonResponse
    {
        $batches = ImportBatch::with('user')
            ->orderByDesc('created_at')
            ->paginate($request->query('per_page', 25));

        return response()->json([
            'success' => true,
            'data' => $batches->items(),
            'meta' => [
                'current_page' => $batches->currentPage(),
                'last_page' => $batches->lastPage(),
                'total' => $batches->total(),
            ],
        ]);
    }

    /**
     * Show a single batch with its audit log.
     */
    public function show(string $id): JsonResponse
    {
        $batch = ImportBatch::with(['user', 'logs' => function ($q) {
            $q->orderByDesc('performed_at');
        }, 'logs.user'])->find($id);

        if (! $batch) {
            return response()->json(['success' => false, 'error' => 'Batch not found'], 404);
        }

        return response()->json([
            'success' => true,
            'data' => $batch,
        ]);
    }

    /**
     * Delete an entire batch and all its linked entities.
     *
     * Removes in reverse-dependency order: deceased_records → contracts → clients,
     * then the batch itself (which cascades to logs).
     * Each deletion is logged before execution.
     */
    public function destroy(Request $request, string $id): JsonResponse
    {
        set_time_limit(self::TIME_LIMIT_SECONDS);

        $batch = ImportBatch::find($id);

        if (! $batch) {
            return response()->json(['success' => false, 'error' => 'Batch not found'], 404);
        }

        \DB::transaction(function () use ($batch, $request) {
            $userId = $request->user()->id;

            // The deletes below are query deletes (no model events), so the
            // observers never see them: remember which plots this batch
            // touched and refresh their cached status afterwards.
            $affectedPlotIds = Contract::where('import_batch_id', $batch->id)->whereNotNull('plot_id')->pluck('plot_id')
                ->merge(DeceasedRecord::where('import_batch_id', $batch->id)->whereNotNull('plot_id')->pluck('plot_id'))
                ->unique();

            // Log the batch deletion action
            ImportBatchLog::create([
                'id' => 'ibl-'.Str::uuid(),
                'import_batch_id' => $batch->id,
                'user_id' => $userId,
                'action' => 'deleted',
                'entity_type' => ImportBatch::class,
                'entity_id' => $batch->id,
                'summary' => "Batch \"{$batch->source_file}\" ({$batch->rows_imported} records) deleted",
                'performed_at' => now(),
            ]);

            // Delete linked deceased records first (no dependents)
            $drCount = DeceasedRecord::where('import_batch_id', $batch->id)->count();
            if ($drCount > 0) {
                ImportBatchLog::create([
                    'id' => 'ibl-'.Str::uuid(),
                    'import_batch_id' => $batch->id,
                    'user_id' => $userId,
                    'action' => 'deleted',
                    'entity_type' => DeceasedRecord::class,
                    'summary' => "Deleted {$drCount} deceased record(s)",
                    'performed_at' => now(),
                ]);
                DeceasedRecord::where('import_batch_id', $batch->id)->delete();
            }

            // Delete contracts (payments FK is nullOnDelete, so contracts go first)
            $ctrCount = Contract::where('import_batch_id', $batch->id)->count();
            if ($ctrCount > 0) {
                ImportBatchLog::create([
                    'id' => 'ibl-'.Str::uuid(),
                    'import_batch_id' => $batch->id,
                    'user_id' => $userId,
                    'action' => 'deleted',
                    'entity_type' => Contract::class,
                    'summary' => "Deleted {$ctrCount} contract(s)",
                    'performed_at' => now(),
                ]);
                Contract::where('import_batch_id', $batch->id)->delete();
            }

            // Delete clients
            $cliCount = Client::where('import_batch_id', $batch->id)->count();
            if ($cliCount > 0) {
                ImportBatchLog::create([
                    'id' => 'ibl-'.Str::uuid(),
                    'import_batch_id' => $batch->id,
                    'user_id' => $userId,
                    'action' => 'deleted',
                    'entity_type' => Client::class,
                    'summary' => "Deleted {$cliCount} client(s)",
                    'performed_at' => now(),
                ]);
                Client::where('import_batch_id', $batch->id)->delete();
            }

            // Delete the batch itself (cascades to logs)
            $batch->delete();

            \App\Models\Plot::whereIn('id', $affectedPlotIds)->get()
                ->each(fn ($plot) => \App\Services\PlotOccupancyService::recomputeCachedStatus($plot));
        });

        ActivityLog::record(
            'DELETE_IMPORT_BATCH',
            'Contracts',
            "Deleted import batch {$batch->id} ({$batch->source_file}) and its linked entities.",
            $request,
            'high',
        );

        return response()->json(['success' => true]);
    }
}
