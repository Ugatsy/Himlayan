<?php

namespace Tests\Feature;

use App\Models\Block;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use App\Services\PlotMatchingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Task 3 of the Phase 6 follow-up session
 * (docs/automatic-plot-matching-implementation.md): the import-first/
 * plot-later workflow must also work for standalone (contract-less)
 * historical deceased records, not just contracts — PlotController's save
 * triggers must call PlotMatchingService::matchStandaloneDeceasedForPlot()
 * on the same lot-identity-change conditions as the contract matchers.
 */
class PlotMatchingServiceStandaloneDeceasedTest extends TestCase
{
    use RefreshDatabase;

    private User $cemeteryAdminUser;

    protected function setUp(): void
    {
        parent::setUp();

        $this->cemeteryAdminUser = User::query()->firstOrCreate(
            ['email' => 'cemetery-admin-standalone-match@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-standalone-match',
                'name' => 'Test Cemetery Admin Standalone Match',
                'password' => 'Admin@123',
                'role' => 'engineer',
                'is_active' => true,
            ],
        );
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-sdm-'.Str::random(6),
            'plot_number' => 'SDM-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    public function test_plot_creation_matches_an_unassigned_standalone_deceased_record(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $record = DeceasedRecord::create([
            'id' => 'dr-sdm-create',
            'full_name' => 'Standalone Create Match',
            'legacy_plot_location' => 'SDM-CREATE-1',
        ]);

        $res = $this->postJson('/api/plots', [
            'plot_number' => 'SDM-CREATE-1',
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
        ]);

        $res->assertOk();
        $data = $res->json('data');
        $autoMatched = $res->json('auto_matched');

        $deceasedResults = collect($autoMatched)->filter(fn ($r) => array_key_exists('deceased_record_id', $r));
        $this->assertCount(1, $deceasedResults);
        $this->assertTrue($deceasedResults->first()['assigned']);

        $record->refresh();
        $this->assertSame($data['id'], $record->plot_id);
    }

    public function test_plot_number_change_matches_a_standalone_deceased_record(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $record = DeceasedRecord::create([
            'id' => 'dr-sdm-rename',
            'full_name' => 'Standalone Rename Match',
            'legacy_plot_location' => 'SDM-NEW-NAME',
        ]);

        $plot = $this->createPlot(['plot_number' => 'SDM-OLD-NAME']);

        $res = $this->putJson("/api/plots/{$plot->id}", [
            'plot_number' => 'SDM-NEW-NAME',
        ]);

        $res->assertOk();

        $record->refresh();
        $this->assertSame($plot->id, $record->plot_id);
    }

    public function test_cemetery_id_change_matches_a_standalone_deceased_record(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $record = DeceasedRecord::create([
            'id' => 'dr-sdm-cem',
            'full_name' => 'Standalone Cemetery Match',
            'legacy_plot_location' => 'SDM-CEM-1',
        ]);

        $plot = $this->createPlot(['plot_number' => 'SDM-CEM-1', 'cemetery_id' => null]);

        $res = $this->putJson("/api/plots/{$plot->id}", [
            'cemetery_id' => 'cemetery-sdm',
        ]);

        $res->assertOk();

        $record->refresh();
        $this->assertSame($plot->id, $record->plot_id);
    }

    public function test_block_id_change_matches_a_standalone_deceased_record(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $record = DeceasedRecord::create([
            'id' => 'dr-sdm-blk',
            'full_name' => 'Standalone Block Match',
            'legacy_plot_location' => 'SDM-BLK-1',
        ]);

        $plot = $this->createPlot(['plot_number' => 'SDM-BLK-1', 'block_id' => null]);

        $block = Block::create([
            'id' => 'blk-sdm-'.Str::random(6),
            'label' => 'Block SDM',
            'section' => 'A',
            'lat' => 16.5,
            'lng' => 121.1,
            'polygon_vertices' => [[0, 0], [0, 1], [1, 1], [1, 0]],
        ]);

        $res = $this->putJson("/api/plots/{$plot->id}", [
            'block_id' => $block->id,
        ]);

        $res->assertOk();

        $record->refresh();
        $this->assertSame($plot->id, $record->plot_id);
    }

    public function test_geometry_only_change_does_not_trigger_standalone_matching(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $record = DeceasedRecord::create([
            'id' => 'dr-sdm-geo',
            'full_name' => 'Standalone Geometry Noop',
            'legacy_plot_location' => 'SDM-GEO-1',
        ]);

        $plot = $this->createPlot(['plot_number' => 'SDM-GEO-1', 'lat' => 16.5, 'lng' => 121.1]);

        $res = $this->putJson("/api/plots/{$plot->id}", [
            'lat' => 16.5001,
            'lng' => 121.1,
        ]);

        $res->assertOk();

        $record->refresh();
        $this->assertNull($record->plot_id, 'A geometry-only move must never trigger matching');
    }

    public function test_renaming_a_plot_preserves_its_existing_standalone_relationship(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $plot = $this->createPlot(['plot_number' => 'SDM-KEEP-OLD']);
        $existing = DeceasedRecord::create([
            'id' => 'dr-sdm-keep',
            'full_name' => 'Already Linked Standalone',
            'plot_id' => $plot->id,
        ]);

        $this->putJson("/api/plots/{$plot->id}", [
            'plot_number' => 'SDM-KEEP-NEW',
        ])->assertOk();

        $existing->refresh();
        $this->assertSame($plot->id, $existing->plot_id, 'Renaming must not detach an already-linked direct deceased record');
    }

    public function test_ambiguous_plot_number_does_not_guess_for_standalone_deceased(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        DeceasedRecord::create([
            'id' => 'dr-sdm-amb',
            'full_name' => 'Ambiguous Standalone',
            'legacy_plot_location' => 'SDM-DUP',
        ]);

        $this->createPlot(['plot_number' => 'SDM-DUP']);
        $plot2 = $this->createPlot(['plot_number' => 'SDM-DUP']);

        $results = PlotMatchingService::matchStandaloneDeceasedForPlot($plot2);

        $this->assertCount(1, $results);
        $this->assertFalse($results[0]['assigned']);
        $this->assertSame('ambiguous_plot_number', $results[0]['reason']);
    }
}
