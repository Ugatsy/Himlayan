<?php

namespace Tests\Feature;

use App\Events\PlotWorkspaceChanged;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\PlotConnection;
use App\Models\User;
use App\Services\PathfindingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

/**
 * POST /api/plot-connections/sync contract: replace-all semantics, endpoint
 * validation (path nodes AND plots, both cemetery-scoped with the legacy
 * NULL allowance), dedupe, pathfinding-cache invalidation, and the
 * per-touched-plot PlotWorkspaceChanged dispatch.
 */
class PlotConnectionSyncTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY = 'sync-park';
    private const OTHER = 'sync-other';

    private function superAdmin(): User
    {
        return User::factory()->create([
            'role' => 'super_admin',
            'email_verified_at' => now(),
        ]);
    }

    private function sync(array $connections, string $cemeteryId = self::CEMETERY): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->superAdmin())
            ->postJson('/api/plot-connections/sync', [
                'cemetery_id' => $cemeteryId,
                'connections' => $connections,
            ]);
    }

    private function makePlot(string $id, ?string $cemeteryId = self::CEMETERY): Plot
    {
        return Plot::factory()->create([
            'id' => $id,
            'cemetery_id' => $cemeteryId,
            'lat' => 16.5200,
            'lng' => 121.1800,
            'plot_number' => strtoupper($id),
        ]);
    }

    public function test_sync_with_plot_to_plot_edges_persists(): void
    {
        $this->makePlot('plot-a');
        $this->makePlot('plot-b');
        $this->makePlot('plot-c');

        $res = $this->sync([
            ['fromId' => 'plot-a', 'toId' => 'plot-b'],
            ['fromId' => 'plot-b', 'toId' => 'plot-c'],
        ])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertCount(2, $res->json('data'));
        $this->assertSame(2, PlotConnection::where('cemetery_id', self::CEMETERY)->count());
    }

    public function test_sync_replaces_previous_edges(): void
    {
        $this->makePlot('plot-a');
        $this->makePlot('plot-b');
        $this->makePlot('plot-c');

        PlotConnection::create([
            'id' => 'pc-old-1', 'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-a', 'to_plot_id' => 'plot-c',
        ]);
        PlotConnection::create([
            'id' => 'pc-old-2', 'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-b', 'to_plot_id' => 'plot-c',
        ]);
        $this->assertSame(2, PlotConnection::where('cemetery_id', self::CEMETERY)->count());

        $this->sync([['fromId' => 'plot-a', 'toId' => 'plot-b']])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertSame(1, PlotConnection::where('cemetery_id', self::CEMETERY)->count());
        $this->assertDatabaseMissing('plot_connections', ['id' => 'pc-old-1']);
        $this->assertDatabaseMissing('plot_connections', ['id' => 'pc-old-2']);
        $this->assertDatabaseHas('plot_connections', [
            'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-a',
            'to_plot_id' => 'plot-b',
        ]);
    }

    public function test_sync_dedupes_duplicate_edges(): void
    {
        $this->makePlot('plot-a');
        $this->makePlot('plot-b');

        $this->sync([
            ['fromId' => 'plot-a', 'toId' => 'plot-b'],
            ['fromId' => 'plot-b', 'toId' => 'plot-a'],
            ['fromId' => 'plot-a', 'toId' => 'plot-b'],
        ])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertSame(1, PlotConnection::where('cemetery_id', self::CEMETERY)->count());
    }

    public function test_sync_silently_skips_self_loop(): void
    {
        $this->makePlot('plot-a');

        // Self-edges are skipped silently (the existing dedupe behavior) —
        // not rejected with a 422.
        $this->sync([['fromId' => 'plot-a', 'toId' => 'plot-a']])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertSame(0, PlotConnection::where('cemetery_id', self::CEMETERY)->count());
    }

    public function test_sync_rejects_cross_cemetery_plot_endpoint(): void
    {
        $this->makePlot('plot-a');
        $this->makePlot('plot-foreign', self::OTHER);

        // A pre-existing edge must survive the rejected sync: validation
        // happens before the delete.
        PlotConnection::create([
            'id' => 'pc-keep', 'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-a', 'to_plot_id' => 'plot-a',
        ]);

        $res = $this->sync([['fromId' => 'plot-a', 'toId' => 'plot-foreign']])
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['success', 'error', 'errors' => ['connections']]);

        $this->assertStringContainsString('plot-foreign', $res->json('error'));
        $this->assertDatabaseHas('plot_connections', ['id' => 'pc-keep']);
    }

    public function test_sync_rejects_cross_cemetery_path_node_endpoint(): void
    {
        $this->makePlot('plot-a');
        PathNode::create([
            'id' => 'pn-foreign', 'cemetery_id' => self::OTHER,
            'lat' => 16.6000, 'lng' => 121.2000, 'node_type' => 'path', 'is_accessible' => true,
        ]);

        $res = $this->sync([['fromId' => 'plot-a', 'toId' => 'pn-foreign']])
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['success', 'error', 'errors' => ['connections']]);

        $this->assertStringContainsString('pn-foreign', $res->json('error'));
        $this->assertSame(0, PlotConnection::where('cemetery_id', self::CEMETERY)->count());
    }

    public function test_sync_preserves_mixed_plot_to_path_node_edges(): void
    {
        $this->makePlot('plot-a');
        PathNode::create([
            'id' => 'pn-x', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5190, 'lng' => 121.1820, 'node_type' => 'path', 'is_accessible' => true,
        ]);

        $this->sync([['fromId' => 'plot-a', 'toId' => 'pn-x']])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertSame(1, PlotConnection::where('cemetery_id', self::CEMETERY)->count());
        $this->assertDatabaseHas('plot_connections', [
            'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-a',
            'to_plot_id' => 'pn-x',
        ]);
    }

    public function test_sync_invalidates_pathfinding_cache(): void
    {
        $this->makePlot('plot-a', self::CEMETERY)->forceFill(['lat' => 16.5200, 'lng' => 121.1800])->save();
        $this->makePlot('plot-b', self::CEMETERY)->forceFill(['lat' => 16.5205, 'lng' => 121.1805])->save();

        $service = app(PathfindingService::class);

        $before = $service->findPath('plot-a', 'plot-b', self::CEMETERY);
        $this->assertFalse($before['reachable'], 'no edge yet — the memo holds the edgeless graph');

        $this->sync([['fromId' => 'plot-a', 'toId' => 'plot-b']])
            ->assertOk()
            ->assertJsonPath('success', true);

        // direct service calls so both reads share the per-request memo; HTTP
        // would resolve a fresh instance and pass even if forget() were
        // missing.
        $after = $service->findPath('plot-a', 'plot-b', self::CEMETERY);

        $this->assertTrue($after['reachable'], 'sync must have forgotten the memoised graph');
        $this->assertSame(['plot-a', 'plot-b'], array_column($after['path'], 'nodeId'));
    }

    public function test_sync_fires_plot_workspace_changed_per_touched_plot(): void
    {
        Event::fake([PlotWorkspaceChanged::class]);

        $this->makePlot('plot-a');
        $this->makePlot('plot-b');
        $this->makePlot('plot-c');

        // plot-a appears twice (A-B, A-C); the dispatch must still fire once
        // per distinct touched plot.
        $this->sync([
            ['fromId' => 'plot-a', 'toId' => 'plot-b'],
            ['fromId' => 'plot-a', 'toId' => 'plot-c'],
        ])
            ->assertOk();

        Event::assertDispatchedTimes(PlotWorkspaceChanged::class, 3);
        foreach (['plot-a', 'plot-b', 'plot-c'] as $plotId) {
            Event::assertDispatched(
                PlotWorkspaceChanged::class,
                fn (PlotWorkspaceChanged $event) => $event->plotId === $plotId
                    && $event->action === PlotWorkspaceChanged::UPDATED
                    && $event->cemeteryId === self::CEMETERY,
            );
        }
    }

    public function test_sync_does_not_fire_event_for_path_node_endpoint(): void
    {
        Event::fake([PlotWorkspaceChanged::class]);

        $this->makePlot('plot-a');
        PathNode::create([
            'id' => 'pn-x', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5190, 'lng' => 121.1820, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathNode::create([
            'id' => 'pn-y', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5191, 'lng' => 121.1821, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathNode::create([
            'id' => 'pn-z', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5192, 'lng' => 121.1822, 'node_type' => 'path', 'is_accessible' => true,
        ]);

        // One mixed edge (plot-A ↔ pn-x) plus one path-node-only edge
        // (pn-y ↔ pn-z): only the plot endpoint may fire.
        $this->sync([
            ['fromId' => 'plot-a', 'toId' => 'pn-x'],
            ['fromId' => 'pn-y', 'toId' => 'pn-z'],
        ])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertSame(2, PlotConnection::where('cemetery_id', self::CEMETERY)->count());
        Event::assertDispatchedTimes(PlotWorkspaceChanged::class, 1);
        Event::assertDispatched(
            PlotWorkspaceChanged::class,
            fn (PlotWorkspaceChanged $event) => $event->plotId === 'plot-a',
        );
        foreach (['pn-x', 'pn-y', 'pn-z'] as $nodeId) {
            Event::assertNotDispatched(
                PlotWorkspaceChanged::class,
                fn (PlotWorkspaceChanged $event) => $event->plotId === $nodeId,
            );
        }
    }

    public function test_sync_with_empty_payload_clears_and_fires_no_events(): void
    {
        Event::fake([PlotWorkspaceChanged::class]);

        $this->makePlot('plot-a');
        $this->makePlot('plot-b');
        PlotConnection::create([
            'id' => 'pc-seed', 'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-a', 'to_plot_id' => 'plot-b',
        ]);

        $this->sync([])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertSame(0, PlotConnection::where('cemetery_id', self::CEMETERY)->count());
        Event::assertNotDispatched(PlotWorkspaceChanged::class);
    }

    public function test_sync_requires_cemetery_id(): void
    {
        $this->makePlot('plot-a');

        // Omitting the scope can never wipe a park: validation refuses first.
        $this->actingAs($this->superAdmin())
            ->postJson('/api/plot-connections/sync', [
                'connections' => [['fromId' => 'plot-a', 'toId' => 'plot-a']],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('cemetery_id');

        $this->assertSame(0, PlotConnection::count());
    }

    public function test_sync_accepts_null_cemetery_plot_endpoint(): void
    {
        Event::fake([PlotWorkspaceChanged::class]);

        $this->makePlot('plot-a');
        // Legacy default-park plot: cemetery_id predates per-park scoping.
        $this->makePlot('plot-legacy', null);

        // NULL-cemetery plots stay connectable (mirroring the path-node NULL
        // allowance) and fire no workspace event of their own. The in-scope
        // endpoint of the edge (plot-a) still fires once.
        $this->sync([['fromId' => 'plot-a', 'toId' => 'plot-legacy']])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertSame(1, PlotConnection::where('cemetery_id', self::CEMETERY)->count());
        $this->assertDatabaseHas('plot_connections', [
            'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-a',
            'to_plot_id' => 'plot-legacy',
        ]);
        Event::assertDispatchedTimes(PlotWorkspaceChanged::class, 1);
        Event::assertDispatched(
            PlotWorkspaceChanged::class,
            fn (PlotWorkspaceChanged $event) => $event->plotId === 'plot-a',
        );
        Event::assertNotDispatched(
            PlotWorkspaceChanged::class,
            fn (PlotWorkspaceChanged $event) => $event->plotId === 'plot-legacy',
        );
    }
}
