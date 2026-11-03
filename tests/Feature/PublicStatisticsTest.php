<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Plot;
use App\Models\Setting;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Exceptions;
use RuntimeException;

class PublicStatisticsTest extends TestCase
{
    use RefreshDatabase;

    public function test_statistics_use_live_totals_even_when_map_is_disabled(): void
    {
        Setting::set('feature.map', '0');
        Setting::set('map_usage_count', 12);
        Setting::set('website_visit_count', 27);
        Plot::factory()->count(3)->create();

        $this->getJson('/api/stats/map-usage')->assertOk()
            ->assertJsonPath('count', 12)
            ->assertJsonPath('website_visits', 27)
            ->assertJsonPath('available_plots', Plot::whereAvailable()->count());
    }

    public function test_search_counter_initializes_and_increments_persisted_total(): void
    {
        $this->postJson('/api/stats/map-usage/increment')->assertOk()->assertJsonPath('count', 1);
        $this->postJson('/api/stats/map-usage/increment')->assertOk()->assertJsonPath('count', 2);
        $this->assertSame('2', Setting::get('map_usage_count'));
        $this->assertNull(Setting::get('website_visit_count'));
    }

    public function test_increment_logs_a_public_search_only_when_a_name_was_located(): void
    {
        $this->postJson('/api/stats/map-usage/increment')->assertOk();
        $this->assertSame(0, ActivityLog::where('action', 'PUBLIC_SEARCH')->count());

        $this->postJson('/api/stats/map-usage/increment', ['name' => 'Maria Santos'])->assertOk();
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PUBLIC_SEARCH',
            'module' => 'Map',
            'user_id' => null,
            'description' => 'Located deceased name: "Maria Santos".',
        ]);
        $this->assertSame(1, ActivityLog::where('action', 'PUBLIC_SEARCH')->count());

        $this->postJson('/api/stats/map-usage/increment', ['name' => '   '])->assertOk();
        $this->assertSame(1, ActivityLog::where('action', 'PUBLIC_SEARCH')->count());
    }

    public function test_website_visits_count_public_page_views_including_repeat_views(): void
    {
        $this->withoutVite();
        $this->get('/')->assertOk();
        $this->get('/')->assertOk();
        $this->get('/map')->assertOk();
        $this->assertSame('3', Setting::get('website_visit_count'));
        $this->assertNull(Setting::get('map_usage_count'));

        $this->getJson('/api/stats/map-usage')->assertOk();
        $this->get('/missing-page')->assertNotFound();
        $this->get('/', ['Purpose' => 'prefetch'])->assertOk();
        $this->get('/', ['Sec-Purpose' => 'prefetch'])->assertOk();
        $this->get('/', ['X-Inertia-Partial-Data' => 'features'])->assertOk();
        $this->head('/')->assertOk();
        $this->assertSame('3', Setting::get('website_visit_count'));
    }

    public function test_a_failed_counter_write_does_not_break_the_landing_page(): void
    {
        $this->withoutVite();
        Exceptions::fake();
        DB::listen(function (QueryExecuted $query): void {
            if (str_contains($query->sql, 'CAST(value AS DECIMAL')) {
                throw new RuntimeException('Counter storage unavailable');
            }
        });

        \Tighten\Ziggy\BladeRouteGenerator::$generated = false;
        $this->get('/')->assertOk()->assertSee('const Ziggy=', false)
            ->assertDontSee('Object.assign(Ziggy.routes', false);
        Exceptions::assertReported(fn (RuntimeException $exception): bool => $exception->getMessage() === 'Counter storage unavailable');
        $this->assertNull(Setting::get('website_visit_count'));
    }
}
