<?php

namespace Tests\Feature;

use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\PlotConnection;
use App\Services\PathfindingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Diff 1 contract: PathfindingService namespaces internal graph vertices as
 * `plot:{id}` / `node:{id}`, includes Plot vertices and PlotConnection edges,
 * and maps PathStep.nodeId back to raw ids at the response boundary — so the
 * public /api/pathfinding/find-path response shape is unchanged.
 */
class PathfindingGraphTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY = 'graph-park';

    public function test_plot_and_path_node_with_same_id_do_not_collide_in_graph(): void
    {
        // Same raw id "42" for a walkway node and a lot in one cemetery.
        PathNode::create([
            'id' => '42', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5180, 'lng' => 121.1806, 'node_label' => 'Gate 42',
            'node_type' => 'entrance', 'is_accessible' => true,
        ]);
        Plot::factory()->create([
            'id' => '42', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5210, 'lng' => 121.1840, 'plot_number' => 'COL-42',
        ]);

        $graph = app(PathfindingService::class)->graph(self::CEMETERY);

        $this->assertArrayHasKey('node:42', $graph['nodes']);
        $this->assertArrayHasKey('plot:42', $graph['nodes']);
        $this->assertSame(2, count($graph['nodes']));

        // Neither vertex overwrote the other: each keeps its own geometry.
        $this->assertSame(16.518, $graph['nodes']['node:42']['lat']);
        $this->assertSame('entrance', $graph['nodes']['node:42']['nodeType']);
        $this->assertSame(16.521, $graph['nodes']['plot:42']['lat']);
        $this->assertSame('plot', $graph['nodes']['plot:42']['nodeType']);
    }

    public function test_plot_connection_row_becomes_a_graph_edge(): void
    {
        Plot::factory()->create([
            'id' => 'plot-a', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5200, 'lng' => 121.1830, 'plot_number' => 'PA',
        ]);
        Plot::factory()->create([
            'id' => 'plot-b', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5205, 'lng' => 121.1835, 'plot_number' => 'PB',
        ]);
        PlotConnection::create([
            'id' => 'pcx-1', 'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-a', 'to_plot_id' => 'plot-b',
        ]);

        $graph = app(PathfindingService::class)->graph(self::CEMETERY);

        $this->assertArrayHasKey('plot:plot-b', $graph['adjacency']['plot:plot-a']);
        $this->assertArrayHasKey('plot:plot-a', $graph['adjacency']['plot:plot-b']);

        // The weight is the haversine distance between the two lots, not the
        // stored row id or a constant.
        $service = app(PathfindingService::class);
        $expected = $service->haversine(16.5200, 121.1830, 16.5205, 121.1835);
        $this->assertEqualsWithDelta(
            $expected,
            $graph['adjacency']['plot:plot-a']['plot:plot-b'],
            1.0,
            'plot edge weight must be the haversine distance in metres',
        );
        $this->assertSame(
            $graph['adjacency']['plot:plot-a']['plot:plot-b'],
            $graph['adjacency']['plot:plot-b']['plot:plot-a'],
            'plot edges are undirected',
        );
    }

    public function test_plot_without_connections_has_no_neighbors(): void
    {
        // A path node nearby, but no PlotConnection and no PathConnection row
        // touching the plot: proximity alone must not synthesise an edge.
        PathNode::create([
            'id' => 'pn-near-iso', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5251, 'lng' => 121.1851, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        Plot::factory()->create([
            'id' => 'plot-iso', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5250, 'lng' => 121.1850, 'plot_number' => 'ISO',
        ]);

        $graph = app(PathfindingService::class)->graph(self::CEMETERY);

        $this->assertArrayHasKey('plot:plot-iso', $graph['nodes']);
        $this->assertSame([], $graph['adjacency']['plot:plot-iso']);
    }

    public function test_guest_route_response_node_ids_are_raw_not_namespaced(): void
    {
        PathNode::create([
            'id' => 'pn-gt', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5180, 'lng' => 121.1806, 'node_label' => 'Main Gate',
            'node_type' => 'entrance', 'is_accessible' => true,
        ]);
        PathNode::create([
            'id' => 'pn-md', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5181, 'lng' => 121.1807, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathNode::create([
            'id' => 'pn-nd', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5190, 'lng' => 121.1820, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathConnection::create([
            'id' => 'pcg-1', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-gt', 'to_node_id' => 'pn-md', 'distance_weight' => 15,
        ]);
        PathConnection::create([
            'id' => 'pcg-2', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-md', 'to_node_id' => 'pn-nd', 'distance_weight' => 171,
        ]);
        // A lot alongside the walkway: its vertex must never leak into a
        // visitor route response.
        Plot::factory()->create([
            'id' => 'plot-side', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5185, 'lng' => 121.1812, 'plot_number' => 'SIDE',
        ]);

        $res = $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=pn-gt&to=pn-nd')
            ->assertOk()
            ->assertJsonStructure([
                'success',
                'data' => ['path', 'totalDistance', 'nodesVisited', 'reachable', 'reason'],
            ]);

        $this->assertTrue($res->json('data.reachable'));
        $this->assertSame(
            ['pn-gt', 'pn-md', 'pn-nd'],
            array_column($res->json('data.path'), 'nodeId'),
            'public nodeIds are raw ids, never plot:/node: vertices',
        );

        foreach ($res->json('data.path') as $step) {
            foreach (['nodeId', 'lat', 'lng', 'label', 'distanceFromPrevious'] as $key) {
                $this->assertArrayHasKey($key, $step);
            }
            $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]+$/', $step['nodeId']);
        }

        // Coordinate snapping also answers with raw ids.
        $snapped = $this->getJson(
            '/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=:16.5180,121.1806&to=:16.5190,121.1820'
        )->assertOk();

        foreach ($snapped->json('data.path') as $step) {
            $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]+$/', $step['nodeId']);
        }
        $this->assertSame(
            ['pn-gt', 'pn-md', 'pn-nd'],
            array_column($snapped->json('data.path'), 'nodeId'),
        );
    }

    public function test_a_to_b_to_c_chain_routes_a_b_c(): void
    {
        PathNode::create([
            'id' => 'pn-chain-a', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5200, 'lng' => 121.1800, 'node_type' => 'entrance', 'is_accessible' => true,
        ]);
        PathNode::create([
            'id' => 'pn-chain-b', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5201, 'lng' => 121.1802, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathNode::create([
            'id' => 'pn-chain-c', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5202, 'lng' => 121.1804, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathConnection::create([
            'id' => 'pcc-1', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-chain-a', 'to_node_id' => 'pn-chain-b', 'distance_weight' => 25,
        ]);
        PathConnection::create([
            'id' => 'pcc-2', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-chain-b', 'to_node_id' => 'pn-chain-c', 'distance_weight' => 25,
        ]);

        $res = $this->getJson(
            '/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=pn-chain-a&to=pn-chain-c'
        )->assertOk();

        $this->assertTrue($res->json('data.reachable'));
        $this->assertSame(
            ['pn-chain-a', 'pn-chain-b', 'pn-chain-c'],
            array_column($res->json('data.path'), 'nodeId'),
        );
    }

    public function test_direct_a_c_edge_beats_longer_a_b_c_chain(): void
    {
        // A —— C is ~10 m; the A—B—C chain walks ~400 m out to B and back.
        PathNode::create([
            'id' => 'pn-direct-a', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5200, 'lng' => 121.1800, 'node_type' => 'entrance', 'is_accessible' => true,
        ]);
        PathNode::create([
            'id' => 'pn-direct-b', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5200, 'lng' => 121.1820, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathNode::create([
            'id' => 'pn-direct-c', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5200, 'lng' => 121.1801, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathConnection::create([
            'id' => 'pcd-1', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-direct-a', 'to_node_id' => 'pn-direct-b', 'distance_weight' => 205,
        ]);
        PathConnection::create([
            'id' => 'pcd-2', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-direct-b', 'to_node_id' => 'pn-direct-c', 'distance_weight' => 195,
        ]);
        PathConnection::create([
            'id' => 'pcd-3', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-direct-a', 'to_node_id' => 'pn-direct-c', 'distance_weight' => 10,
        ]);

        $res = $this->getJson(
            '/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=pn-direct-a&to=pn-direct-c'
        )->assertOk();

        $this->assertTrue($res->json('data.reachable'));
        $this->assertSame(
            ['pn-direct-a', 'pn-direct-c'],
            array_column($res->json('data.path'), 'nodeId'),
            'A* must take the direct edge, not the A-B-C detour',
        );
    }

    public function test_isolated_plot_returns_reachable_false_empty_path(): void
    {
        PathNode::create([
            'id' => 'pn-iso-anchor', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5180, 'lng' => 121.1806, 'node_type' => 'entrance', 'is_accessible' => true,
        ]);
        Plot::factory()->create([
            'id' => 'plot-lonely', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5300, 'lng' => 121.1900, 'plot_number' => 'LONELY',
        ]);

        $result = app(PathfindingService::class)
            ->findPath('plot:plot-lonely', 'node:pn-iso-anchor', self::CEMETERY);

        $this->assertFalse($result['reachable']);
        $this->assertSame([], $result['path']);
        $this->assertSame(0, $result['totalDistance']);
    }

    // -----------------------------------------------------------------------
    // Mixed plot_connections rows (plot <-> walkway-node edges).
    //
    // `plot_connections` is intentionally untyped on its endpoints: a path
    // node id can legitimately live in from_plot_id / to_plot_id. The graph
    // resolver disambiguates node-first, so column names are not
    // load-bearing for direction and a mixed row still becomes a real
    // undirected edge.
    // -----------------------------------------------------------------------

    /**
     * Independent reference haversine (metres) — recomputed in the test so
     * expected values never come from PathfindingService::haversine().
     */
    private function expectedHaversine(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $earthRadius = 6371000.0;
        $dLat = deg2rad($lat2 - $lat1);
        $dLng = deg2rad($lng2 - $lng1);
        $a = sin($dLat / 2) ** 2
            + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;

        return 2 * $earthRadius * atan2(sqrt($a), sqrt(1 - $a));
    }

    public function test_mixed_plot_to_path_node_connection_becomes_a_graph_edge(): void
    {
        PathNode::create([
            'id' => 'pn-mixed', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5190, 'lng' => 121.1820, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        Plot::factory()->create([
            'id' => 'plot-mixed', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5195, 'lng' => 121.1825, 'plot_number' => 'MIX-1',
        ]);
        PlotConnection::create([
            'id' => 'plc-mixed-1', 'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-mixed', 'to_plot_id' => 'pn-mixed',
        ]);

        $graph = app(PathfindingService::class)->graph(self::CEMETERY);

        $this->assertArrayHasKey('node:pn-mixed', $graph['adjacency']['plot:plot-mixed']);
        $this->assertArrayHasKey('plot:plot-mixed', $graph['adjacency']['node:pn-mixed']);

        $expected = $this->expectedHaversine(16.5195, 121.1825, 16.5190, 121.1820);
        $this->assertEqualsWithDelta(
            $expected,
            $graph['adjacency']['plot:plot-mixed']['node:pn-mixed'],
            1.0,
            'mixed edge weight must be the haversine distance in metres',
        );
    }

    public function test_mixed_connection_with_endpoint_reversed_produces_same_edge(): void
    {
        PathNode::create([
            'id' => 'pn-mixed', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5190, 'lng' => 121.1820, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        Plot::factory()->create([
            'id' => 'plot-mixed', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5195, 'lng' => 121.1825, 'plot_number' => 'MIX-1',
        ]);
        // Same logical edge, endpoint columns swapped: a path node id in
        // from_plot_id must resolve exactly as it does in to_plot_id.
        PlotConnection::create([
            'id' => 'plc-mixed-2', 'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'pn-mixed', 'to_plot_id' => 'plot-mixed',
        ]);

        $graph = app(PathfindingService::class)->graph(self::CEMETERY);

        $this->assertArrayHasKey('node:pn-mixed', $graph['adjacency']['plot:plot-mixed']);
        $this->assertArrayHasKey('plot:plot-mixed', $graph['adjacency']['node:pn-mixed']);

        $expected = $this->expectedHaversine(16.5195, 121.1825, 16.5190, 121.1820);
        $this->assertEqualsWithDelta(
            $expected,
            $graph['adjacency']['node:pn-mixed']['plot:plot-mixed'],
            1.0,
        );
    }

    public function test_mixed_connection_to_plot_in_other_cemetery_is_dropped(): void
    {
        $other = 'mixed-other-park';

        PathNode::create([
            'id' => 'pn-cross', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5190, 'lng' => 121.1820, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        Plot::factory()->create([
            'id' => 'plot-cross', 'cemetery_id' => $other,
            'lat' => 16.6000, 'lng' => 121.2000, 'plot_number' => 'CROSS',
        ]);
        // A stale / hand-edited row scoped to this cemetery but naming a
        // plot that lives in another park: the edge must be dropped, not
        // silently joined across the boundary.
        PlotConnection::create([
            'id' => 'plc-cross-1', 'cemetery_id' => self::CEMETERY,
            'from_plot_id' => 'plot-cross', 'to_plot_id' => 'pn-cross',
        ]);

        $graphA = app(PathfindingService::class)->graph(self::CEMETERY);
        $graphB = app(PathfindingService::class)->graph($other);

        // Both vertices exist — each in its own cemetery's graph.
        $this->assertArrayHasKey('node:pn-cross', $graphA['nodes']);
        $this->assertArrayHasKey('plot:plot-cross', $graphB['nodes']);

        // Neither is a neighbour of the other, in either scoped graph.
        $this->assertSame([], $graphA['adjacency']['node:pn-cross']);
        $this->assertArrayNotHasKey('plot:plot-cross', $graphA['adjacency']);
        $this->assertSame([], $graphB['adjacency']['plot:plot-cross']);
    }

    public function test_bare_id_prefers_node_over_plot_when_both_exist(): void
    {
        // Raw id "42" belongs to both a walkway node (wired into the network)
        // and an isolated plot in the same cemetery. The HTTP layer accepts
        // the bare id because it is a real path node — the route must start
        // at the gate, not silently flip onto the plot vertex and go dark.
        PathNode::create([
            'id' => '42', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5180, 'lng' => 121.1806, 'node_label' => 'Gate 42',
            'node_type' => 'entrance', 'is_accessible' => true,
        ]);
        PathNode::create([
            'id' => 'pn-rival', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5190, 'lng' => 121.1820, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathConnection::create([
            'id' => 'pcr-1', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => '42', 'to_node_id' => 'pn-rival', 'distance_weight' => 170,
        ]);
        Plot::factory()->create([
            'id' => '42', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5250, 'lng' => 121.1850, 'plot_number' => 'RIVAL-42',
        ]);

        $res = $this->getJson(
            '/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=42&to=pn-rival'
        )->assertOk();

        $this->assertTrue($res->json('data.reachable'), 'bare id must resolve to the path node, not the plot');
        $this->assertSame(
            ['42', 'pn-rival'],
            array_column($res->json('data.path'), 'nodeId'),
            'the route follows the walkway chain, never the isolated plot vertex',
        );
    }
}
