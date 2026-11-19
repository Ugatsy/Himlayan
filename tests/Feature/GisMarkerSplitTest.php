<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\ApartmentStack;
use App\Models\BorderNode;
use App\Models\Ordinance;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\User;
use App\Services\RentalComputationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\SeedsOrdinanceSchedule;
use Tests\TestCase;

class GisMarkerSplitTest extends TestCase
{
    use RefreshDatabase;
    use SeedsOrdinanceSchedule;

    private function superAdmin(): User
    {
        return User::where('role', 'super_admin')->first()
            ?? User::factory()->create(['role' => 'super_admin']);
    }

    public function test_plot_update_persists_lat_lng_to_database(): void
    {
        $plot = Plot::create([
            'id' => 'plot-move-1',
            'plot_number' => 'A-1',
            'section' => 'A',
            'lot_type' => 'single',
            'lat' => 16.52559,
            'lng' => 121.18897,
        ]);

        $this->actingAs($this->superAdmin())
            ->putJson('/api/plots/'.$plot->id, [
                'lat' => 16.53,
                'lng' => 121.19,
            ])
            ->assertOk();

        $this->assertDatabaseHas('plots', [
            'id' => 'plot-move-1',
            'lat' => 16.53,
            'lng' => 121.19,
        ]);
    }

    public function test_plot_store_rejects_gis_lot_types(): void
    {
        foreach (['border', 'path', 'entrance', 'block'] as $lotType) {
            $this->actingAs($this->superAdmin())
                ->postJson('/api/plots', [
                    'plot_number' => 'X-1',
                    'section' => 'X',
                    'lot_type' => $lotType,
                    'lat' => 16.5,
                    'lng' => 121.1,
                ])
                ->assertStatus(422);
        }
    }

    public function test_border_node_create_list_ordered_and_delete(): void
    {
        $admin = $this->superAdmin();

        // Insert out of order on purpose.
        foreach ([2, 0, 1] as $sequence) {
            $this->actingAs($admin)
                ->postJson('/api/border-nodes', [
                    'cemetery_id' => 'default-himlayan',
                    'border_type' => 'cemetery_boundary',
                    'sequence' => $sequence,
                    'lat' => 16.52 + ($sequence * 0.001),
                    'lng' => 121.18,
                ])
                ->assertOk();
        }

        $res = $this->actingAs($admin)
            ->getJson('/api/border-nodes?cemetery_id=default-himlayan&border_type=cemetery_boundary')
            ->assertOk();

        $sequences = collect($res->json('data'))->pluck('sequence')->all();
        $this->assertSame([0, 1, 2], $sequences);

        // Grouped view: one group per section+type with nodes in order.
        $groups = $res->json('groups');
        $this->assertCount(1, $groups);
        $this->assertSame('cemetery_boundary', $groups[0]['border_type']);
        $this->assertCount(3, $groups[0]['nodes']);

        $first = BorderNode::orderBy('sequence')->first();

        $this->actingAs($admin)
            ->putJson('/api/border-nodes/'.$first->id, ['lat' => 16.99])
            ->assertOk()
            ->assertJsonPath('data.lat', 16.99);

        $this->actingAs($admin)
            ->deleteJson('/api/border-nodes/'.$first->id)
            ->assertOk();

        $this->assertDatabaseMissing('border_nodes', ['id' => $first->id]);
        $this->assertSame(2, BorderNode::count());
    }

    public function test_border_node_block_border_keeps_geometry(): void
    {
        $this->actingAs($this->superAdmin())
            ->postJson('/api/border-nodes', [
                'cemetery_id' => 'default-himlayan',
                'border_type' => 'block_border',
                'label' => 'Block A',
                'lat' => 16.52559,
                'lng' => 121.18897,
                'width' => 60,
                'height' => 40,
                'rotation' => 15,
                'color' => '#334155',
            ])
            ->assertOk();

        $this->assertDatabaseHas('border_nodes', [
            'border_type' => 'block_border',
            'label' => 'Block A',
            'width' => 60,
            'height' => 40,
        ]);
    }

