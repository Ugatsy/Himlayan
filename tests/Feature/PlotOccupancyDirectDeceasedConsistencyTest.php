<?php

namespace Tests\Feature;

use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Services\PlotOccupancyService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Pins Phase 2 of docs/automatic-plot-matching-implementation.md: a plot with
 * zero qualifying contracts but a direct (contract-less) deceased record must
 * read "occupied" everywhere — the PHP accessor, the SQL status scope, the
 * Reports occupancy endpoint, and the cached plots.status column — not just
 * on the public map as before this phase.
 */
class PlotOccupancyDirectDeceasedConsistencyTest extends TestCase
{
    use RefreshDatabase;

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-dd-'.Str::random(6),
            'plot_number' => 'DD-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    public function test_direct_deceased_record_makes_plot_occupied_everywhere(): void
    {
        $plot = $this->createPlot();
        $this->assertSame('available', $plot->fresh()->status);

        $record = DeceasedRecord::create([
            'id' => 'dr-dd-'.Str::random(6),
            'full_name' => 'Direct Deceased Test',
            'plot_id' => $plot->id,
            'contract_id' => null,
        ]);

        $plot->refresh();

        // 1. PHP accessor (public API / map).
        $this->assertSame('occupied', $plot->computed_status);

        // 2. Cached column, kept in sync by DeceasedRecordObserver.
        $this->assertSame('occupied', $plot->status);

        // 3. SQL scope (bulk filters / reports).
        $this->assertTrue(Plot::query()->whereKey($plot->id)->whereOccupied()->exists());
        $this->assertFalse(Plot::query()->whereKey($plot->id)->whereAvailable()->exists());

        // 4. Summary helper used by future UI.
        $summary = PlotOccupancyService::summary($plot);
        $this->assertSame('occupied', $summary['computed_status']);
        $this->assertSame(1, $summary['deceased_count']);
        $this->assertSame(0, $summary['qualifying_contract_count']);

        $record->delete();
        $plot->refresh();

        $this->assertSame('available', $plot->computed_status);
        $this->assertSame('available', $plot->status);
    }

    public function test_direct_deceased_counts_as_a_real_capacity_slot(): void
    {
        $plot = $this->createPlot(['capacity' => 1]);

        DeceasedRecord::create([
            'id' => 'dr-dd2-'.Str::random(6),
            'full_name' => 'Direct Deceased Capacity Test',
            'plot_id' => $plot->id,
            'contract_id' => null,
        ]);

        $plot->refresh();

        // capacity=1 with one direct deceased record and zero contracts is
        // "full" — it is a real, unpapered physical interment and occupies
        // exactly one space, the same as a qualifying contract would
        // (PlotOccupancyService::usedCapacity()).
        $this->assertSame('full', $plot->computed_status);
        $this->assertSame(1, $plot->occupant_count);
        $this->assertSame(0, $plot->remaining_capacity);
        $this->assertTrue(Plot::query()->whereKey($plot->id)->whereFull()->exists());
        $this->assertFalse(Plot::query()->whereKey($plot->id)->whereOccupied()->exists());

        $summary = PlotOccupancyService::summary($plot);
        $this->assertSame(1, $summary['used_capacity']);
        $this->assertSame(0, $summary['remaining_capacity']);
        $this->assertSame('full', $summary['computed_status']);
    }

    public function test_direct_deceased_plus_qualifying_contracts_sum_correctly(): void
    {
        // Mixed plot: one qualifying contract and one unrelated direct
        // deceased record both use a space — neither is double-counted
        // against the other.
        $plot = $this->createPlot(['capacity' => 5]);

        \App\Models\Contract::create([
            'id' => 'ctr-dd-mix-1',
            'contract_number' => 'HMC-DD-MIX-0001',
            'client_id' => \App\Models\Client::create([
                'id' => 'cli-dd-mix-1',
                'full_name' => 'Mix Test Client',
                'contact_number' => '0917000'.random_int(10000, 99999),
            ])->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => \App\Models\Contract::STATUS_APPROVED,
            'amount_paid' => 15000,
            'balance_remaining' => 0,
        ]);

        DeceasedRecord::create([
            'id' => 'dr-dd-mix-1',
            'full_name' => 'Mix Test Direct Deceased',
            'plot_id' => $plot->id,
            'contract_id' => null,
        ]);

        $plot->refresh();

        $this->assertSame(2, $plot->occupant_count);
        $this->assertSame(3, $plot->remaining_capacity);
        $this->assertSame('occupied', $plot->computed_status);
    }

    public function test_moving_a_direct_deceased_record_recomputes_both_plots(): void
    {
        $oldPlot = $this->createPlot(['plot_number' => 'DD-OLD']);
        $newPlot = $this->createPlot(['plot_number' => 'DD-NEW']);

        $record = DeceasedRecord::create([
            'id' => 'dr-dd3-'.Str::random(6),
            'full_name' => 'Moving Deceased Test',
            'plot_id' => $oldPlot->id,
            'contract_id' => null,
        ]);

        $oldPlot->refresh();
        $this->assertSame('occupied', $oldPlot->status);

        $record->update(['plot_id' => $newPlot->id]);

        $this->assertSame('available', $oldPlot->refresh()->status);
        $this->assertSame('occupied', $newPlot->refresh()->status);
    }
}
