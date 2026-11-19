<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ContractBackendHardeningTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Support\RenewsContracts;

    private function cemeteryAdminUser(): User
    {
        return User::create([
            'id' => 'test-cemetery-admin-hardening',
            'name' => 'Test Cemetery Admin Clerk',
            'email' => 'test-cemetery-admin-hardening@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-hardening-1',
            'plot_number' => 'HRD-001',
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'individual',
            'lot_view' => 'ground',
            'lat' => 16.5,
            'lng' => 121.17,
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createClient(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-hardening-1',
            'full_name' => 'Test Client',
            'contact_number' => '09170000001',
        ], $overrides));
    }

    private function createContractOnPlot(Plot $plot, string $status = 'approved'): Contract
    {
        $client = $this->createClient([
            'id' => 'cli-hc-'.uniqid(),
            'full_name' => 'Contract Holder '.uniqid(),
            'contact_number' => '0917'.mt_rand(1000000, 9999999),
        ]);

        return Contract::create([
            'id' => 'ctr-hc-'.uniqid(),
            'contract_number' => 'HMC-'.mt_rand(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->subYears(10)->toDateString(),
            'contract_type' => 'new',
            'status' => $status,
            'total_amount' => 10000,
            'amount_paid' => 10000,
            'balance_remaining' => 0,
        ]);
    }

    // ── Renewal Capacity Tests ──────────────────────────────────────────

    /**
     * A released contract with verified coverage and a verified interment
     * more than 10 years ago — renewable either way; only capacity varies.
     */
    private function renewableContractOnPlot(User $user, Plot $plot): Contract
    {
        $contract = $this->createContractOnPlot($plot, 'released');
        $contract->deceased_name_new = 'Juan Dela Cruz';
        $contract->save();
        $this->verifyFact($user, $contract, 'paid_through_date', now()->subYear()->toDateString());
        $this->verifyFact($user, $contract, 'last_interment_date', now()->subYears(11)->toDateString());

        return $contract;
    }

    private function secondOccupant(Plot $plot): void
    {
        $other = $this->createContractOnPlot($plot, 'released');
        $other->deceased_name_new = 'Maria Dela Cruz';
        $other->save();
    }

    public function test_renewal_only_on_full_plot_is_allowed(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['capacity' => 2]);
        $c1 = $this->renewableContractOnPlot($user, $plot);
        $this->secondOccupant($plot);

        $this->assertSame(0, $plot->remaining_capacity);

        $this->renewContract($user, $c1);

        // The renewal cycle rides on its predecessor's slot — still 2 of 2.
        $this->assertSame(2, $plot->fresh()->occupant_count);
    }

    public function test_renewal_with_deceased_on_plot_with_capacity_is_allowed(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['capacity' => 5]);
        $c1 = $this->renewableContractOnPlot($user, $plot);
        $this->secondOccupant($plot);
        $this->secondOccupant($plot);

        $this->assertSame(2, $plot->remaining_capacity);

        $this->renewContract($user, $c1, $this->newDeceasedInput());
    }

    public function test_renewal_with_deceased_on_full_plot_is_rejected(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['capacity' => 2]);
        $c1 = $this->renewableContractOnPlot($user, $plot);
        $this->secondOccupant($plot);

        $this->assertSame(0, $plot->remaining_capacity);

        $this->postRenewal($user, $c1, $this->newDeceasedInput())
            ->assertStatus(422)
            ->assertJsonPath('code', 'PLOT_FULL');
    }

    public function test_renewal_with_deceased_on_occupied_plot_succeeds(): void
    {
        $user = $this->cemeteryAdminUser();
        $plot = $this->createPlot(['capacity' => 3]);
        $c1 = $this->renewableContractOnPlot($user, $plot);
        $this->secondOccupant($plot);

        $this->assertSame(1, $plot->remaining_capacity);

        $renewal = $this->renewContract($user, $c1, $this->newDeceasedInput());

        $this->assertSame('renewal', $renewal->contract_type);
        $this->assertSame(Contract::STATUS_PAID, $renewal->status);
        $this->assertSame($c1->id, $renewal->renewed_from_contract_id);
        $this->assertSame('Maria Dela Cruz', $renewal->deceasedRecord?->full_name);
        $this->assertSame('Juan Dela Cruz', $renewal->deceased_name_old);
        // The original keeps its own record untouched.
        $this->assertSame('released', $c1->fresh()->status);
        $this->assertSame('Juan Dela Cruz', $c1->fresh()->deceased_name_new);
    }

    public function test_draft_and_cancelled_contracts_do_not_consume_capacity(): void
    {
        $plot = $this->createPlot(['capacity' => 2]);

        $c1 = $this->createContractOnPlot($plot, 'approved');
        $c1->deceased_name_new = 'Juan Dela Cruz';
        $c1->save();

        $this->createContractOnPlot($plot, 'draft');
        $this->createContractOnPlot($plot, 'cancelled');

        $this->assertSame(1, $plot->remaining_capacity);
        $this->assertSame('occupied', $plot->computed_status);
    }

    // ── Treasurer Approval Tests ─────────────────────────────────────────

    public function test_treasurer_approval_on_pending_approval_is_allowed(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'pending_approval');

        $this->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertNotNull($contract->fresh()->approved_by_treasurer_at);
    }

    public function test_treasurer_approval_on_draft_status_is_rejected(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'draft');

        $this->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertStatus(422)
            ->assertJsonPath('error', 'Treasurer approval can only be recorded for contracts in pending_approval status.');

        $this->assertNull($contract->fresh()->approved_by_treasurer_at);
    }

    public function test_treasurer_approval_on_approved_status_is_rejected(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'approved');

        $this->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertStatus(422)
            ->assertJsonPath('error', 'Treasurer approval can only be recorded for contracts in pending_approval status.');
    }

    public function test_treasurer_approval_cannot_be_recorded_twice(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'pending_approval');

        $this->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk();

        // Re-approval is now supported for fee-related revert cycles.
        $this->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk();
    }

    // ── Mayor Approval Tests ────────────────────────────────────────────

    public function test_mayor_approval_on_pending_approval_with_treasurer_is_allowed(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'pending_approval');

        $this->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk();

        $this->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $this->assertNotNull($contract->fresh()->approved_by_mayor_at);
    }

    public function test_mayor_approval_on_draft_status_is_rejected(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'draft');

        $this->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertStatus(422);

        $this->assertNull($contract->fresh()->approved_by_mayor_at);
    }

    public function test_mayor_approval_without_treasurer_is_rejected(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'pending_approval');

        $this->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertStatus(422)
            ->assertJsonPath('error', 'Treasurer must verify the contract before the Mayor.');

        $this->assertNull($contract->fresh()->approved_by_mayor_at);
    }

    public function test_mayor_approval_cannot_be_recorded_twice(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'pending_approval');

        $this->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk();

        $this->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertOk();

        // Re-approval of mayor requires re-approval of treasurer first.
        $this->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertStatus(422)
            ->assertJsonPath('error', 'Treasurer must verify the contract before the Mayor.');
    }

    public function test_mayor_approval_on_approved_status_is_rejected(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'approved');

        $contract->update(['approved_by_treasurer_at' => now()]);

        $this->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertStatus(422)
            ->assertJsonPath('error', 'Mayor approval can only be recorded for contracts in pending_approval status.');
    }

    // ── Full Approval Sequence Test ─────────────────────────────────────

    public function test_complete_approval_sequence_works(): void
    {
        $user = $this->cemeteryAdminUser();
        $this->actingAs($user);

        $plot = $this->createPlot();
        $contract = $this->createContractOnPlot($plot, 'pending_approval');

        $this->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk();

        $this->assertNotNull($contract->fresh()->approved_by_treasurer_at);
        $this->assertSame('pending_approval', $contract->fresh()->status);

        $this->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $this->assertNotNull($contract->fresh()->approved_by_mayor_at);
        $this->assertSame('approved', $contract->fresh()->status);
    }
}
