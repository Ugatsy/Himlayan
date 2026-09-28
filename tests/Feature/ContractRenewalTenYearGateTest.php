<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * 10-year renewal gate: a contract may only be renewed once 10 years have
 * passed since its contract_date (renew() resets contract_date, so the gate
 * re-applies after every renewal cycle).
 */
class ContractRenewalTenYearGateTest extends TestCase
{
    use RefreshDatabase;

    private User $rccUser;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);

        $this->rccUser = User::query()->firstOrCreate(
            ['email' => 'rcc-ten-year-gate@himlayan.gov.ph'],
            [
                'id' => 'test-rcc-ten-year-gate',
                'name' => 'Test RCC Ten Year Gate',
                'password' => 'Admin@123',
                'role' => 'rcc',
                'is_active' => true,
            ],
        );
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-tyg-'.Str::random(6),
            'plot_number' => 'TYG-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createClient(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-tyg-'.Str::random(6),
            'full_name' => 'Ten Year Gate Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
            'address' => 'Barangay Centro, Solano, Nueva Vizcaya',
        ], $overrides));
    }

    /**
     * Released current-cycle contract with complete workspace stages, so
     * nextAction reaches Priority 7 (renew) when the gate allows it.
     */
    private function createReleasedContract(array $overrides = []): Contract
    {
        $plot = $this->createPlot();

        return Contract::create(array_merge([
            'id' => 'ctr-tyg-'.Str::random(6),
            'contract_number' => 'HMC-TYG-'.random_int(1000, 9999),
            'client_id' => $this->createClient()->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'status' => Contract::STATUS_RELEASED,
            'term_status' => 'active',
            'commencement_date' => now()->subYears(2)->toDateString(),
            'expiration_date' => now()->addYears(8)->toDateString(),
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => now(),
            'deceased_name_new' => 'Juan Dela Cruz',
            'died_on_new' => now()->subYears(3)->toDateString(),
        ], $overrides));
    }

    /** Historical imported cycle with plot assigned (legacy renew path). */
    private function createHistoricalContract(array $overrides = []): Contract
    {
        $plot = $this->createPlot();

        return Contract::create(array_merge([
            'id' => 'ctr-tyg-h-'.Str::random(6),
            'contract_number' => 'HMC-TYGH-'.random_int(1000, 9999),
            'client_id' => $this->createClient()->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'status' => Contract::STATUS_APPROVED,
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'import_batch_id' => 'imp-tyg-'.Str::random(6),
            'deceased_name_new' => 'Juan Dela Cruz',
            'died_on_new' => now()->subYears(4)->toDateString(),
        ], $overrides));
    }

    private function workspace(string $contractId): array
    {
        $res = $this->actingAs($this->rccUser)
            ->getJson("/api/contracts/{$contractId}/workspace");

        $res->assertOk()->assertJson(['success' => true]);

        return $res->json('data');
    }

    private function renewPayload(array $overrides = []): array
    {
        return array_merge([
            'add_deceased' => false,
            'payment_amount' => 15000,
            'payment_date' => now()->toDateString(),
            'receipt_number' => 'OR-TYG-'.random_int(1000, 9999),
            'payment_method' => 'cash',
        ], $overrides);
    }

    public function test_renew_locked_before_ten_years_from_contract_date(): void
    {
        $contract = $this->createReleasedContract();

        $ws = $this->workspace($contract->id);

        $this->assertFalse($ws['can_renew']);
        $this->assertNull($ws['nextAction'], 'Renew must not be offered before the gate opens');
        $this->assertSame(now()->addYears(10)->toDateString(), $ws['renewal_available_at']);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error', 'Renewal is only allowed after 10 years from the contract date. Available on '
                .now()->addYears(10)->toDateString().'.');

        $fresh = $contract->fresh();
        $this->assertSame(0, (int) $fresh->renewal_count);
        $this->assertNull($fresh->workflow_reset_at);
    }

    public function test_renew_allowed_after_exactly_ten_years(): void
    {
        $contract = $this->createReleasedContract([
            'contract_date' => now()->subYears(10)->toDateString(),
        ]);

        $ws = $this->workspace($contract->id);

        $this->assertTrue($ws['can_renew']);
        $this->assertSame('renew', $ws['nextAction']['key']);
        $this->assertSame(now()->toDateString(), $ws['renewal_available_at']);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk()
            ->assertJsonPath('success', true);

        $fresh = $contract->fresh();
        $this->assertSame(1, (int) $fresh->renewal_count);
    }

    public function test_renew_blocked_one_day_before_eligibility(): void
    {
        $contract = $this->createReleasedContract([
            'contract_date' => now()->subYears(10)->addDay()->toDateString(),
        ]);

        $this->assertFalse($this->workspace($contract->id)['can_renew']);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertStatus(422)
            ->assertJsonPath('success', false);

        $this->assertSame(0, (int) $contract->fresh()->renewal_count);
    }

    public function test_gate_reapplies_after_each_renewal(): void
    {
        $contract = $this->createReleasedContract([
            'contract_date' => now()->subYears(10)->toDateString(),
        ]);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk();

        // renew() reset contract_date to the payment date (today): even with
        // the status gate lifted again, the 10-year gate must keep it locked.
        // Refresh first — the in-memory status predates renew()'s DB write.
        $contract->refresh()->update(['status' => Contract::STATUS_RELEASED]);

        $ws = $this->workspace($contract->id);

        $this->assertFalse($ws['can_renew'], 'Gate must re-close after renewal');
        $this->assertNull($ws['nextAction']);
        $this->assertSame(now()->addYears(10)->toDateString(), $ws['renewal_available_at']);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'receipt_number' => 'OR-TYG-SECOND-'.random_int(100, 999),
            ]))
            ->assertStatus(422);

        $this->assertSame(1, (int) $contract->fresh()->renewal_count);
    }

    public function test_historical_import_renew_respects_ten_year_gate(): void
    {
        $contract = $this->createHistoricalContract();

        $locked = $this->workspace($contract->id);
        $this->assertFalse($locked['can_renew'], 'Fresh historical import must stay locked');
        $this->assertNull($locked['nextAction']);

        $contract->update(['contract_date' => now()->subYears(10)->toDateString()]);

        $unlocked = $this->workspace($contract->id);
        $this->assertTrue($unlocked['can_renew']);
        $this->assertSame('renew', $unlocked['nextAction']['key']);
    }
}
