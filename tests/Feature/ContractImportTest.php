<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\ImportBatch;
use App\Models\ImportBatchLog;
use App\Models\Payment;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Covers POST /api/import/contracts — the RCC "Import Deed Contracts" flow.
 *
 * These paths had no direct coverage at all, which is how a 5000-row import
 * reached production and died on the 512MB / 120s limits without a failing
 * test to catch it. The bulk-import path is the one under test: shape-only
 * validation, PHP-side normalization, chunked bulk inserts, and per-row
 * fallback when a chunk fails.
 */
class ContractImportTest extends TestCase
{
    use RefreshDatabase;

    private function rccUser(): User
    {
        return User::create([
            'id' => 'test-rcc-import',
            'name' => 'Test RCC Clerk',
            'email' => 'test-rcc-import@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'rcc',
            'is_active' => true,
        ]);
    }

    /** @return array<string, mixed> */
    private function row(array $overrides = []): array
    {
        return array_merge([
            'client_name' => 'Cassandra Webb',
            'client_phone' => '0915-908-7654',
            'address' => 'Solano, Nueva Vizcaya',
            'deceased_name' => 'Uncle Ben',
            'contract_type' => 'new',
            'total_amount' => 15000,
            'amount_paid' => 15000,
            'payment_type' => 'cash',
            'or_number' => 'OR-12345',
            'date_paid' => '2016-03-04',
            'loc' => 'Block 1 Lot 2',
            'tomb' => null,
            'date_of_birth' => '1940-01-01',
            'date_of_death' => '2015-12-30',
        ], $overrides);
    }

    /**
     * Build $count rows that are all distinct from one another.
     *
     * The default row() is reused verbatim by many tests; repeating it would
     * now trip the duplicate guard, so bulk tests vary the OR number (part of
     * the fingerprint) per row.
     *
     * @return array<int, array<string, mixed>>
     */
    private function distinctRows(int $count): array
    {
        return array_map(
            fn (int $i): array => $this->row([
                'client_name' => "Informant {$i}",
                'deceased_name' => "Deceased {$i}",
                'or_number' => "OR-{$i}",
            ]),
            range(0, $count - 1),
        );
    }

    public function test_imports_contract_rows_and_links_them_to_one_batch(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(), $this->row(['client_name' => 'Peter Parker', 'deceased_name' => 'May Parker'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('created', 2)
            ->assertJsonPath('skipped', 0);

        $batchId = $response->json('batch_id');

        $this->assertSame(2, Contract::where('import_batch_id', $batchId)->count());
        $this->assertSame(2, Client::where('import_batch_id', $batchId)->count());
        $this->assertSame(2, DeceasedRecord::where('import_batch_id', $batchId)->count());
        $this->assertSame(2, Payment::where('import_batch_id', $batchId)->count());

        $batch = ImportBatch::findOrFail($batchId);
        $this->assertSame('completed', $batch->status);
        $this->assertSame(2, $batch->rows_total);
        $this->assertSame(2, $batch->rows_imported);
        $this->assertSame(0, $batch->rows_skipped);
        $this->assertNull($batch->errors);

        // Every created entity is audit-logged back to the batch.
        $this->assertSame(8, ImportBatchLog::where('import_batch_id', $batchId)->count());
    }

    public function test_imported_contract_stores_normalized_values(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row()],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk();

        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->firstOrFail();

        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $contract->status);
        $this->assertNull($contract->plot_id);
        $this->assertSame('Block 1 Lot 2', $contract->legacy_plot_location);
        $this->assertSame('2016-03-04', $contract->contract_date->toDateString());
        $this->assertSame('2016-03-04', $contract->commencement_date->toDateString());
        // Legacy 10-year cycle: expiration is derived when the spreadsheet has none.
        $this->assertSame('2026-03-04', $contract->expiration_date->toDateString());
        $this->assertSame(15000.0, (float) $contract->total_amount);
        $this->assertSame(15000.0, (float) $contract->amount_paid);
        $this->assertSame(0.0, (float) $contract->balance_remaining);
        $this->assertSame('cash', $contract->payment_type);
        $this->assertSame('OR-12345', $contract->or_number);
    }

