<?php

namespace Tests\Feature;

use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\User;
use App\Services\LegacyPlotMatcher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * The historical import has no options: every row that names a deceased is a
 * burial, so once its Tomb/Lot No. matches a plot the contract, the deceased
 * and the plot are linked and the plot is occupied — with or without a date
 * of death. One occupancy rule (PlotOccupancyService) feeds the Engineer
 * workspace, the Cemetery Admin occupancy report and the public map alike.
 */
class ImportOccupancyTest extends TestCase
{
    use RefreshDatabase;

    private User $cemeteryAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->cemeteryAdmin = User::create([
            'id' => 'test-cemetery-admin-occupancy',
            'name' => 'Test Cemetery Admin Clerk',
            'email' => 'test-cemetery-admin-occupancy@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    /** @return array<string, mixed> */
    private function row(array $overrides = []): array
    {
        return array_merge([
            'client_name' => 'Cassandra Webb',
            'deceased_name' => 'Uncle Ben',
            'contract_type' => 'new',
            'total_amount' => 2000,
            'amount_paid' => 2000,
            'payment_type' => 'cash',
            'or_number' => 'OR-OCC-1',
            'date_paid' => '2016-03-04',
            'tomb' => 'OCC-1',
            'date_of_birth' => null,
            'date_of_death' => null,
        ], $overrides);
    }

    private function plot(string $number, int $capacity = 1): Plot
    {
        return Plot::create([
            'id' => 'plot-occ-'.Str::random(6),
            'plot_number' => $number,
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => $capacity,
            'status' => 'available',
            'ordinance_price' => 2000,
        ]);
    }

    /** @param array<int, array<string, mixed>> $rows */
    private function import(array $rows): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->cemeteryAdmin)
            ->postJson('/api/import/contracts', ['rows' => $rows, 'source_file' => 'register.xlsx'])
            ->assertOk();
    }

    /** The same answer on every screen: plot detail, public map list, Cemetery Admin report, cached column. */
    private function assertOccupancyEverywhere(Plot $plot, string $status, int $used): void
    {
        $this->assertSame($status, $plot->refresh()->status, 'cached plots.status');

        $this->getJson('/api/plots/'.$plot->id)->assertOk()
            ->assertJsonPath('data.computed_status', $status)
            ->assertJsonPath('data.occupant_count', $used);

        $publicRow = collect($this->getJson('/api/plots')->assertOk()->json('data'))->firstWhere('id', $plot->id);
        $this->assertSame($status, $publicRow['computed_status'], 'public map');

        $reportRow = collect(
            $this->actingAs($this->cemeteryAdmin)->getJson('/api/reports/occupancy?per_page=all')->assertOk()->json('data')
        )->firstWhere('id', $plot->id);
        $this->assertSame($status, $reportRow['computed_status'], 'Cemetery Admin occupancy report');
        $this->assertSame($used, $reportRow['occupant_count'], 'Cemetery Admin occupancy report');
    }

    public function test_matched_row_with_no_death_date_links_contract_deceased_and_plot_and_occupies_it(): void
    {
        $plot = $this->plot('OCC-1');

        $response = $this->import([$this->row()])
            ->assertJsonPath('created', 1)
            ->assertJsonPath('matched_contracts', 1);

        // "Matched" is only reported when the relationships are really saved.
        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->sole();
        $deceased = DeceasedRecord::where('contract_id', $contract->id)->sole();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertSame($plot->id, $deceased->plot_id);
        $this->assertNull($deceased->date_of_death, 'A missing date of death stays null');

        // The import never advances the paperwork: it stays a draft, marked
        // assigned, with its payment recorded.
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
        $this->assertSame(Contract::ASSIGNMENT_ASSIGNED, $contract->assignment_status);
        $this->assertSame(2000.0, (float) Payment::where('contract_id', $contract->id)->sole()->amount);

        $this->assertOccupancyEverywhere($plot, 'full', 1);
    }

    public function test_unmatched_row_is_kept_and_assigned_when_its_plot_is_created_later(): void
    {
        $response = $this->import([$this->row(['tomb' => 'OCC-LATER'])])
            ->assertJsonPath('created', 1)
            ->assertJsonPath('matched_contracts', 0);

        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->sole();
        $this->assertNull($contract->plot_id);
        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $contract->status);
        $this->assertSame('OCC-LATER', $contract->legacy_plot_location);
        $this->assertSame(1, DeceasedRecord::where('contract_id', $contract->id)->count());