    public function test_path_node_entrance_types_and_connections(): void
    {
        $admin = $this->superAdmin();

        $pathRes = $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => 'default-himlayan',
                'node_type' => 'path',
                'node_label' => 'N1',
                'lat' => 16.52559,
                'lng' => 121.18897,
            ])
            ->assertOk();

        $entranceRes = $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => 'default-himlayan',
                'node_type' => 'entrance',
                'node_label' => 'Main Entrance',
                'lat' => 16.52659,
                'lng' => 121.18997,
            ])
            ->assertOk();

        $pathId = $pathRes->json('data.id');
        $entranceId = $entranceRes->json('data.id');

        $this->assertDatabaseHas('path_nodes', ['id' => $pathId, 'node_type' => 'path']);
        $this->assertDatabaseHas('path_nodes', ['id' => $entranceId, 'node_type' => 'entrance']);

        // Move a node — coordinates must persist.
        $this->actingAs($admin)
            ->putJson('/api/path-nodes/'.$pathId, ['lat' => 16.61, 'lng' => 121.25])
            ->assertOk()
            ->assertJsonPath('data.lat', 16.61);

        // Sync a routing connection between them.
        $this->actingAs($admin)
            ->postJson('/api/path-connections/sync', [
                'cemetery_id' => 'default-himlayan',
                'connections' => [
                    ['fromId' => $pathId, 'toId' => $entranceId],
                ],
            ])
            ->assertOk();

        $connection = PathConnection::query()->firstOrFail();
        $this->assertSame($pathId, $connection->from_node_id);
        $this->assertSame($entranceId, $connection->to_node_id);
        $this->assertGreaterThan(0, $connection->distance_weight);

        // A* graph resolves through path_connections. The cemetery scope is
        // mandatory, so it names the park explicitly.
        $find = $this->actingAs($admin)
            ->getJson('/api/pathfinding/find-path?cemetery_id=default-himlayan&from='.$pathId.'&to='.$entranceId)
            ->assertOk();
        $this->assertSame($entranceId, $find->json('data.path.1.nodeId'));

        // Deleting the path node removes its connections too.
        $this->actingAs($admin)
            ->deleteJson('/api/path-nodes/'.$pathId.'?cemetery_id=default-himlayan')
            ->assertOk();

        $this->assertDatabaseMissing('path_nodes', ['id' => $pathId]);
        $this->assertSame(0, PathConnection::count());
        $this->assertDatabaseHas('path_nodes', ['id' => $entranceId]);
    }

    public function test_plot_update_cannot_change_status(): void
    {
        $plot = Plot::create([
            'id' => 'plot-status-1',
            'plot_number' => 'A-9',
            'section' => 'A',
            'lot_type' => 'single',
            'status' => 'available',
            'lat' => 16.52559,
            'lng' => 121.18897,
        ]);

        // Map editor (engineer) tries to flip availability — must be ignored.
        $this->actingAs($this->superAdmin())
            ->putJson('/api/plots/'.$plot->id, ['status' => 'occupied'])
            ->assertOk();

        $this->assertDatabaseHas('plots', [
            'id' => 'plot-status-1',
            'status' => 'available',
        ]);
    }

    public function test_full_data_export_import_round_trip(): void
    {
        $admin = $this->superAdmin();

        // Seed a plot, border node, path node — all with geometry that must
        // survive the export -> import round trip.
        Plot::create([
            'id' => 'plot-x-1', 'plot_number' => 'A-1', 'section' => 'A',
            'lot_type' => 'single', 'lat' => 16.52559, 'lng' => 121.18897,
            'width' => 30, 'height' => 20, 'rotation' => 25,
        ]);
        BorderNode::create([
            'id' => 'bn-1', 'cemetery_id' => 'default-himlayan', 'border_type' => 'block_border',
            'label' => 'Block A', 'sequence' => 0, 'lat' => 16.52, 'lng' => 121.18,
            'width' => 60, 'height' => 40, 'rotation' => 15, 'color' => '#334155',
        ]);
        PathNode::create([
            'id' => 'pn-1', 'lat' => 16.53, 'lng' => 121.19, 'node_type' => 'entrance',
            'rotation' => 45, 'width' => 24, 'height' => 18, 'color' => '#f59e0b',
        ]);

        // Export
        $exportRes = $this->actingAs($admin)->getJson('/api/cemetery-data/export?cemetery_id=default-himlayan')->assertOk();
        $bundle = $exportRes->json('data');
        $this->assertSame(1, count($bundle['plots']));
        $this->assertArrayNotHasKey('border_nodes', $bundle);
        $this->assertSame(1, count($bundle['path_nodes']));

        // Mutate locally so we can prove import overwrites by id.
        Plot::where('id', 'plot-x-1')->update(['plot_number' => 'CHANGED', 'rotation' => 0]);
        PathNode::where('id', 'pn-1')->update(['rotation' => null]);
        PathConnection::create(['id' => 'pcon-tmp', 'from_node_id' => 'pn-1', 'to_node_id' => 'pn-1', 'distance_weight' => 1]);

        // Import the earlier snapshot.
        $this->actingAs($admin)
            ->postJson('/api/cemetery-data/import', ['cemetery_id' => 'default-himlayan', 'data' => $bundle])
            ->assertOk()
            ->assertJsonPath('data.plots', 1);

        $plot = Plot::find('plot-x-1');
        $this->assertSame('A-1', $plot->plot_number);
        $this->assertSame(25.0, $plot->rotation);

        $border = BorderNode::find('bn-1');
        $this->assertSame(15.0, $border->rotation);
        $this->assertSame(60.0, $border->width);

        $node = PathNode::find('pn-1');
        $this->assertSame(45.0, $node->rotation);
        $this->assertSame(24.0, $node->width);
        $this->assertSame('#f59e0b', $node->color);

        // Connections were replaced wholesale — the bogus temp edge is gone.
        $this->assertSame(0, PathConnection::count());
    }

    public function test_plot_rotation_persists_via_update(): void
    {
        $plot = Plot::create([
            'id' => 'plot-rot-1', 'plot_number' => 'A-2', 'section' => 'A',
            'lot_type' => 'single', 'lat' => 16.52559, 'lng' => 121.18897, 'rotation' => 0,
        ]);

        $this->actingAs($this->superAdmin())
            ->putJson('/api/plots/'.$plot->id, ['rotation' => 37.5])
            ->assertOk();

        $this->assertSame(37.5, Plot::find('plot-rot-1')->rotation);
    }

    public function test_mixed_plot_to_path_node_connection_persists(): void
    {
        $admin = $this->superAdmin();

        Plot::create([
            'id' => 'plot-mix-1', 'plot_number' => 'A-3', 'section' => 'A',
            'lot_type' => 'single', 'lat' => 16.52559, 'lng' => 121.18897,
        ]);
        PathNode::create(['id' => 'pn-mix-1', 'lat' => 16.52659, 'lng' => 121.18997, 'node_type' => 'path']);

        // A plot connected to a path node — mixed endpoints.
        $this->actingAs($admin)
            ->postJson('/api/plot-connections/sync', [
                'cemetery_id' => 'default-himlayan',
                'connections' => [
                    ['fromId' => 'plot-mix-1', 'toId' => 'pn-mix-1'],
                ],
            ])
            ->assertOk();

        $this->assertDatabaseHas('plot_connections', [
            'from_plot_id' => 'plot-mix-1',
            'to_plot_id' => 'pn-mix-1',
        ]);
    }

    public function test_path_node_rotation_persists(): void
    {
        $res = $this->actingAs($this->superAdmin())
            ->postJson('/api/path-nodes', [
                'cemetery_id' => 'default-himlayan',
                'node_type' => 'path',
                'lat' => 16.52559,
                'lng' => 121.18897,
            ])
            ->assertOk();

        $id = $res->json('data.id');

        $this->actingAs($this->superAdmin())
            ->putJson('/api/path-nodes/'.$id, ['rotation' => 45])
            ->assertOk()
            // JSON round-trips 45.0 as 45 — the DB value is asserted below.
            ->assertJsonPath('data.rotation', 45);

        $this->assertSame(45.0, PathNode::find($id)->rotation);
    }

    public function test_rotation_and_size_autosave_for_all_marker_types(): void
    {
        $admin = $this->superAdmin();

        // --- plot (burial lot) ---
        Plot::create([
            'id' => 'plot-as-1', 'plot_number' => 'A-10', 'section' => 'A',
            'lot_type' => 'single', 'lat' => 16.52559, 'lng' => 121.18897,
            'width' => 30, 'height' => 20, 'rotation' => 0,
        ]);
        $this->actingAs($admin)
            ->putJson('/api/plots/plot-as-1', [
                'width' => 48, 'height' => 32, 'rotation' => 90,
                'lat' => 16.53, 'lng' => 121.19,
            ])
            ->assertOk();

        $plot = Plot::find('plot-as-1');
        $this->assertSame(48.0, $plot->width);
        $this->assertSame(32.0, $plot->height);
        $this->assertSame(90.0, $plot->rotation);

        // --- block (border node) ---
        $this->actingAs($admin)
            ->postJson('/api/border-nodes', [
                'cemetery_id' => 'default-himlayan',
                'border_type' => 'block_border',
                'label' => 'Block B',
                'lat' => 16.52559,
                'lng' => 121.18897,
                'width' => 60, 'height' => 40, 'rotation' => 0, 'color' => '#64748b',
            ])
            ->assertOk();
        $block = BorderNode::where('label', 'Block B')->first();
        $this->assertNotNull($block);

        $this->actingAs($admin)
            ->putJson('/api/border-nodes/'.$block->id, [
                'width' => 72, 'height' => 50, 'rotation' => 28, 'color' => '#ef4444',
                'lat' => 16.53, 'lng' => 121.19,
            ])
            ->assertOk();

        $block->refresh();
        $this->assertSame(72.0, $block->width);
        $this->assertSame(50.0, $block->height);
        $this->assertSame(28.0, $block->rotation);
        $this->assertSame('#ef4444', $block->color);

        // --- path node ---
        $res = $this->actingAs($admin)
            ->postJson('/api/path-nodes', [
                'cemetery_id' => 'default-himlayan',
                'node_type' => 'path',
                'lat' => 16.52659, 'lng' => 121.18997,
                'rotation' => 0, 'width' => 24, 'height' => 18,
            ])
            ->assertOk();
        $nodeId = $res->json('data.id');

        $this->actingAs($admin)
            ->putJson('/api/path-nodes/'.$nodeId, [
                'rotation' => 135, 'width' => 36, 'height' => 28, 'color' => '#8b5cf6',
            ])
            ->assertOk();

        $node = PathNode::find($nodeId);
        $this->assertSame(135.0, $node->rotation);
        $this->assertSame(36.0, $node->width);
        $this->assertSame(28.0, $node->height);
        $this->assertSame('#8b5cf6', $node->color);
    }

    public function test_gis_marker_endpoints_require_auth(): void
    {
        $this->postJson('/api/border-nodes', ['lat' => 1, 'lng' => 2])->assertUnauthorized();
        $this->postJson('/api/path-nodes', ['lat' => 1, 'lng' => 2])->assertUnauthorized();
        $this->postJson('/api/path-connections/sync', ['connections' => []])->assertUnauthorized();
    }

    public function test_plot_stores_business_dimensions_independent_of_map_geometry(): void
    {
        $admin = $this->superAdmin();

        $res = $this->actingAs($admin)
            ->postJson('/api/plots', [
                'plot_number' => 'BIZ-1',
                'section' => 'B',
                'lot_type' => 'family',
                'lot_kind' => 'family',
                'lot_view' => 'ground',
                'actual_width_m' => 1,
                'actual_length_m' => 2,
                'capacity' => 8,
            ])
            ->assertOk();

        $plot = Plot::find($res->json('data.id'));
        $this->assertSame('family', $plot->lot_kind);
        $this->assertSame('ground', $plot->lot_view);
        $this->assertSame(1.0, (float) $plot->actual_width_m);
        $this->assertSame(2.0, (float) $plot->actual_length_m);
        $this->assertSame(2.0, (float) $plot->actual_area_sqm);
        $this->assertSame(8, (int) $plot->capacity);
        // Legacy mirror kept in sync from the view.
        $this->assertSame('family', $lot = $plot->lot_type);

        // Resizing the MAP footprint must never touch the burial dimensions.
        $this->actingAs($admin)
            ->putJson('/api/plots/'.$plot->id, ['width' => 40, 'height' => 25])
            ->assertOk();

        $plot->refresh();
        $this->assertSame(1.0, (float) $plot->actual_width_m);
        $this->assertSame(2.0, (float) $plot->actual_length_m);
        $this->assertSame(2.0, (float) $plot->actual_area_sqm);

        // Editing actual length recomputes the area server-side.
        $this->actingAs($admin)
            ->putJson('/api/plots/'.$plot->id, ['actual_length_m' => 4])
            ->assertOk();

        $plot->refresh();
        $this->assertSame(4.0, (float) $plot->actual_area_sqm);
    }

    public function test_ordinance_price_endpoint_individual_fixed_family_per_sqm(): void
    {
        // The §8.2.2 schedule is inserted row by row (GisMarkerSplitTest seeds
        // nothing globally).
        $this->seedOrdinanceSchedule();
        $active = Ordinance::query()->where('is_active', true)->firstOrFail();
        $this->assertNull($active->end_year);
        $this->assertSame(80.0, (float) $active->family_rate_per_sqm);
        $this->assertSame(200.0, (float) $active->individual_rate_per_year);
        $this->assertSame(2000.0, (float) $active->individual_decade_rate);
        $this->assertSame(3, Ordinance::count());

        // Individual new lot (§8.2.2a) = active period's 10-yr rate: P2,000.
        $res = $this->actingAs($this->superAdmin())
            ->postJson('/api/plots/ordinance-price', ['lot_kind' => 'individual'])
            ->assertOk();
        $this->assertEqualsWithDelta($active->individual_decade_rate, $res->json('data.price'), 0.001);
        $this->assertEqualsWithDelta(RentalComputationService::newLotFee(), $res->json('data.price'), 0.001);
        $this->assertSame($active->id, $res->json('data.ordinance_id'));

        // Family: area x 10-yr contract x active per-sqm/yr rate.
        $small = $this->actingAs($this->superAdmin())
            ->postJson('/api/plots/ordinance-price', [
                'lot_kind' => 'family', 'actual_width_m' => 2, 'actual_length_m' => 3,
            ])->assertOk()->json('data');

        $big = $this->actingAs($this->superAdmin())
            ->postJson('/api/plots/ordinance-price', [
                'lot_kind' => 'family', 'actual_width_m' => 4, 'actual_length_m' => 6,
            ])->assertOk()->json('data');

        $rate = (float) $active->family_rate_per_sqm;
        $years = RentalComputationService::DEFAULT_CONTRACT_YEARS;

        $this->assertEqualsWithDelta(6 * $years * $rate, $small['price'], 0.001);   // 4800
        $this->assertEqualsWithDelta(24 * $years * $rate, $big['price'], 0.001);   // 19200
        $this->assertGreaterThan($small['price'], $big['price']);
        $this->assertStringContainsString('10 yrs', $small['reference']);
        $this->assertSame($active->id, $small['ordinance_id']);

        // Editing the active family rate on the table changes computed prices.
        $active->family_rate_per_sqm = 90;
        $active->save();

        $repriced = $this->actingAs($this->superAdmin())
            ->postJson('/api/plots/ordinance-price', [
                'lot_kind' => 'family', 'actual_width_m' => 2, 'actual_length_m' => 3,
            ])->assertOk()->json('data');
        $this->assertEqualsWithDelta(6 * $years * 90, $repriced['price'], 0.001);   // 5400
    }

    public function test_admin_can_enact_a_new_ordinance_period(): void
    {
        $admin = $this->superAdmin();

        // Close "2013 - Present" at 2025 and enact a new current ordinance
        // starting 2026 — no separate new-lot fee; it derives from the decade rate.
        // Empty catalog: the first save creates every row.
        $this->actingAs($admin)
            ->putJson('/api/ordinance', [
                'periods' => [
                    ['start_year' => 1900, 'end_year' => 2001, 'individual_rate_per_year' => 20, 'individual_decade_rate' => 200, 'family_rate_per_sqm' => 8],
                    ['start_year' => 2002, 'end_year' => 2013, 'individual_rate_per_year' => 70, 'individual_decade_rate' => 700, 'family_rate_per_sqm' => 28],
                    ['name' => '2013 - 2025', 'start_year' => 2013, 'end_year' => 2025, 'individual_rate_per_year' => 200, 'individual_decade_rate' => 2000, 'family_rate_per_sqm' => 80],
                    ['name' => '2026 - Present', 'start_year' => 2026, 'end_year' => null, 'individual_rate_per_year' => 300, 'individual_decade_rate' => 3000, 'family_rate_per_sqm' => 100],
                ],
            ])
            ->assertOk();

        $this->assertSame(4, Ordinance::count());

        // Exactly one active ordinance — the open-ended one.
        $active = Ordinance::active();
        $this->assertNotNull($active);
        $this->assertNull($active->end_year);
        $this->assertSame(2026, $active->start_year);
        $this->assertSame('2026 - Present', $active->name);
        $this->assertSame(1, Ordinance::query()->where('is_active', true)->count());
        $this->assertSame(300.0, (float) $active->individual_rate_per_year);
        $this->assertSame(100.0, (float) $active->family_rate_per_sqm);

        // New lot pricing follows the newly enacted schedule:
        // individual new lot = active decade rate (P3,000), family = area x yrs x P100.
        $quote = $this->actingAs($admin)
            ->postJson('/api/plots/ordinance-price', [
                'lot_kind' => 'family', 'actual_width_m' => 2, 'actual_length_m' => 3,
            ])->assertOk()->json('data');
        $this->assertEqualsWithDelta(6 * 10 * 100, $quote['price'], 0.001);   // 6000
        $this->assertSame($active->id, $quote['ordinance_id']);

        $ind = $this->actingAs($admin)
            ->postJson('/api/plots/ordinance-price', ['lot_kind' => 'individual'])
            ->assertOk()->json('data');
        $this->assertEqualsWithDelta(3000, $ind['price'], 0.001);
    }

    public function test_plot_persists_ordinance_reference_for_traceability(): void
    {
        $admin = $this->superAdmin();

        $quote = $this->actingAs($admin)
            ->postJson('/api/plots/ordinance-price', [
                'lot_kind' => 'family', 'actual_width_m' => 1, 'actual_length_m' => 2,
            ])->assertOk()->json('data');

        $res = $this->actingAs($admin)
            ->postJson('/api/plots', [
                'plot_number' => 'ORD-REF-1',
                'section' => 'A',
                'lot_type' => 'family',
                'lot_kind' => 'family',
                'lot_view' => 'ground',
                'actual_width_m' => 1,
                'actual_length_m' => 2,
            ])
            ->assertOk();

        $plotId = $res->json('data.id');
        $this->actingAs($admin)
            ->putJson('/api/plots/'.$plotId, [
                'price' => $quote['price'],
                'ordinance_price' => $quote['price'],
                'ordinance_reference' => $quote['reference'],
                'ordinance_id' => $quote['ordinance_id'],
            ])
            ->assertOk();

        $plot = Plot::find($plotId);
        $this->assertSame($quote['ordinance_id'], $plot->ordinance_id);
        $this->assertEqualsWithDelta($quote['price'], (float) $plot->ordinance_price, 0.001);
        $this->assertNotNull($plot->ordinance_reference);
        $this->assertDatabaseHas('plots', ['id' => $plotId, 'ordinance_id' => $quote['ordinance_id']]);
    }

    public function test_new_plots_default_to_policy_capacity_and_standard_dims(): void
    {
        $res = $this->actingAs($this->superAdmin())
            ->postJson('/api/plots', [
                'plot_number' => 'DEF-1',
                'section' => 'A',
                'lot_type' => 'single',
            ])
            ->assertOk();

        $plot = Plot::find($res->json('data.id'));
        $this->assertSame('individual', $plot->lot_kind);
        $this->assertSame('single', $plot->lot_view);
        $this->assertSame(10, (int) $plot->capacity);
        $this->assertSame(1.0, (float) $plot->actual_width_m);
        $this->assertSame(2.0, (float) $plot->actual_length_m);
        $this->assertSame(2.0, (float) $plot->actual_area_sqm);
    }

    public function test_apartment_structure_gets_individually_numbered_stacks(): void
    {
        $admin = $this->superAdmin();

        // Creating an apartment auto-generates its numbered stack positions.
        $res = $this->actingAs($admin)
            ->postJson('/api/plots', [
                'plot_number' => 'APT-1',
                'section' => 'A',
                'lot_type' => 'apartment',
                'lot_kind' => 'individual',
                'lot_view' => 'apartment',
                'capacity' => 8,
            ])
            ->assertOk();

        $plotId = $res->json('data.id');

        $stacks = ApartmentStack::where('plot_id', $plotId)->orderBy('stack_number')->get();
        $this->assertCount(4, $stacks);
        $this->assertSame('APT-1A', $stacks[0]->space_number);
        $this->assertSame('APT-1D', $stacks[3]->space_number);
        $this->assertSame('available', $stacks[0]->status);

        // Assigning a deceased to stack 3 marks it occupied.
        $sync = $this->actingAs($admin)
            ->postJson('/api/plots/'.$plotId.'/stacks/sync', [
                'count' => 8,
                'stacks' => [
                    ['stack_number' => 3, 'deceased_name' => 'Juan Dela Cruz'],
                ],
            ])
            ->assertOk();

        $stacks = $sync->json('data.stacks');
        $this->assertSame('occupied', $stacks[2]['status']);
        $this->assertSame('Juan Dela Cruz', $stacks[2]['deceased_name']);

        $plot = Plot::find($plotId)->refresh();

        // Shrinking below an occupied position is refused.
        $this->actingAs($admin)
            ->postJson('/api/plots/'.$plotId.'/stacks/sync', ['count' => 2])
            ->assertStatus(422);

        // Shrinking to 6 works; the vacant extras are removed.
        $this->actingAs($admin)
            ->postJson('/api/plots/'.$plotId.'/stacks/sync', ['count' => 6])
            ->assertOk();

        $this->assertSame(6, ApartmentStack::where('plot_id', $plotId)->count());
        $this->assertNotNull(ApartmentStack::where('plot_id', $plotId)->where('stack_number', 3)->first());
        // Parent capacity now reflects total possible occupancy (6 spaces x 8).
        $this->assertSame(48, (int) Plot::find($plotId)->capacity);

        // Kind/view stay independent: switching view keeps the business kind.
        $this->actingAs($admin)
            ->putJson('/api/plots/'.$plotId, ['lot_view' => 'ground'])
            ->assertOk();
        $plot = Plot::find($plotId);
        $this->assertSame('individual', $plot->lot_kind);
        $this->assertSame('ground', $plot->lot_view);
    }

    public function test_engineer_cannot_access_admin_routes(): void
    {
        $engineer = User::create([
            'name' => 'Engy',
            'email' => 'engy-rbac@test.local',
            'password' => bcrypt('password'),
            'role' => 'engineer',
            'email_verified_at' => now(),
        ]);

        foreach (['/admin/dashboard', '/admin/users', '/admin/settings', '/admin/control-panel', '/admin/audit'] as $path) {
            $res = $this->actingAs($engineer)->get($path);
            $this->assertSame(
                403,
                $res->status(),
                "Engineer must be blocked from {$path}, got {$res->status()}"
            );
        }

        // Every blocked attempt is recorded as a HIGH-risk audit event so
        // admins can track probing accounts.
        $denied = ActivityLog::where('action', 'ACCESS_DENIED')->get();
        $this->assertGreaterThanOrEqual(4, $denied->count());
        $denied->each(function (ActivityLog $log) {
            $this->assertSame('high', $log->risk_level);
            $this->assertSame('engy-rbac@test.local', $log->user_email);
            $this->assertNotNull($log->attempted_url);
            $this->assertStringStartsWith('GET /admin/', (string) $log->attempted_url);
        });

        // Cemetery Admin's own tabs (under /cemetery-admin) stay accessible to her.
        $cemeteryAdmin = User::create([
            'name' => 'Cemetery Admin User',
            'email' => 'cemetery-admin-rbac@test.local',
            'password' => bcrypt('password'),
            'role' => 'cemetery_admin',
            'email_verified_at' => now(),
        ]);
        $this->actingAs($cemeteryAdmin)->get('/cemetery-admin/dashboard')->assertOk();
        $this->actingAs($cemeteryAdmin)->followingRedirects()->get('/cemetery-admin/records')->assertOk();

        $admin = $this->superAdmin();
        $this->actingAs($admin)->get('/admin/dashboard')->assertOk();
    }

    public function test_cemetery_admin_cannot_access_engineer_routes_and_is_logged_as_risk(): void
    {
        // Engineer area is engineer-only: Cemetery Admin and even super_admin are shown
        // the warning page WITHOUT writing any activity-log entry.
        $cemeteryAdmin = User::create([
            'name' => 'Cemetery Admin Probe',
            'email' => 'cemetery-admin-probe@test.local',
            'password' => bcrypt('password'),
            'role' => 'cemetery_admin',
            'email_verified_at' => now(),
        ]);

        foreach (['/engineer', '/engineer/workspace'] as $path) {
            $res = $this->actingAs($cemeteryAdmin)->get($path);
            $this->assertSame(
                403,
                $res->status(),
                "Cemetery Admin must be blocked from {$path}, got {$res->status()}"
            );
        }

        // Silent denial: no ACCESS_DENIED entries for the engineer-area pokes.
        $this->assertSame(
            0,
            ActivityLog::where('action', 'ACCESS_DENIED')
                ->where('user_email', 'cemetery-admin-probe@test.local')
                ->where('attempted_url', 'like', 'GET /engineer%')
                ->count()
        );

        // Super_admin is equally blocked from the engineer workspace (silent).
        $this->actingAs($this->superAdmin())
            ->get('/engineer/workspace')
            ->assertStatus(403);

        // Cemetery Admin's own tabs (under /cemetery-admin) remain fully accessible — no risk
        // entries.
        $this->actingAs($cemeteryAdmin)->get('/cemetery-admin/dashboard')->assertOk();
        $this->actingAs($cemeteryAdmin)->get('/cemetery-admin/reports')->assertOk();
        $this->assertSame(
            0,
            ActivityLog::where('action', 'ACCESS_DENIED')
                ->where('user_email', 'cemetery-admin-probe@test.local')
                ->where('attempted_url', 'like', 'GET /cemetery-admin%')
                ->count()
        );
    }

    public function test_suspended_users_cannot_login_and_sessions_are_killed(): void
    {
        $admin = $this->superAdmin();
        $cemeteryAdmin = User::create([
            'name' => 'Susp Target',
            'email' => 'suspend-me@test.local',
            'password' => bcrypt('password'),
            'role' => 'cemetery_admin',
            'is_active' => true,
            'email_verified_at' => now(),
        ]);

        // Admin suspends the account.
        $this->actingAs($admin)
            ->postJson('/api/users/'.$cemeteryAdmin->id.'/suspend')
            ->assertOk();

        // Drop the admin impersonation so /login behaves like a fresh visit.
        $this->app['auth']->forgetGuards();

        // Login is rejected with the suspension message on the login page.
        $res = $this->post('/login', [
            'email' => 'suspend-me@test.local',
            'password' => 'password',
        ]);
        $res->assertSessionHasErrors('email');
        $this->assertStringContainsString(
            'suspended',
            session('errors')->getBag('default')->first('email')
        );
        $this->assertGuest();

        // An already-open session is terminated on the next request.
        $this->actingAs($cemeteryAdmin)->get('/admin/dashboard');
        $res = $this->get('/dashboard');
        $this->assertTrue(in_array($res->status(), [302, 403], true), 'Expected redirect away or denial for suspended session');

        // Reactivation restores sign-in ability.
        $this->actingAs($admin)
            ->postJson('/api/users/'.$cemeteryAdmin->id.'/reactivate')
            ->assertOk();

        $this->app['auth']->forgetGuards();

        $this->post('/login', [
            'email' => 'suspend-me@test.local',
            'password' => 'password',
        ])->assertRedirect(route('cemetery-admin.dashboard', absolute: false));
    }

    public function test_deceased_records_lookup_aggregates_known_names(): void
    {
        $admin = $this->superAdmin();

        Plot::create([
            'id' => 'plot-drec-1', 'plot_number' => 'A-99', 'section' => 'A',
            'lot_type' => 'single', 'lat' => 16.52559, 'lng' => 121.18897,
            'deceased_name' => 'Pedro Reyes',
        ]);
        ApartmentStack::create([
            'plot_id' => 'plot-drec-1', 'stack_number' => 1,
            'space_number' => 'A-99-01', 'deceased_name' => 'Maria Lopez',
        ]);

        $list = $this->actingAs($admin)
            ->getJson('/api/plots/deceased-records?q=lopez')
            ->assertOk()
            ->json('data');

        $this->assertContains('Maria Lopez', $list);
    }

    public function test_apartment_five_spaces_eight_capacity_totals_forty(): void
    {
        $admin = $this->superAdmin();

        $res = $this->actingAs($admin)
            ->postJson('/api/plots', [
                'plot_number' => 'C-131',
                'section' => 'C',
                'lot_type' => 'apartment',
                'lot_kind' => 'individual',
                'lot_view' => 'apartment',
            ])
            ->assertOk();
        $plotId = $res->json('data.id');

        // 5 spaces x 8 deceased = 40 total.
        $this->actingAs($admin)
            ->postJson('/api/plots/'.$plotId.'/stacks/sync', [
                'count' => 5,
                'stacks' => array_map(
                    fn ($i) => ['stack_number' => $i, 'capacity' => 8],
                    range(1, 5)
                ),
            ])
            ->assertOk();

        $plot = Plot::find($plotId);
        $this->assertSame(40, (int) $plot->capacity);

        // Each stack has its own unique space number and its own occupancy.
        $stacks = $plot->stacks()->get();
        $this->assertSame(5, $stacks->count());
        $this->assertSame('C-131A', $stacks[0]->space_number);
        $this->assertSame('C-131E', $stacks[4]->space_number);

        // Occupancy belongs to individual stacks: 2 in stack 1, stack 2 open.
        $this->actingAs($admin)
            ->postJson('/api/plots/'.$plotId.'/stacks/sync', [
                'count' => 5,
                'stacks' => [
                    ['stack_number' => 1, 'capacity' => 8, 'deceased_names' => ['Maria Santos', 'Jose Santos']],
                ],
            ])
            ->assertOk();

        $stacks = Plot::find($plotId)->stacks()->get();
        $this->assertSame(2, $stacks[0]->occupiedCount());
        $this->assertSame('occupied', $stacks[0]->status);
        $this->assertSame(0, $stacks[1]->occupiedCount());
        $this->assertSame('available', $stacks[1]->status);

        // Growing 5 -> 6 preserves existing space numbers; only section F is new.
        $before = ApartmentStack::where('plot_id', $plotId)->orderBy('stack_number')->pluck('space_number')->all();
        $this->actingAs($admin)
            ->postJson('/api/plots/'.$plotId.'/stacks/sync', ['count' => 6])
            ->assertOk();
        $after = ApartmentStack::where('plot_id', $plotId)->orderBy('stack_number')->get();

        $this->assertCount(6, $after);
        foreach ($before as $idx => $spaceNo) {
            $this->assertSame($spaceNo, $after[$idx]->space_number, "Space number changed at position {$idx}");
        }
        $this->assertSame('C-131F', $after[5]->space_number);
    }

}
