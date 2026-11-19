<?php

namespace Tests\Feature;

use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Task 2 (fifth follow-up session): the Engineer relationship panel needs
 * PlotOccupancyService::summary() on the single-plot fetch
 * (PlotController::show()) — opted in per-instance via ->append(), not
 * globally, so the bulk list endpoint never pays for it (see
 * Plot::getOccupancySummaryAttribute()'s docblock and
 * PlotCemeteryFilterTest's N+1 guard).
 */
class PlotShowOccupancySummaryTest extends TestCase
{
    use RefreshDatabase;

    private function cemeteryAdminUser(): User
    {
        return User::create([
            'id' => 'test-cemetery-admin-show-summary',
            'name' => 'Test Cemetery Admin Show Summary',
            'email' => 'test-cemetery-admin-show-summary@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-sum-'.Str::random(6),
            'plot_number' => 'SUM-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    public function test_show_includes_occupancy_summary_for_authenticated_users(): void
    {
        $plot = $this->createPlot(['capacity' => 2]);
        DeceasedRecord::create([
            'id' => 'dr-sum-1',
            'full_name' => 'Summary Test Deceased',
            'plot_id' => $plot->id,
            'contract_id' => null,
        ]);

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson("/api/plots/{$plot->id}");

        $res->assertOk();
        $summary = $res->json('data.occupancy_summary');
        $this->assertNotNull($summary);
        $this->assertSame(1, $summary['occupying_direct_deceased_count']);
        $this->assertSame(1, $summary['used_capacity']);
        $this->assertSame(1, $summary['remaining_capacity']);
        $this->assertSame('occupied', $summary['computed_status']);
    }

    public function test_show_omits_occupancy_summary_for_guests(): void
    {
        $plot = $this->createPlot();

        $res = $this->getJson("/api/plots/{$plot->id}");

        $res->assertOk();
        $this->assertArrayNotHasKey('occupancy_summary', $res->json('data'));
    }

    public function test_bulk_list_never_includes_occupancy_summary(): void
    {
        $this->createPlot();

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/plots');

        $res->assertOk();
        foreach ($res->json('data') as $row) {
            $this->assertArrayNotHasKey('occupancy_summary', $row, 'The bulk list must never pay for occupancy_summary — N+1 risk');
        }
    }
}