        // What PlotController::store() runs when the engineer draws the plot.
        $plot = $this->plot('OCC-LATER');
        LegacyPlotMatcher::matchPendingContracts($plot);

        $this->assertSame($plot->id, $contract->refresh()->plot_id);
        $this->assertSame($plot->id, DeceasedRecord::where('contract_id', $contract->id)->sole()->plot_id);
        $this->assertOccupancyEverywhere($plot, 'full', 1);
    }

    public function test_reimporting_the_same_file_creates_no_duplicate_contract_or_occupant(): void
    {
        $plot = $this->plot('OCC-1', 2);

        $this->import([$this->row()])->assertJsonPath('created', 1);
        $this->import([$this->row()])->assertJsonPath('created', 0)->assertJsonPath('skipped', 1);

        $this->assertSame(1, Contract::where('plot_id', $plot->id)->count());
        $this->assertSame(1, DeceasedRecord::where('plot_id', $plot->id)->count());
        $this->assertOccupancyEverywhere($plot, 'occupied', 1);
    }

    public function test_a_full_plot_is_not_overbooked_and_its_existing_occupant_is_untouched(): void
    {
        $plot = $this->plot('OCC-1');
        $existing = DeceasedRecord::create(['id' => 'dr-existing', 'full_name' => 'Already Buried Here', 'plot_id' => $plot->id]);
        $this->assertSame('full', $plot->refresh()->status);

        $response = $this->import([$this->row()])
            ->assertJsonPath('created', 1)
            ->assertJsonPath('matched_contracts', 0);

        // The new record is kept, unlinked, for the clerk to resolve.
        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->sole();
        $this->assertNull($contract->plot_id);
        $this->assertSame('OCC-1', $contract->legacy_plot_location);

        $this->assertSame($plot->id, $existing->refresh()->plot_id);
        $this->assertOccupancyEverywhere($plot, 'full', 1);
    }

    public function test_a_payment_only_row_is_linked_but_never_counted_as_a_burial(): void
    {
        $plot = $this->plot('OCC-1');

        $response = $this->import([$this->row(['deceased_name' => null])])
            ->assertJsonPath('created', 1)
            ->assertJsonPath('matched_contracts', 1);

        $contract = Contract::where('import_batch_id', $response->json('batch_id'))->sole();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertFalse((bool) $contract->historical_occupancy_confirmed);
        $this->assertOccupancyEverywhere($plot, 'available', 0);
    }

    public function test_deleting_a_batch_frees_its_plots_leaves_other_records_alone_and_allows_reimport(): void
    {
        $plot = $this->plot('OCC-1', 2);
        $manual = DeceasedRecord::create(['id' => 'dr-manual', 'full_name' => 'Manually Recorded', 'plot_id' => $plot->id]);

        $otherPlot = $this->plot('OCC-2');
        $otherBatch = $this->import([$this->row(['client_name' => 'Other Informant', 'deceased_name' => 'Other Deceased', 'or_number' => 'OR-OCC-2', 'tomb' => 'OCC-2'])])
            ->json('batch_id');

        $batchId = $this->import([$this->row()])->assertJsonPath('matched_contracts', 1)->json('batch_id');
        $this->assertOccupancyEverywhere($plot, 'full', 2);

        $this->actingAs($this->cemeteryAdmin)->deleteJson("/api/import-batches/{$batchId}")->assertOk();

        $this->assertSame(0, Contract::where('import_batch_id', $batchId)->count());
        $this->assertSame(0, DeceasedRecord::where('import_batch_id', $batchId)->count());
        $this->assertSame(0, Payment::where('import_batch_id', $batchId)->count());

        // Unrelated records survive: the manual burial and the other batch.
        $this->assertSame($plot->id, $manual->refresh()->plot_id);
        $this->assertSame(1, Contract::where('import_batch_id', $otherBatch)->count());
        $this->assertOccupancyEverywhere($plot, 'occupied', 1);
        $this->assertOccupancyEverywhere($otherPlot, 'full', 1);

        // The same file imports cleanly again.
        $this->import([$this->row()])->assertJsonPath('created', 1)->assertJsonPath('matched_contracts', 1);
        $this->assertOccupancyEverywhere($plot, 'full', 2);
    }
}
