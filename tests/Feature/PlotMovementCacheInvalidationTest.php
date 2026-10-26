<?php

namespace Tests\Feature;

use App\Models\Plot;
use App\Models\PlotConnection;
use App\Models\User;
use App\Services\PathfindingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Mockery;
use Tests\TestCase;

/**
 * Diff 3: moving a plot's coordinates (or its cemetery) via
 * `PUT /api/plots/{plot}` must invalidate the PathfindingService graph memo,
 * whose edge weights are haversine distances computed from lat/lng at build
 * time. A stale memo would keep routing along the plot's old position.
 */
class PlotMovementCacheInvalidationTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY = 'park-x';

    private function superAdmin(): User
    {
        return User::where('role', 'super_admin')->first()
            ?? User::factory()->create(['role' => 'super_admin']);
    }

    private function makePlot(array $attrs = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-1',
            'plot_number' => 'A-1',
            'section' => 'A',
            'lot_type' => 'single',
            'lat' => 16.5200,
            'lng' => 121.1800,
            'cemetery_id' => self::CEMETERY,
        ], $attrs));
    }

    public function test_moving_a_plot_invalidates_the_memo(): void
    {
        $this->makePlot(['id' => 'plot-a', 'plot_number' => 'A-1']);
        $this->makePlot(['id' => 'plot-b', 'plot_number' => 'A-2', 'lat' => 16.5205, 'lng' => 121.1805]);

        // Plot↔plot edges come from plot_connections; without this the two
        // lots are isolated vertices and no route exists to measure.
        PlotConnection::create([
            'id' => 'pc-1',
            'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-a',
            'to_plot_id' => 'plot-b',
        ]);

        // direct calls: singleton binding (AppServiceProvider:39) shares the
        // memo with the controller
        $service = app(PathfindingService::class);
        $before = $service->findPath('plot-a', 'plot-b', self::CEMETERY);

        $this->assertTrue($before['reachable']);
        $this->assertEqualsWithDelta(77, $before['totalDistance'], 1, 'pre-move A–B distance');

        $this->actingAs($this->superAdmin())
            ->putJson('/api/plots/plot-a', ['lat' => 16.5300, 'lng' => 121.1900])
            ->assertOk();

        // Same singleton, no manual forget(): if update() did not invalidate,
        // this returns the memoized ~77 m edge instead of the recomputed one.
        $after = app(PathfindingService::class)->findPath('plot-a', 'plot-b', self::CEMETERY);

        $this->assertTrue($after['reachable']);
        $this->assertEqualsWithDelta(1463, $after['totalDistance'], 1, 'post-move A–B distance');
    }

    public function test_updating_a_plot_without_touching_coordinates_does_not_invalidate(): void
    {
        $this->makePlot();

        $spy = Mockery::spy(PathfindingService::class);
        $this->app->instance(PathfindingService::class, $spy);

        $this->actingAs($this->superAdmin())
            ->putJson('/api/plots/plot-1', ['plot_number' => 'A-2'])
            ->assertOk();

        $spy->shouldNotHaveReceived('forget');
    }

    public function test_moving_a_plot_between_cemeteries_invalidates_both_old_and_new(): void
    {
        $this->makePlot();

        $spy = Mockery::spy(PathfindingService::class);
        $this->app->instance(PathfindingService::class, $spy);

        $this->actingAs($this->superAdmin())
            ->putJson('/api/plots/plot-1', ['cemetery_id' => 'park-y'])
            ->assertOk();

        // The park the plot left keeps a vertex that no longer exists there;
        // the park it joined gains one its warm memo never saw.
        $spy->shouldHaveReceived('forget')->with(self::CEMETERY)->once();
        $spy->shouldHaveReceived('forget')->with('park-y')->once();
    }

    public function test_moving_a_plot_that_is_not_routed_still_invalidates(): void
    {
        // No PlotConnection rows: the plot is an isolated vertex, and graph()
        // includes every lot with coordinates regardless of connectivity.
        $this->makePlot();
        $this->makePlot(['id' => 'plot-b', 'plot_number' => 'A-2', 'lat' => 16.5205, 'lng' => 121.1805]);

        // Warm the real singleton's memo before swapping in the spy — a spy
        // would stub findPath() away and nothing would be memoized.
        app(PathfindingService::class)->findPath('plot-1', 'plot-b', self::CEMETERY);

        $spy = Mockery::spy(PathfindingService::class);
        $this->app->instance(PathfindingService::class, $spy);

        $this->actingAs($this->superAdmin())
            ->putJson('/api/plots/plot-1', ['lat' => 16.5210, 'lng' => 121.1810])
            ->assertOk();

        $spy->shouldHaveReceived('forget')->with(self::CEMETERY)->once();
    }

    public function test_moving_a_null_cemetery_plot_does_not_forget_any_memo(): void
    {
        // Legacy default-park plot: cemetery_id predates per-park scoping.
        // Its vertex lives only in the unscoped '*' graph, which no guest
        // route builds — moving it must not clear every park's memo.
        $this->makePlot(['id' => 'plot-legacy', 'cemetery_id' => null]);

        $spy = Mockery::spy(PathfindingService::class);
        $this->app->instance(PathfindingService::class, $spy);

        $this->actingAs($this->superAdmin())
            ->putJson('/api/plots/plot-legacy', ['lat' => 16.5300, 'lng' => 121.1900])
            ->assertOk();

        $spy->shouldNotHaveReceived('forget');
    }
}
