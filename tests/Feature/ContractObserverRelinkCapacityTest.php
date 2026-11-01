<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * ContractObserver::relinkByPlotNumber() (matches an active-lease contract's
 * space_number against a plot's plot_number when plot_id is null) previously
 * had no capacity guard, unlike LegacyPlotMatcher/PlotMatchingService/
 * AssignPlotController — see docs/automatic-plot-matching-implementation.md
 * §0.3 point 2. Pins the fix: it must not over-fill a plot.
 */
class ContractObserverRelinkCapacityTest extends TestCase
{
    use RefreshDatabase;

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-rl-'.Str::random(6),
            'plot_number' => 'RL-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 1,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createClient(): Client
    {
        return Client::create([
            'id' => 'cli-rl-'.Str::random(6),
            'full_name' => 'Relink Capacity Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ]);
    }

    public function test_relink_by_plot_number_respects_capacity(): void
    {
        $plot = $this->createPlot(['plot_number' => 'SPC-1', 'capacity' => 1]);

        $first = Contract::create([
            'id' => 'ctr-rl-1',
            'contract_number' => 'HMC-RL-0001',
            'client_id' => $this->createClient()->id,
            'plot_id' => null,
            'space_number' => 'SPC-1-01',
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_APPROVED,
            'amount_paid' => 15000,
            'balance_remaining' => 0,
        ]);

        $first->refresh();
        $this->assertSame($plot->id, $first->plot_id, 'First active-lease contract should relink by space_number');

        $second = Contract::create([
            'id' => 'ctr-rl-2',
            'contract_number' => 'HMC-RL-0002',
            'client_id' => $this->createClient()->id,
            'plot_id' => null,
            'space_number' => 'SPC-1-02',
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_APPROVED,
            'amount_paid' => 15000,
            'balance_remaining' => 0,
        ]);

        $second->refresh();
        $this->assertNull($second->plot_id, 'A plot already at capacity must not be relinked a second time');
    }
}
