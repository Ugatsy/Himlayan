<?php

namespace Tests\Feature;

use App\Models\BorderNode;
use App\Models\CemeteryMap;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\PlotConnection;
use App\Models\User;
use App\Services\CemeteryBoundaryService;
use App\Services\PathfindingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Walkway network contract: drawing, editing, deletion, graph construction and
 * routing. These are the guarantees the Engineer Workspace relies on.
 */
class PathNetworkTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY = 'default-himlayan';

    private const OTHER_CEMETERY = 'cemetery-b';

    private function superAdmin(): User
    {
        return User::factory()->create([
            'role' => 'super_admin',
            'email_verified_at' => now(),
        ]);
    }

    /**
     * Seed a simple 3-node walkway chain (gate -> mid -> end).
     *
     * @return array{0: string, 1: string, 2: string} the chain's node ids
     */
    private function seedChain(string $cemeteryId = self::CEMETERY, string $prefix = 'a'): array
    {
        $gate = PathNode::create([
            'id' => "pn-$prefix-gate", 'cemetery_id' => $cemeteryId,
            'lat' => 16.5180, 'lng' => 121.1806, 'node_label' => 'Main Gate',
            'node_type' => 'entrance', 'is_accessible' => true,
        ]);
        $mid = PathNode::create([
            'id' => "pn-$prefix-mid", 'cemetery_id' => $cemeteryId,
            'lat' => 16.5181, 'lng' => 121.1807, 'node_label' => 'Mid',
            'node_type' => 'path', 'is_accessible' => true,
        ]);
        $end = PathNode::create([
            'id' => "pn-$prefix-end", 'cemetery_id' => $cemeteryId,
            'lat' => 16.5190, 'lng' => 121.1820, 'node_label' => 'End',
            'node_type' => 'path', 'is_accessible' => true,
        ]);

        PathConnection::create([
            'id' => "pc-$prefix-1", 'cemetery_id' => $cemeteryId,
            'from_node_id' => $gate->id, 'to_node_id' => $mid->id, 'distance_weight' => 15,
        ]);
        PathConnection::create([
            'id' => "pc-$prefix-2", 'cemetery_id' => $cemeteryId,
            'from_node_id' => $mid->id, 'to_node_id' => $end->id, 'distance_weight' => 171,
        ]);

        return [$gate->id, $mid->id, $end->id];
    }

    // -----------------------------------------------------------------------
    // Drawing
    // -----------------------------------------------------------------------

    public function test_bulk_store_persists_a_whole_pathway_with_its_edges(): void
    {
        $admin = $this->superAdmin();

        $res = $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'pathway_name' => 'Main Walk',
                'nodes' => [
                    ['lat' => 16.5180, 'lng' => 121.1806],
                    ['lat' => 16.5185, 'lng' => 121.1812],
                    ['lat' => 16.5190, 'lng' => 121.1818],
                ],
            ])
            ->assertCreated();

        $nodes = $res->json('data.nodes');
        $connections = $res->json('data.connections');

        $this->assertCount(3, $nodes);
        // N points produce N-1 routing edges — that is what makes it walkable.
        $this->assertCount(2, $connections);

        foreach ($nodes as $node) {
            $this->assertSame(self::CEMETERY, $node['cemetery_id']);
            $this->assertSame('path', $node['node_type']);
        }

        $this->assertSame($nodes[0]['id'], $connections[0]['from_node_id']);
        $this->assertSame($nodes[1]['id'], $connections[0]['to_node_id']);
        $this->assertSame($nodes[1]['id'], $connections[1]['from_node_id']);
        $this->assertSame($nodes[2]['id'], $connections[1]['to_node_id']);

        foreach ($connections as $edge) {
            $this->assertSame(self::CEMETERY, $edge['cemetery_id']);
            $this->assertSame('Main Walk', $edge['pathway_name']);
            $this->assertGreaterThan(0, $edge['distance_weight']);
        }

        $this->assertSame(3, PathNode::count());
        $this->assertSame(2, PathConnection::count());
    }

    public function test_drawing_allows_half_meter_spacing_but_still_rejects_near_duplicate_points(): void
    {
        $this->actingAs($this->superAdmin());
        // About 0.67 m apart: below the old 1 m minimum, above the new 0.5 m minimum.
        $this->postJson('/api/path-nodes/bulk', [
            'cemetery_id' => self::CEMETERY,
            'nodes' => [
                ['lat' => 16.518000, 'lng' => 121.1806],
                ['lat' => 16.518006, 'lng' => 121.1806],
            ],
        ])->assertCreated();

        $this->postJson('/api/path-nodes/bulk', [
            'cemetery_id' => self::CEMETERY,
            'nodes' => [
                ['lat' => 16.518000, 'lng' => 121.1806],
                ['lat' => 16.518002, 'lng' => 121.1806],
            ],
        ])->assertUnprocessable();
        $this->assertSame(2, PathNode::count());
        $this->assertSame(1, PathConnection::count());
    }

    public function test_bulk_store_rejects_malformed_geometry_without_persisting_anything(): void
    {
        $admin = $this->superAdmin();

        // Fewer than two points is not a pathway.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [['lat' => 16.5180, 'lng' => 121.1806]],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('nodes');

        // Consecutive points that do not move are not a segment.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [
                    ['lat' => 16.5180, 'lng' => 121.1806],
                    ['lat' => 16.5180, 'lng' => 121.1806],
                ],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('nodes');

        // Out-of-range coordinates must never reach the routing graph.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [
                    ['lat' => 16.5180, 'lng' => 121.1806],
                    ['lat' => 999, 'lng' => 121.1806],
                ],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('nodes.1.lat');

        $this->assertSame(0, PathNode::count());
        $this->assertSame(0, PathConnection::count());
    }

    public function test_path_node_store_rejects_out_of_range_coordinates(): void
    {
        $admin = $this->superAdmin();

        $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5,
                'lng' => 200,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('lng');
    }

    // -----------------------------------------------------------------------
    // Boundary ring integrity
    //
    // Border markers used to be stored with every `sequence` at 0, so the ring
    // was assembled in UUID order. That produced a self-intersecting outline
    // whose "interior" was two small lobes, and every legitimate path node was
    // then rejected as being outside the cemetery.
    // -----------------------------------------------------------------------

    /**
     * A quadrilateral whose corners, in id order, cross over themselves.
     *
     * The four corners are listed in the order `sequence, id` returns them, so
     * this is exactly the shape the service used to build.
     *
     * @return array<int, array{0: float, 1: float}>
     */
    private function bowTieCorners(): array
    {
        return [
            [16.5184522, 121.2104227],
            [16.5173673, 121.2076950],
            [16.5162714, 121.2097495],
            [16.5194402, 121.2085586],
        ];
    }

    public function test_a_scrambled_border_ring_still_accepts_nodes_inside_the_park(): void
    {
        $admin = $this->superAdmin();

        foreach ($this->bowTieCorners() as $index => [$lat, $lng]) {
            BorderNode::create([
                'id' => 'bn-'.($index + 1),
                'cemetery_id' => self::CEMETERY,
                // Every marker ties at 0, exactly as the editor used to save them.
                'sequence' => 0,
                'lat' => $lat,
                'lng' => $lng,
            ]);
        }

        // The centre of the park must read as inside, not outside.
        $res = $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5178558,
                'lng' => 121.2090588,
            ]);

        $res->assertOk();
        $this->assertSame(1, PathNode::count());
    }

    public function test_a_scrambled_border_ring_still_accepts_a_whole_pathway(): void
    {
        $admin = $this->superAdmin();

        foreach ($this->bowTieCorners() as $index => [$lat, $lng]) {
            BorderNode::create([
                'id' => 'bn-'.($index + 1),
                'cemetery_id' => self::CEMETERY,
                'sequence' => 0,
                'lat' => $lat,
                'lng' => $lng,
            ]);
        }

        $res = $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [
                    ['lat' => 16.5170636, 'lng' => 121.2083769],
                    ['lat' => 16.5186480, 'lng' => 121.2097408],
                ],
            ]);

        $res->assertCreated();
        $this->assertSame(2, PathNode::count());
        $this->assertSame(1, PathConnection::count());
    }

    public function test_a_node_genuinely_outside_the_boundary_is_still_rejected(): void
    {
        $admin = $this->superAdmin();

        foreach ($this->bowTieCorners() as $index => [$lat, $lng]) {
            BorderNode::create([
                'id' => 'bn-'.($index + 1),
                'cemetery_id' => self::CEMETERY,
                'sequence' => 0,
                'lat' => $lat,
                'lng' => $lng,
            ]);
        }

        // Well north-east of every corner.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5294402,
                'lng' => 121.2204227,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('lat');

        $this->assertSame(0, PathNode::count());
    }

    public function test_a_correctly_sequenced_border_ring_is_left_in_its_stored_order(): void
    {
        $corners = $this->bowTieCorners();
        $service = app(CemeteryBoundaryService::class);

        // The same four corners, walked as a real loop (north-west -> north-east
        // -> south -> west). The repair must leave a valid ring alone.
        $ordered = [$corners[3], $corners[0], $corners[2], $corners[1]];

        foreach ($ordered as $index => [$lat, $lng]) {
            BorderNode::create([
                'id' => 'bn-'.($index + 1),
                'cemetery_id' => self::CEMETERY,
                'sequence' => $index,
                'lat' => $lat,
                'lng' => $lng,
            ]);
        }

        $ring = $service->ring(self::CEMETERY);

        $this->assertNotNull($ring);
        $this->assertSame($ordered, $ring);
    }

    public function test_a_cemetery_without_a_boundary_still_accepts_a_node(): void
    {
        $admin = $this->superAdmin();

        // No border markers recorded: the outline is unknown, not invalid, so a
        // new map must still be layable before its border is finished.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5180,
                'lng' => 121.1806,
            ])
            ->assertOk();
    }

    public function test_a_border_node_saved_without_a_sequence_is_appended_to_the_loop(): void
    {
        $admin = $this->superAdmin();

        foreach ([0, 1, 2] as $index => $sequence) {
            $this->actingAs($admin)->postJson('/api/border-nodes', [
                'cemetery_id' => self::CEMETERY,
                'border_type' => 'cemetery_boundary',
                'sequence' => $sequence,
                'lat' => 16.5180 + ($index * 0.0005),
                'lng' => 121.1806,
            ])->assertOk();
        }

        $this->actingAs($admin)
            ->postJson('/api/border-nodes', [
                'cemetery_id' => self::CEMETERY,
                'border_type' => 'cemetery_boundary',
                'lat' => 16.5195,
                'lng' => 121.1806,
            ])
            ->assertOk();

        $last = BorderNode::query()->orderByDesc('sequence')->first();

        $this->assertNotNull($last);
        // Appended, not tied at 0 — a tie would leave the order to an id sort.
        $this->assertSame(3, (int) $last->sequence);
    }

    // -----------------------------------------------------------------------
    // Editing
    // -----------------------------------------------------------------------

    public function test_editing_a_pathway_reuses_node_ids_and_keeps_branch_edges(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        // A spur branching off the midpoint, which the edit must not destroy.
        PathNode::create([
            'id' => 'pn-spur', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5182, 'lng' => 121.1809, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathConnection::create([
            'id' => 'pc-spur', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => $midId, 'to_node_id' => 'pn-spur', 'distance_weight' => 40,
        ]);

        $res = $this->actingAs($admin)
            ->putJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [
                    ['id' => $gateId, 'lat' => 16.5180, 'lng' => 121.1806],
                    ['id' => $midId, 'lat' => 16.5185, 'lng' => 121.1811],
                    ['id' => $endId, 'lat' => 16.5190, 'lng' => 121.1820],
                ],
            ])
            ->assertOk();

        $nodes = $res->json('data.nodes');

        // Editing must never fork a second pathway.
        $this->assertSame([$gateId, $midId, $endId], array_column($nodes, 'id'));
        $this->assertSame(4, PathNode::count());

        // The midpoint really moved.
        $this->assertSame(16.5185, PathNode::find($midId)->lat);

        // The branch edge survives; only internal chain edges are rebuilt.
        $this->assertDatabaseHas('path_connections', [
            'id' => 'pc-spur',
            'from_node_id' => $midId,
            'to_node_id' => 'pn-spur',
        ]);
        $this->assertSame(3, PathConnection::count());
    }

    public function test_editing_a_pathway_cannot_touch_another_cemetery(): void
    {
        $admin = $this->superAdmin();
        PathNode::create([
            'id' => 'pn-foreign', 'cemetery_id' => self::OTHER_CEMETERY,
            'lat' => 16.5180, 'lng' => 121.1806, 'node_type' => 'path', 'is_accessible' => true,
        ]);

        $this->actingAs($admin)
            ->putJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [
                    ['id' => 'pn-foreign', 'lat' => 16.5200, 'lng' => 121.1900],
                    ['id' => null, 'lat' => 16.5201, 'lng' => 121.1901],
                ],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('nodes');

        $this->assertSame(16.518, PathNode::find('pn-foreign')->lat);
    }

    public function test_a_path_node_cannot_be_reassigned_to_another_cemetery(): void
    {
        $admin = $this->superAdmin();
        [, $midId] = $this->seedChain();

        $this->actingAs($admin)
            ->putJson('/api/path-nodes/'.$midId, ['cemetery_id' => self::OTHER_CEMETERY])
            ->assertStatus(422)
            ->assertJsonValidationErrors('cemetery_id');

        $this->assertSame(self::CEMETERY, PathNode::find($midId)->cemetery_id);
    }

    // -----------------------------------------------------------------------
    // Deletion
    // -----------------------------------------------------------------------

    public function test_deleting_a_pathway_removes_its_nodes_and_every_dangling_edge(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'node_ids' => [$gateId, $midId, $endId],
            ])
            ->assertOk()
            ->assertJsonPath('data.deleted', 3);

        $this->assertSame(0, PathNode::count());
        $this->assertSame(0, PathConnection::count());
    }

    public function test_deleting_a_pathway_leaves_other_cemeteries_untouched(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain(self::CEMETERY, 'a');
        [$gateId, $midId, $endId] = $this->seedChain(self::OTHER_CEMETERY, 'b');

        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'node_ids' => ['pn-a-gate', 'pn-a-mid', 'pn-a-end'],
            ])
            ->assertOk();

        $this->assertSame(3, PathNode::count());
        $this->assertSame(2, PathConnection::count());
        $this->assertSame(self::OTHER_CEMETERY, PathNode::find($gateId)->cemetery_id);
        unset($midId, $endId);
    }

    public function test_deleting_a_pathway_cannot_reach_into_another_cemetery(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'node_ids' => ['pn-b-gate', 'pn-b-mid', 'pn-b-end'],
            ])
            ->assertOk()
            ->assertJsonPath('data.deleted', 0);

        $this->assertSame(3, PathNode::count());
        $this->assertSame(2, PathConnection::count());
    }

    // -----------------------------------------------------------------------
    // Connection sync
    // -----------------------------------------------------------------------

    public function test_syncing_an_empty_connection_set_clears_the_pathway_network(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain();

        $this->assertSame(2, PathConnection::count());

        // This is the regression that left deleted pathways routable forever:
        // the editor used to skip the request when the list became empty.
        $this->actingAs($admin)
            ->postJson('/api/path-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [],
            ])
            ->assertOk();

        $this->assertSame(0, PathConnection::count());
    }

    public function test_connection_sync_rejects_edges_naming_another_cemetery(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        $this->actingAs($admin)
            ->postJson('/api/path-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [['fromId' => 'pn-b-gate', 'toId' => 'pn-b-mid']],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('connections');

        $this->assertSame(2, PathConnection::count());
    }

    public function test_connection_sync_collapses_reversed_duplicates(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId] = $this->seedChain();

        $this->actingAs($admin)
            ->postJson('/api/path-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [
                    ['fromId' => $gateId, 'toId' => $midId],
                    ['fromId' => $midId, 'toId' => $gateId],
                    ['fromId' => $midId, 'toId' => $gateId],
                ],
            ])
            ->assertOk();

        $this->assertSame(1, PathConnection::count());
    }

    public function test_syncing_the_walkway_network_leaves_lot_adjacency_intact(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain();

        // Lot adjacency lives in a different table and must survive a walkway
        // sync. The editor polls both graphs and merges them into one client
        // list; if syncing one ever cleared the other, lot-to-lot walking
        // order would silently vanish on the next poll.
        $this->actingAs($admin)
            ->postJson('/api/plot-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [['fromId' => 'pn-a-gate', 'toId' => 'pn-a-end']],
            ])
            ->assertOk();

        $this->assertSame(1, PlotConnection::count());

        // Replace the walkway edge set with an empty list.
        $this->actingAs($admin)
            ->postJson('/api/path-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [],
            ])
            ->assertOk();

        $this->assertSame(0, PathConnection::count());
        $this->assertSame(1, PlotConnection::count(), 'Lot adjacency must not be wiped by a walkway sync');
    }

    public function test_syncing_lot_adjacency_leaves_the_walkway_network_intact(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain();

        $this->actingAs($admin)
            ->postJson('/api/plot-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [],
            ])
            ->assertOk();

        $this->assertSame(0, PlotConnection::count());
        $this->assertSame(2, PathConnection::count(), 'The walkway graph must not be wiped by a lot-adjacency sync');
    }

    public function test_a_pathway_delete_does_not_remove_a_lot_adjacency_edge_of_another_cemetery(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain(self::CEMETERY, 'a');
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        $this->actingAs($admin)
            ->postJson('/api/plot-connections/sync', [
                'cemetery_id' => self::OTHER_CEMETERY,
                'connections' => [['fromId' => 'pn-b-gate', 'toId' => 'pn-b-end']],
            ])
            ->assertOk();

        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'node_ids' => [$gateId, $midId, $endId],
            ])
            ->assertOk();

        // Deleting park A's walkway must leave park B's rows intact.
        $this->assertSame(3, PathNode::count());
        $this->assertSame(2, PathConnection::count());
        $this->assertSame(1, PlotConnection::count());
    }

    // -----------------------------------------------------------------------
    // Pathfinding
    // -----------------------------------------------------------------------

    public function test_astar_follows_the_saved_walkway_instead_of_drawing_a_straight_line(): void
    {
        [$gateId, , $endId] = $this->seedChain();

        $res = $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$gateId.'&to='.$endId)
            ->assertOk()
            ->assertJsonPath('data.reachable', true);

        $steps = $res->json('data.path');

        $this->assertSame([$gateId, 'pn-a-mid', $endId], array_column($steps, 'nodeId'));
        $this->assertSame(0, $steps[0]['distanceFromPrevious']);
        $this->assertGreaterThan(0, $res->json('data.totalDistance'));
    }

    public function test_astar_reports_no_route_instead_of_a_straight_line(): void
    {
        $this->seedChain();

        // An island with no connection to the main chain.
        PathNode::create([
            'id' => 'pn-island', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5300, 'lng' => 121.1900, 'node_type' => 'path', 'is_accessible' => true,
        ]);

        $res = $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=pn-a-gate&to=pn-island')
            ->assertOk();

        // Previously this returned a 2-point straight line through the cemetery.
        $this->assertFalse($res->json('data.reachable'));
        $this->assertSame([], $res->json('data.path'));
        $this->assertSame(0, $res->json('data.totalDistance'));
        $this->assertNotNull($res->json('data.reason'));
    }

    public function test_routing_cannot_cross_into_another_cemetery(): void
    {
        $this->seedChain(self::CEMETERY, 'a');
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        $graph = app(PathfindingService::class)->graph(self::CEMETERY);

        $this->assertArrayHasKey('node:pn-a-gate', $graph['nodes']);
        $this->assertArrayNotHasKey('node:pn-b-gate', $graph['nodes']);

        // A node id from the other park is refused outright, rather than
        // accepted and then reported as unreachable: the endpoint is not part
        // of the cemetery being viewed.
        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=pn-a-gate&to=pn-b-end')
            ->assertStatus(422)
            ->assertJsonPath('success', false);

        // The same request without a scope is refused before any graph is built.
        $this->getJson('/api/pathfinding/find-path?from=pn-a-gate&to=pn-b-end')
            ->assertStatus(400)
            ->assertJsonValidationErrors('cemetery_id');

        // And the other cemetery's own network still routes on its own.
        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::OTHER_CEMETERY.'&from=pn-b-gate&to=pn-b-end')
            ->assertOk()
            ->assertJsonPath('data.reachable', true);
    }

    public function test_a_coordinate_snaps_to_the_nearest_node_of_the_requested_cemetery_only(): void
    {
        // Park A: a gate far from the destination.
        PathNode::create([
            'id' => 'pn-snap-a', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5000, 'lng' => 121.1000, 'node_label' => 'A gate',
            'node_type' => 'entrance', 'is_accessible' => true,
        ]);

        // Park B: a node sitting exactly on the destination, so it is by far the
        // closest node in the whole database. Requesting park A must still snap
        // to park A's node, never to this one.
        PathNode::create([
            'id' => 'pn-snap-b', 'cemetery_id' => self::OTHER_CEMETERY,
            'lat' => 16.5300, 'lng' => 121.1900, 'node_label' => 'B node',
            'node_type' => 'path', 'is_accessible' => true,
        ]);

        $destination = ':16.5300,121.1900';

        $inA = $this->getJson(
            '/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=:16.5000,121.1000&to='.$destination
        )->assertOk();

        $snappedTo = array_column($inA->json('data.path'), 'nodeId');
        $this->assertContains('pn-snap-a', $snappedTo);
        $this->assertNotContains('pn-snap-b', $snappedTo, 'Park B\'s closer node leaked into park A\'s route');

        // The same destination under park B's scope reaches park B's node.
        $inB = $this->getJson(
            '/api/pathfinding/find-path?cemetery_id='.self::OTHER_CEMETERY.'&from=:16.5000,121.1000&to='.$destination
        )->assertOk();

        $this->assertContains('pn-snap-b', array_column($inB->json('data.path'), 'nodeId'));
        $this->assertNotContains('pn-snap-a', array_column($inB->json('data.path'), 'nodeId'));
    }

    public function test_routing_from_a_coordinate_snaps_onto_the_nearest_node(): void
    {
        $this->seedChain();

        $res = $this->getJson(
            '/api/pathfinding/find-path?cemetery_id='.self::CEMETERY
            .'&from=:16.5190,121.1820&to=:16.5180,121.1806'
        )->assertOk();

        $this->assertTrue($res->json('data.reachable'));
        // Both endpoints snapped onto the network and produced a real chain.
        $this->assertSame('pn-a-end', $res->json('data.path.0.nodeId'));
        $this->assertSame('pn-a-gate', last($res->json('data.path'))['nodeId']);
    }

    public function test_non_walkable_nodes_are_excluded_from_routing(): void
    {
        [, $midId] = $this->seedChain();

        PathNode::find($midId)->update(['is_accessible' => false]);

        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=pn-a-gate&to=pn-a-end')
            ->assertOk()
            ->assertJsonPath('data.reachable', false);
    }

    public function test_find_path_still_requires_both_endpoints(): void
    {
        $this->getJson('/api/pathfinding/find-path')->assertStatus(400);
        $this->getJson('/api/pathfinding/find-path?from=pn-a-gate')->assertStatus(400);
    }

    public function test_graph_reports_each_node_once_when_edges_converge(): void
    {
        [, $midId] = $this->seedChain();

        // Two routes into the endpoint: A* must still expand each node once.
        PathNode::create([
            'id' => 'pn-alt', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5175, 'lng' => 121.1825, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathConnection::create([
            'id' => 'pc-alt', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-alt', 'to_node_id' => 'pn-a-end', 'distance_weight' => 200,
        ]);
        PathConnection::create([
            'id' => 'pc-alt2', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-alt', 'to_node_id' => $midId, 'distance_weight' => 300,
        ]);

        $res = $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=pn-a-gate&to=pn-a-end')
            ->assertOk();

        $this->assertTrue($res->json('data.reachable'));
        // 5 nodes, each expanded at most once.
        $this->assertLessThanOrEqual(5, $res->json('data.nodesVisited'));
        $this->assertSame('pn-a-end', last($res->json('data.path'))['nodeId']);
    }

    public function test_an_edge_to_a_non_walkable_node_does_not_break_graph_construction(): void
    {
        $this->seedChain();

        // A legitimately-persisted edge whose endpoint is excluded from the
        // walkable graph (a closed stair / maintenance spur).
        PathNode::create([
            'id' => 'pn-closed', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5183, 'lng' => 121.1815, 'node_type' => 'path', 'is_accessible' => false,
        ]);
        PathConnection::create([
            'id' => 'pc-closed', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-a-mid', 'to_node_id' => 'pn-closed', 'distance_weight' => 40,
        ]);

        $res = $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=pn-a-gate&to=pn-a-end')
            ->assertOk();

        $this->assertTrue($res->json('data.reachable'));
        $this->assertSame('pn-a-end', last($res->json('data.path'))['nodeId']);

        // The closed spur is simply not a node in the graph.
        $graph = app(PathfindingService::class)->graph(self::CEMETERY);
        $this->assertArrayNotHasKey('node:pn-closed', $graph['nodes']);
        $this->assertArrayNotHasKey('node:pn-closed', $graph['adjacency']['node:pn-a-mid']);
    }

    public function test_path_connections_are_scoped_by_cemetery(): void
    {
        $this->seedChain(self::CEMETERY, 'a');
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        $scoped = $this->getJson('/api/path-connections?cemetery_id='.self::CEMETERY)
            ->assertOk()
            ->json('data');

        $this->assertCount(2, $scoped);
        foreach ($scoped as $edge) {
            $this->assertSame(self::CEMETERY, $edge['cemetery_id']);
        }
    }

    public function test_path_mutations_require_authentication(): void
    {
        $this->postJson('/api/path-nodes/bulk', [
            'cemetery_id' => self::CEMETERY,
            'nodes' => [['lat' => 16.5180, 'lng' => 121.1806], ['lat' => 16.5185, 'lng' => 121.1812]],
        ])->assertUnauthorized();

        $this->postJson('/api/path-connections/sync', [
            'cemetery_id' => self::CEMETERY,
            'connections' => [],
        ])->assertUnauthorized();

        $this->postJson('/api/path-connections', [
            'cemetery_id' => self::CEMETERY,
            'from_node_id' => 'pn-a-gate',
            'to_node_id' => 'pn-a-mid',
        ])->assertUnauthorized();

        $this->deleteJson('/api/path-connections', [
            'cemetery_id' => self::CEMETERY,
            'edge_id' => 'pc-a-1',
        ])->assertUnauthorized();

        $this->postJson('/api/path-connections/split', [
            'cemetery_id' => self::CEMETERY,
            'edge_id' => 'pc-a-1',
            'lat' => 16.5180,
            'lng' => 121.1806,
        ])->assertUnauthorized();
    }

    // -----------------------------------------------------------------------
    // Node limit
    // -----------------------------------------------------------------------

    public function test_a_pathway_is_not_capped_at_an_arbitrary_number_of_nodes(): void
    {
        $admin = $this->superAdmin();

        // The editor used to refuse anything past a handful of points. There is
        // no limit now, so build a genuinely long walkway: 120 nodes / 119 edges.
        $points = [];
        for ($i = 0; $i < 120; $i++) {
            $points[] = ['lat' => 16.5180 + ($i * 0.0001), 'lng' => 121.1806];
        }

        $res = $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => $points,
            ])
            ->assertCreated();

        $this->assertCount(120, $res->json('data.nodes'));
        $this->assertCount(119, $res->json('data.connections'));
        $this->assertSame(120, PathNode::count());
        $this->assertSame(119, PathConnection::count());

        // And the whole thing is still one walkable chain end to end.
        $first = $res->json('data.nodes.0.id');
        $last = $res->json('data.nodes.119.id');

        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$first.'&to='.$last)
            ->assertOk()
            ->assertJsonPath('data.reachable', true)
            ->assertJsonCount(120, 'data.path');
    }

    // -----------------------------------------------------------------------
    // Independent nodes and manual connections
    // -----------------------------------------------------------------------

    public function test_a_node_can_exist_on_its_own_before_it_is_connected_to_anything(): void
    {
        $admin = $this->superAdmin();

        $res = $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5180,
                'lng' => 121.1806,
            ])
            ->assertOk();

        $id = $res->json('data.id');

        $this->assertSame(self::CEMETERY, $res->json('data.cemetery_id'));
        $this->assertSame(0, PathConnection::count());

        // It is a real node of the network, just an isolated one for now.
        $this->assertArrayHasKey('node:'.$id, app(PathfindingService::class)->graph(self::CEMETERY)['nodes']);
        $this->assertSame([], app(PathfindingService::class)->graph(self::CEMETERY)['adjacency']['node:'.$id]);
    }

    public function test_two_existing_nodes_can_be_connected_by_hand(): void
    {
        $admin = $this->superAdmin();

        // Two standalone nodes, no chain between them.
        $a = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY, 'lat' => 16.5180, 'lng' => 121.1806,
        ])->assertOk()->json('data.id');

        $b = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY, 'lat' => 16.5190, 'lng' => 121.1820,
        ])->assertOk()->json('data.id');

        $this->assertSame(0, PathConnection::count());

        $edge = $this->actingAs($admin)
            ->postJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $a,
                'to_node_id' => $b,
                'pathway_name' => 'Handmade Link',
            ])
            ->assertCreated()
            ->json('data');

        // A real persisted edge, not a visual-only line.
        $this->assertDatabaseHas('path_connections', [
            'id' => $edge['id'],
            'from_node_id' => $a,
            'to_node_id' => $b,
            'cemetery_id' => self::CEMETERY,
            'pathway_name' => 'Handmade Link',
        ]);
        $this->assertGreaterThan(0, $edge['distance_weight']);
    }

    public function test_a_node_cannot_be_connected_to_itself(): void
    {
        $admin = $this->superAdmin();
        [$gateId] = $this->seedChain();

        $before = PathConnection::count();

        $this->actingAs($admin)
            ->postJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $gateId,
                'to_node_id' => $gateId,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('to_node_id');

        $this->assertSame($before, PathConnection::count());
    }

    public function test_the_same_pair_of_nodes_cannot_be_connected_twice(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId] = $this->seedChain();
        $before = PathConnection::count();

        // Already joined by the seeded chain.
        $this->actingAs($admin)
            ->postJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $gateId,
                'to_node_id' => $midId,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('to_node_id');

        // The graph is undirected, so the reversed pair is the same walkway.
        $this->actingAs($admin)
            ->postJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $midId,
                'to_node_id' => $gateId,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('to_node_id');

        $this->assertSame($before, PathConnection::count());
    }

    public function test_nodes_cannot_be_connected_across_cemeteries(): void
    {
        $admin = $this->superAdmin();
        [$gateId] = $this->seedChain(self::CEMETERY, 'a');
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        $this->actingAs($admin)
            ->postJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $gateId,
                'to_node_id' => 'pn-b-mid',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('nodes');

        // Park B's network is untouched.
        $this->assertSame(2, PathConnection::query()->where('cemetery_id', self::OTHER_CEMETERY)->count());
        $this->assertSame(2, PathConnection::query()->where('cemetery_id', self::CEMETERY)->count());
    }

    public function test_a_node_cannot_be_connected_to_a_deleted_or_unknown_node(): void
    {
        $admin = $this->superAdmin();
        [$gateId] = $this->seedChain();
        $before = PathConnection::count();

        $this->actingAs($admin)
            ->postJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $gateId,
                'to_node_id' => 'pn-does-not-exist',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('nodes');

        $this->assertSame($before, PathConnection::count());
    }

    public function test_manually_connected_nodes_are_routable_without_any_further_wiring(): void
    {
        $admin = $this->superAdmin();

        $a = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY, 'lat' => 16.5180, 'lng' => 121.1806,
        ])->json('data.id');
        $b = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY, 'lat' => 16.5190, 'lng' => 121.1820,
        ])->json('data.id');

        // Before connecting, there is genuinely no route.
        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$a.'&to='.$b)
            ->assertOk()
            ->assertJsonPath('data.reachable', false);

        $this->actingAs($admin)
            ->postJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $a,
                'to_node_id' => $b,
            ])
            ->assertCreated();

        // The one hand-made edge is all A* needs.
        $res = $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$a.'&to='.$b)
            ->assertOk()
            ->assertJsonPath('data.reachable', true);

        $this->assertSame([$a, $b], array_column($res->json('data.path'), 'nodeId'));
        $this->assertGreaterThan(0, $res->json('data.totalDistance'));
    }

    public function test_a_branch_graph_routes_through_its_junction(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        // A spur off the midpoint: A - B - C with B also reaching D and E.
        $spur = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY, 'lat' => 16.5183, 'lng' => 121.1815,
        ])->assertOk()->json('data.id');

        $this->actingAs($admin)
            ->postJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $midId,
                'to_node_id' => $spur,
            ])
            ->assertCreated();

        $graph = app(PathfindingService::class)->graph(self::CEMETERY);

        // Degree 3 at the junction — a real branch, not a forced single chain.
        $this->assertSame(3, count($graph['adjacency']['node:'.$midId]));

        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$spur.'&to='.$endId)
            ->assertOk()
            ->assertJsonPath('data.reachable', true)
            ->assertJsonPath('data.path.0.nodeId', $spur)
            ->assertJsonPath('data.path.1.nodeId', $midId)
            ->assertJsonPath('data.path.2.nodeId', $endId);
    }

    // -----------------------------------------------------------------------
    // Disconnecting
    // -----------------------------------------------------------------------

    public function test_disconnecting_two_nodes_removes_only_that_edge(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        $this->actingAs($admin)
            ->deleteJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $midId,
                'to_node_id' => $endId,
            ])
            ->assertOk()
            ->assertJsonPath('data.deleted', 1);

        // Both nodes survive; only the edge between them is gone.
        $this->assertSame(3, PathNode::count());
        $this->assertDatabaseMissing('path_connections', [
            'from_node_id' => $midId,
            'to_node_id' => $endId,
        ]);
        $this->assertDatabaseHas('path_connections', [
            'from_node_id' => $gateId,
            'to_node_id' => $midId,
        ]);

        // And it stays gone: the far end of the chain is no longer reachable.
        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$gateId.'&to='.$endId)
            ->assertOk()
            ->assertJsonPath('data.reachable', false);
    }

    public function test_a_disconnected_edge_stays_deleted_after_a_reload(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId] = $this->seedChain();

        $this->actingAs($admin)
            ->deleteJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => $gateId,
                'to_node_id' => $midId,
            ])
            ->assertOk();

        // Re-read from the database, as a page reload would.
        $this->assertDatabaseMissing('path_connections', ['id' => 'pc-a-1']);

        $scoped = $this->getJson('/api/path-connections?cemetery_id='.self::CEMETERY)
            ->assertOk()
            ->json('data');

        $this->assertCount(1, $scoped);
        $this->assertSame('pc-a-2', $scoped[0]['id']);
    }

    public function test_disconnecting_cannot_reach_into_another_cemetery(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain(self::CEMETERY, 'a');
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        $this->actingAs($admin)
            ->deleteJson('/api/path-connections', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => 'pn-b-gate',
                'to_node_id' => 'pn-b-mid',
            ])
            ->assertOk()
            ->assertJsonPath('data.deleted', 0);

        $this->assertSame(4, PathConnection::count());
    }

    // -----------------------------------------------------------------------
    // Inserting a node into an existing edge
    // -----------------------------------------------------------------------

    public function test_inserting_a_node_replaces_the_original_edge_with_two_segments(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId] = $this->seedChain();

        $res = $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'edge_id' => 'pc-a-1',
                'lat' => 16.51805,
                'lng' => 121.18065,
            ])
            ->assertCreated();

        $inserted = $res->json('data.node.id');
        $edges = $res->json('data.connections');

        $this->assertSame(self::CEMETERY, $res->json('data.node.cemetery_id'));
        $this->assertCount(2, $edges);

        // The original edge is genuinely gone, not hidden underneath the split.
        $this->assertDatabaseMissing('path_connections', ['id' => 'pc-a-1']);
        $this->assertDatabaseHas('path_connections', ['from_node_id' => $gateId, 'to_node_id' => $inserted]);
        $this->assertDatabaseHas('path_connections', ['from_node_id' => $inserted, 'to_node_id' => $midId]);

        // Same node count as before plus the new one; one edge more than before.
        $this->assertSame(4, PathNode::count());
        $this->assertSame(3, PathConnection::count());
        $this->assertFalse(
            PathConnection::query()
                ->where(function ($query) use ($gateId, $midId) {
                    $query->where('from_node_id', $gateId)->where('to_node_id', $midId);
                })
                ->orWhere(function ($query) use ($gateId, $midId) {
                    $query->where('from_node_id', $midId)->where('to_node_id', $gateId);
                })
                ->exists(),
            'the pre-split A to B edge must not survive'
        );
    }

    public function test_an_inserted_node_is_placed_on_the_segment_not_on_the_click_point(): void
    {
        $admin = $this->superAdmin();

        // A short, exactly horizontal-ish segment so the maths is checkable.
        $a = PathNode::create([
            'id' => 'pn-geo-a', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5180, 'lng' => 121.1800, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        $b = PathNode::create([
            'id' => 'pn-geo-b', 'cemetery_id' => self::CEMETERY,
            'lat' => 16.5180, 'lng' => 121.1810, 'node_type' => 'path', 'is_accessible' => true,
        ]);
        PathConnection::create([
            'id' => 'pc-geo', 'cemetery_id' => self::CEMETERY,
            'from_node_id' => $a->id, 'to_node_id' => $b->id, 'distance_weight' => 100,
        ]);

        // Click well NORTH of the segment. The node must snap down onto it.
        $inserted = $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'edge_id' => 'pc-geo',
                'lat' => 16.51802,
                'lng' => 121.1805,
            ])
            ->assertCreated()
            ->json('data.node');

        // Exactly on the line (same latitude as the endpoints) ...
        $this->assertEqualsWithDelta(16.5180, $inserted['lat'], 1e-9);
        // ... and halfway along it.
        $this->assertEqualsWithDelta(121.1805, $inserted['lng'], 1e-9);
    }

    public function test_a_split_that_would_create_a_zero_length_segment_is_rejected(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain();

        // Right on top of the "from" endpoint: A-C would be 0 m long.
        $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'edge_id' => 'pc-a-1',
                'lat' => 16.5180,
                'lng' => 121.1806,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('lat');

        // Nothing was written: no orphan vertex, no half-split edge set.
        $this->assertSame(3, PathNode::count());
        $this->assertSame(2, PathConnection::count());
        $this->assertDatabaseHas('path_connections', ['id' => 'pc-a-1']);
    }

    public function test_a_split_rejects_malformed_coordinates_and_leaves_the_graph_untouched(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain();

        $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'edge_id' => 'pc-a-1',
                'lat' => 999,
                'lng' => 121.1806,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('lat');

        $this->assertSame(3, PathNode::count());
        $this->assertSame(2, PathConnection::count());
    }

    public function test_a_split_cannot_touch_another_cemeteries_segment(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'edge_id' => 'pc-b-1',
                'lat' => 16.51805,
                'lng' => 121.18065,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('edge_id');

        $this->assertSame(3, PathNode::count());
        $this->assertSame(2, PathConnection::count());
    }

    // -----------------------------------------------------------------------
    // Moving a node
    // -----------------------------------------------------------------------

    public function test_moving_a_node_changes_only_that_node_and_keeps_the_graph_intact(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        $before = [
            'gate' => PathNode::find($gateId)->only(['lat', 'lng']),
            'end' => PathNode::find($endId)->only(['lat', 'lng']),
        ];

        $this->actingAs($admin)
            ->putJson('/api/path-nodes/'.$midId, ['lat' => 16.5210, 'lng' => 121.1840])
            ->assertOk()
            ->assertJsonPath('data.lat', 16.5210);

        $this->assertSame(16.521, PathNode::find($midId)->lat);
        $this->assertSame(121.184, PathNode::find($midId)->lng);

        // Its neighbours did not move.
        $this->assertSame((float) $before['gate']['lat'], (float) PathNode::find($gateId)->lat);
        $this->assertSame((float) $before['gate']['lng'], (float) PathNode::find($gateId)->lng);
        $this->assertSame((float) $before['end']['lat'], (float) PathNode::find($endId)->lat);
        $this->assertSame((float) $before['end']['lng'], (float) PathNode::find($endId)->lng);

        // Both edges still join the same two nodes — nothing was re-projected or
        // straightened, and the chain is still walkable end to end.
        $this->assertSame(2, PathConnection::count());
        $this->assertDatabaseHas('path_connections', ['from_node_id' => $gateId, 'to_node_id' => $midId]);
        $this->assertDatabaseHas('path_connections', ['from_node_id' => $midId, 'to_node_id' => $endId]);

        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$gateId.'&to='.$endId)
            ->assertOk()
            ->assertJsonPath('data.reachable', true);
    }

    public function test_moving_a_node_recomputes_the_stored_edge_weights(): void
    {
        $admin = $this->superAdmin();
        [, $midId] = $this->seedChain();

        $this->actingAs($admin)
            ->putJson('/api/path-nodes/'.$midId, ['lat' => 16.5300, 'lng' => 121.1900])
            ->assertOk();

        $pathfinding = app(PathfindingService::class);

        foreach (['pc-a-1', 'pc-a-2'] as $edgeId) {
            $edge = PathConnection::find($edgeId);
            $expected = $pathfinding->haversine(
                (float) $edge->fromNode->lat,
                (float) $edge->fromNode->lng,
                (float) $edge->toNode->lat,
                (float) $edge->toNode->lng,
            );

            $this->assertSame($expected, $edge->distance_weight, 'edge '.$edgeId.' weight is stale');
        }
    }

    public function test_moving_an_inserted_node_leaves_the_split_graph_valid(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId] = $this->seedChain();

        $inserted = $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'edge_id' => 'pc-a-1',
                'lat' => 16.51805,
                'lng' => 121.18065,
            ])
            ->assertCreated()
            ->json('data.node.id');

        $endpointsBefore = [
            'lat' => PathNode::find($gateId)->lat,
            'lng' => PathNode::find($gateId)->lng,
            'midLat' => PathNode::find($midId)->lat,
            'midLng' => PathNode::find($midId)->lng,
        ];

        // Drag the inserted node well off the original line.
        $this->actingAs($admin)
            ->putJson('/api/path-nodes/'.$inserted, ['lat' => 16.5150, 'lng' => 121.1780])
            ->assertOk();

        // Only the inserted node moved.
        $this->assertSame(16.515, PathNode::find($inserted)->lat);
        $this->assertSame($endpointsBefore['lat'], PathNode::find($gateId)->lat);
        $this->assertSame($endpointsBefore['lng'], PathNode::find($gateId)->lng);
        $this->assertSame($endpointsBefore['midLat'], PathNode::find($midId)->lat);
        $this->assertSame($endpointsBefore['midLng'], PathNode::find($midId)->lng);

        // The graph is still gate -> inserted -> mid, with no gate -> mid edge
        // resurrected and no duplicate.
        $this->assertSame(3, PathConnection::count());
        $this->assertDatabaseHas('path_connections', ['from_node_id' => $gateId, 'to_node_id' => $inserted]);
        $this->assertDatabaseHas('path_connections', ['from_node_id' => $inserted, 'to_node_id' => $midId]);
        $this->assertDatabaseMissing('path_connections', ['id' => 'pc-a-1']);

        // Routing follows the moved geometry rather than a cached straight line.
        $res = $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$gateId.'&to=pn-a-end')
            ->assertOk()
            ->assertJsonPath('data.reachable', true);

        $this->assertSame([$gateId, $inserted, 'pn-a-mid', 'pn-a-end'], array_column($res->json('data.path'), 'nodeId'));
        $this->assertEqualsWithDelta(16.515, $res->json('data.path.1.lat'), 1e-6);
    }

    public function test_a_moved_node_keeps_its_new_geometry_across_a_reload(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId] = $this->seedChain();

        $this->actingAs($admin)
            ->putJson('/api/path-nodes/'.$midId, ['lat' => 16.5222, 'lng' => 121.1833])
            ->assertOk();

        // Re-read through the API, which is what the editor does on mount.
        $rows = $this->getJson('/api/path-nodes?cemetery_id='.self::CEMETERY)
            ->assertOk()
            ->json('data');

        $reloaded = collect($rows)->firstWhere('id', $midId);

        $this->assertSame(16.5222, $reloaded['lat']);
        $this->assertSame(121.1833, $reloaded['lng']);

        // And the edge still reports the new length, so the drawn line and the
        // routing cost agree after a reload.
        $edge = collect($this->getJson('/api/path-connections?cemetery_id='.self::CEMETERY)->json('data'))
            ->firstWhere('id', 'pc-a-1');

        $this->assertSame(
            app(PathfindingService::class)->haversine(16.5180, 121.1806, 16.5222, 121.1833),
            $edge['distance_weight'],
        );
    }

    // -----------------------------------------------------------------------
    // Deleting a node
    // -----------------------------------------------------------------------

    public function test_deleting_a_node_removes_every_attached_edge_without_reconnecting(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/'.$midId.'?cemetery_id='.self::CEMETERY)
            ->assertOk();

        // The node is gone and so is every edge that touched it — no orphans.
        $this->assertDatabaseMissing('path_nodes', ['id' => $midId]);
        $this->assertDatabaseMissing('path_connections', ['id' => 'pc-a-1']);
        $this->assertDatabaseMissing('path_connections', ['id' => 'pc-a-2']);
        $this->assertSame(0, PathConnection::count());

        // Its neighbours survive, and are NOT silently bridged into a walkway
        // that was never asked for.
        $this->assertSame(2, PathNode::count());
        $this->assertDatabaseHas('path_nodes', ['id' => $gateId]);
        $this->assertDatabaseHas('path_nodes', ['id' => $endId]);
        $this->assertSame(
            0,
            PathConnection::query()
                ->where(function ($query) use ($gateId, $endId) {
                    $query->where('from_node_id', $gateId)->where('to_node_id', $endId);
                })
                ->orWhere(function ($query) use ($gateId, $endId) {
                    $query->where('from_node_id', $endId)->where('to_node_id', $gateId);
                })
                ->count()
        );
    }

    public function test_deleting_a_node_makes_the_walkway_around_it_unreachable(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        $this->actingAs($admin)->deleteJson('/api/path-nodes/'.$midId.'?cemetery_id='.self::CEMETERY)->assertOk();

        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$gateId.'&to='.$endId)
            ->assertOk()
            ->assertJsonPath('data.reachable', false);

        $graph = app(PathfindingService::class)->graph(self::CEMETERY);
        $this->assertArrayNotHasKey('node:'.$midId, $graph['nodes']);
        $this->assertSame([], $graph['adjacency']['node:'.$gateId]);
        $this->assertSame([], $graph['adjacency']['node:'.$endId]);
    }

    public function test_deleting_a_branch_junction_node_removes_all_its_segments(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        $spur = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY, 'lat' => 16.5183, 'lng' => 121.1815,
        ])->assertOk()->json('data.id');
        $branch = $this->actingAs($admin)->postJson('/api/path-connections', [
            'cemetery_id' => self::CEMETERY,
            'from_node_id' => $midId,
            'to_node_id' => $spur,
        ])->json('data.id');

        $this->actingAs($admin)->deleteJson('/api/path-nodes/'.$midId.'?cemetery_id='.self::CEMETERY)->assertOk();

        // Three edges went with it, including the branch.
        $this->assertDatabaseMissing('path_connections', ['id' => $branch]);
        $this->assertSame(0, PathConnection::count());
        $this->assertSame(3, PathNode::count());

        // The branch node survives as an isolated node, not a dangling edge.
        $this->assertDatabaseHas('path_nodes', ['id' => $spur]);
        $this->assertSame(
            0,
            PathConnection::query()->where('from_node_id', $spur)->orWhere('to_node_id', $spur)->count()
        );
        $this->assertNotNull($gateId);
        $this->assertNotNull($endId);
    }

    public function test_deleting_a_node_cannot_reach_into_another_cemetery(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain(self::CEMETERY, 'a');
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        // Park B's node, deleted while scoping the request to park A.
        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/pn-b-mid?cemetery_id='.self::CEMETERY)
            ->assertNotFound();

        $this->assertSame(6, PathNode::count());
        $this->assertSame(4, PathConnection::count());

        // And a delete with no cemetery scope at all is refused outright, so a
        // bare node id can never remove a row from any park.
        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/pn-b-mid')
            ->assertStatus(422)
            ->assertJsonValidationErrors('cemetery_id');

        $this->assertSame(6, PathNode::count());

        // Naming the right park still works.
        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/pn-b-mid?cemetery_id='.self::OTHER_CEMETERY)
            ->assertOk();

        $this->assertSame(5, PathNode::count());
    }

    public function test_a_deleted_node_and_its_edges_stay_deleted_after_a_reload(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        $this->actingAs($admin)->deleteJson('/api/path-nodes/'.$midId.'?cemetery_id='.self::CEMETERY)->assertOk();

        $nodes = $this->getJson('/api/path-nodes?cemetery_id='.self::CEMETERY)->json('data');
        $this->assertNotContains($midId, array_column($nodes, 'id'));
        $this->assertContains($gateId, array_column($nodes, 'id'));
        $this->assertContains($endId, array_column($nodes, 'id'));

        $edges = $this->getJson('/api/path-connections?cemetery_id='.self::CEMETERY)->json('data');
        $this->assertSame([], $edges);
    }

    public function test_syncing_a_brand_new_edge_actually_persists_it(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain();

        $extra = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY, 'lat' => 16.5185, 'lng' => 121.1815,
        ])->json('data.id');

        $this->actingAs($admin)
            ->postJson('/api/path-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [
                    ['fromId' => 'pn-a-gate', 'toId' => 'pn-a-mid'],
                    ['fromId' => 'pn-a-mid', 'toId' => 'pn-a-end'],
                    ['fromId' => 'pn-a-end', 'toId' => $extra],
                ],
            ])
            ->assertOk();

        // The seeded edges survive the sync AND the brand-new one is written.
        // A delete-then-create ordering would wipe the row it had just created.
        $this->assertSame(3, PathConnection::count());
        $this->assertDatabaseHas('path_connections', ['id' => 'pc-a-1']);
        $this->assertDatabaseHas('path_connections', ['id' => 'pc-a-2']);
        $this->assertDatabaseHas('path_connections', ['from_node_id' => 'pn-a-end', 'to_node_id' => $extra]);

        $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from=pn-a-gate&to='.$extra)
            ->assertOk()
            ->assertJsonPath('data.reachable', true);
    }

    public function test_syncing_removes_only_edges_that_were_dropped_from_the_list(): void
    {
        $admin = $this->superAdmin();
        [, $midId, $endId] = $this->seedChain();

        $this->actingAs($admin)
            ->postJson('/api/path-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [['fromId' => $midId, 'toId' => $endId]],
            ])
            ->assertOk();

        // pc-a-1 is gone because it is not in the list; pc-a-2 is kept, same id.
        $this->assertDatabaseMissing('path_connections', ['id' => 'pc-a-1']);
        $this->assertDatabaseHas('path_connections', ['id' => 'pc-a-2']);
        $this->assertSame(1, PathConnection::count());
    }

    // -----------------------------------------------------------------------
    // Mandatory cemetery scope on walkway reads
    //
    // A path node belongs to a park through `cemetery_id`, a plain string with
    // no foreign key. Nothing forces a caller to name one, so an omitted scope
    // used to mean "every cemetery" — which both exposed other parks' networks
    // and let A* build one graph out of several unrelated parks.
    // -----------------------------------------------------------------------

    /**
     * Every walkway read that must be told which cemetery it is answering for.
     *
     * @return array<string, string>
     */
    private function unscopedWalkwayReads(): array
    {
        return [
            'path-nodes' => '/api/path-nodes',
            'path-connections' => '/api/path-connections',
            'pathfinding nodes' => '/api/pathfinding/nodes',
            'pathfinding edges' => '/api/pathfinding/edges',
            'find-path' => '/api/pathfinding/find-path?from=pn-a-gate&to=pn-a-end',
        ];
    }

    public function test_walkway_reads_refuse_a_missing_cemetery_scope(): void
    {
        foreach ($this->unscopedWalkwayReads() as $name => $url) {
            $this->getJson($url)
                ->assertStatus(400)
                ->assertJsonPath('success', false)
                ->assertJsonValidationErrors('cemetery_id');
        }
    }

    /**
     * An empty `?cemetery_id=` is a caller that forgot the value, not a request
     * for everything, so it is refused the same way.
     */
    public function test_walkway_reads_refuse_an_empty_cemetery_scope(): void
    {
        foreach ($this->unscopedWalkwayReads() as $name => $url) {
            $separator = str_contains($url, '?') ? '&' : '?';

            $this->getJson($url.$separator.'cemetery_id=')
                ->assertStatus(400)
                ->assertJsonValidationErrors('cemetery_id');
        }
    }

    public function test_an_unscoped_walkway_read_never_returns_another_cemeteries_data(): void
    {
        $this->seedChain(self::CEMETERY, 'a');
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        foreach (['/api/path-nodes', '/api/path-connections', '/api/pathfinding/nodes', '/api/pathfinding/edges'] as $url) {
            $this->getJson($url)->assertStatus(400);
        }

        // Scoped reads return exactly their own park and nothing else.
        $nodes = $this->getJson('/api/path-nodes?cemetery_id='.self::CEMETERY)->assertOk()->json('data');
        $this->assertNotEmpty($nodes);
        foreach ($nodes as $node) {
            $this->assertSame(self::CEMETERY, $node['cemetery_id']);
        }

        $edges = $this->getJson('/api/path-connections?cemetery_id='.self::CEMETERY)->assertOk()->json('data');
        $this->assertNotEmpty($edges);
        foreach ($edges as $edge) {
            $this->assertSame(self::CEMETERY, $edge['cemetery_id']);
        }
    }

    public function test_the_editor_style_scoped_reads_still_work(): void
    {
        [$gateId, $midId] = $this->seedChain(self::CEMETERY, 'a');
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        // Exactly how the Engineer Workspace polls.
        $nodes = $this->getJson('/api/path-nodes?cemetery_id='.self::CEMETERY)
            ->assertOk()
            ->json('data');

        $this->assertContains($gateId, array_column($nodes, 'id'));
        $this->assertContains($midId, array_column($nodes, 'id'));
        $this->assertNotContains('pn-b-gate', array_column($nodes, 'id'));

        $edges = $this->getJson('/api/path-connections?cemetery_id='.self::CEMETERY)
            ->assertOk()
            ->json('data');

        $this->assertCount(2, $edges);
        $this->assertNotContains('pc-b-1', array_column($edges, 'id'));
    }

    public function test_organisation_wide_endpoints_stay_unscoped(): void
    {
        $this->seedChain(self::CEMETERY, 'a');
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        // Admin, reporting and Cemetery Admin screens intentionally need a cross-cemetery
        // view, so requiring a scope here would break them.
        $this->getJson('/api/plots?limit=10000')->assertOk();
        $this->getJson('/api/border-nodes')->assertOk();
        $this->getJson('/api/blocks')->assertOk();
        $this->getJson('/api/plot-connections')->assertOk();
    }

    // -----------------------------------------------------------------------
    // Server-side boundary protection
    //
    // Ownership is `cemetery_id`; this is the separate geographic check that
    // catches a node dropped into another park's area. It must never block a
    // cemetery that simply has no outline yet.
    // -----------------------------------------------------------------------

    /**
     * A square boundary ring, as an engineer would place four border nodes.
     *
     * @return array<int, array{lat: float, lng: float}>
     */
    private function squareRing(float $lat, float $lng, float $halfMetres = 40.0): array
    {
        $dLat = $halfMetres / 111320.0;
        $dLng = $halfMetres / (111320.0 * cos(deg2rad($lat)));

        return [
            [$lat - $dLat, $lng - $dLng],
            [$lat - $dLat, $lng + $dLng],
            [$lat + $dLat, $lng + $dLng],
            [$lat + $dLat, $lng - $dLng],
        ];
    }

    /**
     * @param  array<int, array{lat: float, lng: float}>  $ring
     */
    private function seedBoundary(string $cemeteryId, array $ring, string $prefix = 'b'): void
    {
        foreach ($ring as $index => [$lat, $lng]) {
            BorderNode::create([
                'id' => "bn-$prefix-$index",
                'cemetery_id' => $cemeteryId,
                'border_type' => 'cemetery_boundary',
                'sequence' => $index,
                'lat' => $lat,
                'lng' => $lng,
            ]);
        }
    }

    public function test_a_path_node_cannot_be_created_outside_the_cemetery_boundary(): void
    {
        $admin = $this->superAdmin();
        $this->seedBoundary(self::CEMETERY, $this->squareRing(16.5200, 121.1900));

        // Well outside the ~80 m square.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5400,
                'lng' => 121.1900,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('lat');

        $this->assertSame(0, PathNode::count());

        // Inside is accepted.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5200,
                'lng' => 121.1900,
            ])
            ->assertOk();

        $this->assertSame(1, PathNode::count());
    }

    public function test_a_path_node_cannot_be_moved_outside_the_cemetery_boundary(): void
    {
        $admin = $this->superAdmin();
        $this->seedBoundary(self::CEMETERY, $this->squareRing(16.5200, 121.1900));

        $nodeId = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY,
            'lat' => 16.5200,
            'lng' => 121.1900,
        ])->json('data.id');

        $this->actingAs($admin)
            ->putJson('/api/path-nodes/'.$nodeId, ['lat' => 16.5400, 'lng' => 121.1900])
            ->assertStatus(422)
            ->assertJsonValidationErrors('lat');

        // The drag was refused, so the node never left the boundary.
        $this->assertSame(16.520, (float) PathNode::find($nodeId)->lat);
    }

    public function test_a_bulk_pathway_cannot_be_drawn_outside_the_cemetery_boundary(): void
    {
        $admin = $this->superAdmin();
        $this->seedBoundary(self::CEMETERY, $this->squareRing(16.5200, 121.1900));

        $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [
                    ['lat' => 16.5200, 'lng' => 121.1900],
                    ['lat' => 16.5450, 'lng' => 121.1900],
                ],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('nodes.1.lat');

        // Nothing was written — the chain is rejected as a whole.
        $this->assertSame(0, PathNode::count());
        $this->assertSame(0, PathConnection::count());

        // A chain entirely inside is fine.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [
                    ['lat' => 16.5200, 'lng' => 121.1898],
                    ['lat' => 16.5200, 'lng' => 121.1902],
                ],
            ])
            ->assertCreated();

        $this->assertSame(2, PathNode::count());
    }

    public function test_a_cemetery_without_a_recorded_boundary_still_accepts_nodes(): void
    {
        $admin = $this->superAdmin();

        // No border nodes and no boundary_data: the boundary is unknown, not
        // invalid, so a new map can be laid out before its outline is finished.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5200,
                'lng' => 121.1900,
            ])
            ->assertOk();

        $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [
                    ['lat' => 16.5200, 'lng' => 121.1900],
                    ['lat' => 16.5210, 'lng' => 121.1900],
                ],
            ])
            ->assertCreated();

        $this->assertSame(3, PathNode::count());
    }

    public function test_the_boundary_check_uses_the_maps_geojson_when_there_are_no_border_nodes(): void
    {
        $admin = $this->superAdmin();

        CemeteryMap::create([
            'id' => 'map-geo',
            'cemetery_id' => self::CEMETERY,
            'name' => 'GeoJSON boundary park',
            // GeoJSON rings are [lng, lat].
            'boundary_data' => [
                'type' => 'FeatureCollection',
                'features' => [[
                    'type' => 'Feature',
                    'properties' => [],
                    'geometry' => [
                        'type' => 'Polygon',
                        'coordinates' => [[[121.1890, 16.5190], [121.1890, 16.5210], [121.1910, 16.5210], [121.1910, 16.5190]]],
                    ],
                ]],
            ],
        ]);

        // Inside the GeoJSON ring.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5200,
                'lng' => 121.1900,
            ])
            ->assertOk();

        // Far outside it.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.5400,
                'lng' => 121.1900,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('lat');

        $this->assertSame(1, PathNode::count());
    }

    public function test_a_boundary_only_applies_to_the_cemetery_that_owns_it(): void
    {
        $admin = $this->superAdmin();
        $this->seedBoundary(self::CEMETERY, $this->squareRing(16.5200, 121.1900), 'a');

        // Park B has no boundary of its own, so the same coordinate is fine
        // there. A boundary is never applied across cemeteries.
        $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => self::OTHER_CEMETERY,
                'lat' => 16.6000,
                'lng' => 121.3000,
            ])
            ->assertOk();

        $this->assertSame(1, PathNode::count());
        $this->assertSame(self::OTHER_CEMETERY, PathNode::first()->cemetery_id);
    }

    // -----------------------------------------------------------------------
    // Stable addressing
    //
    // An edge row id is not the identity of a walkway — the endpoint pair is.
    // These guard the regression where the editor held ids that the replace-all
    // sync had already replaced, and every "insert a node into this segment"
    // click came back 422 for a walkway that was plainly still on the map.
    // -----------------------------------------------------------------------

    public function test_re_syncing_the_network_preserves_edge_ids(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId, $endId] = $this->seedChain();

        $before = PathConnection::orderBy('id')->pluck('id')->all();

        $res = $this->actingAs($admin)
            ->postJson('/api/path-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [
                    ['fromId' => $gateId, 'toId' => $midId],
                    ['fromId' => $midId, 'toId' => $endId],
                ],
            ])
            ->assertOk();

        // Same walkways, same rows — not a delete-and-recreate.
        $this->assertSame($before, PathConnection::orderBy('id')->pluck('id')->all());
        $this->assertSame(
            $before,
            collect($res->json('data'))->pluck('id')->sort()->values()->all(),
        );

        // Re-syncing repeatedly is a no-op, not an id churn generator.
        for ($i = 0; $i < 3; $i++) {
            $this->actingAs($admin)
                ->postJson('/api/path-connections/sync', [
                    'cemetery_id' => self::CEMETERY,
                    'connections' => [
                        ['fromId' => $gateId, 'toId' => $midId],
                        ['fromId' => $midId, 'toId' => $endId],
                    ],
                ])
                ->assertOk();
        }

        $this->assertSame($before, PathConnection::orderBy('id')->pluck('id')->all());
        $this->assertSame(2, PathConnection::count());
    }

    public function test_a_split_survives_an_edge_id_the_editor_no_longer_has(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId] = $this->seedChain();

        // The editor's stale id, plus the correct endpoint pair. The pair is what
        // actually identifies the walkway, so the split must still go through.
        $inserted = $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'edge_id' => 'pcon-00000000-0000-0000-0000-000000000000',
                'from_node_id' => $gateId,
                'to_node_id' => $midId,
                'lat' => 16.51805,
                'lng' => 121.18065,
            ])
            ->assertCreated()
            ->json('data.node.id');

        $this->assertDatabaseHas('path_connections', ['from_node_id' => $gateId, 'to_node_id' => $inserted]);
        $this->assertDatabaseHas('path_connections', ['from_node_id' => $inserted, 'to_node_id' => $midId]);
        $this->assertDatabaseMissing('path_connections', ['id' => 'pc-a-1']);
    }

    public function test_a_split_by_endpoint_pair_alone_works_in_either_direction(): void
    {
        $admin = $this->superAdmin();
        [$gateId, $midId] = $this->seedChain();

        $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                // Reversed pair, no edge_id at all.
                'from_node_id' => $midId,
                'to_node_id' => $gateId,
                'lat' => 16.51805,
                'lng' => 121.18065,
            ])
            ->assertCreated();

        $this->assertDatabaseMissing('path_connections', ['id' => 'pc-a-1']);
        // 3 seeded nodes plus the inserted one; 2 seeded edges, one of which
        // became two.
        $this->assertSame(4, PathNode::count());
        $this->assertSame(3, PathConnection::count());
    }

    public function test_a_split_with_no_usable_locator_is_refused(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain();

        $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'lat' => 16.51805,
                'lng' => 121.18065,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('edge_id');

        $this->assertSame(3, PathNode::count());
        $this->assertSame(2, PathConnection::count());
    }

    public function test_a_split_still_refuses_a_segment_from_another_cemetery(): void
    {
        $admin = $this->superAdmin();
        $this->seedChain(self::OTHER_CEMETERY, 'b');

        // Correct pair, wrong park.
        $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'from_node_id' => 'pn-b-gate',
                'to_node_id' => 'pn-b-mid',
                'lat' => 16.51805,
                'lng' => 121.18065,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('edge_id');

        $this->assertSame(3, PathNode::count());
        $this->assertSame(2, PathConnection::count());
    }

    public function test_a_full_editor_session_split_then_reroute(): void
    {
        $admin = $this->superAdmin();

        // Draw a chain of four, exactly as the Path tool does.
        $drawn = $this->actingAs($admin)
            ->postJson('/api/path-nodes/bulk', [
                'cemetery_id' => self::CEMETERY,
                'nodes' => [
                    ['lat' => 16.5180, 'lng' => 121.1800],
                    ['lat' => 16.5180, 'lng' => 121.1806],
                    ['lat' => 16.5180, 'lng' => 121.1812],
                    ['lat' => 16.5180, 'lng' => 121.1818],
                ],
            ])
            ->assertCreated();

        $ids = array_column($drawn->json('data.nodes'), 'id');
        [$a, $b, $c, $d] = $ids;

        // The editor's reconciliation sync runs right after saving.
        $this->actingAs($admin)
            ->postJson('/api/path-connections/sync', [
                'cemetery_id' => self::CEMETERY,
                'connections' => [
                    ['fromId' => $a, 'toId' => $b],
                    ['fromId' => $b, 'toId' => $c],
                    ['fromId' => $c, 'toId' => $d],
                ],
            ])
            ->assertOk();

        // Now insert a node into the middle segment, using the id the editor is
        // holding — the same value the sync just rewrote in the old code.
        $middleEdge = PathConnection::query()
            ->where('from_node_id', $b)
            ->where('to_node_id', $c)
            ->firstOrFail();

        $inserted = $this->actingAs($admin)
            ->postJson('/api/path-connections/split', [
                'cemetery_id' => self::CEMETERY,
                'edge_id' => $middleEdge->id,
                'from_node_id' => $b,
                'to_node_id' => $c,
                'lat' => 16.5180,
                'lng' => 121.1809,
            ])
            ->assertCreated()
            ->json('data.node.id');

        // Move the inserted node well off the line; A, B, C and D stay put.
        $this->actingAs($admin)
            ->putJson('/api/path-nodes/'.$inserted, ['lat' => 16.5140, 'lng' => 121.1790])
            ->assertOk();

        $graph = app(PathfindingService::class)->graph(self::CEMETERY);
        $this->assertSame(5, count($graph['nodes']));
        // count grows once plot fixtures are added — will need updating.
        // The inserted node sits between B and C, and nowhere else.
        $this->assertCount(2, $graph['adjacency']['node:'.$inserted]);
        $this->assertEqualsCanonicalizing(['node:'.$b, 'node:'.$c], array_keys($graph['adjacency']['node:'.$inserted]));
        $this->assertSame(
            16.514,
            round($graph['nodes']['node:'.$inserted]['lat'], 6),
            'routing must follow the moved vertex',
        );

        // Still one walkable chain end to end, through the inserted node.
        $res = $this->getJson('/api/pathfinding/find-path?cemetery_id='.self::CEMETERY.'&from='.$a.'&to='.$d)
            ->assertOk()
            ->assertJsonPath('data.reachable', true);

        $this->assertSame([$a, $b, $inserted, $c, $d], array_column($res->json('data.path'), 'nodeId'));
    }
}
