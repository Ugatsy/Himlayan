<?php

namespace Tests\Feature;

use App\Models\CemeteryMap;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `/api/plots?cemetery_id=...` is an opt-in filter, not a required scope.
 *
 * `RequiresCemeteryScope`'s docblock documents `/api/plots` as intentionally
 * organisation-wide: the contract form's plot picker, admin reports, and the
 * Engineer workspace's own cross-cemetery "download this cemetery" export
 * all read every plot regardless of which cemetery is active, so an absent
 * cemetery_id must keep returning everything exactly as before. These tests
 * pin that default alongside the new opt-in behaviour, so neither regresses
 * into the other.
 */
class PlotCemeteryFilterTest extends TestCase
{
    use RefreshDatabase;

    private function engineer(): User
    {
        return User::factory()->create(['role' => 'super_admin']);
    }

    private function makeCemetery(string $cemeteryId, string $name): CemeteryMap
    {
        return CemeteryMap::create([
            'id' => 'map-'.$cemeteryId,
            'cemetery_id' => $cemeteryId,
            'name' => $name,
            'lat' => 14.6,
            'lng' => 121.0,
            'zoom' => 18,
            'boundary_data' => ['type' => 'FeatureCollection', 'features' => []],
        ]);
    }

    private function makePlot(string $id, ?string $cemeteryId): Plot
    {
        return Plot::create([
            'id' => $id,
            'plot_number' => 'CF-'.$id,
            'section' => 'A',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 1,
            'status' => 'available',
            'cemetery_id' => $cemeteryId,
        ]);
    }

    public function test_filtering_by_cemetery_id_returns_only_that_cemeterys_plots(): void
    {
        $this->makeCemetery('cem-a', 'Cemetery A');
        $this->makeCemetery('cem-b', 'Cemetery B');
        for ($i = 0; $i < 3; $i++) {
            $this->makePlot('plot-a-'.$i, 'cem-a');
        }
        for ($i = 0; $i < 5; $i++) {
            $this->makePlot('plot-b-'.$i, 'cem-b');
        }

        $response = $this->actingAs($this->engineer())
            ->getJson('/api/plots?cemetery_id=cem-a&limit=100');

        $response->assertOk();
        $this->assertSame(3, $response->json('pagination.total'));
        $ids = collect($response->json('data'))->pluck('id')->all();
        $this->assertCount(3, $ids);
        foreach ($ids as $id) {
            $this->assertStringStartsWith('plot-a-', $id);
        }
    }

    public function test_a_different_cemetery_id_returns_its_own_exclusive_set(): void
    {
        $this->makeCemetery('cem-a', 'Cemetery A');
        $this->makeCemetery('cem-b', 'Cemetery B');
        $this->makePlot('plot-a-0', 'cem-a');
        for ($i = 0; $i < 5; $i++) {
            $this->makePlot('plot-b-'.$i, 'cem-b');
        }

        $response = $this->actingAs($this->engineer())
            ->getJson('/api/plots?cemetery_id=cem-b&limit=100');

        $response->assertOk();
        $this->assertSame(5, $response->json('pagination.total'));
    }

    public function test_omitting_cemetery_id_still_returns_every_plot_across_every_cemetery(): void
    {
        $this->makeCemetery('cem-a', 'Cemetery A');
        $this->makeCemetery('cem-b', 'Cemetery B');
        $this->makePlot('plot-a-0', 'cem-a');
        $this->makePlot('plot-b-0', 'cem-b');
        $this->makePlot('plot-default-0', null);

        $response = $this->actingAs($this->engineer())
            ->getJson('/api/plots?limit=100');

        $response->assertOk();
        $this->assertSame(3, $response->json('pagination.total'));
    }

    public function test_an_empty_cemetery_id_is_treated_as_absent_not_as_a_filter(): void
    {
        $this->makePlot('plot-x', 'cem-a');
        $this->makePlot('plot-y', 'cem-b');

        $response = $this->actingAs($this->engineer())
            ->getJson('/api/plots?cemetery_id=&limit=100');

        $response->assertOk();
        $this->assertSame(2, $response->json('pagination.total'));
    }

