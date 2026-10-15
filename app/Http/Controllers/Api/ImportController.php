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
use App\Support\Money;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class ImportController extends Controller
{
    /**
     * Normalize a legacy plot location value from imported Excel data.
     *
     * Trims whitespace and filters out placeholder/invalid values.
     * Does NOT aggressively transform (e.g. "01" and "1" remain distinct).
     */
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
     * Creates an ImportBatch record, then processes each row inside its own
     * DB transaction, linking every created entity back to the batch.
     * The batch records the overall outcome (counts, errors).
     */
    public function storeContracts(Request $request): JsonResponse
    {
            $rows = $request->validate([
            'rows' => ['required', 'array', 'min:1'],
            'source_file' => ['nullable', 'string', 'max:255'],
            'rows.*.client_name' => ['nullable', 'string'],
            'rows.*.client_phone' => ['nullable', 'string'],
            'rows.*.address' => ['nullable', 'string'],
            'rows.*.deceased_name' => ['nullable', 'string'],
            'rows.*.contract_type' => ['nullable', 'string'],
            'rows.*.total_amount' => ['nullable', 'numeric'],
            'rows.*.amount_paid' => ['nullable', 'numeric'],
            'rows.*.payment_type' => ['nullable', 'string'],
            'rows.*.or_number' => ['nullable', 'string'],
            'rows.*.date_paid' => ['nullable', 'string'],
            'rows.*.location' => ['nullable', 'string'],
            'rows.*.loc' => ['nullable', 'string'],
            'rows.*.tomb' => ['nullable', 'string'],
            'rows.*.term_begin' => ['nullable', 'string'],
            'rows.*.term_end' => ['nullable', 'string'],
            'rows.*.commencement_date' => ['nullable', 'string'],
            'rows.*.expiration_date' => ['nullable', 'string'],
            'rows.*.ordinance_period' => ['nullable', 'string'],
            'rows.*.lot_type' => ['nullable', 'string'],
            'rows.*.date_of_birth' => ['nullable', 'string'],
            'rows.*.date_of_death' => ['nullable', 'string'],
            'rows.*.legacy_plot_location' => ['nullable', 'string'],
        ]);

        $batchId = 'imp-'.Str::uuid();
        $batch = ImportBatch::create([
            'id' => $batchId,
            'source_file' => $request->input('source_file', 'unknown'),
            'file_type' => pathinfo($request->input('source_file', ''), PATHINFO_EXTENSION) ?: 'xlsx',
            'user_id' => $request->user()->id,
            'rows_total' => count($rows['rows']),
            'rows_imported' => 0,
            'rows_skipped' => 0,
            'status' => 'completed',
        ]);

        $created = 0;
        $skipped = 0;
        $errors = [];

        foreach ($rows['rows'] as $idx => $row) {
            try {
                \DB::transaction(function () use ($row, $batchId, &$created, $idx) {
                    $clientName = $row['client_name'] ?? null;
                    $clientId = null;

                    if ($clientName !== null && $clientName !== '') {
                        $client = Client::create([
                            'id' => 'cli-'.Str::uuid(),
                            'full_name' => $clientName,
                            'address' => $row['address'] ?? null,
                            'contact_number' => $row['client_phone'] ?? null,
                            'import_batch_id' => $batchId,
                        ]);
                        $clientId = $client->id;

                        ImportBatchLog::create([
                            'id' => 'ibl-'.Str::uuid(),
                            'import_batch_id' => $batchId,
                            'user_id' => \Auth::id(),
                            'action' => 'created',
                            'entity_type' => Client::class,
                            'entity_id' => $clientId,
                            'summary' => "Created client \"{$clientName}\"",
                            'performed_at' => now(),
                        ]);
                    }

                    $deceasedName = $row['deceased_name'] ?? null;

                    $contractId = 'ctr-'.Str::uuid();

                    // Coalesce: treat empty-string dates the same as null
                    $rawDatePaid = ! empty($row['date_paid']) ? $row['date_paid'] : null;
                    $rawCommencement = ! empty($row['commencement_date']) ? $row['commencement_date'] : null;
                    $rawTermBegin = ! empty($row['term_begin']) ? $row['term_begin'] : null;

                    $contractDate = $rawDatePaid ?? $rawCommencement ?? $rawTermBegin ?? null;
                    $commencementDate = $rawCommencement ?? $rawDatePaid ?? $rawTermBegin ?? null;
                    $expirationDate = ! empty($row['expiration_date']) ? $row['expiration_date'] : (! empty($row['term_end']) ? $row['term_end'] : null);

                    // If no date was detected for this row, fall back to today so
                    // the NOT NULL contract_date column is satisfied.  Log it so
                    // we can spot rows where column-J detection failed.
                    if (! $contractDate) {
                        $contractDate = now()->toDateString();
                        \Log::warning("Import row {$idx}: no column-J date detected – falling back to today ({$contractDate})");
                    }
                    if (! $commencementDate) {
                        $commencementDate = $contractDate;
                    }

                    // Auto-calculate expiration_date as commencement + 10 years when missing
                    if ($commencementDate && ! $expirationDate) {
                        $expirationDate = \Carbon\Carbon::parse($commencementDate)->addYears(10)->toDateString();
                    }
                    $totalAmount = isset($row['total_amount']) ? (float) $row['total_amount'] : null;
                    $amountPaid = isset($row['amount_paid']) ? (float) $row['amount_paid'] : ($totalAmount ?? null);

                    $contractType = $row['contract_type'] ?? 'new';
                    if (! in_array($contractType, ['new', 'renewal'], true)) {
                        $contractType = 'new';
                    }

                    $paymentType = $row['payment_type'] ?? 'cash';
                    if (! in_array($paymentType, ['cash', 'installment'], true)) {
                        $paymentType = 'cash';
                    }

                    $ordinancePeriod = $row['ordinance_period'] ?? null;
                    $lotType = $row['lot_type'] ?? null;

                    // Determine the legacy plot location from explicit field or loc/tomb columns
                    $rawLegacyLocation = $row['legacy_plot_location']
                        ?? $row['loc']
                        ?? $row['tomb']
                        ?? null;
                    $legacyPlotLocation = self::normalizeLegacyLocation($rawLegacyLocation);

                    // Imported contracts always start as for_plot_assignment
                    // (plot_id is null until assigned)
                    $contractStatus = Contract::STATUS_FOR_PLOT_ASSIGNMENT;

                    $contract = Contract::create([
                        'id' => $contractId,
                        'contract_number' => 'HMC-2026-'.random_int(1000, 9999),
                        'client_id' => $clientId,
                        'plot_id' => null,
                        'contract_date' => $contractDate,
                        'contract_type' => $contractType,
                        'ordinance_period' => $ordinancePeriod,
                        'lot_type' => $lotType,
                        'location' => $row['location'] ?? null,
                        'legacy_plot_location' => $legacyPlotLocation,
                        'commencement_date' => $commencementDate,
                        'expiration_date' => $expirationDate,
                        'total_amount' => $totalAmount ?? 0,
                        'amount_paid' => $amountPaid,
                        'balance_remaining' => max(0, ($totalAmount ?? 0) - $amountPaid),
                        'payment_type' => $paymentType,
                        'or_number' => $row['or_number'] ?? null,
                        'date_paid' => $rawDatePaid,
                        'status' => $contractStatus,
                        'deceased_name_new' => $deceasedName,
                        'import_batch_id' => $batchId,
                    ]);

                    ImportBatchLog::create([
                        'id' => 'ibl-'.Str::uuid(),
                        'import_batch_id' => $batchId,
                        'user_id' => \Auth::id(),
                        'action' => 'created',
                        'entity_type' => Contract::class,
                        'entity_id' => $contractId,
                        'summary' => "Created contract #{$contract->contract_number}",
                        'performed_at' => now(),
                    ]);

                    // Create a Payment record when the spreadsheet has payment data.
                    // This preserves historical payment info and allows the auto-transition
                    // to 'paid' to fire when the contract reaches rental_computed status.
                    if ($amountPaid > 0) {
                        $paymentId = 'pay-'.Str::uuid();
                        Payment::create([
                            'id' => $paymentId,
                            'contract_id' => $contractId,
                            'amount' => $amountPaid,
                            'payment_date' => $rawDatePaid ?? now()->toDateString(),
                            'payment_method' => 'cash',
                            'receipt_number' => $row['or_number'] ?? 'OR-IMP-'.random_int(10000, 99999),
                            'collected_by' => \Auth::id(),
                            'import_batch_id' => $batchId,
                        ]);

                        ImportBatchLog::create([
                            'id' => 'ibl-'.Str::uuid(),
                            'import_batch_id' => $batchId,
                            'user_id' => \Auth::id(),
                            'action' => 'created',
                            'entity_type' => Payment::class,
                            'entity_id' => $paymentId,
                            'summary' => 'Created payment record ('.Money::format($amountPaid).") for contract #{$contract->contract_number}",
                            'performed_at' => now(),
                        ]);

                        // Refresh payment totals so amount_paid and balance_remaining
                        // are computed from the actual Payment records.
                        $contract->refreshPaymentTotals();
                    }

                    if ($deceasedName !== null && $deceasedName !== '') {
                        $drId = 'dr-'.Str::uuid();
                        DeceasedRecord::create([
                            'id' => $drId,
                            'full_name' => $deceasedName,
                            'date_of_birth' => $row['date_of_birth'] ?: null,
                            'date_of_death' => $row['date_of_death'] ?: null,
                            'contract_id' => $contractId,
                            'import_batch_id' => $batchId,
                        ]);

                        ImportBatchLog::create([
                            'id' => 'ibl-'.Str::uuid(),
                            'import_batch_id' => $batchId,
                            'user_id' => \Auth::id(),
                            'action' => 'created',
                            'entity_type' => DeceasedRecord::class,
                            'entity_id' => $drId,
                            'summary' => "Created deceased record \"{$deceasedName}\"",
                            'performed_at' => now(),
                        ]);
                    }

                    $created++;
                });
            } catch (\Throwable $e) {
                $skipped++;
                $errors[] = ['row' => $idx, 'error' => $e->getMessage()];
            }
        }

        $batch->update([
            'rows_imported' => $created,
            'rows_skipped' => $skipped,
            'errors' => $errors,
            'status' => $skipped > 0 ? 'partial' : 'completed',
        ]);

        ActivityLog::record(
            'IMPORT_CONTRACTS',
            'Contracts',
            "Imported legacy contracts from {$batch->source_file}: {$created} created, {$skipped} skipped.",
            $request,
        );

        return response()->json([
            'success' => true,
            'batch_id' => $batchId,
            'created' => $created,
            'skipped' => $skipped,
            'errors' => $errors,
        ]);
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
        $batch = ImportBatch::find($id);

        if (! $batch) {
            return response()->json(['success' => false, 'error' => 'Batch not found'], 404);
        }

        \DB::transaction(function () use ($batch, $request) {
            $userId = $request->user()->id;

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
