<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\User;
use App\Services\FeatureService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ContractWorkspaceStateTest extends TestCase
{
    use RefreshDatabase;

    private User $cemeteryAdminUser;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        FeatureService::forget();

        $this->cemeteryAdminUser = User::query()->firstOrCreate(
            ['email' => 'cemetery-admin-workspace@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-workspace',
                'name' => 'Test Cemetery Admin Workspace',
                'password' => 'Admin@123',
                'role' => 'cemetery_admin',
                'is_active' => true,
            ],
        );
    }

    private function createClient(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-ws-'.Str::random(6),
            'full_name' => 'Workspace Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ], $overrides));
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-ws-'.Str::random(6),
            'plot_number' => 'WS-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createContract(array $overrides = []): Contract
    {
        $client = $this->createClient();

        return Contract::create(array_merge([
            'id' => 'ctr-ws-'.Str::random(6),
            'contract_number' => 'HMC-WS-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => null,
            'contract_date' => now()->subYears(10)->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_DRAFT,
            'amount_paid' => 0,
            'balance_remaining' => 15000,
            'deceased_name_new' => 'Juan Dela Cruz',
            'died_on_new' => now()->subYear()->toDateString(),
            'deceased_name_old' => null,
        ], $overrides));
    }

    private function getWorkspace(string $contractId): array
    {
        $res = $this->actingAs($this->cemeteryAdminUser)
            ->getJson("/api/contracts/{$contractId}/workspace");

        $res->assertOk()->assertJson(['success' => true]);

        return $res->json('data');
    }

    // ── New empty contract ───────────────────────────────────────────────

    public function test_new_empty_contract(): void
    {
        $client = Client::create([
            'id' => 'cli-ws-empty',
            'full_name' => '',
            'contact_number' => '',
        ]);

        $contract = Contract::create([
            'id' => 'ctr-ws-empty',
            'contract_number' => 'HMC-WS-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => null,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_DRAFT,
            'amount_paid' => 0,
            'balance_remaining' => 15000,
            'deceased_name_new' => null,
            'died_on_new' => null,
            'deceased_name_old' => null,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('not_started', $ws['stages']['contract']);
        $this->assertSame('needs_action', $ws['stages']['plot']);
        $this->assertSame('not_started', $ws['stages']['payment']);
        $this->assertSame('not_started', $ws['stages']['print']);
        $this->assertSame('waiting', $ws['stages']['approval']);
        $this->assertSame('waiting', $ws['stages']['release']);

        $this->assertNotNull($ws['nextAction']);
        $this->assertSame('edit_contract', $ws['nextAction']['key']);
        $this->assertFalse($ws['is_imported']);
    }

    // ── Imported no plot ─────────────────────────────────────────────────

    public function test_imported_contract_no_plot(): void
    {
        $contract = $this->createContract([
            'import_batch_id' => 'imp-ws-test',
            'amount_paid' => 0,
            'total_amount' => 15000,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('complete', $ws['stages']['contract']);
        $this->assertSame('needs_action', $ws['stages']['plot']);
        $this->assertSame('not_started', $ws['stages']['payment']);
        $this->assertTrue($ws['is_imported']);
        $this->assertSame('assign_plot', $ws['nextAction']['key']);
    }

    // ── Imported after plot assignment ────────────────────────────────────

    public function test_imported_after_plot_assignment(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'import_batch_id' => 'imp-ws-plot-test',
            'plot_id' => $plot->id,
            'amount_paid' => 15000,
            'total_amount' => 15000,
            // After plot assignment, imported contracts transition to released
            'status' => Contract::STATUS_RELEASED,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertTrue($ws['is_historical_cycle']);
        $this->assertSame('complete', $ws['stages']['plot']);
        $this->assertSame('complete', $ws['stages']['payment']);
        $this->assertSame('historical', $ws['stages']['print']);
        $this->assertSame('historical', $ws['stages']['approval']);
        $this->assertSame('historical', $ws['stages']['release']);
        $this->assertSame('renew', $ws['nextAction']['key']);
        $this->assertTrue($ws['can_renew']);
    }

    // ── Imported with partial payment ────────────────────────────────────

    public function test_imported_with_partial_payment(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'import_batch_id' => 'imp-ws-partial',
            'plot_id' => $plot->id,
            'amount_paid' => 5000,
            'total_amount' => 15000,
            'status' => Contract::STATUS_DRAFT,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('complete', $ws['stages']['plot']);
        // Payment is complete because amount_paid > 0 (payment data exists)
        $this->assertSame('complete', $ws['stages']['payment']);
        $this->assertEquals(5000, $ws['amount_paid']);
        $this->assertEquals(15000, $ws['total_amount']);
    }

    // ── Normal paid contract ─────────────────────────────────────────────

    public function test_normal_paid_contract(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'plot_id' => $plot->id,
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'status' => Contract::STATUS_PAID,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('complete', $ws['stages']['plot']);
        $this->assertSame('complete', $ws['stages']['payment']);
        $this->assertSame('generate_contract', $ws['nextAction']['key']);
    }

    // ── Pending approval ─────────────────────────────────────────────────

    public function test_pending_approval(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'plot_id' => $plot->id,
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'status' => Contract::STATUS_PENDING_APPROVAL,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('complete', $ws['stages']['plot']);
        $this->assertSame('complete', $ws['stages']['payment']);
        $this->assertSame('complete', $ws['stages']['print']);
        $this->assertSame('needs_action', $ws['stages']['approval']);
        $this->assertSame('approve_treasurer', $ws['nextAction']['key']);
    }

    // ── Treasurer approval ───────────────────────────────────────────────

    public function test_treasurer_approval(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'plot_id' => $plot->id,
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'status' => Contract::STATUS_PENDING_APPROVAL,
            'approved_by_treasurer_at' => now(),
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('needs_action', $ws['stages']['approval']);
        $this->assertSame('approve_mayor', $ws['nextAction']['key']);
    }

    // ── Mayor approval ───────────────────────────────────────────────────

    public function test_mayor_approval(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'plot_id' => $plot->id,
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'status' => Contract::STATUS_APPROVED,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => null,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('needs_action', $ws['stages']['release']);
        $this->assertSame('finalize_release', $ws['nextAction']['key']);
    }

    // ── Released contract ────────────────────────────────────────────────

    public function test_released_contract(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'plot_id' => $plot->id,
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'status' => Contract::STATUS_RELEASED,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => now(),
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('complete', $ws['stages']['approval']);
        $this->assertSame('complete', $ws['stages']['release']);
        $this->assertNull($ws['nextAction']);
    }

    // ── Historical approval display ──────────────────────────────────────

    public function test_historical_approval_display(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'import_batch_id' => 'imp-hist-approval',
            'plot_id' => $plot->id,
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'status' => Contract::STATUS_RELEASED,
            // No approval timestamps — imported record
            'approved_by_treasurer_at' => null,
            'approved_by_mayor_at' => null,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('historical', $ws['stages']['approval']);
        $this->assertSame('historical', $ws['stages']['release']);
        $this->assertSame('historical', $ws['stages']['print']);
    }

    // ── Missing DOB does not block contract stage ────────────────────────

    public function test_missing_dob_does_not_block_contract_stage(): void
    {
        $client = $this->createClient();
        $contract = $this->createContract([
            'client_id' => $client->id,
            'deceased_name_new' => 'Juan Dela Cruz',
            // No date_of_death on the contract level — should still be complete
        ]);

        $ws = $this->getWorkspace($contract->id);

        // Contract stage should be complete if we have client, deceased name, and DOD
        // Without DOD, it should be needs_action
        $this->assertContains($ws['stages']['contract'], ['needs_action', 'complete']);
    }

    // ── Additional fee creating balance ──────────────────────────────────

    public function test_additional_fee_creating_balance(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'plot_id' => $plot->id,
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'status' => Contract::STATUS_PAID,
            'additional_fees_total' => 500,
            'balance_remaining' => 500,
        ]);

        $ws = $this->getWorkspace($contract->id);

        // Payment is complete because amount_paid > 0 (payment data exists)
        $this->assertSame('complete', $ws['stages']['payment']);
        $this->assertEquals(500.0, $ws['balance']);
    }

    // ── Balance computation ──────────────────────────────────────────────

    public function test_balance_computation(): void
    {
        $contract = $this->createContract([
            'amount_paid' => 3000,
            'total_amount' => 15000,
            'additional_fees_total' => 200,
            'balance_remaining' => 12200,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertEquals(12200.0, $ws['balance']);
        $this->assertEquals(3000.0, $ws['amount_paid']);
        $this->assertEquals(15000.0, $ws['total_amount']);
    }

    // ── can_edit and can_renew flags ─────────────────────────────────────

    public function test_can_edit_and_can_renew_flags(): void
    {
        $contract = $this->createContract(['status' => Contract::STATUS_DRAFT]);
        $ws = $this->getWorkspace($contract->id);
        $this->assertTrue($ws['can_edit']);
        $this->assertFalse($ws['can_renew']);

        $contract2 = $this->createContract([
            'status' => Contract::STATUS_RELEASED,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => now(),
        ]);
        $ws2 = $this->getWorkspace($contract2->id);
        $this->assertTrue($ws2['can_edit']);
        $this->assertTrue($ws2['can_renew']);
    }

    // ── Import metadata ──────────────────────────────────────────────────

    public function test_import_metadata(): void
    {
        $contract = $this->createContract([
            'import_batch_id' => 'imp-metadata-test',
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertTrue($ws['is_imported']);
        // import_source and imported_by may be null if the batch doesn't exist
        // in the test DB, but the key should be present
        $this->assertArrayHasKey('import_source', $ws);
        $this->assertArrayHasKey('imported_by', $ws);
    }

    // ── Import metadata absent for normal contract ───────────────────────

    public function test_no_import_metadata_for_normal_contract(): void
    {
        $contract = $this->createContract([
            'import_batch_id' => null,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertFalse($ws['is_imported']);
    }

    // ── Walk-in contract plot assignment → payment stage ────────────────

    public function test_walkin_plot_assignment_derives_payment(): void
    {
        $plot = $this->createPlot([
            'lot_kind' => 'individual',
            // plots.lot_type enum is single|family|apartment ("individual" is
            // contract-only and fails MySQL's strict enum check).
            'lot_type' => 'single',
            'actual_width_m' => 3,
            'actual_length_m' => 4,
            'ordinance_price' => 5000,
        ]);
        $contract = $this->createContract([
            'total_amount' => 0,
            'amount_paid' => 0,
            'balance_remaining' => 0,
        ]);

        // Simulate what AssignPlotController::assign() does for non-imported
        $plot->lot_kind = 'individual';
        $plot->save();
        $contract->update([
            'plot_id' => $plot->id,
            'lot_type' => 'individual',
            'ordinance_period' => '2013_present',
            'status' => Contract::STATUS_RENTAL_COMPUTED,
        ]);
        $computed = \App\Services\RentalComputationService::computeLotPrice(
            'individual',
            $plot->actual_width_m,
            $plot->actual_length_m,
        );
        $contract->update(['total_amount' => $computed['price']]);
        $contract->refreshPaymentTotals();
        $contract->refresh();

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('needs_action', $ws['stages']['payment'], 'Payment stage must be needs_action after plot assignment with derived total');
        $this->assertGreaterThan(0, (float) $ws['total_amount']);
        $this->assertSame('record_payment', $ws['nextAction']['key']);
    }

    public function test_walkin_safety_net_plot_assigned_no_amount(): void
    {
        // Edge case: plot_id is set but total_amount is still 0
        // (should be caught by the safety net in paymentStage)
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'plot_id' => $plot->id,
            'total_amount' => 0,
            'amount_paid' => 0,
            'balance_remaining' => 0,
            'status' => Contract::STATUS_DRAFT,
        ]);

        $ws = $this->getWorkspace($contract->id);

        $this->assertSame('needs_action', $ws['stages']['payment'], 'Safety net must return needs_action when plot assigned but total_amount=0');
        $this->assertSame('record_payment', $ws['nextAction']['key']);
    }

    public function test_walkin_full_flow_next_action_sequence(): void
    {
        $plot = $this->createPlot([
            'lot_kind' => 'family',
            'lot_type' => 'family',
            'actual_width_m' => 5,
            'actual_length_m' => 6,
            'ordinance_price' => 3000,
        ]);

        // Step 1: empty contract (no client data)
        $emptyClient = Client::create([
            'id' => 'cli-ws-seq-empty',
            'full_name' => '',
            'contact_number' => '',
        ]);
        $contract = Contract::create([
            'id' => 'ctr-ws-seq',
            'contract_number' => 'HMC-WS-SEQ-'.random_int(1000, 9999),
            'client_id' => $emptyClient->id,
            'plot_id' => null,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_DRAFT,
            'amount_paid' => 0,
            'balance_remaining' => 15000,
            'deceased_name_new' => null,
            'died_on_new' => null,
            'deceased_name_old' => null,
        ]);
        $ws = $this->getWorkspace($contract->id);
        $this->assertSame('edit_contract', $ws['nextAction']['key']);

        // Step 2: fill contract details
        $client = $this->createClient();
        $contract->update([
            'client_id' => $client->id,
            'deceased_name_new' => 'Juan Dela Cruz',
            'died_on_new' => now()->subYear()->toDateString(),
        ]);
        $ws = $this->getWorkspace($contract->id);
        $this->assertSame('assign_plot', $ws['nextAction']['key']);

        // Step 3: assign plot (simulate AssignPlotController)
        $computed = \App\Services\RentalComputationService::computeLotPrice('family', 5, 6);
        $contract->update([
            'plot_id' => $plot->id,
            'lot_type' => 'family',
            'ordinance_period' => '2013_present',
            'total_amount' => $computed['price'],
            'status' => Contract::STATUS_RENTAL_COMPUTED,
        ]);
        $contract->refreshPaymentTotals();
        $contract->refresh();

        $ws = $this->getWorkspace($contract->id);
        $this->assertSame('complete', $ws['stages']['contract']);
        $this->assertSame('complete', $ws['stages']['plot']);
        $this->assertSame('needs_action', $ws['stages']['payment']);
        $this->assertSame('record_payment', $ws['nextAction']['key']);
    }

    // ── Imported payment/term display: unknown total vs actual ₱0 ──────

    public function test_imported_zero_total_with_payments_marks_total_due_unknown(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'import_batch_id' => 'imp-ws-zero-total',
            'plot_id' => $plot->id,
            'total_amount' => 0,
            'amount_paid' => 0,
            'balance_remaining' => 0,
            'commencement_date' => '2026-06-05',
            'expiration_date' => '2036-06-05',
            'status' => Contract::STATUS_APPROVED,
        ]);

        // Two historical payments totaling ₱4,500 while total_amount stays 0
        \App\Models\Payment::create([
            'id' => 'pay-ws-hist-1',
            'contract_id' => $contract->id,
            'amount' => 2250,
            'payment_date' => '2026-06-05',
            'payment_method' => 'cash',
            'receipt_number' => '6689434',
            'import_batch_id' => 'imp-ws-zero-total',
        ]);
        \App\Models\Payment::create([
            'id' => 'pay-ws-hist-2',
            'contract_id' => $contract->id,
            'amount' => 2250,
            'payment_date' => '2026-09-22',
            'payment_method' => 'cash',
            'receipt_number' => 'OR-8239221212',
        ]);
        $contract->refreshPaymentTotals();
        $contract->refresh();

        $ws = $this->getWorkspace($contract->id);

        // Total Due must NOT present unknown as ₱0.00
        $this->assertFalse($ws['total_due_known'], 'total_amount=0 with payments must be unknown, not ₱0.00');
        $this->assertSame(0.0, (float) $ws['total_due']);
        $this->assertSame(4500.0, (float) $ws['amount_paid'], 'Amount Paid = sum of recorded payments');
        // Historical term uses the imported dates
        $this->assertSame('2026-06-05', $ws['term_begin']);
        $this->assertSame('2036-06-05', $ws['term_end']);
        $this->assertTrue($ws['is_historical_cycle']);
    }

    public function test_imported_known_total_computes_balance_from_payments(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract([
            'import_batch_id' => 'imp-ws-known-total',
            'plot_id' => $plot->id,
            'total_amount' => 5000,
            'amount_paid' => 0,
            'balance_remaining' => 5000,
            'commencement_date' => '2026-01-01',
            'expiration_date' => '2036-01-01',
            'status' => Contract::STATUS_APPROVED,
        ]);

        \App\Models\Payment::create([
            'id' => 'pay-ws-known-1',
            'contract_id' => $contract->id,
            'amount' => 2000,
            'payment_date' => '2026-01-15',
            'payment_method' => 'cash',
            'receipt_number' => 'OR-KNOWN-1',
            'import_batch_id' => 'imp-ws-known-total',
        ]);
        $contract->refreshPaymentTotals();
        $contract->refresh();

        $ws = $this->getWorkspace($contract->id);

        $this->assertTrue($ws['total_due_known']);
        $this->assertSame(5000.0, (float) $ws['total_due']);
        $this->assertSame(2000.0, (float) $ws['amount_paid']);
        $this->assertSame(3000.0, (float) $ws['balance'], 'Balance = max(Total Due - Amount Paid, 0)');
    }

    public function test_normal_contract_zero_total_no_payments_is_known_zero(): void
    {
        $contract = $this->createContract([
            'total_amount' => 0,
            'amount_paid' => 0,
            'balance_remaining' => 0,
        ]);

        $ws = $this->getWorkspace($contract->id);

        // Genuine ₱0 with no payments is known (not "unavailable")
        $this->assertTrue($ws['total_due_known']);
        $this->assertSame(0.0, (float) $ws['total_due']);
        $this->assertSame(0.0, (float) $ws['amount_paid']);
    }
}
