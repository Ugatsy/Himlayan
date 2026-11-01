<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Services\PlotOccupancyService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Task 1 of docs/automatic-plot-matching-implementation.md (revised in the
 * second follow-up session): an imported contract that the automatic
 * matchers deliberately leave in `draft` forever counts toward occupancy
 * only when BOTH (a) it is explicitly flagged
 * `historical_occupancy_confirmed` — set only via an explicit
 * `historical_occupancy_register` import request flag, never inferred —
 * AND (b) it has a confirmed (past) date of death. A past death date ALONE
 * is not sufficient: an ordinary contract/rental ledger row can carry an
 * incidental death date unrelated to burial location. A brand-new
 * (non-imported) draft never counts regardless of either flag.
 */
class HistoricalOccupancyTest extends TestCase
{
    use RefreshDatabase;

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-hist-'.Str::random(6),
            'plot_number' => 'HIST-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createClient(): Client
    {
        return Client::create([
            'id' => 'cli-hist-'.Str::random(6),
            'full_name' => 'Historical Occupancy Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ]);
    }

    /**
     * Defaults to import_batch_id set but historical_occupancy_confirmed
     * false — i.e. "an ordinary imported contract/rental ledger row",
     * deliberately NOT the confirmed-register case, so every test must opt
     * in explicitly to the stronger claim.
     */
    private function createDraftImportedContract(Plot $plot, array $overrides = []): Contract
    {
        return Contract::create(array_merge([
            'id' => 'ctr-hist-'.Str::random(6),
            'contract_number' => 'HMC-HIST-'.random_int(1000, 9999),
            'client_id' => $this->createClient()->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_DRAFT,
            'amount_paid' => 0,
            'balance_remaining' => 15000,
            'import_batch_id' => 'imp-hist-'.Str::random(6),
            'historical_occupancy_confirmed' => false,
        ], $overrides));
    }

    public function test_cached_status_tracks_contract_verification_and_unlinking(): void
    {
        $plot = $this->createPlot(['capacity' => 1]);
        $contract = $this->createDraftImportedContract($plot, ['died_on_old' => '2000-01-01']);
        $contract->update(['historical_occupancy_confirmed' => true]);
        $this->assertSame('full', $plot->refresh()->status);
        $contract->update(['plot_id' => null]);
        $this->assertSame('available', $plot->refresh()->status);
    }

    public function test_cached_status_tracks_direct_verification_changes(): void
    {
        $plot = $this->createPlot(['capacity' => 1]);
        $record = DeceasedRecord::create([
            'id' => 'dr-verification-cache', 'full_name' => 'Historical Record',
            'plot_id' => $plot->id, 'import_batch_id' => 'legacy-register',
            'historical_occupancy_confirmed' => false,
        ]);
        $this->assertSame('available', $plot->refresh()->status);
        $record->update(['historical_occupancy_confirmed' => true]);
        $this->assertSame('full', $plot->refresh()->status);
        $record->update(['historical_occupancy_confirmed' => false]);
        $this->assertSame('available', $plot->refresh()->status);
    }

    public function test_cached_status_tracks_contract_death_record_without_a_direct_plot_link(): void
    {
        $plot = $this->createPlot(['capacity' => 1]);
        $contract = $this->createDraftImportedContract($plot, ['historical_occupancy_confirmed' => true]);
        $record = DeceasedRecord::create([
            'id' => 'dr-death-cache', 'full_name' => 'Historical Contract Record',
            'contract_id' => $contract->id, 'date_of_death' => '2000-01-01',
        ]);
        $this->assertSame('full', $plot->refresh()->status);
        $record->update(['date_of_death' => now()->addYear()->toDateString()]);
        $this->assertSame('available', $plot->refresh()->status);
        $record->update(['date_of_death' => '2000-01-01']);
        $this->assertSame('full', $plot->refresh()->status);
        $record->delete();
        $this->assertSame('available', $plot->refresh()->status);
    }

    public function test_confirmed_register_contract_with_past_death_date_is_full(): void
    {
        $plot = $this->createPlot(['capacity' => 1]);
        $contract = $this->createDraftImportedContract($plot, [
            'historical_occupancy_confirmed' => true,
            'died_on_old' => now()->subYears(10)->toDateString(),
        ]);

        $plot->refresh();

        // 1. PHP accessor / map.
        $this->assertSame('full', $plot->computed_status);
        $this->assertSame(1, $plot->occupant_count);
        $this->assertSame(0, $plot->remaining_capacity);

        // 2. Cached column.
        $this->assertSame('full', $plot->status);

        // 3. SQL scope (bulk filters / reports).
        $this->assertTrue(Plot::query()->whereKey($plot->id)->whereFull()->exists());
        $this->assertFalse(Plot::query()->whereKey($plot->id)->whereAvailable()->exists());

        // 4. Summary helper.
        $summary = PlotOccupancyService::summary($plot);
        $this->assertSame(1, $summary['qualifying_contract_count']);
        $this->assertSame(1, $summary['historically_confirmed_draft_count']);
        $this->assertSame('full', $summary['computed_status']);

        // Contract lifecycle itself must stay untouched.
        $contract->refresh();
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
        $this->assertNull($contract->approved_by_treasurer_at);
        $this->assertNull($contract->approved_by_mayor_at);
        $this->assertSame(0.0, (float) $contract->amount_paid);
    }

    public function test_ordinary_imported_contract_with_past_death_date_but_unconfirmed_never_counts(): void
    {
        // The core correction: a general contract/rental ledger row can
        // carry an incidental death date unrelated to burial location in
        // this specific plot — import_batch_id + a past date of death alone
        // must NOT be treated as proof of physical interment.
        $plot = $this->createPlot(['capacity' => 1]);
        $contract = $this->createDraftImportedContract($plot, [
            'historical_occupancy_confirmed' => false,
            'died_on_old' => now()->subYears(10)->toDateString(),
        ]);

        $plot->refresh();

        $this->assertSame('available', $plot->computed_status);
        $this->assertSame(0, $plot->occupant_count);

        $summary = PlotOccupancyService::summary($plot);
        $this->assertSame(0, $summary['historically_confirmed_draft_count']);

        $this->assertNotSame(Contract::STATUS_RELEASED, $contract->status);
    }

    public function test_confirmed_register_via_deceased_record_date_of_death_is_full(): void
    {
        $plot = $this->createPlot(['capacity' => 1]);
        $contract = $this->createDraftImportedContract($plot, ['historical_occupancy_confirmed' => true]);

        DeceasedRecord::create([
            'id' => 'dr-hist-'.Str::random(6),
            'full_name' => 'Juan Dela Cruz',
            'contract_id' => $contract->id,
            'date_of_death' => now()->subYears(5)->toDateString(),
        ]);

        $plot->refresh();

        $this->assertSame('full', $plot->computed_status);
        $this->assertSame(1, $plot->occupant_count);
    }

    public function test_non_imported_draft_contract_never_counts_even_when_confirmed_and_past_death_date(): void
    {
        $plot = $this->createPlot(['capacity' => 1]);
        $this->createDraftImportedContract($plot, [
            'import_batch_id' => null, // an ordinary new reservation, not imported
            'historical_occupancy_confirmed' => true,
            'died_on_old' => now()->subYears(10)->toDateString(),
        ]);

        $plot->refresh();

        $this->assertSame('available', $plot->computed_status);
        $this->assertSame(0, $plot->occupant_count);
    }

    public function test_confirmed_register_contract_with_no_death_date_never_counts(): void
    {
        // A pre-need/future record, or simply incomplete data — not proof
        // of physical interment even when the source is a confirmed register.
        $plot = $this->createPlot(['capacity' => 1]);
        $this->createDraftImportedContract($plot, ['historical_occupancy_confirmed' => true]);

        $plot->refresh();

        $this->assertSame('available', $plot->computed_status);
        $this->assertSame(0, $plot->occupant_count);
    }

    public function test_confirmed_register_contract_with_future_death_date_never_counts(): void
    {
        // Defensive: a future date_of_death should never happen in real
        // data, but must not be treated as a confirmed historical burial
        // if it ever does.
        $plot = $this->createPlot(['capacity' => 1]);
        $this->createDraftImportedContract($plot, [
            'historical_occupancy_confirmed' => true,
            'died_on_old' => now()->addYear()->toDateString(),
        ]);

        $plot->refresh();

        $this->assertSame('available', $plot->computed_status);
        $this->assertSame(0, $plot->occupant_count);
    }

    public function test_cancelled_confirmed_register_contract_never_counts(): void
    {
        $plot = $this->createPlot(['capacity' => 1]);
        $this->createDraftImportedContract($plot, [
            'status' => Contract::STATUS_CANCELLED,
            'historical_occupancy_confirmed' => true,
            'died_on_old' => now()->subYears(10)->toDateString(),
        ]);

        $plot->refresh();

        $this->assertSame('available', $plot->computed_status);
    }

    public function test_historical_occupancy_does_not_advance_contract_status_on_save(): void
    {
        // Saving the plot (e.g. an Engineer edit) must not pull the contract
        // out of draft merely because occupancy now recognizes it.
        $plot = $this->createPlot(['capacity' => 1]);
        $contract = $this->createDraftImportedContract($plot, [
            'historical_occupancy_confirmed' => true,
            'died_on_old' => now()->subYears(10)->toDateString(),
        ]);

        $plot->update(['notes' => 'engineer touched this plot']);

        $contract->refresh();
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
        $this->assertSame('full', $plot->refresh()->computed_status);
    }
}