    public function test_row_without_client_name_is_skipped_with_an_actionable_reason(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(),
                $this->row(['client_name' => '']),
                $this->row(['client_name' => 'Peter Parker']),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('created', 2)
            ->assertJsonPath('skipped', 1);

        $errors = $response->json('errors');
        $this->assertCount(1, $errors);
        $this->assertSame(1, $errors[0]['row']);
        $this->assertStringContainsString('client/informant name', $errors[0]['error']);

        $this->assertSame(2, Contract::count());
        $this->assertSame('partial', ImportBatch::findOrFail($response->json('batch_id'))->status);
    }

    public function test_unparseable_date_skips_only_that_row(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['date_paid' => 'not-a-date']), $this->row()],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('created', 1)
            ->assertJsonPath('skipped', 1);

        $errors = $response->json('errors');
        $this->assertStringContainsString('unparseable date_paid', $errors[0]['error']);
        $this->assertSame(1, Contract::count());
    }

    public function test_non_enum_contract_and_payment_types_fall_back_to_defaults(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['contract_type' => 'wholesale', 'payment_type' => 'cheque'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);

        $contract = Contract::firstOrFail();
        $this->assertSame('new', $contract->contract_type);
        $this->assertSame('cash', $contract->payment_type);
    }

    public function test_amount_columns_tolerate_ledger_formatting(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['total_amount' => '15,000.00', 'amount_paid' => 'P 7,500'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);

        $contract = Contract::firstOrFail();
        $this->assertSame(15000.0, (float) $contract->total_amount);
        $this->assertSame(7500.0, (float) $contract->amount_paid);
        $this->assertSame(7500.0, (float) $contract->balance_remaining);

        $payment = Payment::firstOrFail();
        $this->assertSame(7500.0, (float) $payment->amount);
    }

    public function test_contract_numbers_are_unique_across_a_large_import(): void
    {
        $user = $this->rccUser();

        // 400 rows used to draw from only 9000 random_int(1000,9999) values with
        // no uniqueness check — duplicates were a matter of time on real ledgers.
        $rows = $this->distinctRows(400);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => $rows,
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('created', 400)
            ->assertJsonPath('skipped', 0);

        $this->assertSame(400, Contract::count());
        $this->assertSame(400, Contract::distinct()->count('contract_number'));
    }

    public function test_import_accepts_a_spreadsheet_contract_number_when_provided(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['contract_number' => 'HMC-2016-0001'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);
        $this->assertSame('HMC-2016-0001', Contract::firstOrFail()->contract_number);
    }

    public function test_legacy_placeholders_are_not_kept_as_a_plot_location(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['loc' => 'n/a', 'tomb' => 'undefined'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);
        $this->assertNull(Contract::firstOrFail()->legacy_plot_location);
    }

    public function test_row_without_amount_paid_falls_back_to_total_amount(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['amount_paid' => null])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);

        $contract = Contract::firstOrFail();
        $this->assertSame(15000.0, (float) $contract->amount_paid);
        $this->assertSame(0.0, (float) $contract->balance_remaining);
        $this->assertSame(1, Payment::count());
    }

    public function test_row_without_any_amount_creates_no_payment(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['total_amount' => null, 'amount_paid' => null])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);

        $contract = Contract::firstOrFail();
        $this->assertSame(0.0, (float) $contract->total_amount);
        $this->assertSame(0, Payment::count());
    }

    public function test_row_without_a_deceased_name_creates_no_deceased_record(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['deceased_name' => null])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);
        $this->assertSame(0, DeceasedRecord::count());
        $this->assertNull(Contract::firstOrFail()->deceased_name_new);
    }

    /**
     * Regression: a ledger-scale import used to blow the 512MB memory limit
     * (one transaction + ~5 INSERTs per row) and the 120s execution limit
     * (per-field validation of every row before any write). 3000 rows spans
     * multiple insert chunks and must complete as a single request.
     */
    public function test_large_import_completes_in_one_request(): void
    {
        $user = $this->rccUser();

        $rows = $this->distinctRows(3000);

        $started = microtime(true);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => $rows,
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $elapsed = microtime(true) - $started;

        $response->assertOk()
            ->assertJsonPath('created', 3000)
            ->assertJsonPath('skipped', 0);

        $batchId = $response->json('batch_id');

        $this->assertSame(3000, Contract::where('import_batch_id', $batchId)->count());
        $this->assertSame(3000, Client::where('import_batch_id', $batchId)->count());
        $this->assertSame(3000, Payment::where('import_batch_id', $batchId)->count());
        $this->assertSame('completed', ImportBatch::findOrFail($batchId)->status);
        $this->assertSame(3000, Contract::distinct()->count('contract_number'));

        // Generous ceiling — this is a timing canary, not a benchmark. Before
        // the rewrite the same request never returned at all.
        $this->assertLessThan(90, $elapsed, "3000-row import took {$elapsed}s");
    }

    public function test_batch_never_remains_stuck_in_processing_state(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(), $this->row(['client_name' => ''])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk();

        $batch = ImportBatch::findOrFail($response->json('batch_id'));
        $this->assertNotSame('processing', $batch->status);
        $this->assertSame('partial', $batch->status);
    }

    public function test_rejects_an_empty_row_set(): void
    {
        $user = $this->rccUser();

        $this->actingAs($user)
            ->postJson('/api/import/contracts', ['rows' => [], 'source_file' => 'legacy-ledger.xlsx'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('rows');

        $this->assertSame(0, ImportBatch::count());
    }

    public function test_rejects_a_non_array_row(): void
    {
        $user = $this->rccUser();

        $this->actingAs($user)
            ->postJson('/api/import/contracts', ['rows' => ['not an object'], 'source_file' => 'x.xlsx'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('rows.0');
    }

    public function test_requires_an_authenticated_user(): void
    {
        $this->postJson('/api/import/contracts', ['rows' => [$this->row()]])
            ->assertUnauthorized();

        $this->assertSame(0, ImportBatch::count());
    }

    public function test_import_history_lists_and_shows_the_batch(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row()],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $batchId = $response->json('batch_id');

        $this->actingAs($user)
            ->getJson('/api/import-batches')
            ->assertOk()
            ->assertJsonPath('data.0.id', $batchId)
            ->assertJsonPath('data.0.rows_imported', 1);

        $this->actingAs($user)
            ->getJson("/api/import-batches/{$batchId}")
            ->assertOk()
            ->assertJsonPath('data.id', $batchId)
            ->assertJsonCount(4, 'data.logs');
    }

    public function test_deleting_a_batch_removes_every_entity_it_created(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => $this->distinctRows(2),
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 2);

        $batchId = $response->json('batch_id');

        $this->actingAs($user)
            ->deleteJson("/api/import-batches/{$batchId}")
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertSame(0, ImportBatch::where('id', $batchId)->count());
        $this->assertSame(0, Contract::where('import_batch_id', $batchId)->count());
        $this->assertSame(0, Client::where('import_batch_id', $batchId)->count());
        $this->assertSame(0, Payment::where('import_batch_id', $batchId)->count());
        $this->assertSame(0, DeceasedRecord::where('import_batch_id', $batchId)->count());
    }

    // ── Duplicate detection ───────────────────────────────────────────────

    public function test_duplicate_row_within_the_same_file_is_rejected(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(), $this->row()],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('created', 1)
            ->assertJsonPath('skipped', 1);

        $errors = $response->json('errors');
        $this->assertCount(1, $errors);
        $this->assertSame(1, $errors[0]['row']);
        $this->assertStringContainsString('appears earlier in this file', $errors[0]['error']);

        // Only the first row's entities land; no duplicate contract/client.
        $this->assertSame(1, Contract::count());
        $this->assertSame(1, Client::count());
        $this->assertSame('partial', ImportBatch::findOrFail($response->json('batch_id'))->status);
    }

    public function test_duplicate_row_already_in_the_database_is_rejected_on_reimport(): void
    {
        $user = $this->rccUser();

        // First import seeds the database with one contract.
        $first = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row()],
            'source_file' => 'legacy-ledger.xlsx',
        ]);
        $first->assertOk()->assertJsonPath('created', 1);

        // Re-importing the exact same row (a fresh batch) must not double it.
        $second = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row()],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $second->assertOk()
            ->assertJsonPath('created', 0)
            ->assertJsonPath('skipped', 1);

        $errors = $second->json('errors');
        $this->assertStringContainsString('already exists', $errors[0]['error']);

        // Still exactly one contract, and the second batch imported nothing.
        $this->assertSame(1, Contract::count());
        $this->assertSame(1, Client::count());
        $secondBatch = ImportBatch::findOrFail($second->json('batch_id'));
        $this->assertSame('partial', $secondBatch->status);
        $this->assertSame(0, $secondBatch->rows_imported);
        $this->assertSame(1, $secondBatch->rows_skipped);
    }

    public function test_reimporting_a_file_imports_only_the_new_rows(): void
    {
        $user = $this->rccUser();

        $firstFile = $this->distinctRows(3);
        $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => $firstFile,
            'source_file' => 'legacy-ledger.xlsx',
        ])->assertOk()->assertJsonPath('created', 3);

        // The second file repeats row 0 but adds one genuinely new row.
        $secondFile = [
            $firstFile[0],
            $this->row(['client_name' => 'New Informant', 'deceased_name' => 'New Deceased', 'or_number' => 'OR-NEW']),
        ];

        $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => $secondFile,
            'source_file' => 'legacy-ledger-2.xlsx',
        ])
            ->assertOk()
            ->assertJsonPath('created', 1)
            ->assertJsonPath('skipped', 1);

        $this->assertSame(4, Contract::count());
    }

    public function test_duplicate_detection_ignores_case_and_whitespace(): void
    {
        $user = $this->rccUser();

        $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row()],
            'source_file' => 'a.xlsx',
        ])->assertOk()->assertJsonPath('created', 1);

        $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row([
                'client_name' => '  CASSANDRA   WEBB ',
                'deceased_name' => 'uncle ben',
                'or_number' => ' or-12345 ',
            ])],
            'source_file' => 'b.xlsx',
        ])
            ->assertOk()
            ->assertJsonPath('created', 0)
            ->assertJsonPath('skipped', 1);

        $this->assertSame(1, Contract::count());
    }

    public function test_rows_differing_only_in_amount_are_not_duplicates(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['total_amount' => 15000, 'amount_paid' => 15000]),
                $this->row(['total_amount' => 30000, 'amount_paid' => 30000]),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('created', 2)
            ->assertJsonPath('skipped', 0);

        $this->assertSame(2, Contract::count());
    }

    public function test_rows_differing_only_in_or_number_are_not_duplicates(): void
    {
        $user = $this->rccUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['or_number' => 'OR-1']),
                $this->row(['or_number' => 'OR-2']),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('created', 2)
            ->assertJsonPath('skipped', 0);
    }

    public function test_duplicate_rows_are_reported_per_row_not_as_a_whole_file_failure(): void
    {
        $user = $this->rccUser();

        // One good row, one exact duplicate of it, one more good row.
        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(),
                $this->row(),
                $this->row(['client_name' => 'Peter Parker', 'deceased_name' => 'May Parker', 'or_number' => 'OR-999']),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        // The import still succeeds (200) — duplicates are skipped, not fatal.
        $response->assertOk()
            ->assertJsonPath('created', 2)
            ->assertJsonPath('skipped', 1);

        $this->assertSame(2, Contract::count());
    }

    public function test_import_of_a_completely_new_file_is_unaffected_by_duplicate_guard(): void
    {
        $user = $this->rccUser();

        // Seed the DB with unrelated contracts first.
        $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => $this->distinctRows(5),
            'source_file' => 'seed.xlsx',
        ])->assertOk()->assertJsonPath('created', 5);

        // A wholly different file (different people) imports every row.
        $otherFile = array_map(
            fn (int $i): array => $this->row([
                'client_name' => "Other Informant {$i}",
                'deceased_name' => "Other Deceased {$i}",
                'or_number' => "OR-OTHER-{$i}",
            ]),
            range(0, 4),
        );

        $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => $otherFile,
            'source_file' => 'other.xlsx',
        ])
            ->assertOk()
            ->assertJsonPath('created', 5)
            ->assertJsonPath('skipped', 0);

        $this->assertSame(10, Contract::count());
    }
}
