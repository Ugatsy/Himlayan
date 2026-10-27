<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Inquiry;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class DeceasedRecordSearchAndLinkTest extends TestCase
{
    use RefreshDatabase;

    private function user(): User
    {
        return User::factory()->create([
            'role' => 'super_admin',
            'email_verified_at' => now(),
            'password' => Hash::make('password'),
        ]);
    }

    private function plot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-dr-'.Str::random(6),
            'plot_number' => 'DR-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 2,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function client(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-dr-'.Str::random(6),
            'full_name' => 'Deceased Test Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ], $overrides));
    }

    private function contract(Plot $plot, array $overrides = []): Contract
    {
        $client = $this->client();
        return Contract::create(array_merge([
            'id' => 'ctr-dr-'.Str::random(6),
            'contract_number' => 'HMC-DR-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => 'draft',
            'amount_paid' => 0,
            'balance_remaining' => 15000,
        ], $overrides));
    }

    private function deceased(array $overrides = []): DeceasedRecord
    {
        return DeceasedRecord::create(array_merge([
            'id' => 'dr-'.Str::uuid(),
            'full_name' => 'Deceased Test Person',
        ], $overrides));
    }

    public function test_blank_search_returns_empty_list(): void
    {
        $user = $this->user();

        $this->actingAs($user)->getJson('/api/deceased-records/search')
            ->assertOk()
            ->assertJsonPath('data', []);

        $this->actingAs($user)->getJson('/api/deceased-records/search?q=')
            ->assertOk()
            ->assertJsonPath('data', []);
    }

    public function test_search_matches_name_contract_client_plot_and_inquiry(): void
    {
        $user = $this->user();

        $plot = $this->plot(['plot_number' => 'A-42']);
        $client = $this->client(['full_name' => 'Maria Santos']);
        $contract = $this->contract($plot, [
            'client_id' => $client->id,
            'contract_number' => 'HMC-SEARCH-1',
            'status' => 'approved',
        ]);
        $linked = $this->deceased(['full_name' => 'Juan Dela Cruz', 'contract_id' => $contract->id]);

        $inquiry = Inquiry::create([
            'id' => 'inq-'.Str::random(6),
            'full_name' => 'Inquiry Only Person',
            'inquiry_date' => now()->toDateString(),
        ]);
        $viaInquiry = $this->deceased(['full_name' => 'Pedro Luna', 'inquiry_id' => $inquiry->id]);

        $plain = $this->deceased(['full_name' => 'Solo Searchable']);

        $res = $this->actingAs($user)->getJson('/api/deceased-records/search?q=juan')->assertOk();
        $this->assertSame(1, count($res->json('data')));
        $this->assertSame($linked->id, $res->json('data.0.id'));

        $res = $this->actingAs($user)->getJson('/api/deceased-records/search?q=HMC-SEARCH-1')->assertOk();
        $this->assertSame(1, count($res->json('data')));
        $this->assertSame($linked->id, $res->json('data.0.id'));

        $res = $this->actingAs($user)->getJson('/api/deceased-records/search?q=Maria Santos')->assertOk();
        $this->assertSame(1, count($res->json('data')));
        $this->assertSame($linked->id, $res->json('data.0.id'));

        $res = $this->actingAs($user)->getJson('/api/deceased-records/search?q=A-42')->assertOk();
        $this->assertSame(1, count($res->json('data')));
        $this->assertSame($linked->id, $res->json('data.0.id'));

        $res = $this->actingAs($user)->getJson('/api/deceased-records/search?q=Inquiry Only Person')->assertOk();
        $this->assertSame(1, count($res->json('data')));
        $this->assertSame($viaInquiry->id, $res->json('data.0.id'));

        $res = $this->actingAs($user)->getJson('/api/deceased-records/search?q=Solo Searchable')->assertOk();
        $this->assertSame(1, count($res->json('data')));
        $this->assertSame($plain->id, $res->json('data.0.id'));
    }

    public function test_store_rejects_link_to_full_plot(): void
    {
        $user = $this->user();

        $plot = $this->plot(['capacity' => 1]);
        $contract = $this->contract($plot, ['status' => 'approved']);

        $this->assertSame(0, $plot->fresh()->remaining_capacity);

        $this->actingAs($user)->postJson('/api/deceased-records', [
            'full_name' => 'No Room',
            'contract_id' => $contract->id,
        ])->assertStatus(422)
            ->assertJsonPath('code', 'PLOT_FULL');
    }

    public function test_link_to_contract_succeeds_and_rejects_full_plot(): void
    {
        $user = $this->user();

        $fullPlot = $this->plot(['capacity' => 1]);
        $fullContract = $this->contract($fullPlot, ['status' => 'approved']);
        $this->assertSame(0, $fullPlot->fresh()->remaining_capacity);

        $record = $this->deceased(['full_name' => 'Unlinked Person']);
        $this->actingAs($user)
            ->postJson("/api/deceased-records/{$record->id}/link-to-contract", [
                'contract_id' => $fullContract->id,
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'PLOT_FULL');

        $roomyPlot = $this->plot(['capacity' => 2]);
        $roomyContract = $this->contract($roomyPlot, ['status' => 'approved']);
        $this->assertGreaterThan(0, $roomyPlot->fresh()->remaining_capacity);

        $record2 = $this->deceased(['full_name' => 'Linkable Person']);
        $this->actingAs($user)
            ->postJson("/api/deceased-records/{$record2->id}/link-to-contract", [
                'contract_id' => $roomyContract->id,
            ])
            ->assertOk()
            ->assertJsonPath('data.contract_id', $roomyContract->id);

        $this->actingAs($user)
            ->postJson("/api/deceased-records/{$record2->id}/link-to-contract", [
                'contract_id' => $roomyContract->id,
            ])
            ->assertOk();
    }

    public function test_mutations_write_audit_rows(): void
    {
        $user = $this->user();

        $create = $this->actingAs($user)->postJson('/api/deceased-records', [
            'full_name' => 'Audit Deceased',
        ])->assertOk();
        $id = $create->json('data.id');

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'CREATE_DECEASED_RECORD',
            'module' => 'Records',
        ]);

        $this->actingAs($user)->putJson("/api/deceased-records/{$id}", [
            'first_name' => 'Audit',
            'last_name' => 'Deceased',
            'date_of_birth' => '1980-01-01',
            'date_of_death' => '2026-01-01',
        ])->assertOk();

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'UPDATE_DECEASED_RECORD',
            'module' => 'Records',
        ]);

        $plot = $this->plot(['capacity' => 2]);
        $contract = $this->contract($plot, ['status' => 'approved']);
        $this->actingAs($user)->postJson("/api/deceased-records/{$id}/link-to-contract", [
            'contract_id' => $contract->id,
        ])->assertOk();

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'LINK_DECEASED_RECORD',
            'module' => 'Records',
        ]);

        $this->actingAs($user)->deleteJson("/api/deceased-records/{$id}")->assertOk();

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'DELETE_DECEASED_RECORD',
            'module' => 'Records',
        ]);
    }
}
