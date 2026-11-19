<?php

namespace Tests\Feature;

use App\Models\BurialPermit;
use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ContractBurialPermitTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(DatabaseSeeder::class);
    }

    private function cemeteryAdminUser()
    {
        return \App\Models\User::query()->firstOrCreate(
            ['email' => 'cemetery-admin-permit@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-permit',
                'name' => 'Test Cemetery Admin Clerk',
                'password' => 'Admin@123',
                'role' => 'cemetery_admin',
                'is_active' => true,
            ],
        );
    }

    private function createDraftContract(): Contract
    {
        $this->actingAs($this->cemeteryAdminUser());

        $client = Client::create([
            'id' => 'cli-'.Str::random(8),
            'full_name' => 'Juana Santos',
            'contact_number' => '0917'.random_int(1000000, 9999999),
        ]);

        $plot = Plot::create([
            'id' => 'plot-'.Str::random(6),
            'plot_number' => 'L-'.Str::random(4),
            'section' => 'B',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'lat' => 16.5,
            'lng' => 121.17,
            'status' => 'available',
        ]);

        $response = $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
            'deceased_name_new' => 'Maria Dela Cruz',
        ])->assertOk();

        $contract = Contract::find($response->json('data.id'));
        $this->assertNotNull($contract);

        return $contract;
    }

    public function test_issue_burial_permit_assigns_serial_and_advances_status(): void
    {
        $contract = $this->createDraftContract();

        $permit = $this->postJson("/api/contracts/{$contract->id}/burial-permit", [
            'burial_permit_fee' => 150,
        ])
            ->assertStatus(201)
            ->assertJsonPath('success', true)
            ->json('data');

        $this->assertMatchesRegularExpression('/^AF58-[A-Z0-9]{6}$/', $permit['permit_number']);
        $this->assertSame('issued', $permit['status']);
        $this->assertSame('Maria Dela Cruz', $permit['deceased_name']);
        $this->assertEqualsWithDelta(150.0, (float) $permit['burial_permit_fee'], 0.001);
        $this->assertNotNull($permit['issued_at']);

        $this->assertSame(Contract::STATUS_PERMIT_ISSUED, $contract->refresh()->status);
        $this->assertSame(1, BurialPermit::where('contract_id', $contract->id)->count());
    }

    public function test_only_one_burial_permit_per_contract(): void
    {
        $contract = $this->createDraftContract();

        $this->postJson("/api/contracts/{$contract->id}/burial-permit", [])->assertStatus(201);
        $second = $this->postJson("/api/contracts/{$contract->id}/burial-permit", []);

        $second->assertStatus(422);
        $this->assertSame(1, BurialPermit::where('contract_id', $contract->id)->count());
    }

    public function test_show_returns_linked_burial_permit(): void
    {
        $contract = $this->createDraftContract();

        $empty = $this->getJson("/api/contracts/{$contract->id}/burial-permit")->assertOk();
        $this->assertNull($empty->json('data'));

        $issued = $this->postJson("/api/contracts/{$contract->id}/burial-permit", [])->json('data');

        $res = $this->getJson("/api/contracts/{$contract->id}/burial-permit")
            ->assertOk()
            ->json('data');

        $this->assertSame($issued['id'], $res['id']);
        $this->assertSame($issued['permit_number'], $res['permit_number']);
    }
}
