<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ContractRenewalLifecycleTest extends TestCase
{
    use RefreshDatabase;

    private User $rccUser;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);

        $this->rccUser = User::query()->firstOrCreate(
            ['email' => 'rcc-renewal@himlayan.gov.ph'],
            [
                'id' => 'test-rcc-renewal',
                'name' => 'Test RCC Renewal',
                'password' => 'Admin@123',
                'role' => 'rcc',
                'is_active' => true,
            ],
        );
    }

    private function createClient(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-rl-'.Str::random(6),
            'full_name' => 'Renewal Lifecycle Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
            'address' => 'Barangay Centro, Solano, Nueva Vizcaya',
        ], $overrides));
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-rl-'.Str::random(6),
            'plot_number' => 'RL-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createImportedContract(Plot $plot, array $overrides = []): Contract
    {
        $client = $this->createClient();

        return Contract::create(array_merge([
            'id' => 'ctr-rl-'.Str::random(6),
            'contract_number' => 'HMC-RL-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->subYears(10)->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_APPROVED,
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'import_batch_id' => 'imp-renewal-lifecycle',
            'deceased_name_new' => 'Juan Dela Cruz',
            'died_on_new' => now()->subYears(3)->toDateString(),
        ], $overrides));
    }

    private function createNormalContract(Plot $plot, array $overrides = []): Contract
    {
        $client = $this->createClient();

        return Contract::create(array_merge([
            'id' => 'ctr-nl-'.Str::random(6),
            'contract_number' => 'HMC-NL-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_PAID,
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'deceased_name_new' => 'Maria Dela Cruz',
            'died_on_new' => now()->subYears(2)->toDateString(),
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
            'receipt_number' => 'OR-RL-'.random_int(1000, 9999),
            'payment_method' => 'cash',
        ], $overrides);
    }

    // 1. Historical imported contract (plot assigned) → renew only, no generate
    public function test_historical_imported_contract_workspace_requires_renew_not_generate(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);

        $ws = $this->workspace($contract->id);

        $this->assertTrue($ws['is_imported']);
        $this->assertTrue($ws['is_historical_cycle']);
        $this->assertSame('historical', $ws['stages']['print']);
        $this->assertSame('historical', $ws['stages']['approval']);
        $this->assertSame('historical', $ws['stages']['release']);
        $this->assertSame('renew', $ws['nextAction']['key']);
        $this->assertTrue($ws['can_renew']);
    }

    // 2. Renewed imported contract → enters current cycle (paid, not historical)
    public function test_renewed_imported_contract_enters_current_cycle(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);
        $importBatchId = $contract->import_batch_id;

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk()
            ->assertJsonPath('success', true);

        $fresh = $contract->fresh();
        $this->assertSame($importBatchId, $fresh->import_batch_id, 'import_batch_id must remain as permanent provenance');
        $this->assertNotNull($fresh->workflow_reset_at);
        $this->assertFalse($fresh->isHistoricalImportCycle());
        $this->assertTrue($fresh->isCurrentWorkflowCycle());
        $this->assertSame(Contract::STATUS_PAID, $fresh->status);
        $this->assertSame('renewal', $fresh->contract_type);
        $this->assertSame(1, (int) $fresh->renewal_count);

        $ws = $this->workspace($contract->id);
        $this->assertFalse($ws['is_historical_cycle']);
        $this->assertTrue($ws['is_imported']);
        $this->assertSame('not_started', $ws['stages']['print']);
        $this->assertSame('generate_contract', $ws['nextAction']['key']);
    }

    // 3. Generate after renewal → pending_approval
    public function test_generate_after_renewal_is_allowed(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk();

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.status', Contract::STATUS_PENDING_APPROVAL);

        $ws = $this->workspace($contract->id);
        $this->assertSame('complete', $ws['stages']['print']);
        $this->assertSame('needs_action', $ws['stages']['approval']);
        $this->assertSame('approve_treasurer', $ws['nextAction']['key']);
    }

    // 4. Approval after renewal → both signatures required, ends approved
    public function test_approval_after_renewal_requires_both_signatures(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk();

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertOk();

        // Finalize must be blocked until both approvals exist
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/finalize")
            ->assertStatus(422);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk();

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertOk()
            ->assertJsonPath('data.status', Contract::STATUS_APPROVED);

        $fresh = $contract->fresh();
        $this->assertNotNull($fresh->approved_by_treasurer_at);
        $this->assertNotNull($fresh->approved_by_mayor_at);
    }

    // 5. Release after renewal → released, can renew again
    public function test_release_after_renewal_then_can_renew_again(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk();

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertOk();

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk();

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertOk();

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/finalize")
            ->assertOk()
            ->assertJsonPath('success', true);

        $fresh = $contract->fresh();
        $this->assertSame(Contract::STATUS_RELEASED, $fresh->status);
        $this->assertSame(1, (int) $fresh->renewal_count);

        // 10-year gate: renew() reset contract_date to the payment date;
        // refresh first so the dirty-check sees renew()'s DB writes, then
        // backdate so the second renewal cycle is due.
        $contract->refresh()->update(['contract_date' => now()->subYears(10)->toDateString()]);

        $ws = $this->workspace($contract->id);
        $this->assertSame('complete', $ws['stages']['release']);
        $this->assertTrue($ws['can_renew']);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'receipt_number' => 'OR-RL-SECOND-'.random_int(100, 999),
            ]))
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertSame(2, (int) $contract->fresh()->renewal_count);
    }

    // 6. Normal (non-imported) paid contract regression → generate still works
    public function test_normal_paid_contract_generate_still_works(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createNormalContract($plot);

        Payment::create([
            'id' => 'pay-nl-'.Str::random(6),
            'contract_id' => $contract->id,
            'amount' => 15000,
            'payment_date' => now()->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-NL-'.random_int(1000, 9999),
        ]);

        $ws = $this->workspace($contract->id);
        $this->assertFalse($ws['is_imported']);
        $this->assertFalse($ws['is_historical_cycle']);
        $this->assertSame('generate_contract', $ws['nextAction']['key']);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertOk()
            ->assertJsonPath('data.status', Contract::STATUS_PENDING_APPROVAL);
    }

    // 7. Historical imported cycle must never generate
    public function test_historical_imported_contract_cannot_generate(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot, [
            'status' => Contract::STATUS_PAID,
        ]);

        // Force historical paid state (import + no workflow_reset_at)
        $this->assertTrue($contract->fresh()->isHistoricalImportCycle());

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertStatus(422)
            ->assertJsonPath('success', false);
    }

    // Eligibility: mid-cycle renewed import must not re-renew until released
    public function test_renewed_import_cannot_renew_again_until_released(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload())
            ->assertOk();

        // After renew: status=paid, workflow_reset_at set → not eligible
        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'receipt_number' => 'OR-RL-MID-'.random_int(100, 999),
            ]))
            ->assertStatus(422);

        $ws = $this->workspace($contract->id);
        $this->assertFalse($ws['can_renew']);
    }

    // Client edits from the renew form must persist on the Client row
    public function test_renew_persists_client_field_edits(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'full_name' => 'Updated, ClientName C.',
                'address' => '12 Rizal St., Brgy. Centro, Solano',
                'contact_number' => '09171234567',
                'email' => 'updated.client@example.com',
            ]))
            ->assertOk()
            ->assertJsonPath('success', true);

        $client = $contract->client()->first();
        $this->assertSame('Updated, ClientName C.', $client->full_name);
        $this->assertSame('12 Rizal St., Brgy. Centro, Solano', $client->address);
        $this->assertSame('09171234567', $client->contact_number);
        $this->assertSame('updated.client@example.com', $client->email);
    }

    // Structured client row updates linked inquiry informant fields when inquiry_id is set
    public function test_renew_updates_linked_inquiry_from_structured_client(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);

        $inquiry = \App\Models\Inquiry::create([
            'id' => 'inq-renew-'.Str::random(6),
            'client_id' => $contract->client_id,
            'plot_id' => $plot->id,
            'inquirer_first_name' => 'OldFirst',
            'inquirer_last_name' => 'OldLast',
            'inquirer_middle_initial' => 'A',
            'inquirer_gender' => 'male',
            'contact_number' => '09170000000',
            'email' => 'old@example.com',
            'informant_address_no' => '1',
            'informant_address_street' => 'Old St',
            'informant_address_brgy' => 'Centro',
            'informant_address_town' => 'Solano',
            'inquiry_date' => now()->toDateString(),
            'status' => 'completed',
        ]);
        $contract->update(['inquiry_id' => $inquiry->id]);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'full_name' => 'NewLast, NewFirst B.',
                'address' => '9 New Ave., Brgy. Mabini, Solano',
                'contact_number' => '09179999999',
                'email' => 'new@example.com',
                'client' => [
                    'last_name' => 'NewLast',
                    'first_name' => 'NewFirst',
                    'middle_initial' => 'B',
                    'gender' => 'female',
                    'contact_number' => '09179999999',
                    'email' => 'new@example.com',
                    'address_no' => '9',
                    'street' => 'New Ave.',
                    'municipality' => 'Solano',
                    'barangay' => 'Mabini',
                ],
            ]))
            ->assertOk()
            ->assertJsonPath('success', true);

        $freshInquiry = $inquiry->fresh();
        $this->assertSame('NewLast', $freshInquiry->inquirer_last_name);
        $this->assertSame('NewFirst', $freshInquiry->inquirer_first_name);
        $this->assertSame('B', $freshInquiry->inquirer_middle_initial);
        $this->assertSame('female', $freshInquiry->inquirer_gender);
        $this->assertSame('09179999999', $freshInquiry->contact_number);
        $this->assertSame('new@example.com', $freshInquiry->email);
        $this->assertSame('9', $freshInquiry->informant_address_no);
        $this->assertSame('New Ave.', $freshInquiry->informant_address_street);
        $this->assertSame('Solano', $freshInquiry->informant_address_town);
        $this->assertSame('Mabini', $freshInquiry->informant_address_brgy);
    }

    // Contact/email edits on the Existing Client section persist on the
    // renewal payment JSON only — the original Client row is never touched.
    public function test_renew_persists_client_contact_edits_on_payment_not_client(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);
        $originalContact = $contract->client->contact_number;

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'client_contact_numbers' => ['09171234567', '09189998888'],
                'client_emails' => ['a@example.com', 'b@example.com'],
            ]))
            ->assertOk()
            ->assertJsonPath('success', true);

        $payment = Payment::query()->where('contract_id', $contract->id)->firstOrFail();
        // Assert per key: MySQL JSON columns normalize object-key order, so
        // whole-array identity would depend on the database driver.
        $clientContacts = $payment->client_contacts;
        $this->assertSame(['09171234567', '09189998888'], $clientContacts['contact_numbers'] ?? null);
        $this->assertSame(['a@example.com', 'b@example.com'], $clientContacts['emails'] ?? null);

        $client = $contract->client()->first();
        $this->assertSame($originalContact, $client->contact_number, 'original client contact must not change');
    }

    // Additional contact/email entries on informant rows persist inside the payment informants JSON
    public function test_renew_persists_informant_additional_contacts(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'informants' => [[
                    'first_name' => 'Juan',
                    'last_name' => 'Dela Cruz',
                    'contact_number' => '09171112222',
                    'additional_contact_numbers' => ['09183334444', '09195556666'],
                    'email' => 'juan@example.com',
                    'additional_emails' => ['juan.alt@example.com'],
                    'municipality' => 'Solano',
                    'barangay' => 'Centro',
                ]],
            ]))
            ->assertOk()
            ->assertJsonPath('success', true);

        $payment = Payment::query()->where('contract_id', $contract->id)->firstOrFail();
        $informant = $payment->informants[0];
        $this->assertSame('09171112222', $informant['contact_number']);
        $this->assertSame(['09183334444', '09195556666'], $informant['additional_contact_numbers']);
        $this->assertSame('juan@example.com', $informant['email']);
        $this->assertSame(['juan.alt@example.com'], $informant['additional_emails']);
    }

    // Max-3 cap on existing-client contacts mirrors the Inquirer Form
    public function test_renew_rejects_more_than_three_client_contacts(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createImportedContract($plot);

        $this->actingAs($this->rccUser)
            ->postJson("/api/contracts/{$contract->id}/renew", $this->renewPayload([
                'client_contact_numbers' => ['09170000001', '09170000002', '09170000003', '09170000004'],
            ]))
            ->assertStatus(422)
            ->assertJsonValidationErrors('client_contact_numbers');
    }
}
