<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\ContractAdditionalFee;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\User;
use App\Services\FeatureService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Tests\TestCase;

class ContractAdditionalFeesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        FeatureService::forget();
    }

    private function cemeteryAdminUser(): User
    {
        return User::query()->firstOrCreate(
            ['email' => 'test-cemetery-admin-fee@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-fee',
                'name' => 'Test Cemetery Admin Fee Clerk',
                'password' => 'Admin@123',
                'role' => 'cemetery_admin',
                'is_active' => true,
            ],
        );
    }

    private function createClient(): Client
    {
        return Client::create([
            'id' => 'cli-fee-' . Str::random(6),
            'full_name' => 'Fee Test Client',
            'contact_number' => '09170000099',
        ]);
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-fee-' . Str::random(6),
            'plot_number' => 'LF-' . Str::random(4),
            'section' => 'B',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'lat' => 16.5,
            'lng' => 121.17,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createContractWithImportBatch(array $overrides = []): Contract
    {
        $client = $this->createClient();
        $plot = $this->createPlot();

        $totalAmount = $overrides['total_amount'] ?? 5000;
        $amountPaid = $overrides['amount_paid'] ?? $totalAmount;

        $contract = Contract::create(array_merge([
            'id' => 'ctr-fee-' . Str::random(6),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
            'total_amount' => $totalAmount,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_PAID,
            'import_batch_id' => 'imp-test-' . Str::random(6),
            'lot_type' => 'individual',
            'ordinance_period' => '2013_present',
            'amount_paid' => $amountPaid,
            'balance_remaining' => max(0, $totalAmount - $amountPaid),
            'additional_fees_total' => 0,
        ], $overrides));

        // Create a payment to match the amount_paid
        if ($amountPaid > 0) {
            Payment::create([
                'id' => 'pay-fee-' . Str::random(6),
                'contract_id' => $contract->id,
                'amount' => $amountPaid,
                'payment_date' => now()->toDateString(),
                'payment_method' => 'cash',
                'receipt_number' => 'OR-FEE-' . random_int(10000, 99999),
            ]);
        }

        return $contract;
    }

    // ── Test: Adding a fee to a paid contract creates balance and reverts to rental_computed ──

    public function test_adding_fee_to_paid_contract_creates_balance_and_reverts_status(): void
    {
        $user = $this->cemeteryAdminUser();
        $contract = $this->createContractWithImportBatch();

        $this->assertSame(Contract::STATUS_PAID, $contract->status);
        $this->assertEquals(0, $contract->balance_remaining);

        $response = $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/fees", [
                'fee_type' => 'penalty',
                'amount' => 500,
                'description' => 'Late payment penalty',
            ]);

        $response->assertCreated();

        $contract->refresh();
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
        $this->assertEquals(500, $contract->additional_fees_total);
        $this->assertEquals(500, $contract->balance_remaining);
    }

    // ── Test: Same for approved contracts ──

    public function test_adding_fee_to_approved_contract_reverts_to_rental_computed(): void
    {
        $user = $this->cemeteryAdminUser();
        $contract = $this->createContractWithImportBatch([
            'status' => Contract::STATUS_APPROVED,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => now(),
        ]);

        $this->assertSame(Contract::STATUS_APPROVED, $contract->status);

        $response = $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/fees", [
                'fee_type' => 'surcharge',
                'amount' => 250,
                'description' => 'Administrative surcharge',
            ]);

        $response->assertCreated();

        $contract->refresh();
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
        $this->assertEquals(250, $contract->additional_fees_total);
        $this->assertEquals(250, $contract->balance_remaining);
        // Original approval timestamps preserved
        $this->assertNotNull($contract->approved_by_treasurer_at);
        $this->assertNotNull($contract->approved_by_mayor_at);
    }

    // ── Test: Same for released contracts ──

    public function test_adding_fee_to_released_contract_reverts_to_rental_computed(): void
    {
        $user = $this->cemeteryAdminUser();
        $contract = $this->createContractWithImportBatch([
            'status' => Contract::STATUS_RELEASED,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => now(),
        ]);

        $this->assertSame(Contract::STATUS_RELEASED, $contract->status);

        $response = $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/fees", [
                'fee_type' => 'adjustment',
                'amount' => 100,
                'description' => 'Price adjustment',
            ]);

        $response->assertCreated();

        $contract->refresh();
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
        $this->assertEquals(100, $contract->additional_fees_total);
        $this->assertEquals(100, $contract->balance_remaining);
    }

    // ── Test: Re-approval timestamps populated without touching originals ──

    public function test_reapproval_timestamps_populated_without_touching_originals(): void
    {
        $user = $this->cemeteryAdminUser();
        $originalTreasurerTime = now()->subDays(5);
        $originalMayorTime = now()->subDays(4);

        $contract = $this->createContractWithImportBatch([
            'status' => Contract::STATUS_APPROVED,
            'approved_by_treasurer_at' => $originalTreasurerTime,
            'approved_by_mayor_at' => $originalMayorTime,
        ]);

        // Add fee to revert status
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/fees", [
                'fee_type' => 'penalty',
                'amount' => 300,
            ]);

        $contract->refresh();
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
        $this->assertEquals(300, $contract->balance_remaining);

        // Pay the fee balance to move back to paid
        $this->actingAs($user)
            ->postJson('/api/payments', [
                'contract_id' => $contract->id,
                'amount' => 300,
            ])
            ->assertOk();

        $contract->refresh();
        $this->assertSame(Contract::STATUS_PAID, $contract->status);

        // Re-approval runs on the current workflow cycle (as after a
        // renewal) — imported historical cycles are barred from generate.
        $contract->update(['workflow_reset_at' => now()]);

        // Simulate re-approval: generate then approve
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertOk();

        $contract->refresh();
        $this->assertSame(Contract::STATUS_PENDING_APPROVAL, $contract->status);

        // First approval (treasurer)
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk();

        $contract->refresh();
        $this->assertNotNull($contract->reapproved_by_treasurer_at);
        // Original timestamp unchanged
        $this->assertEquals($originalTreasurerTime->timestamp, $contract->approved_by_treasurer_at->timestamp);

        // Second approval (mayor)
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertOk();

        $contract->refresh();
        $this->assertNotNull($contract->reapproved_by_mayor_at);
        $this->assertSame(Contract::STATUS_APPROVED, $contract->status);
        // Original mayor timestamp unchanged
        $this->assertEquals($originalMayorTime->timestamp, $contract->approved_by_mayor_at->timestamp);
    }

    // ── Test: Phase 2 auto-skip to paid is REMOVED ──

    public function test_phase2_does_not_auto_skip_to_paid(): void
    {
        $user = $this->cemeteryAdminUser();
        $client = $this->createClient();
        $plot = $this->createPlot();

        // Create an imported contract with payment amount = total_amount + fees
        $contract = Contract::create([
            'id' => 'ctr-skip-' . Str::random(6),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
            'total_amount' => 3000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_RENTAL_COMPUTED,
            'import_batch_id' => 'imp-skip-' . Str::random(6),
            'lot_type' => 'individual',
            'ordinance_period' => '2013_present',
            'amount_paid' => 3500, // total_amount(3000) + fees(500)
            'balance_remaining' => 0,
            'additional_fees_total' => 500,
        ]);

        Payment::create([
            'id' => 'pay-skip-' . Str::random(6),
            'contract_id' => $contract->id,
            'amount' => 3500,
            'payment_date' => now()->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-SKIP-' . random_int(10000, 99999),
        ]);

        // Trigger update — auto-skip to paid is removed
        $this->actingAs($user)
            ->putJson("/api/contracts/{$contract->id}", [
                'location' => 'Updated location',
            ]);

        $contract->refresh();
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status, 'Auto-skip to paid should be removed');
    }

    // ── Test: PaymentController auto-mark-paid accounts for fees ──

    public function test_payment_auto_mark_paid_accounts_for_fees(): void
    {
        $user = $this->cemeteryAdminUser();
        $client = $this->createClient();
        $plot = $this->createPlot();

        $contract = Contract::create([
            'id' => 'ctr-pauto-' . Str::random(6),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
            'total_amount' => 2000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_RENTAL_COMPUTED,
            'import_batch_id' => 'imp-pauto-' . Str::random(6),
            'lot_type' => 'individual',
            'ordinance_period' => '2013_present',
            'amount_paid' => 0,
            'balance_remaining' => 2000,
            'additional_fees_total' => 300,
        ]);

        // Record a payment that covers total_amount + fees
        $this->actingAs($user)
            ->postJson('/api/payments', [
                'contract_id' => $contract->id,
                'amount' => 2300,
            ])
            ->assertOk();

        $contract->refresh();
        $this->assertSame(Contract::STATUS_PAID, $contract->status);
        $this->assertEquals(2300, $contract->amount_paid);
        $this->assertEquals(0, $contract->balance_remaining);
    }

    // ── Test: Payment directly against approved contract is rejected ──

    public function test_payment_directly_against_approved_contract_is_rejected(): void
    {
        $user = $this->cemeteryAdminUser();
        $contract = $this->createContractWithImportBatch([
            'status' => Contract::STATUS_APPROVED,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => now(),
        ]);

        $response = $this->actingAs($user)
            ->postJson('/api/payments', [
                'contract_id' => $contract->id,
                'amount' => 100,
            ]);

        $response->assertStatus(422);
        $response->assertJson(['error' => 'Payment can only be recorded once the rental has been computed and before final approval.']);
    }

    // ── Test: Payment directly against released contract is rejected ──

    public function test_payment_directly_against_released_contract_is_rejected(): void
    {
        $user = $this->cemeteryAdminUser();
        $contract = $this->createContractWithImportBatch([
            'status' => Contract::STATUS_RELEASED,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => now(),
        ]);

        $response = $this->actingAs($user)
            ->postJson('/api/payments', [
                'contract_id' => $contract->id,
                'amount' => 100,
            ]);

        $response->assertStatus(422);
    }

    // ── Test: Adding fee creates a record and updates additionalFeesTotal ──

    public function test_add_fee_creates_record_and_updates_total(): void
    {
        $user = $this->cemeteryAdminUser();
        $contract = $this->createContractWithImportBatch();

        $response = $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/fees", [
                'fee_type' => 'penalty',
                'amount' => 150,
                'description' => 'Test penalty',
            ]);

        $response->assertCreated();

        $this->assertDatabaseHas('contract_additional_fees', [
            'contract_id' => $contract->id,
            'fee_type' => 'penalty',
            'amount' => 150,
        ]);

        $contract->refresh();
        $this->assertEquals(150, $contract->additional_fees_total);
    }

    // ── Test: Deleting a fee updates the total ──

    public function test_delete_fee_updates_total(): void
    {
        $user = $this->cemeteryAdminUser();
        $contract = $this->createContractWithImportBatch();

        // Add two fees
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/fees", [
                'fee_type' => 'penalty',
                'amount' => 100,
            ]);

        $fee2Response = $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/fees", [
                'fee_type' => 'surcharge',
                'amount' => 200,
            ]);

        $fee2Id = $fee2Response->json('data.id');

        $contract->refresh();
        $this->assertEquals(300, $contract->additional_fees_total);

        // Delete second fee
        $this->actingAs($user)
            ->deleteJson("/api/contracts/{$contract->id}/fees/{$fee2Id}")
            ->assertOk();

        $contract->refresh();
        $this->assertEquals(100, $contract->additional_fees_total);
    }

    // ── Test: Fee does not create balance on already-unpaid contract ──

    public function test_fee_does_not_revert_status_when_contract_already_has_balance(): void
    {
        $user = $this->cemeteryAdminUser();
        $contract = $this->createContractWithImportBatch([
            'status' => Contract::STATUS_RENTAL_COMPUTED,
            'amount_paid' => 0,
            'balance_remaining' => 5000,
        ]);

        $response = $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/fees", [
                'fee_type' => 'penalty',
                'amount' => 200,
            ]);

        $response->assertCreated();

        $contract->refresh();
        // Status stays rental_computed — no revert needed since it wasn't paid
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
        $this->assertEquals(200, $contract->additional_fees_total);
        $this->assertEquals(5200, $contract->balance_remaining);
    }

    // ── Test: RefreshPaymentTotals includes fees ──

    public function test_refresh_payment_totals_includes_fees(): void
    {
        $contract = $this->createContractWithImportBatch([
            'amount_paid' => 0,
            'balance_remaining' => 5000,
            'additional_fees_total' => 300,
        ]);

        // Clear existing payments and set amount_paid manually
        Payment::where('contract_id', $contract->id)->delete();
        $contract->update(['amount_paid' => 0]);

        // Create a payment for 1000
        Payment::create([
            'id' => 'pay-refresh-' . Str::random(6),
            'contract_id' => $contract->id,
            'amount' => 1000,
            'payment_date' => now()->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-REFRESH-' . random_int(10000, 99999),
        ]);

        $contract->refreshPaymentTotals();
        $contract->refresh();

        $this->assertEquals(1000, $contract->amount_paid);
        // balance = total_amount(5000) + additional_fees(300) - paid(1000) = 4300
        $this->assertEquals(4300, $contract->balance_remaining);
    }
}
