<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class PlotContractStatusSyncTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(DatabaseSeeder::class);
    }

    private function createClient(): Client
    {
        return Client::create([
            'id' => 'cli-sync-1',
            'full_name' => 'Sync Test Client',
            'contact_number' => '09170000099',
        ]);
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-sync-'.Str::random(6),
            'plot_number' => 'SYN-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'lat' => 16.5,
            'lng' => 121.17,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    // ── Task 1: Soft delete preserves contracts ──────────────────────────

    public function test_plot_has_soft_deletes(): void
    {
        $plot = $this->createPlot();
        $plotId = $plot->id;

        $plot->delete();

        $this->assertSoftDeleted('plots', ['id' => $plotId]);
        // fresh() excludes trashed; use withTrashed to find it
        $this->assertNull(Plot::find($plotId));
        $this->assertNotNull(Plot::withTrashed()->find($plotId));
    }

    public function test_soft_deleted_plot_can_be_found_with_trashed(): void
    {
        $plot = $this->createPlot();
        $plot->delete();

        $found = Plot::withTrashed()->find($plot->id);
        $this->assertNotNull($found);
        $this->assertTrue($found->trashed());
    }

    public function test_contract_plot_id_becomes_null_on_hard_delete(): void
    {
        $plot = $this->createPlot();
        $client = $this->createClient();

        $contract = Contract::create([
            'id' => 'ctr-sync-'.Str::random(6),
            'contract_number' => 'HMC-SYNC-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => $plot->price ?? 15000,
            'payment_type' => 'installment',
            'status' => 'draft',
            'amount_paid' => 0,
            'balance_remaining' => $plot->price ?? 15000,
        ]);

        $this->assertDatabaseHas('contracts', ['id' => $contract->id, 'plot_id' => $plot->id]);

        // Hard-delete the plot (bypassing soft delete for FK test)
        Plot::withTrashed()->where('id', $plot->id)->forceDelete();

        // Contract should still exist with plot_id set to null (SET NULL FK)
        $this->assertDatabaseHas('contracts', ['id' => $contract->id]);
        $this->assertNull($contract->fresh()->plot_id);
    }

    // ── Task 2: Derived status from contract state ──────────────────────

    public function test_plot_status_defaults_to_available(): void
    {
        $plot = $this->createPlot();
        $this->assertSame('available', $plot->status);
    }

    public function test_plot_observer_derives_available_with_no_contracts(): void
    {
        $plot = $this->createPlot(['status' => 'occupied']);

        // Save the plot — observer sees no active contracts → available
        $plot->save();

        $this->assertSame('available', $plot->fresh()->status);
    }

    public function test_contract_plot_id_linkage(): void
    {
        $plot = $this->createPlot();
        $client = $this->createClient();

        $contract = Contract::create([
            'id' => 'ctr-link-'.Str::random(6),
            'contract_number' => 'HMC-LINK-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => $plot->price ?? 15000,
            'payment_type' => 'installment',
            'status' => 'approved',
            'amount_paid' => 0,
            'balance_remaining' => $plot->price ?? 15000,
        ]);

        $this->assertSame($plot->id, $contract->fresh()->plot_id);
        $this->assertTrue($plot->contracts()->where('id', $contract->id)->exists());
    }

    // ── Task 3: Status enum simplified ──────────────────────────────────

    public function test_plot_accepts_available_and_occupied_status(): void
    {
        $plot1 = $this->createPlot(['status' => 'available', 'capacity' => 2]);
        $this->assertSame('available', $plot1->status);

        // A plot with an active contract gets occupied via the observer.
        $client = $this->createClient();
        $contract = Contract::create([
            'id' => 'ctr-status-test-'.Str::random(6),
            'contract_number' => 'HMC-STATUS-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot1->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'installment',
            'status' => 'approved',
            'amount_paid' => 0,
            'balance_remaining' => 15000,
        ]);

        $plot1->save();
        $this->assertSame('occupied', $plot1->fresh()->status);
    }

    // ── Task 4: Observer doesn't recurse ────────────────────────────────

    public function test_plot_observer_does_not_recurse_on_save(): void
    {
        $plot = $this->createPlot(['status' => 'available']);

        // Save the plot multiple times — should not cause infinite recursion
        $plot->save();
        $plot->save();
        $plot->fresh()->save();

        $this->assertSame('available', $plot->fresh()->status);
    }

    public function test_soft_delete_and_restore_round_trip(): void
    {
        $plot = $this->createPlot(['plot_number' => 'ROUND-01']);
        $client = $this->createClient();

        $contract = Contract::create([
            'id' => 'ctr-round-'.Str::random(6),
            'contract_number' => 'HMC-ROUND-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => $plot->price ?? 15000,
            'payment_type' => 'installment',
            'status' => 'approved',
            'amount_paid' => 0,
            'balance_remaining' => $plot->price ?? 15000,
        ]);

        // Soft-delete the plot — FK does NOT trigger SET NULL (row still exists)
        $plot->delete();
        $this->assertSoftDeleted('plots', ['id' => $plot->id]);
        $this->assertSame($plot->id, $contract->fresh()->plot_id);

        // Restore the plot — contract still has its plot_id
        $plot->restore();
        $this->assertNotNull(Plot::withTrashed()->find($plot->id));
        $this->assertFalse($plot->fresh()->trashed());
        $this->assertSame($plot->id, $contract->fresh()->plot_id);
    }
}