    public function test_the_literal_string_null_scopes_to_the_default_unassigned_cemetery(): void
    {
        $this->makeCemetery('cem-a', 'Cemetery A');
        $this->makePlot('plot-a-0', 'cem-a');
        $this->makePlot('plot-default-0', null);
        $this->makePlot('plot-default-1', null);

        $response = $this->actingAs($this->engineer())
            ->getJson('/api/plots?cemetery_id=null&limit=100');

        $response->assertOk();
        $this->assertSame(2, $response->json('pagination.total'));
        foreach ($response->json('data') as $row) {
            $this->assertNull($row['cemetery_id'] ?? null);
        }
    }

    public function test_an_unknown_cemetery_id_is_rejected_rather_than_silently_returning_an_empty_list(): void
    {
        $this->makePlot('plot-a-0', 'cem-a');

        $response = $this->actingAs($this->engineer())
            ->getJson('/api/plots?cemetery_id=cem-does-not-exist&limit=100');

        $response->assertStatus(404)->assertJson(['success' => false]);
    }

    public function test_cemetery_filtering_happens_in_the_database_not_after_loading_everything(): void
    {
        $this->makeCemetery('cem-small', 'Small');
        $this->makeCemetery('cem-big', 'Big');
        for ($i = 0; $i < 3; $i++) {
            $this->makePlot('plot-small-'.$i, 'cem-small');
        }
        for ($i = 0; $i < 60; $i++) {
            $this->makePlot('plot-big-'.$i, 'cem-big');
        }

        // If the filter ran in PHP after a full table load, the query count
        // (and the row count actually pulled off the connection) would track
        // the *total* table size, not the filtered cemetery's size.
        DB::enableQueryLog();
        $response = $this->actingAs($this->engineer())
            ->getJson('/api/plots?cemetery_id=cem-small&limit=100');
        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $response->assertOk();
        $this->assertSame(3, $response->json('pagination.total'));

        $selectQueries = array_filter($queries, fn ($q) => str_starts_with(trim($q['query']), 'select'));
        foreach ($selectQueries as $q) {
            if (str_contains($q['query'], 'from "plots"') || str_contains($q['query'], 'from `plots`')) {
                $this->assertContains('cem-small', $q['bindings'], 'The plots query must bind the cemetery filter, not filter in PHP.');
            }
        }
    }

    public function test_cemetery_filtered_results_still_eager_load_relations_without_an_n_plus_1(): void
    {
        $this->makeCemetery('cem-a', 'Cemetery A');
        for ($i = 0; $i < 12; $i++) {
            $this->makePlot('plot-a-'.$i, 'cem-a');
        }
        $this->makePlot('plot-b-0', 'cem-b');

        DB::enableQueryLog();
        $this->actingAs($this->engineer())->getJson('/api/plots?cemetery_id=cem-a&limit=100')->assertOk();
        $scopedCount = count(DB::getQueryLog());
        DB::disableQueryLog();
        DB::flushQueryLog();

        for ($i = 12; $i < 36; $i++) {
            $this->makePlot('plot-a-'.$i, 'cem-a');
        }

        DB::enableQueryLog();
        $this->actingAs($this->engineer())->getJson('/api/plots?cemetery_id=cem-a&limit=100')->assertOk();
        $scopedCountLarger = count(DB::getQueryLog());
        DB::disableQueryLog();

        // Tripling the matched row count must not triple the query count —
        // that would mean the eager-loaded relations are being resolved one
        // plot at a time again.
        $this->assertLessThan($scopedCount + 3, $scopedCountLarger);
    }

    public function test_guests_can_still_filter_by_cemetery_and_get_the_public_presentation(): void
    {
        $this->makeCemetery('cem-a', 'Cemetery A');
        $this->makePlot('plot-a-0', 'cem-a');
        $this->makePlot('plot-b-0', 'cem-b');

        $response = $this->getJson('/api/plots?cemetery_id=cem-a&limit=100');

        $response->assertOk();
        $this->assertSame(1, $response->json('pagination.total'));
    }

    public function test_response_envelope_shape_is_unchanged_by_the_filter(): void
    {
        $this->makeCemetery('cem-a', 'Cemetery A');
        $this->makePlot('plot-a-0', 'cem-a');

        $response = $this->actingAs($this->engineer())
            ->getJson('/api/plots?cemetery_id=cem-a&limit=100');

        $response->assertOk()->assertJsonStructure([
            'success',
            'data',
            'pagination' => ['page', 'limit', 'total', 'totalPages'],
        ]);
    }
}
