<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The public "Find a loved one" journey, end to end.
 *
 * The visitor never picks a cemetery: they type a name, the plot that holds the
 * deceased record supplies the `cemetery_id`, and everything downstream — the
 * walkway network that is downloaded, the nodes that are drawn, and the graph
 * A* searches — must belong to that one park.
 *
 * Two parks share a name and sit close together on purpose, so an unscoped or
 * sloppily scoped implementation routes to the wrong grave rather than merely
 * looking untidy.
 */
class PublicCemeteryIsolationTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY_A = 'cemetery-a';

    private const CEMETERY_B = 'cemetery-b';

    /** Both parks are drawn around the same coordinate on purpose. */
    private const LAT = 16.5200;

    private const LNG = 121.1900;

    private function admin(): User
    {
        return User::factory()->create([
            'role' => 'super_admin',
            'email_verified_at' => now(),
        ]);
    }

    /**
     * A gate plus a two-node chain, the shape a real walkway takes.
     *
     * @return array{0: string, 1: string, 2: string}
     */
    private function seedWalkway(string $cemeteryId, string $prefix): array
    {
        $gate = PathNode::create([
            'id' => "pn-$prefix-gate", 'cemetery_id' => $cemeteryId,
            'lat' => self::LAT, 'lng' => self::LNG,
            'node_label' => ucfirst($prefix).' Gate', 'node_type' => 'entrance', 'is_accessible' => true,
        ]);
        $mid = PathNode::create([
            'id' => "pn-$prefix-mid", 'cemetery_id' => $cemeteryId,
            'lat' => self::LAT + 0.0002, 'lng' => self::LNG,
            'node_label' => ucfirst($prefix).' Mid', 'node_type' => 'path', 'is_accessible' => true,
        ]);
        $end = PathNode::create([
            'id' => "pn-$prefix-end", 'cemetery_id' => $cemeteryId,
            'lat' => self::LAT + 0.0004, 'lng' => self::LNG,
            'node_label' => ucfirst($prefix).' End', 'node_type' => 'path', 'is_accessible' => true,
        ]);

        PathConnection::create([
            'id' => "pc-$prefix-1", 'cemetery_id' => $cemeteryId,
            'from_node_id' => $gate->id, 'to_node_id' => $mid->id, 'distance_weight' => 22,
        ]);
        PathConnection::create([
            'id' => "pc-$prefix-2", 'cemetery_id' => $cemeteryId,
            'from_node_id' => $mid->id, 'to_node_id' => $end->id, 'distance_weight' => 22,
        ]);

        return [$gate->id, $mid->id, $end->id];
    }

    /**
     * A grave holding a deceased record, which is what a name search resolves to.
     */
    private function seedGrave(string $cemeteryId, string $plotId, string $fullName): Plot
    {
        $plot = Plot::create([
            'id' => $plotId,
            'plot_number' => strtoupper(substr($plotId, -3)),
            'section' => 'A',
            'lot_type' => 'single',
            'status' => 'occupied',
            'lat' => self::LAT,
            'lng' => self::LNG,
            'cemetery_id' => $cemeteryId,
        ]);

        $client = Client::create([
            'id' => 'client-'.$plotId,
            'full_name' => 'Relative of '.$fullName,
        ]);

        $contract = Contract::create([
            'id' => 'contract-'.$plotId,
            'contract_number' => 'C-'.$plotId,
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'status' => Contract::STATUS_APPROVED,
            'total_amount' => 2500,
        ]);

        DeceasedRecord::create([
            'id' => 'deceased-'.$plotId,
            'contract_id' => $contract->id,
            'full_name' => $fullName,
        ]);

        return $plot;
    }

    /**
     * Reproduce what the public page does: call the dedicated server-side
     * search endpoint, find the person by name, and take the cemetery from
     * the plot that holds them.
     *
     * Phase 10 (docs/automatic-plot-matching-implementation.md): this used
     * to scan `occupying_contracts` embedded in `GET /api/plots`'s own list
     * response — the client-side matcher's exact approach, reproduced here
     * in PHP. That list response no longer carries contract/deceased
     * relations for a guest at all (the lightweight marker projection), so
     * this now calls `GET /api/plots/search-deceased` — the endpoint that
     * search itself moved to — instead. The guarantee under test (a name
     * search resolves to the correct cemetery, and everything downstream
     * follows it) is unchanged; only the API this helper calls to get there
     * reflects where that lookup actually lives now.
     *
     * @return array{plot: Plot, cemeteryId: string}
     */
    private function searchDeceased(string $name): array
    {
        $matches = $this->getJson('/api/plots/search-deceased?q='.urlencode($name))
            ->assertOk()
            ->json('data');

        $this->assertNotEmpty($matches, 'the search found nobody');

        // Each match carries its own cemetery, so a duplicate name across two
        // parks is presented as two distinct choices rather than one arbitrary one.
        $cemeteries = array_unique(array_map(fn (array $m) => $m['cemetery_id'] ?? null, $matches));
        $this->assertCount(2, $cemeteries, 'the fixture must produce one match per cemetery');

        // The caller picks the person; everything after this derives from the plot.
        $chosen = $matches[0];

        return ['plot' => Plot::find($chosen['plot_id']), 'cemeteryId' => $chosen['cemetery_id']];
    }

    public function test_the_public_search_supplies_the_cemetery_and_the_network_follows_it(): void
    {
        $this->seedWalkway(self::CEMETERY_A, 'a');
        $this->seedWalkway(self::CEMETERY_B, 'b');
        $this->seedGrave(self::CEMETERY_A, 'plot-a-maria', 'Maria Santos');
        $this->seedGrave(self::CEMETERY_B, 'plot-b-maria', 'Maria Santos');

        $result = $this->searchDeceased('Maria Santos');
        $cemeteryId = $result['cemeteryId'];
        $grave = $result['plot'];

        $this->assertSame(self::CEMETERY_A, $cemeteryId);

        // Step 1: the public map fetches the network for the resolved cemetery.
        $nodes = $this->getJson('/api/path-nodes?cemetery_id='.$cemeteryId)->assertOk()->json('data');
        $nodeIds = array_column($nodes, 'id');

        $this->assertContains('pn-a-gate', $nodeIds);
        $this->assertContains('pn-a-end', $nodeIds);
        $this->assertNotContains('pn-b-gate', $nodeIds);
        $this->assertNotContains('pn-b-end', $nodeIds);
        foreach ($nodes as $node) {
            $this->assertSame($cemeteryId, $node['cemetery_id']);
        }

        // Step 2: the edges are scoped the same way.
        $edges = $this->getJson('/api/path-connections?cemetery_id='.$cemeteryId)->assertOk()->json('data');
        $this->assertCount(2, $edges);
        foreach ($edges as $edge) {
            $this->assertSame($cemeteryId, $edge['cemetery_id']);
        }

        // Step 3: A* routes from that park's gate to the grave, and only that
        // park's nodes appear in the result.
        $route = $this->getJson(sprintf(
            '/api/pathfinding/find-path?cemetery_id=%s&from=%s&to=:%F,%F',
            $cemeteryId,
            'pn-a-gate',
            $grave->lat,
            $grave->lng,
        ))->assertOk()->assertJsonPath('data.reachable', true);

        $routeNodes = array_column($route->json('data.path'), 'nodeId');
        $this->assertSame('pn-a-gate', $routeNodes[0]);

        foreach ($routeNodes as $id) {
            $this->assertStringStartsWith('pn-a-', $id, "route used another cemetery's node: $id");
        }
    }

    public function test_searching_the_other_person_switches_to_their_cemetery(): void
    {
        $this->seedWalkway(self::CEMETERY_A, 'a');
        $this->seedWalkway(self::CEMETERY_B, 'b');
        $graveA = $this->seedGrave(self::CEMETERY_A, 'plot-a-maria', 'Maria Santos');
        $graveB = $this->seedGrave(self::CEMETERY_B, 'plot-b-maria', 'Maria Santos');

        // Same name, same coordinates, different park — picking the other person
        // must follow that person, not the one loaded first.
        $result = $this->searchDeceased('Maria Santos');

        $second = $result['cemeteryId'] === self::CEMETERY_A ? self::CEMETERY_B : self::CEMETERY_A;
        $grave = $second === self::CEMETERY_A ? $graveA : $graveB;
        $prefix = $second === self::CEMETERY_A ? 'a' : 'b';

        $nodes = $this->getJson('/api/path-nodes?cemetery_id='.$second)->assertOk()->json('data');
        $this->assertContains("pn-$prefix-gate", array_column($nodes, 'id'));
        $this->assertNotContains('pn-'.($prefix === 'a' ? 'b' : 'a').'-gate', array_column($nodes, 'id'));

        $route = $this->getJson(sprintf(
            '/api/pathfinding/find-path?cemetery_id=%s&from=%s&to=:%F,%F',
            $second,
            "pn-$prefix-gate",
            $grave->lat,
            $grave->lng,
        ))->assertOk()->assertJsonPath('data.reachable', true);

        foreach (array_column($route->json('data.path'), 'nodeId') as $id) {
            $this->assertStringStartsWith("pn-$prefix-", $id);
        }
    }

    public function test_the_public_page_cannot_obtain_another_cemeteries_network_without_naming_it(): void
    {
        $this->seedWalkway(self::CEMETERY_A, 'a');
        $this->seedWalkway(self::CEMETERY_B, 'b');

        // Nothing about the public endpoint set permits a combined read.
        $this->getJson('/api/path-nodes')->assertStatus(400);
        $this->getJson('/api/path-connections')->assertStatus(400);
        $this->getJson('/api/pathfinding/nodes')->assertStatus(400);
        $this->getJson('/api/pathfinding/edges')->assertStatus(400);

        // And naming one park never yields the other's.
        $aOnly = $this->getJson('/api/path-nodes?cemetery_id='.self::CEMETERY_A)->json('data');
        $bOnly = $this->getJson('/api/path-nodes?cemetery_id='.self::CEMETERY_B)->json('data');

        $this->assertCount(3, $aOnly);
        $this->assertCount(3, $bOnly);
        $this->assertSame([], array_intersect(array_column($aOnly, 'id'), array_column($bOnly, 'id')));
    }

    public function test_the_engineer_can_still_edit_each_cemeteries_network_independently(): void
    {
        $admin = $this->admin();
        [$gateA] = $this->seedWalkway(self::CEMETERY_A, 'a');
        [$gateB] = $this->seedWalkway(self::CEMETERY_B, 'b');

        // A node added to park A is invisible to park B and vice versa.
        $newInA = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY_A, 'lat' => self::LAT, 'lng' => self::LNG,
        ])->assertOk()->json('data.id');

        $aIds = array_column($this->getJson('/api/path-nodes?cemetery_id='.self::CEMETERY_A)->json('data'), 'id');
        $bIds = array_column($this->getJson('/api/path-nodes?cemetery_id='.self::CEMETERY_B)->json('data'), 'id');

        $this->assertContains($newInA, $aIds);
        $this->assertNotContains($newInA, $bIds);
        $this->assertContains($gateA, $aIds);
        $this->assertContains($gateB, $bIds);

        // Deleting park A's node leaves park B's network untouched.
        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/'.$newInA.'?cemetery_id='.self::CEMETERY_A)
            ->assertOk();

        $bIdsAfter = array_column($this->getJson('/api/path-nodes?cemetery_id='.self::CEMETERY_B)->json('data'), 'id');
        $this->assertSame($bIds, $bIdsAfter);
        $this->assertSame(2, PathConnection::query()->where('cemetery_id', self::CEMETERY_B)->count());
    }
}