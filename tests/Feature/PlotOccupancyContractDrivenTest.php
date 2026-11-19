<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use App\Services\FeatureService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class PlotOccupancyContractDrivenTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
    }

    private function createClient(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-occ-'.Str::random(6),
            'full_name' => 'Occupancy Test Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ], $overrides));
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-occ-'.Str::random(6),
            'plot_number' => 'OCC-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createContract(Plot $plot, array $overrides = []): Contract
    {
        $client = $this->createClient();
        $contract = Contract::create(array_merge([
            'id' => 'ctr-occ-'.Str::random(6),
            'contract_number' => 'HMC-OCC-'.random_int(1000, 9999),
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

        return $contract;
    }

    private function actingAsCemeteryAdmin(): User
    {
        $this->seed(DatabaseSeeder::class);
        FeatureService::forget();

        $user = User::query()->firstOrCreate(
            ['email' => 'cemetery-admin-occ@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-occ',
                'name' => 'Test Cemetery Admin Occupancy',
                'password' => 'Admin@123',
                'role' => 'cemetery_admin',
                'is_active' => true,
            ],
        );

        $this->actingAs($user);

        return $user;
    }

    // ── Core occupancy lifecycle ───────────────────────────────────────

    public function test_empty_plot_is_available(): void
    {
        $plot = $this->createPlot();

        $this->assertSame('available', $plot->status);
        $this->assertSame(0, $plot->occupant_count);
        $this->assertSame(5, $plot->remaining_capacity);
    }

    public function test_one_active_contract_makes_plot_occupied(): void
    {
        $plot = $this->createPlot();
        $this->createContract($plot, ['status' => 'approved']);

        $plot->refresh();

        $this->assertSame('occupied', $plot->status);
        $this->assertSame(1, $plot->occupant_count);
        $this->assertSame(4, $plot->remaining_capacity);
    }

    public function test_draft_contract_does_not_occupy_plot(): void
    {
        $plot = $this->createPlot();
        $this->createContract($plot, ['status' => 'draft']);

        $plot->refresh();

        $this->assertSame('available', $plot->status);
        $this->assertSame(0, $plot->occupant_count);
    }

    public function test_cancelled_contract_does_not_occupy_plot(): void
    {
        $plot = $this->createPlot();
        $this->createContract($plot, ['status' => 'cancelled']);

        $plot->refresh();

        $this->assertSame('available', $plot->status);
        $this->assertSame(0, $plot->occupant_count);
    }

    public function test_three_active_contracts_on_5_capacity_plot(): void
    {
        $plot = $this->createPlot(['capacity' => 5]);

        for ($i = 0; $i < 3; $i++) {
            $this->createContract($plot, ['status' => 'approved']);
        }

        $plot->refresh();

        $this->assertSame('occupied', $plot->status);
        $this->assertSame(3, $plot->occupant_count);
        $this->assertSame(2, $plot->remaining_capacity);
    }

    public function test_full_capacity_makes_plot_full(): void
    {
        $plot = $this->createPlot(['capacity' => 5]);

        for ($i = 0; $i < 5; $i++) {
            $this->createContract($plot, ['status' => 'approved']);
        }

        $plot->refresh();

        $this->assertSame('full', $plot->status);
        $this->assertSame(5, $plot->occupant_count);
        $this->assertSame(0, $plot->remaining_capacity);
    }

    public function test_canceling_one_of_full_makes_plot_occupied(): void
    {
        $plot = $this->createPlot(['capacity' => 5]);
        $contracts = [];

        for ($i = 0; $i < 5; $i++) {
            $contracts[] = $this->createContract($plot, ['status' => 'approved']);
        }

        $plot->refresh();
        $this->assertSame('full', $plot->status);

        // Cancel one contract
        $contracts[2]->update(['status' => 'cancelled']);

        $plot->refresh();
        $this->assertSame('occupied', $plot->status);
        $this->assertSame(4, $plot->occupant_count);
        $this->assertSame(1, $plot->remaining_capacity);
    }

    public function test_cancelling_all_contracts_makes_plot_available(): void
    {
        $plot = $this->createPlot(['capacity' => 3]);
        $contracts = [];

        for ($i = 0; $i < 3; $i++) {
            $contracts[] = $this->createContract($plot, ['status' => 'approved']);
        }

        $plot->refresh();
        $this->assertSame('full', $plot->status);

        foreach ($contracts as $contract) {
            $contract->update(['status' => 'cancelled']);
        }

        $plot->refresh();
        $this->assertSame('available', $plot->status);
        $this->assertSame(0, $plot->occupant_count);
    }

    // ── Computed occupants list ────────────────────────────────────────

    public function test_occupants_list_shows_names_and_available_slots(): void
    {
        $plot = $this->createPlot(['capacity' => 3]);

        $c1 = $this->createContract($plot, ['status' => 'approved']);
        DeceasedRecord::create([
            'id' => 'dr-'.Str::uuid(),
            'full_name' => 'Juan Dela Cruz',
            'contract_id' => $c1->id,
        ]);

        $c2 = $this->createContract($plot, ['status' => 'approved']);
        DeceasedRecord::create([
            'id' => 'dr-'.Str::uuid(),
            'full_name' => 'Maria Santos',
            'contract_id' => $c2->id,
        ]);

        $plot->refresh();
        $occupants = $plot->occupants_list;

        $this->assertCount(3, $occupants);
        // occupyingContracts() has no ORDER BY, so contract order is
        // driver-dependent (SQLite: insertion order, MySQL: engine order) —
        // match by contract_id instead of position. "Available" rows are
        // appended last in PHP, so index 2 is deterministic.
        $byContract = collect($occupants)->keyBy('contract_id');
        $this->assertSame('Juan Dela Cruz', $byContract[$c1->id]['label']);
        $this->assertSame($c1->id, $byContract[$c1->id]['contract_id']);
        $this->assertSame('Maria Santos', $byContract[$c2->id]['label']);
        $this->assertSame('Available', $occupants[2]['label']);
        $this->assertArrayNotHasKey('contract_id', $occupants[2]);
    }

    // ── Server-side capacity enforcement ───────────────────────────────

    public function test_contract_store_rejects_full_plot(): void
    {
        $this->actingAsCemeteryAdmin();

        $plot = $this->createPlot(['capacity' => 1]);
        $this->createContract($plot, ['status' => 'approved']);

        $client = $this->createClient();
        $res = $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
        ]);

        $res->assertStatus(422)->assertJsonPath('code', 'PLOT_UNAVAILABLE');
    }

    public function test_contract_update_rejects_full_replacement_plot(): void
    {
        $this->actingAsCemeteryAdmin();

        $plot1 = $this->createPlot(['plot_number' => 'SRC-1', 'capacity' => 1]);
        $plot2 = $this->createPlot(['plot_number' => 'DST-1', 'capacity' => 1]);

        // Fill plot2
        $this->createContract($plot2, ['status' => 'approved']);

        // Create contract on plot1
        $contract = $this->createContract($plot1, ['status' => 'draft']);

        $res = $this->putJson("/api/contracts/{$contract->id}", [
            'plot_id' => $plot2->id,
        ]);

        $res->assertStatus(422)->assertJsonPath('code', 'PLOT_UNAVAILABLE');
    }

    public function test_contract_store_cannot_overbook_a_direct_historical_interment(): void
    {
        $this->actingAsCemeteryAdmin();
        $plot = $this->createPlot(['capacity' => 1]);
        DeceasedRecord::create(['id' => 'dr-direct-store-capacity', 'full_name' => 'Existing Interment', 'plot_id' => $plot->id]);
        $this->assertSame(0, $plot->free_slots);
        $this->postJson('/api/contracts', [
            'client_id' => $this->createClient()->id, 'plot_id' => $plot->id, 'contract_type' => 'new',
        ])->assertStatus(422)->assertJsonPath('code', 'PLOT_UNAVAILABLE');
        $this->assertSame(0, $plot->contracts()->count());
    }

    public function test_contract_reassignment_cannot_overbook_an_unconfirmed_direct_import(): void
    {
        $this->actingAsCemeteryAdmin();
        $source = $this->createPlot();
        $target = $this->createPlot(['capacity' => 1]);
        $contract = $this->createContract($source);
        DeceasedRecord::create([
            'id' => 'dr-direct-update-capacity', 'full_name' => 'Pending Imported Interment',
            'plot_id' => $target->id, 'import_batch_id' => 'legacy-batch', 'historical_occupancy_confirmed' => false,
        ]);
        $this->assertSame('available', $target->computed_status);
        $this->putJson('/api/contracts/'.$contract->id, ['plot_id' => $target->id])
            ->assertStatus(422)->assertJsonPath('code', 'PLOT_UNAVAILABLE');
        $this->assertSame($source->id, $contract->refresh()->plot_id);
    }

    // ── Plot status observer integration ───────────────────────────────

    public function test_plot_observer_computes_status_on_save(): void
    {
        $plot = $this->createPlot(['status' => 'occupied']);

        // No contracts → observer should set available
        $plot->save();
        $this->assertSame('available', $plot->fresh()->status);
    }

    public function test_contract_observer_updates_plot_on_status_change(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract($plot, ['status' => 'draft']);

        $plot->refresh();
        $this->assertSame('available', $plot->status);

        // Approve the contract
        $contract->update(['status' => 'approved']);
        $plot->refresh();
        $this->assertSame('occupied', $plot->status);

        // Cancel the contract
        $contract->update(['status' => 'cancelled']);
        $plot->refresh();
        $this->assertSame('available', $plot->status);
    }

    public function test_contract_observer_recomputes_both_plots_on_plot_reassignment(): void
    {
        $oldPlot = $this->createPlot(['plot_number' => 'OLD-1', 'capacity' => 1]);
        $newPlot = $this->createPlot(['plot_number' => 'NEW-1', 'capacity' => 1]);

        $contract = $this->createContract($oldPlot, ['status' => 'approved']);

        $oldPlot->refresh();
        $newPlot->refresh();
        // At full capacity (1 of 1) the derived status is "full", not
        // "occupied".
        $this->assertSame('full', $oldPlot->status);
        $this->assertSame('available', $newPlot->status);

        // Reassign to new plot
        $contract->update(['plot_id' => $newPlot->id]);

        $oldPlot->refresh();
        $newPlot->refresh();
        $this->assertSame('available', $oldPlot->status);
        $this->assertSame('full', $newPlot->status);
    }

    public function test_deleting_contract_frees_plot(): void
    {
        $plot = $this->createPlot(['capacity' => 1]);
        $contract = $this->createContract($plot, ['status' => 'approved']);

        $plot->refresh();
        $this->assertSame('full', $plot->status);

        $contract->delete();

        $plot->refresh();
        $this->assertSame('available', $plot->status);
    }

    public function test_plot_exposes_held_contracts_separately_from_occupying(): void
    {
        $plot = $this->createPlot(['capacity' => 2]);
        $draft = $this->createContract($plot, ['status' => Contract::STATUS_DRAFT]);
        $active = $this->createContract($plot, ['status' => Contract::STATUS_APPROVED]);

        $plot = $plot->fresh();
        $held = $plot->held_contracts;
        $occupying = $plot->occupying_contracts;

        $heldIds = array_column($held, 'id');
        $occIds = array_column($occupying, 'id');

        $this->assertContains($draft->id, $heldIds);
        $this->assertNotContains($draft->id, $occIds);
        $this->assertContains($active->id, $occIds);
        $this->assertNotContains($active->id, $heldIds);
    }
}
