<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class DeceasedRecordDirectPlotTest extends TestCase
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
            'id' => 'plot-direct-'.Str::random(6),
            'plot_number' => 'DIRECT-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 2,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function contract(Plot $plot, array $overrides = []): Contract
    {
        $client = Client::create([
            'id' => 'cli-direct-'.Str::random(6),
            'full_name' => 'Direct Plot Test Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ]);

        return Contract::create(array_merge([
            'id' => 'ctr-direct-'.Str::random(6),
            'contract_number' => 'HMC-DIRECT-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => 'active',
            'amount_paid' => 0,
            'balance_remaining' => 15000,
        ], $overrides));
    }

    private function directRecord(Plot $plot, array $overrides = []): DeceasedRecord
    {
        return DeceasedRecord::create(array_merge([
            'id' => 'dr-'.Str::uuid(),
            'full_name' => 'Unknown male, body #47',
            'plot_id' => $plot->id,
        ], $overrides));
    }

    public function test_store_accepts_plot_id_without_contract(): void
    {
        $user = $this->user();
        $plot = $this->plot();

        $res = $this->actingAs($user)->postJson('/api/deceased-records', [
            'full_name' => 'Unknown male',
            'plot_id' => $plot->id,
        ])->assertOk();

        $this->assertNull($res->json('data.contract_id'));
        $this->assertSame($plot->id, $res->json('data.plot_id'));
        $this->assertSame('missing', $res->json('data.data_status'));
    }

    public function test_store_with_contract_id_auto_fills_plot_id(): void
    {
        $user = $this->user();
        $plot = $this->plot();
        $contract = $this->contract($plot);

        $res = $this->actingAs($user)->postJson('/api/deceased-records', [
            'full_name' => 'Juan',
            'contract_id' => $contract->id,
        ])->assertOk();

        $this->assertSame($contract->id, $res->json('data.contract_id'));
        $this->assertSame($contract->plot_id, $res->json('data.plot_id'));
    }

    public function test_plot_with_direct_deceased_shows_occupied(): void
    {
        $plot = $this->plot();
        $this->directRecord($plot);

        $plot->refresh();

        $this->assertSame('occupied', $plot->computed_status);
        $this->assertTrue($plot->has_direct_deceased);
        $this->assertCount(1, $plot->direct_deceased_records);
    }

    public function test_plot_without_contract_or_deceased_shows_available(): void
    {
        $plot = $this->plot();

        $this->assertSame('available', $plot->computed_status);
        $this->assertFalse($plot->has_direct_deceased);
        $this->assertSame([], $plot->direct_deceased_records);
    }

    public function test_deleting_plot_nulls_deceased_plot_id(): void
    {
        $plot = $this->plot();
        $record = $this->directRecord($plot);

        $plot->forceDelete();

        $this->assertNull(
            DB::table('deceased_records')->where('id', $record->id)->value('plot_id')
        );
    }

    public function test_public_search_includes_direct_linked_deceased(): void
    {
        $plot = $this->plot();
        $this->directRecord($plot, ['full_name' => 'Unknown male']);

        // Phase 10 (docs/automatic-plot-matching-implementation.md): the
        // guest LIST response is the lightweight marker projection and no
        // longer carries direct_deceased_records at all (that per-row
        // relation is exactly what made the old list N+1-prone) — status
        // alone still has to be correct there, computed from the SQL
        // aggregate instead. The deceased record itself is a guest's
        // on-demand DETAIL fetch, same as a contract-linked one.
        $listRes = $this->getJson('/api/plots')->assertOk();
        $listItem = collect($listRes->json('data'))->firstWhere('id', $plot->id);
        $this->assertNotNull($listItem);
        $this->assertSame('occupied', $listItem['computed_status']);
        $this->assertArrayNotHasKey('direct_deceased_records', $listItem);

        $detailRes = $this->getJson("/api/plots/{$plot->id}")->assertOk();
        $this->assertSame('Unknown male', $detailRes->json('data.direct_deceased_records.0.full_name'));
    }
}
