<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\ImportBatch;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * End-to-end verification of the historical-import vs current-workflow
 * cycle design (workflow_reset_at + permanent import_batch_id).
 *
 * Manual trace covered by this suite:
 * Import → Assign Plot → Renew → Payment → Generate → Treasurer → Mayor → Release → Renew
 */
class ContractCycleVerificationTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Support\RenewsContracts;

    private User $cemeteryAdminUser;
    private Plot $plot;
    private ImportBatch $batch;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);

        $this->cemeteryAdminUser = User::query()->firstOrCreate(
            ['email' => 'cemetery-admin-cycle-verify@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-cycle',
                'name' => 'Test Cemetery Admin Cycle',
                'password' => 'Admin@123',
                'role' => 'cemetery_admin',
                'is_active' => true,
            ],
        );

        $this->plot = Plot::create([
            'id' => 'plot-cycle-'.Str::random(4),
            'plot_number' => 'CYC-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ]);

        $this->batch = ImportBatch::create([
            'id' => 'imp-cycle-'.Str::random(4),
            'source_file' => 'legacy_ledger_2026.csv',
            'user_id' => $this->cemeteryAdminUser->id,
            'status' => 'completed',
        ]);
    }

    private function createClient(): Client
    {
        return Client::create([
            'id' => 'cli-cycle-'.Str::random(6),
            'full_name' => 'Cycle Verification Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
            'address' => 'Barangay Centro, Solano, Nueva Vizcaya',
        ]);
    }

    private function createImportedContract(array $overrides = []): Contract
    {
        return Contract::create(array_merge([
            'id' => 'ctr-cycle-'.Str::random(6),
            'contract_number' => 'HMC-CYC-'.random_int(1000, 9999),
            'client_id' => $this->createClient()->id,
            'plot_id' => null,
            'contract_date' => now()->subYears(10)->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT,
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'import_batch_id' => $this->batch->id,
            'deceased_name_new' => 'Juan Dela Cruz',
            'died_on_new' => now()->subYears(4)->toDateString(),
        ], $overrides));
    }

    private function createNormalContract(array $overrides = []): Contract
    {
        return Contract::create(array_merge([
            'id' => 'ctr-normal-'.Str::random(6),
            'contract_number' => 'HMC-NRM-'.random_int(1000, 9999),
            'client_id' => $this->createClient()->id,
            'plot_id' => $this->plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_PAID,
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'import_batch_id' => null,
            'deceased_name_new' => 'Maria Dela Cruz',
            'died_on_new' => now()->subYears(2)->toDateString(),
        ], $overrides));
    }

    private function ws(string $id): array
    {
        $res = $this->actingAs($this->cemeteryAdminUser)
            ->getJson("/api/contracts/{$id}/workspace");
        $res->assertOk()->assertJson(['success' => true]);

        return $res->json('data');
    }

    /**
     * Renew an imported contract as a new linked cycle. The imported term is
     * not trusted, so its paid-through date is Cemetery Admin-verified first.
     */
    private function renewImported(Contract $contract, array $overrides = [], ?string $paidThrough = null): Contract
    {
        $this->verifyFact($this->cemeteryAdminUser, $contract, 'paid_through_date', $paidThrough ?? now()->subYear()->toDateString());

        return $this->renewContract($this->cemeteryAdminUser, $contract->fresh(), $overrides);
    }

    // ── Behavior 1: Original imported + plot assigned ──────────────────

    public function test_original_imported_with_plot_is_historical_and_requires_renew_only(): void
    {
        $contract = $this->createImportedContract();

        // Assign plot via the real endpoint (imported → approved)
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/assign-plot/{$contract->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();

        $contract->refresh();
        $this->assertSame($this->batch->id, $contract->import_batch_id);
        $this->assertNull($contract->workflow_reset_at);
        $this->assertTrue($contract->isHistoricalImportCycle());

        $data = $this->ws($contract->id);

        // Document / Approval / Release all historical
        $this->assertSame('historical', $data['stages']['print'], 'Document must be historical');
        $this->assertSame('historical', $data['stages']['approval'], 'Approval must be historical');
        $this->assertSame('historical', $data['stages']['release'], 'Release must be historical');

        // Next Action = Renew; NO Generate
        $this->assertSame('renew', $data['nextAction']['key'], 'Next action must be Renew Contract');
        $this->assertTrue($data['can_renew']);
        $this->assertNotSame('generate_contract', $data['nextAction']['key'], 'Must NOT offer Generate');

        // Generate endpoint must refuse
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertStatus(422)
            ->assertJsonPath('success', false);
    }

    // ── Behavior 2: Imported after renewal ─────────────────────────────

    public function test_imported_after_renewal_enters_current_cycle(): void
    {
        $contract = $this->createImportedContract();
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/assign-plot/{$contract->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();

        $before = $contract->fresh()->getAttributes();
        $renewal = $this->renewImported($contract);

        // The import is permanent history: a renewal never rewrites it.
        $this->assertEquals($before, $contract->fresh()->getAttributes());
        $this->assertTrue($contract->fresh()->isHistoricalImportCycle());

        $this->assertSame($contract->id, $renewal->renewed_from_contract_id);
        $this->assertTrue($renewal->isCurrentWorkflowCycle());
        $this->assertSame(Contract::STATUS_PAID, $renewal->status);

        $data = $this->ws($renewal->id);

        // The new cycle is a current workflow; payment complete; next = Generate
        $this->assertFalse($data['is_historical_cycle']);
        $this->assertFalse($data['is_imported']);
        $this->assertSame('not_started', $data['stages']['print'], 'Document must be current (not historical)');
        $this->assertSame('complete', $data['stages']['payment'], 'Payment must be complete after renew payment');
        $this->assertSame('generate_contract', $data['nextAction']['key'], 'Next action must be Generate Contract');

        // The imported cycle keeps its historical steps and points at the new one.
        $old = $this->ws($contract->id);
        $this->assertTrue($old['is_historical_cycle']);
        $this->assertSame('historical', $old['stages']['print']);
        $this->assertSame('open_newer_cycle', $old['nextAction']['key']);
        $this->assertSame($renewal->id, $old['nextAction']['contract_id']);
    }

    // ── Behavior 3 + 4 + 5: Generate → Approvals → Release → Renew ─────

    public function test_renewed_import_full_current_workflow_trace(): void
    {
        $contract = $this->createImportedContract();

        // ── Import → Assign Plot → Renew ──
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/assign-plot/{$contract->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();
        $renewal = $this->renewImported($contract);

        // ── Payment already recorded by renew; workspace says Generate ──
        $data = $this->ws($renewal->id);
        $this->assertSame('complete', $data['stages']['payment']);
        $this->assertSame('generate_contract', $data['nextAction']['key']);

        // ── Generate ──
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$renewal->id}/generate")
            ->assertOk()
            ->assertJsonPath('data.status', Contract::STATUS_PENDING_APPROVAL);

        $data = $this->ws($renewal->id);
        $this->assertSame('complete', $data['stages']['print']);
        $this->assertSame('needs_action', $data['stages']['approval'], 'Moved into normal approval workflow');
        $this->assertSame('approve_treasurer', $data['nextAction']['key']);

        // Finalize blocked before both approvals
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$renewal->id}/finalize")
            ->assertStatus(422);

        // ── Treasurer Approval ──
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$renewal->id}/approve-treasurer")
            ->assertOk()
            ->assertJsonPath('success', true);
        $this->assertNotNull($renewal->fresh()->approved_by_treasurer_at);
        $this->assertSame('approve_mayor', $this->ws($renewal->id)['nextAction']['key']);

        // ── Mayor Approval ──
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$renewal->id}/approve-mayor")
            ->assertOk()
            ->assertJsonPath('data.status', Contract::STATUS_APPROVED);
        $this->assertNotNull($renewal->fresh()->approved_by_mayor_at);
        $this->assertSame('finalize_release', $this->ws($renewal->id)['nextAction']['key']);

        // ── Release / Finalize ──
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$renewal->id}/finalize")
            ->assertOk()
            ->assertJsonPath('success', true);
        $this->assertSame(Contract::STATUS_RELEASED, $renewal->fresh()->status);

        $data = $this->ws($renewal->id);
        $this->assertSame('complete', $data['stages']['release']);
        $this->assertTrue($data['can_renew'], 'The released renewal is the cycle that can be renewed next');

        // The imported cycle never gained system approval/release metadata.
        $import = $contract->fresh();
        $this->assertNull($import->approved_by_treasurer_at);
        $this->assertNull($import->workflow_reset_at);
        $this->assertSame($this->batch->id, $import->import_batch_id);

        // ── Second Renew: from the renewal, never from the superseded import ──
        $second = $this->renewContract($this->cemeteryAdminUser, $renewal->fresh());
        $this->assertSame($renewal->id, $second->renewed_from_contract_id);
        $this->assertSame(2, (int) $second->renewal_count);
        $this->assertSame(Contract::STATUS_PAID, $second->status);
        $this->assertSame('generate_contract', $this->ws($second->id)['nextAction']['key']);
    }

    // ── Behavior 6: Normal non-imported contracts unchanged ────────────

    public function test_normal_non_imported_contract_unchanged(): void
    {
        Payment::create([
            'id' => 'pay-nrm-'.Str::random(6),
            'contract_id' => ($c = $this->createNormalContract())->id,
            'amount' => 15000,
            'payment_date' => now()->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-NRM-'.random_int(1000, 9999),
        ]);

        $data = $this->ws($c->id);

        $this->assertFalse($data['is_imported']);
        $this->assertFalse($data['is_historical_cycle']);
        $this->assertNull($c->fresh()->workflow_reset_at);
        $this->assertNull($c->fresh()->import_batch_id);
        $this->assertSame('not_started', $data['stages']['print']);
        $this->assertSame('generate_contract', $data['nextAction']['key']);

        // Historical-gate must not fire for normal contracts
        $this->assertTrue($c->fresh()->isCurrentWorkflowCycle());

        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$c->id}/generate")
            ->assertOk()
            ->assertJsonPath('data.status', Contract::STATUS_PENDING_APPROVAL);
    }

    // ── workflow_reset_at only set when renewal actually starts ────────

    public function test_a_renewal_never_touches_the_imported_cycle(): void
    {
        $contract = $this->createImportedContract();
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/assign-plot/{$contract->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();
        $this->assertNull($contract->fresh()->workflow_reset_at, 'plot assign must not set workflow_reset_at');

        // A draft with no plot cannot be renewed, and nothing is created for it.
        $draft = $this->createNormalContract([
            'plot_id' => null,
            'status' => Contract::STATUS_DRAFT,
        ]);
        $this->postRenewal($this->cemeteryAdminUser, $draft, ['expected_total_due' => 1])->assertStatus(422);
        $this->assertSame(0, Contract::where('renewed_from_contract_id', $draft->id)->count());

        // A successful renewal is a new contract; the import keeps its provenance and stays historical.
        $renewal = $this->renewImported($contract);
        $this->assertNull($contract->fresh()->workflow_reset_at);
        $this->assertSame($this->batch->id, $contract->fresh()->import_batch_id);
        $this->assertNull($renewal->import_batch_id);
    }

    // ── List endpoint attaches server next_action (badge source) ───────

    public function test_list_endpoint_attaches_server_next_action(): void
    {
        $historical = $this->createImportedContract();
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/assign-plot/{$historical->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();

        $superseded = $this->createImportedContract();
        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/assign-plot/{$superseded->id}/assign", [
                'plot_id' => Plot::create([
                    'id' => 'plot-cycle2-'.Str::random(4),
                    'plot_number' => 'CYC2-'.Str::random(4),
                    'section' => 'B',
                    'lot_type' => 'family',
                    'lot_kind' => 'family',
                    'capacity' => 5,
                    'status' => 'available',
                    'ordinance_price' => 2000,
                ])->id,
            ])
            ->assertOk();
        $renewal = $this->renewImported($superseded);

        $res = $this->actingAs($this->cemeteryAdminUser)->getJson('/api/contracts?per_page=100')->assertOk();
        $rows = collect($res->json('data'));

        $histRow = $rows->firstWhere('data.id', $historical->id);
        $this->assertNotNull($histRow['data']['next_action'] ?? null, 'list rows must include next_action');
        $this->assertSame('renew', $histRow['data']['next_action']['key']);

        // The renewal is its own row, waiting for its document…
        $renewRow = $rows->firstWhere('data.id', $renewal->id);
        $this->assertSame('generate_contract', $renewRow['data']['next_action']['key']);
        $this->assertSame($superseded->id, $renewRow['data']['renewed_from_contract_id']);

        // …and the contract it renews can no longer start another one.
        $oldRow = $rows->firstWhere('data.id', $superseded->id);
        $this->assertSame('open_newer_cycle', $oldRow['data']['next_action']['key']);
        $this->assertFalse($oldRow['data']['can_renew']);
    }

    // ── Renewal term: an early Renew Only extends from the verified paid-through date ────

    public function test_early_renewal_extends_from_the_verified_paid_through_date(): void
    {
        $this->travelTo('2026-09-22');

        $contract = $this->createImportedContract([
            'commencement_date' => '2026-06-05',
            'expiration_date' => '2036-06-05',
            'date_paid' => '2026-06-05',
        ]);

        // Historical payment (import provenance preserved on the Payment row)
        Payment::create([
            'id' => 'pay-cycle-hist',
            'contract_id' => $contract->id,
            'amount' => 2250,
            'payment_date' => '2026-06-05',
            'payment_method' => 'cash',
            'receipt_number' => '6689434',
            'import_batch_id' => $this->batch->id,
        ]);
        $contract->refreshPaymentTotals();

        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/assign-plot/{$contract->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();

        // Early renew: paid Sep 22, 2026 while coverage runs to Jun 5, 2036
        $renewal = $this->renewImported($contract, [
            'payment_date' => '2026-09-22',
            'receipt_number' => 'OR-8239221212',
        ], '2036-06-05');

        // The extension starts where the paid coverage ends — nothing is shortened or restarted.
        $this->assertSame('2036-06-05', $renewal->commencement_date->toDateString());
        $this->assertSame('2046-06-05', $renewal->expiration_date->toDateString());
        $this->assertSame('2026-09-22', $renewal->contract_date->toDateString());

        // The imported cycle keeps its own term, payment and receipt.
        $original = $contract->fresh();
        $this->assertSame('2026-06-05', $original->commencement_date->toDateString());
        $this->assertSame('2036-06-05', $original->expiration_date->toDateString());
        $this->assertSame(['6689434'], Payment::where('contract_id', $contract->id)->pluck('receipt_number')->all());
        $this->assertSame(['OR-8239221212'], Payment::where('contract_id', $renewal->id)->pluck('receipt_number')->all());

        $data = $this->ws($renewal->id);
        $this->assertSame('2036-06-05', $data['term_begin']);
        $this->assertSame('2046-06-05', $data['term_end']);
        $this->assertFalse($data['is_historical_cycle']);
        $this->assertSame(2250.0, (float) $this->ws($contract->id)['amount_paid'], 'Each cycle reports only its own payments');
    }

    public function test_normal_contract_term_unchanged_by_renewal_rules(): void
    {
        $contract = $this->createNormalContract([
            'commencement_date' => '2026-03-01',
            'expiration_date' => '2036-03-01',
        ]);

        $data = $this->ws($contract->id);

        $this->assertSame('2026-03-01', $data['term_begin']);
        $this->assertSame('2036-03-01', $data['term_end']);
        $this->assertFalse($data['is_imported']);
        $this->assertFalse($data['is_historical_cycle']);
        $this->assertNull($contract->fresh()->workflow_reset_at);
    }
}
