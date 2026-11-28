<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\ImportBatch;
use App\Models\ImportBatchLog;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Covers POST /api/import/contracts — the Cemetery Admin "Import Deed Contracts" flow.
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

    private function cemeteryAdminUser(): User
    {
        return User::create([
            'id' => 'test-cemetery-admin-import',
            'name' => 'Test Cemetery Admin Clerk',
            'email' => 'test-cemetery-admin-import@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    public static function integrationJourneys(): array
    {
        $cases = [];
        foreach (['NMC-NORTH-1', 'NMC-SOUTH-12', 'NMC-EAST-4', 'NMC-MLT-NICHES-1A'] as $reference) {
            foreach ([true, false] as $plotFirst) {
                foreach ([true, false] as $standalone) {
                    $cases[$reference.'-'.($plotFirst ? 'plot-first' : 'import-first').'-'.($standalone ? 'direct' : 'contract')]
                        = [$reference, $plotFirst, $standalone];
                }
            }
        }
        return $cases;
    }

    #[DataProvider('integrationJourneys')]
    public function test_engineer_cemetery_admin_public_matching_journey(string $reference, bool $plotFirst, bool $standalone): void
    {
        $cemeteryAdmin = $this->cemeteryAdminUser();
        $engineer = User::factory()->create(['role' => 'engineer', 'is_active' => true]);
        $createPlot = function () use ($engineer, $reference): string {
            $response = $this->actingAs($engineer)->postJson('/api/plots', [
                'plot_number' => $reference, 'section' => 'A', 'lot_type' => 'single',
                'capacity' => 1, 'cemetery_id' => 'integration-cemetery', 'lat' => 16.52, 'lng' => 121.19,
            ])->assertOk();
            return $response->json('data.id');
        };
        $plotId = $plotFirst ? $createPlot() : null;
        $row = $this->row([
            'tomb' => strtolower(str_replace('-', ' - ', $reference)),
            'loc' => 'Unreliable LOC', 'deceased_name' => 'Integration Memorial Person',
        ]);
        if ($standalone) {
            $row['record_type'] = 'deceased_only';
        }
        $import = $this->actingAs($cemeteryAdmin)->postJson('/api/import/contracts', [
            'rows' => [$row], 'historical_occupancy_register' => true,
        ])->assertOk()->assertJsonPath('created', 1);
        if (! $plotFirst) {
            $plotId = $createPlot();
        }

        $record = DeceasedRecord::where('import_batch_id', $import->json('batch_id'))->firstOrFail();
        $this->assertSame($plotId, $record->plot_id);
        $this->assertTrue($standalone ? $record->historical_occupancy_confirmed : $record->contract->historical_occupancy_confirmed);
        if (! $standalone) {
            $this->assertSame(Contract::STATUS_DRAFT, $record->contract->status);
            $this->assertSame($plotId, $record->contract->plot_id);
        }
        $this->actingAs($engineer)->getJson('/api/plots/'.$plotId)->assertOk()
            ->assertJsonPath('data.occupancy_summary.used_capacity', 1)
            ->assertJsonPath('data.occupancy_summary.remaining_capacity', 0);
        $this->actingAs($cemeteryAdmin)->postJson('/api/reconciliation/confirm')->assertOk()
            ->assertJsonPath('summary.total_candidates', 0);
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/plots/search-deceased?q=integration memorial')->assertOk()
            ->assertJsonPath('data.0.plot_id', $plotId)
            ->assertJsonPath('data.0.cemetery_id', 'integration-cemetery');
        $detail = $this->getJson('/api/plots/'.$plotId)->assertOk()->assertJsonPath('data.computed_status', 'full');
        $this->assertStringNotContainsString('balance_remaining', $detail->getContent());
        $this->assertStringNotContainsString('client_id', $detail->getContent());
        $this->getJson('/api/plots')->assertOk()->assertJsonPath('data.0.computed_status', 'full');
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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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

    public function test_unreadable_date_is_left_blank_and_the_row_is_still_imported(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['date_of_death' => 'not-a-date'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('created', 1)
            ->assertJsonPath('skipped', 0);

        $this->assertStringContainsString('Unreadable date_of_death', $response->json('warnings')[0]['warning']);
        $this->assertNull(DeceasedRecord::sole()->date_of_death);
    }

    public function test_non_enum_contract_and_payment_types_fall_back_to_defaults(): void
    {
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['contract_number' => 'HMC-2016-0001'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);
        $this->assertSame('HMC-2016-0001', Contract::firstOrFail()->contract_number);
    }

    public function test_legacy_placeholders_are_not_kept_as_a_plot_location(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['loc' => 'n/a', 'tomb' => 'undefined'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);
        $this->assertNull(Contract::firstOrFail()->legacy_plot_location);
    }

    public function test_row_without_amount_paid_falls_back_to_total_amount(): void
    {
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['deceased_name' => null])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1);
        $this->assertSame(0, DeceasedRecord::count());
        $this->assertNull(Contract::firstOrFail()->deceased_name_new);
    }

    /**
     * The real failure mode this covers: a legacy ledger records a family
     * lot as one row per deceased, each row repeating the SAME "Amount
     * Paid" for their shared receipt. Importing each row as its own
     * contract+payment would multiply that one receipt by the family size.
     */
    public function test_rows_sharing_or_number_lot_and_informant_merge_into_one_contract(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['deceased_name' => 'Ligaya Bernabe', 'or_number' => 'OR-FAMILY-1', 'loc' => 'Right Wing 4']),
                $this->row(['deceased_name' => 'Damian Javien', 'or_number' => 'OR-FAMILY-1', 'loc' => 'Right Wing 4']),
                $this->row(['deceased_name' => 'Revelina Javien', 'or_number' => 'OR-FAMILY-1', 'loc' => 'Right Wing 4']),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 1)->assertJsonPath('skipped', 0);

        $this->assertSame(1, Contract::count());
        $this->assertSame(1, Client::count());

        $contract = Contract::firstOrFail();
        // The receipt's amount is counted once, not summed across the 3 rows.
        $this->assertSame(1, Payment::where('contract_id', $contract->id)->count());
        $this->assertSame(15000.0, (float) Payment::where('contract_id', $contract->id)->first()->amount);
        $this->assertSame(15000.0, (float) $contract->amount_paid);

        $deceased = DeceasedRecord::where('contract_id', $contract->id)->orderBy('sort_order')->pluck('full_name')->all();
        $this->assertSame(['Ligaya Bernabe', 'Damian Javien', 'Revelina Javien'], $deceased);
    }

    public function test_rows_sharing_or_number_but_different_lot_are_not_merged(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['deceased_name' => 'Jaime Manzano', 'or_number' => 'OR-SPLIT-1', 'loc' => 'Right Wing 3']),
                $this->row(['deceased_name' => 'Magdalena Manzano', 'or_number' => 'OR-SPLIT-1', 'loc' => 'Right Wing 3B']),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        // A contract can only ever reference one plot, so a receipt split
        // across two different lots must stay two separate contracts.
        $response->assertOk()->assertJsonPath('created', 2);
        $this->assertSame(2, Contract::count());
    }

    public function test_rows_sharing_lot_and_informant_without_an_or_number_are_not_merged(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['deceased_name' => 'Acob Justo', 'or_number' => null, 'loc' => 'Right Wing 1']),
                $this->row(['deceased_name' => 'Ablang Salvador', 'or_number' => null, 'loc' => 'Right Wing 1']),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        // No OR number is no reliable signal that two rows are one receipt.
        $response->assertOk()->assertJsonPath('created', 2);
        $this->assertSame(2, Contract::count());
    }

    /**
     * Same deceased, same lot, a different OR number: a renewal recorded as
     * a fresh row. Must stay two contracts (not auto-merged — see
     * detectRenewalCollisions()'s docblock) but must be flagged so staff
     * know one of them will lose the plot-match race to the other.
     */
    public function test_same_deceased_and_lot_with_a_different_or_number_is_flagged_not_merged(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['deceased_name' => 'Remedios Vega', 'or_number' => 'OR-2013', 'loc' => 'Right Wing 867']),
                $this->row(['deceased_name' => 'Remedios Vega', 'or_number' => 'OR-2023', 'loc' => 'Right Wing 867']),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 2);
        $this->assertSame(2, Contract::count());

        $warnings = $response->json('warnings');
        $this->assertCount(2, $warnings);
        $this->assertStringContainsString('Possible renewal', $warnings[0]['warning']);
        $this->assertStringContainsString('Possible renewal', $warnings[1]['warning']);
    }

    public function test_same_deceased_and_lot_with_the_same_or_number_is_not_flagged_as_a_collision(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['deceased_name' => 'Jaime Manzano', 'or_number' => 'OR-SAME', 'loc' => 'Right Wing 3']),
                $this->row(['deceased_name' => 'Jaime Manzano', 'or_number' => 'OR-SAME', 'loc' => 'Right Wing 3', 'total_amount' => 20000, 'amount_paid' => 20000]),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        // Same OR is the family-lot merge case, not a renewal collision.
        $response->assertOk();
        $this->assertSame([], $response->json('warnings'));
    }

    /**
     * Regression: a ledger-scale import used to blow the 512MB memory limit
     * (one transaction + ~5 INSERTs per row) and the 120s execution limit
     * (per-field validation of every row before any write). 3000 rows spans
     * multiple insert chunks and must complete as a single request.
     */
    public function test_large_import_completes_in_one_request(): void
    {
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

        $this->actingAs($user)
            ->postJson('/api/import/contracts', ['rows' => [], 'source_file' => 'legacy-ledger.xlsx'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('rows');

        $this->assertSame(0, ImportBatch::count());
    }

    public function test_rejects_a_non_array_row(): void
    {
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

        // Different lots too (not just amount) — same client/deceased/OR/lot
        // is exactly the shared-receipt pattern groupSharedReceiptRows()
        // merges into one contract, which would defeat what this test is
        // actually isolating: that total_amount is part of the duplicate
        // fingerprint and two differing-amount rows both survive dedupe.
        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['total_amount' => 15000, 'amount_paid' => 15000]),
                $this->row(['total_amount' => 30000, 'amount_paid' => 30000, 'loc' => 'Block 1 Lot 3']),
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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();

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

    // ── Phase 5: automatic plot matching on import ─────────────────────────
    // docs/automatic-plot-matching-implementation.md Phase 5

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-imp-'.Str::random(6),
            'plot_number' => 'IMP-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    public function test_import_auto_matches_a_contract_to_an_existing_plot(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['plot_number' => 'PLOT-FIRST-1']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['loc' => 'PLOT-FIRST-1'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('matched_contracts', 1);

        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status, 'Auto-match on import must never auto-advance beyond draft');

        $deceased = DeceasedRecord::where('contract_id', $contract->id)->firstOrFail();
        $this->assertSame($plot->id, $deceased->plot_id, 'Contract-linked deceased plot_id must sync on import auto-match');
    }

    public function test_import_links_a_renewal_row_to_its_predecessor_and_shares_its_plot(): void
    {
        $user = $this->cemeteryAdminUser();
        // Capacity 1: without the chain link, the renewal would be rejected
        // as CAPACITY_EXCEEDED once its predecessor claims the one slot.
        $plot = $this->createPlot(['plot_number' => 'RENEW-LOT-1', 'lot_type' => 'single', 'lot_kind' => 'individual', 'capacity' => 1]);

        $original = $this->row(['loc' => 'RENEW-LOT-1', 'or_number' => 'OR-ORIGINAL-1', 'contract_type' => 'new']);
        $renewal = $this->row(['loc' => 'RENEW-LOT-1', 'or_number' => 'OR-RENEWAL-1', 'contract_type' => 'renewal']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$original, $renewal],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('matched_contracts', 2);

        $batchId = $response->json('batch_id');
        $originalContract = Contract::where('import_batch_id', $batchId)->where('or_number', 'OR-ORIGINAL-1')->firstOrFail();
        $renewalContract = Contract::where('import_batch_id', $batchId)->where('or_number', 'OR-RENEWAL-1')->firstOrFail();

        $this->assertSame($originalContract->id, $renewalContract->renewed_from_contract_id);
        $this->assertSame($plot->id, $originalContract->plot_id);
        $this->assertSame($plot->id, $renewalContract->plot_id, 'The renewal must share the same capacity-1 plot as its predecessor');
        $this->assertTrue($originalContract->hasActiveSuccessor());
    }

    public function test_import_leaves_an_ambiguous_renewal_lot_unlinked_with_a_warning(): void
    {
        $user = $this->cemeteryAdminUser();

        // Two distinct, un-superseded prior contracts on the same lot — no
        // way to safely guess which one the renewal continues.
        $firstOriginal = $this->row(['loc' => 'AMBIG-LOT-1', 'or_number' => 'OR-FIRST-1', 'contract_type' => 'new', 'client_name' => 'Client A']);
        $secondOriginal = $this->row(['loc' => 'AMBIG-LOT-1', 'or_number' => 'OR-SECOND-1', 'contract_type' => 'new', 'client_name' => 'Client B']);
        $renewal = $this->row(['loc' => 'AMBIG-LOT-1', 'or_number' => 'OR-RENEWAL-1', 'contract_type' => 'renewal', 'client_name' => 'Client C']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$firstOriginal, $secondOriginal, $renewal],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk();

        $batchId = $response->json('batch_id');
        $renewalContract = Contract::where('import_batch_id', $batchId)->where('or_number', 'OR-RENEWAL-1')->firstOrFail();

        $this->assertNull($renewalContract->renewed_from_contract_id);
        $warnings = collect($response->json('warnings'))->pluck('warning')->implode(' ');
        $this->assertStringContainsString('matches 2 prior contracts', $warnings);
    }

    public function test_import_leaves_contract_unassigned_when_no_plot_exists_yet(): void
    {
        // Workflow B: import first, draw the grave later — the matched count
        // is 0 and the contract keeps its legacy_plot_location for the
        // Engineer save-trigger to pick up once the grave is drawn.
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['loc' => 'NOT-DRAWN-YET'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('matched_contracts', 0);

        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertNull($contract->plot_id);
        $this->assertSame('NOT-DRAWN-YET', $contract->legacy_plot_location);
        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $contract->status);
    }

    public function test_import_does_not_guess_an_ambiguous_plot_number(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->createPlot(['plot_number' => 'DUP-IMP']);
        $this->createPlot(['plot_number' => 'DUP-IMP']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['loc' => 'DUP-IMP'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('matched_contracts', 0);

        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertNull($contract->plot_id, 'An ambiguous lot number must never be guessed during import');
    }

    public function test_standalone_deceased_row_is_created_without_a_contract(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [[
                'record_type' => 'deceased_only',
                'deceased_name' => 'Historical Only Deceased',
                'date_of_birth' => '1930-01-01',
                'date_of_death' => '1990-05-05',
                'loc' => 'HIST-1',
            ]],
            'source_file' => 'deceased-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('created', 1)
            ->assertJsonPath('skipped', 0);

        $this->assertSame(0, Contract::count());
        $this->assertSame(0, Client::count());

        $record = DeceasedRecord::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertNull($record->contract_id);
        $this->assertSame('HIST-1', $record->legacy_plot_location);
        $this->assertSame('Historical Only Deceased', $record->full_name);
    }

    public function test_standalone_deceased_row_without_a_lot_reference_is_kept_unlinked(): void
    {
        $user = $this->cemeteryAdminUser();
        $rows = [['record_type' => 'deceased_only', 'deceased_name' => 'No Reference Deceased']];

        $this->actingAs($user)->postJson('/api/import/contracts/preview', ['rows' => $rows])
            ->assertOk()->assertJsonPath('summary.rows_rejected', 0);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => $rows,
            'source_file' => 'deceased-ledger.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('created', 1)
            ->assertJsonPath('skipped', 0);

        $this->assertStringContainsString('No Tomb/Lot No.', $response->json('warnings')[0]['warning']);
        $record = DeceasedRecord::sole();
        $this->assertNull($record->plot_id);
        $this->assertNull($record->legacy_plot_location);
    }

    public function test_standalone_deceased_row_auto_matches_an_existing_plot(): void
    {
        // An imported burial-register row occupies its plot as soon as it
        // is matched — there is no separate confirmation step.
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['plot_number' => 'HIST-MATCH-1', 'capacity' => 1]);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [[
                'record_type' => 'deceased_only',
                'deceased_name' => 'Historical Matched Deceased',
                'loc' => 'HIST-MATCH-1',
            ]],
            'source_file' => 'deceased-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('matched_deceased', 1);

        $record = DeceasedRecord::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertSame($plot->id, $record->plot_id);
        $this->assertTrue((bool) $record->historical_occupancy_confirmed);

        $plot->refresh();
        $this->assertSame('full', $plot->computed_status);
    }

    public function test_confirmed_standalone_deceased_import_makes_a_matched_grave_full(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['plot_number' => 'HIST-MATCH-2', 'capacity' => 1]);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [[
                'record_type' => 'deceased_only',
                'deceased_name' => 'Confirmed Historical Deceased',
                'loc' => 'HIST-MATCH-2',
            ]],
            'source_file' => 'burial-register.xlsx',
            'historical_occupancy_register' => true,
        ]);

        $response->assertOk()->assertJsonPath('matched_deceased', 1);

        $record = DeceasedRecord::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertTrue((bool) $record->historical_occupancy_confirmed);

        $plot->refresh();
        $this->assertSame('full', $plot->computed_status);
    }

    public function test_manually_created_direct_deceased_record_counts_unconditionally(): void
    {
        // Task 1 (fourth follow-up session): a MANUALLY created direct
        // deceased record (no import_batch_id — an authorized Cemetery Admin action
        // via DeceasedRecordController) is unconditionally trusted,
        // regardless of historical_occupancy_confirmed. Only an IMPORTED
        // standalone record needs the explicit flag.
        $plot = $this->createPlot(['plot_number' => 'MANUAL-DIRECT-1', 'capacity' => 1]);

        DeceasedRecord::create([
            'id' => 'dr-manual-direct-1',
            'full_name' => 'Manually Recorded Deceased',
            'plot_id' => $plot->id,
            'contract_id' => null,
        ]);

        $plot->refresh();
        $this->assertSame('full', $plot->computed_status);
    }

    public function test_reimporting_standalone_deceased_rows_is_idempotent(): void
    {
        $user = $this->cemeteryAdminUser();
        $row = [
            'record_type' => 'deceased_only',
            'deceased_name' => 'Repeat Import Deceased',
            'date_of_birth' => '1930-01-01',
            'date_of_death' => '1990-05-05',
            'loc' => 'REPEAT-1',
        ];

        $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$row],
            'source_file' => 'deceased-ledger.xlsx',
        ])->assertOk()->assertJsonPath('created', 1);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$row],
            'source_file' => 'deceased-ledger-reimport.xlsx',
        ]);

        $response->assertOk()
            ->assertJsonPath('created', 0)
            ->assertJsonPath('skipped', 1);

        $this->assertSame(1, DeceasedRecord::count());
    }

    // ── Preview (read-only) ─────────────────────────────────────────────

    public function test_preview_never_mutates_the_database(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->createPlot(['plot_number' => 'PREVIEW-1']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts/preview', [
            'rows' => [$this->row(['loc' => 'PREVIEW-1'])],
        ]);

        $response->assertOk()->assertJsonPath('preview', true);

        $this->assertSame(0, Contract::count());
        $this->assertSame(0, Client::count());
        $this->assertSame(0, DeceasedRecord::count());
        $this->assertSame(0, ImportBatch::count());
    }

    public function test_preview_classifies_a_unique_match(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['plot_number' => 'PREVIEW-MATCH']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts/preview', [
            'rows' => [$this->row(['loc' => 'PREVIEW-MATCH'])],
        ]);

        $response->assertOk()->assertJsonPath('summary.matched_contracts', 1);
        $row = $response->json('rows')[0];
        $this->assertSame('MATCHED', $row['result']);
        $this->assertSame($plot->plot_number, $row['matched_plot_number']);
        $this->assertSame('PREVIEW-MATCH', $row['original_lot_reference']);
    }

    public function test_preview_classifies_ambiguous_and_unmatched_rows(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->createPlot(['plot_number' => 'PREVIEW-DUP']);
        $this->createPlot(['plot_number' => 'PREVIEW-DUP']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts/preview', [
            'rows' => [
                $this->row(['client_name' => 'A', 'deceased_name' => 'A Dead', 'or_number' => 'OR-A', 'loc' => 'PREVIEW-DUP']),
                $this->row(['client_name' => 'B', 'deceased_name' => 'B Dead', 'or_number' => 'OR-B', 'loc' => 'PREVIEW-NOWHERE']),
            ],
        ]);

        $response->assertOk()
            ->assertJsonPath('summary.ambiguous', 1)
            ->assertJsonPath('summary.unmatched', 1);

        $this->assertSame(0, Contract::count(), 'Preview must never write, even for a classified row');
    }

    public function test_preview_flags_the_same_rejected_rows_as_confirmation_would(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts/preview', [
            'rows' => [$this->row(), $this->row(['client_name' => ''])],
        ]);

        $response->assertOk();
        $rejected = $response->json('rejected_rows');
        $this->assertCount(1, $rejected);
        $this->assertStringContainsString('client/informant name', $rejected[0]['error']);
    }

    // ── Task 2: mixed contract/deceased capacity conflicts ─────────────────
    // docs/automatic-plot-matching-implementation.md Task 2

    public function test_mixed_contract_and_standalone_deceased_row_cannot_both_claim_the_same_slot(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->createPlot(['plot_number' => 'MIX-1', 'capacity' => 1]);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['loc' => 'MIX-1']),
                [
                    'record_type' => 'deceased_only',
                    'deceased_name' => 'Mixed Batch Deceased',
                    'loc' => 'MIX-1',
                ],
            ],
            'source_file' => 'mixed.xlsx',
        ]);

        $response->assertOk();

        // Exactly one of the two must have actually claimed the slot.
        $this->assertSame(1, $response->json('matched_contracts') + $response->json('matched_deceased'));

        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->first();
        $record = DeceasedRecord::whereNull('contract_id')->where('import_batch_id', $response->json('batch_id'))->first();

        // The contract is matched first, so it claims the only slot; the
        // standalone deceased row is left unassigned rather than over-filling.
        $this->assertNotNull($contract->plot_id);
        $this->assertNull($record->plot_id);
    }

    public function test_preview_shows_the_same_mixed_batch_conflict_confirmation_would_produce(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->createPlot(['plot_number' => 'MIX-PREVIEW', 'capacity' => 1]);

        $response = $this->actingAs($user)->postJson('/api/import/contracts/preview', [
            'rows' => [
                $this->row(['loc' => 'MIX-PREVIEW']),
                [
                    'record_type' => 'deceased_only',
                    'deceased_name' => 'Mixed Preview Deceased',
                    'loc' => 'MIX-PREVIEW',
                ],
            ],
        ]);

        $response->assertOk();

        $results = collect($response->json('rows'))->pluck('result');
        $this->assertSame(1, $results->filter(fn ($r) => $r === 'MATCHED')->count());
        $this->assertSame(1, $results->filter(fn ($r) => $r === 'CAPACITY_EXCEEDED')->count());

        $this->assertSame(0, Contract::count());
        $this->assertSame(0, DeceasedRecord::count());
    }

    public function test_standalone_deceased_import_respects_existing_direct_deceased_capacity(): void
    {
        // Task 2's narrower sibling bug: the contract batch's own capacity
        // gate previously only counted contracts, never existing direct
        // deceased records — so it could overfill a plot that was already
        // full purely from a prior direct deceased record.
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['plot_number' => 'DIRECT-FULL', 'capacity' => 1]);
        DeceasedRecord::create([
            'id' => 'dr-existing-direct',
            'full_name' => 'Pre-existing Direct Deceased',
            'plot_id' => $plot->id,
            'contract_id' => null,
        ]);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['loc' => 'DIRECT-FULL'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('matched_contracts', 0);

        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertNull($contract->plot_id, 'A plot already full via a direct deceased record must not accept a new contract');
    }

    // ── Task 1 (second follow-up session): historical_occupancy_register ──

    public function test_import_marks_a_row_as_a_burial_only_when_it_names_a_deceased(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['or_number' => 'OR-BURIAL']),
                $this->row(['client_name' => 'Payment Only', 'deceased_name' => null, 'or_number' => 'OR-PAYMENT']),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('created', 2);
        $contracts = Contract::where('import_batch_id', $response->json('batch_id'))->get()->keyBy('or_number');
        $this->assertTrue((bool) $contracts['OR-BURIAL']->historical_occupancy_confirmed);
        $this->assertFalse((bool) $contracts['OR-PAYMENT']->historical_occupancy_confirmed);
    }

    public function test_historical_occupancy_register_flag_marks_every_contract_row_in_the_batch(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['or_number' => 'OR-REG-1']),
                $this->row(['client_name' => 'Other Informant', 'deceased_name' => 'Other Deceased', 'or_number' => 'OR-REG-2']),
            ],
            'source_file' => 'burial-register.xlsx',
            'historical_occupancy_register' => true,
        ]);

        $response->assertOk()->assertJsonPath('created', 2);

        $contracts = Contract::where('import_batch_id', $response->json('batch_id'))->get();
        $this->assertCount(2, $contracts);
        foreach ($contracts as $contract) {
            $this->assertTrue((bool) $contract->historical_occupancy_confirmed);
        }
    }

    public function test_historical_occupancy_register_import_makes_a_matched_grave_full(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['plot_number' => 'REGISTER-1', 'capacity' => 1]);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row([
                'loc' => 'REGISTER-1',
                'date_of_death' => now()->subYears(10)->toDateString(),
            ])],
            'source_file' => 'burial-register.xlsx',
            'historical_occupancy_register' => true,
        ]);

        $response->assertOk()->assertJsonPath('matched_contracts', 1);

        $plot->refresh();
        $this->assertSame('full', $plot->computed_status);

        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status, 'Occupancy confirmation must never advance the contract lifecycle');
    }

    // ── Task 2 (second follow-up session): Tomb/Lot No. priority over LOC ──

    public function test_tomb_lot_number_wins_over_loc_when_both_present(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['tomb' => 'NMC-NORTH-1', 'loc' => 'Block 1 Lot 2'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk();
        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertSame('NMC-NORTH-1', $contract->legacy_plot_location);
    }

    public function test_loc_is_used_only_when_tomb_is_absent(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['tomb' => null, 'loc' => 'Block 1 Lot 2'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk();
        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertSame('Block 1 Lot 2', $contract->legacy_plot_location);
    }

    public function test_tomb_lot_suffixes_stay_distinct_lots(): void
    {
        $user = $this->cemeteryAdminUser();
        $plotA = $this->createPlot(['plot_number' => 'NMC-MLT-NICHES-1A']);
        $plotB = $this->createPlot(['plot_number' => 'NMC-MLT-NICHES-1B']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [
                $this->row(['client_name' => 'A', 'deceased_name' => 'A Dead', 'or_number' => 'OR-1A', 'tomb' => 'NMC-MLT-NICHES-1A', 'loc' => null]),
                $this->row(['client_name' => 'B', 'deceased_name' => 'B Dead', 'or_number' => 'OR-1B', 'tomb' => 'NMC-MLT-NICHES-1B', 'loc' => null]),
            ],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('matched_contracts', 2);

        $ctrA = Contract::where('legacy_plot_location', 'NMC-MLT-NICHES-1A')->firstOrFail();
        $ctrB = Contract::where('legacy_plot_location', 'NMC-MLT-NICHES-1B')->firstOrFail();
        $this->assertSame($plotA->id, $ctrA->plot_id);
        $this->assertSame($plotB->id, $ctrB->plot_id);
        $this->assertNotSame($ctrA->plot_id, $ctrB->plot_id, '1A and 1B must never be treated as the same lot');
    }

    public function test_conflicting_tomb_and_loc_is_reported_not_silently_resolved(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['plot_number' => 'NMC-SOUTH-12']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [$this->row(['tomb' => 'NMC-SOUTH-12', 'loc' => 'NMC-EAST-4'])],
            'source_file' => 'legacy-ledger.xlsx',
        ]);

        $response->assertOk();
        $warnings = $response->json('warnings');
        $this->assertCount(1, $warnings);
        $this->assertStringContainsString('NMC-SOUTH-12', $warnings[0]['warning']);
        $this->assertStringContainsString('NMC-EAST-4', $warnings[0]['warning']);

        // Tomb/Lot No. still wins and the row is still imported — reported,
        // not blocked, and not silently linked to the LOC-implied grave.
        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertSame('NMC-SOUTH-12', $contract->legacy_plot_location);
        $this->assertSame($plot->id, $contract->plot_id);
    }

    public function test_preview_surfaces_the_same_lot_reference_warning(): void
    {
        $user = $this->cemeteryAdminUser();

        $response = $this->actingAs($user)->postJson('/api/import/contracts/preview', [
            'rows' => [$this->row(['tomb' => 'NMC-LOT-5', 'loc' => 'NMC-LOT-9'])],
        ]);

        $response->assertOk();
        $row = $response->json('rows')[0];
        $this->assertNotNull($row['lot_reference_warning']);
        $this->assertSame('NMC-LOT-5', $row['original_lot_reference']);
    }

    public function test_standalone_deceased_tomb_priority_applies_too(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['plot_number' => 'NMC-LOT-5']);

        $response = $this->actingAs($user)->postJson('/api/import/contracts', [
            'rows' => [[
                'record_type' => 'deceased_only',
                'deceased_name' => 'Tomb Priority Deceased',
                'tomb' => 'NMC-LOT-5',
                'loc' => 'Some other description',
            ]],
            'source_file' => 'deceased-ledger.xlsx',
        ]);

        $response->assertOk()->assertJsonPath('matched_deceased', 1);

        $record = DeceasedRecord::where('import_batch_id', $response->json('batch_id'))->firstOrFail();
        $this->assertSame('NMC-LOT-5', $record->legacy_plot_location);
        $this->assertSame($plot->id, $record->plot_id);
    }
}
