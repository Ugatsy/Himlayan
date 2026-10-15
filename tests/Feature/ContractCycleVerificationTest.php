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

    private User $rccUser;
    private Plot $plot;
    private ImportBatch $batch;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);

        $this->rccUser = User::query()->firstOrCreate(
            ['email' => 'rcc-cycle-verify@himlayan.gov.ph'],
            [
                'id' => 'test-rcc-cycle',
                'name' => 'Test RCC Cycle',
                'password' => 'Admin@123',
                'role' => 'rcc',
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
            'user_id' => $this->rccUser->id,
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
        $res = $this->actingAs($this->rccUser)
            ->getJson("/api/contracts/{$id}/workspace");
        $res->assertOk()->assertJson(['success' => true]);

        return $res->json('data');
    }

    private function renewPayload(array $overrides = []): array
    {
        return array_merge([
            'add_deceased' => false,
            'payment_amount' => 15000,
            'payment_date' => now()->toDateString(),
            'receipt_number' => 'OR-CYC-'.random_int(1000, 9999),
            'payment_method' => 'cash',
        ], $overrides);
    }

    // ── Behavior 1: Original imported + plot assigned ──────────────────

    public function test_original_imported_with_plot_is_historical_and_requires_renew_only(): void
    {
        $contract = $this->createImportedContract();

        // Assign plot via the real endpoint (imported → approved)
        $this->actingAs($this->rccUser)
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
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertStatus(422)
            ->assertJsonPath('success', false);
    }

    // ── Behavior 2: Imported after renewal ─────────────────────────────

    public function test_imported_after_renewal_enters_current_cycle(): void
    {
        $contract = $this->createImportedContract();
        $this->actingAs($this->rccUser)
            ->postJson("/api/assign-plot/{$contract->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();

        $importBatchBefore = $contract->fresh()->import_batch_id;

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk()
            ->assertJsonPath('success', true);

        $fresh = $contract->fresh();

        // Provenance intact + workflow_reset_at set
        $this->assertSame($importBatchBefore, $fresh->import_batch_id, 'import_batch_id must remain');
        $this->assertNotNull($fresh->workflow_reset_at, 'workflow_reset_at must be set by renew');
        $this->assertFalse($fresh->isHistoricalImportCycle());
        $this->assertTrue($fresh->isCurrentWorkflowCycle());
        $this->assertSame(Contract::STATUS_PAID, $fresh->status);

        $data = $this->ws($contract->id);

        // Document becomes current workflow; payment complete; next = Generate
        $this->assertFalse($data['is_historical_cycle']);
        $this->assertTrue($data['is_imported']);
        $this->assertSame('not_started', $data['stages']['print'], 'Document must be current (not historical)');
        $this->assertSame('complete', $data['stages']['payment'], 'Payment must be complete after renew payment');
        $this->assertSame('generate_contract', $data['nextAction']['key'], 'Next action must be Generate Contract');
    }

    // ── Behavior 3 + 4 + 5: Generate → Approvals → Release → Renew ─────

    public function test_renewed_import_full_current_workflow_trace(): void
    {
        $originalImportBatch = $this->batch->id;
        $contract = $this->createImportedContract();

        // ── Import → Assign Plot ──
        $this->actingAs($this->rccUser)
            ->postJson("/api/assign-plot/{$contract->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();
        $this->assertSame($originalImportBatch, $contract->fresh()->import_batch_id);

        // ── Renew ──
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk();
        $afterRenew = $contract->fresh();
        $this->assertSame($originalImportBatch, $afterRenew->import_batch_id, 'import after renew #1');
        $this->assertNotNull($afterRenew->workflow_reset_at);

        // ── Payment already recorded by renew; workspace says Generate ──
        $data = $this->ws($contract->id);
        $this->assertSame('complete', $data['stages']['payment']);
        $this->assertSame('generate_contract', $data['nextAction']['key']);

        // ── Generate ──
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertOk()
            ->assertJsonPath('data.status', Contract::STATUS_PENDING_APPROVAL);

        $afterGenerate = $contract->fresh();
        $this->assertSame($originalImportBatch, $afterGenerate->import_batch_id, 'import after generate');
        $this->assertSame(Contract::STATUS_PENDING_APPROVAL, $afterGenerate->status);

        $data = $this->ws($contract->id);
        $this->assertSame('complete', $data['stages']['print']);
        $this->assertSame('needs_action', $data['stages']['approval'], 'Moved into normal approval workflow');
        $this->assertNotSame('historical', $data['stages']['approval'], 'Must NOT be historical during approval');
        $this->assertSame('approve_treasurer', $data['nextAction']['key']);

        // Finalize blocked before both approvals
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/finalize")
            ->assertStatus(422);

        // ── Treasurer Approval ──
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk()
            ->assertJsonPath('success', true);
        $this->assertNotNull($contract->fresh()->approved_by_treasurer_at);

        $data = $this->ws($contract->id);
        $this->assertSame('approve_mayor', $data['nextAction']['key']);
        $this->assertNotSame('historical', $data['stages']['approval']);

        // ── Mayor Approval ──
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertOk()
            ->assertJsonPath('data.status', Contract::STATUS_APPROVED);

        $afterMayor = $contract->fresh();
        $this->assertSame($originalImportBatch, $afterMayor->import_batch_id, 'import after mayor');
        $this->assertNotNull($afterMayor->approved_by_mayor_at);

        $data = $this->ws($contract->id);
        $this->assertSame('finalize_release', $data['nextAction']['key']);

        // ── Release / Finalize ──
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/finalize")
            ->assertOk()
            ->assertJsonPath('success', true);

        $afterRelease = $contract->fresh();
        $this->assertSame(Contract::STATUS_RELEASED, $afterRelease->status);
        $this->assertSame($originalImportBatch, $afterRelease->import_batch_id, 'import after release');
        $this->assertNotNull($afterRelease->workflow_reset_at);

        // 10-year gate: renew() reset contract_date to the payment date;
        // refresh first so the dirty-check sees renew()'s DB writes, then
        // backdate so the second renewal cycle is due.
        $contract->refresh()->update(['contract_date' => now()->subYears(10)->toDateString()]);

        $data = $this->ws($contract->id);
        $this->assertSame('complete', $data['stages']['release']);
        $this->assertSame('renew', $data['nextAction']['key'], 'Next action after release = Renew Contract');
        $this->assertTrue($data['can_renew']);

        // ── Second Renew ──
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'receipt_number' => 'OR-CYC-2-'.random_int(100, 999),
            ]))
            ->assertOk()
            ->assertJsonPath('success', true);

        $final = $contract->fresh();
        $this->assertSame($originalImportBatch, $final->import_batch_id, 'import after renew #2 — provenance never cleared');
        $this->assertNotNull($final->workflow_reset_at);
        $this->assertSame(2, (int) $final->renewal_count);
        $this->assertSame(Contract::STATUS_PAID, $final->status);

        $data = $this->ws($contract->id);
        $this->assertFalse($data['is_historical_cycle']);
        $this->assertSame('generate_contract', $data['nextAction']['key']);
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

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$c->id}/generate")
            ->assertOk()
            ->assertJsonPath('data.status', Contract::STATUS_PENDING_APPROVAL);
    }

    // ── workflow_reset_at only set when renewal actually starts ────────

    public function test_workflow_reset_at_only_set_by_successful_renewal(): void
    {
        // Plot assign alone must not set it
        $contract = $this->createImportedContract();
        $this->actingAs($this->rccUser)
            ->postJson("/api/assign-plot/{$contract->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();
        $this->assertNull($contract->fresh()->workflow_reset_at, 'plot assign must not set workflow_reset_at');

        // Failed renew (mid-cycle: paid, not approved/released, and not historical-with-plot
        // — wait, historical WITH plot IS eligible. Use a normal draft with no plot.)
        $draft = $this->createNormalContract([
            'plot_id' => null,
            'status' => Contract::STATUS_DRAFT,
        ]);
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$draft->id}/renew", $this->renewPayload())
            ->assertStatus(422);
        $this->assertNull($draft->fresh()->workflow_reset_at, 'failed renew must not set workflow_reset_at');

        // Successful renew sets it
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk();
        $this->assertNotNull($contract->fresh()->workflow_reset_at);
        $this->assertSame($this->batch->id, $contract->fresh()->import_batch_id);
    }

    // ── List endpoint attaches server next_action (badge source) ───────

    public function test_list_endpoint_attaches_server_next_action(): void
    {
        $historical = $this->createImportedContract();
        $this->actingAs($this->rccUser)
            ->postJson("/api/assign-plot/{$historical->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();

        $renewed = $this->createImportedContract();
        $this->actingAs($this->rccUser)
            ->postJson("/api/assign-plot/{$renewed->id}/assign", [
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
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$renewed->id}/renew", $this->renewPayload())
            ->assertOk();

        $res = $this->actingAs($this->rccUser)->getJson('/api/contracts?per_page=100')->assertOk();
        $rows = collect($res->json('data'));

        $histRow = $rows->firstWhere('data.id', $historical->id);
        $this->assertNotNull($histRow['data']['next_action'] ?? null, 'list rows must include next_action');
        $this->assertSame('renew', $histRow['data']['next_action']['key']);

        $renewRow = $rows->firstWhere('data.id', $renewed->id);
        $this->assertNotNull($renewRow['data']['next_action'] ?? null);
        $this->assertSame('generate_contract', $renewRow['data']['next_action']['key']);
    }

    // ── Renewal term: commencement = payment_date, expiration = max(payment, current end) + 10y ────

    public function test_renewal_term_starts_from_payment_date_not_historical_payment(): void
    {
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

        $this->actingAs($this->rccUser)
            ->postJson("/api/assign-plot/{$contract->id}/assign", ['plot_id' => $this->plot->id])
            ->assertOk();

        // Early renew: payment Sep 22, 2026 while current end is Jun 5, 2036
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'payment_date' => '2026-09-22',
                'payment_amount' => 2250,
                'receipt_number' => 'OR-8239221212',
            ]))
            ->assertOk()
            ->assertJsonPath('success', true);

        $fresh = $contract->fresh();

        // Commencement = payment date; expiration extends prior end by 10 years
        $this->assertSame('2026-09-22', $fresh->commencement_date->toDateString());
        $this->assertSame('2046-06-05', $fresh->expiration_date->toDateString());
        $this->assertSame(1, (int) $fresh->renewal_count);

        // Historical term preserved on original_* — not mixed into current display fields
        $this->assertSame('2026-06-05', $fresh->original_commencement_date?->toDateString());
        $this->assertSame('2036-06-05', $fresh->original_expiration_date?->toDateString());

        $data = $this->ws($contract->id);
        $this->assertSame('2026-09-22', $data['term_begin'], 'Workspace term_begin must be renewal payment date');
        $this->assertSame('2046-06-05', $data['term_end'], 'Workspace term_end must be prior end + 10 years');
        $this->assertFalse($data['is_historical_cycle']);

        // Historical payment row still exists alongside the renewal payment
        $payments = Payment::where('contract_id', $contract->id)->get();
        $this->assertSame(2, $payments->count(), 'Historical payment must be preserved');
        $this->assertNotNull($payments->firstWhere('receipt_number', '6689434'));
        $this->assertNotNull($payments->firstWhere('receipt_number', 'OR-8239221212'));

        // Amount Paid = sum of all recorded payments (historical + renewal)
        $this->assertSame(4500.0, (float) $data['amount_paid']);
        $this->assertSame($this->batch->id, $fresh->import_batch_id, 'import_batch_id unchanged');
        $this->assertNotNull($fresh->workflow_reset_at);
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
