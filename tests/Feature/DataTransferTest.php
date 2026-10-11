<?php

namespace Tests\Feature;

use App\Models\ApartmentStack;
use App\Models\Block;
use App\Models\BorderNode;
use App\Models\CemeteryMap;
use App\Models\Ordinance;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\PlotConnection;
use App\Models\ReferenceImage;
use App\Models\User;
use App\Services\FeatureService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Covers GET/POST /api/cemetery-data — the engineer workspace's map backup.
 *
 * The old implementation had two silent data-loss bugs that these tests pin
 * against a regression:
 *
 * - `export()` never emitted `apartment_stacks` (nor `border_nodes.vertices`),
 *   so a backup taken and restored on the same park still lost every apartment
 *   stack and every polygonal border.
 * - `import()` truncated `path_connections` and `plot_connections` wholesale,
 *   so restoring park A erased park B's walkway graph.
 *
 * The third contract under test is visibility: a restored row must carry a
 * `cemetery_id` the workspace can filter on, or it lands in the "Unassigned"
 * bucket and never appears on the map it belongs to.
 */
class DataTransferTest extends TestCase
{
    use RefreshDatabase;

    private const STORAGE_DIR = 'reference-images';

    private function mapEditor(): User
    {
        return User::factory()->create([
            'role' => User::ROLE_SUPER_ADMIN,
            'email_verified_at' => now(),
        ]);
    }

    /**
     * Build one complete, internally-consistent park: a boundary map, an
     * ordinance, a two-node walkway with one edge, a boundary marker carrying
     * polygon vertices, a block, two plots (one apartment with a stack) and the
     * adjacency edge between them.
     *
     * @return array<string, string>
     */
    private function seedPark(string $cemeteryId, string $tag): array
    {
        $ids = [
            'map' => "map-{$tag}",
            'ordinance' => null,
            'node_a' => "node-{$tag}-a",
            'node_b' => "node-{$tag}-b",
            'path_connection' => "pc-{$tag}",
            'border' => "border-{$tag}",
            'block' => "block-{$tag}",
            'plot_1' => "plot-{$tag}-1",
            'plot_2' => "plot-{$tag}-2",
            'stack' => null,
            'plot_connection' => "plotconn-{$tag}",
        ];

        CemeteryMap::create([
            'id' => $ids['map'],
            'cemetery_id' => $cemeteryId,
            'name' => "Park {$tag}",
            'location' => 'Nueva Vizcaya',
            'lat' => 16.05,
            'lng' => 121.05,
            'zoom' => 16,
            'boundary_data' => [
                'type' => 'FeatureCollection',
                'features' => [[
                    'type' => 'Feature',
                    'properties' => ['name' => "Park {$tag}"],
                    'geometry' => [
                        'type' => 'Polygon',
                        'coordinates' => [[[121.0, 16.0], [121.1, 16.0], [121.1, 16.1], [121.0, 16.0]]],
                    ],
                ]],
            ],
        ]);

        $ids['ordinance'] = (string) Ordinance::create([
            'name' => "Ordinance {$tag}",
            'start_year' => 2013,
            'end_year' => null,
            'new_lot_fee' => 2000,
            'individual_rate_per_year' => 200,
            'individual_decade_rate' => 2000,
            'family_rate_per_sqm' => 80,
            'is_active' => true,
        ])->id;

        PathNode::create([
            'id' => $ids['node_a'],
            'cemetery_id' => $cemeteryId,
            'lat' => 16.01,
            'lng' => 121.01,
            'node_type' => 'entrance',
            'node_label' => "Gate {$tag}",
        ]);
        PathNode::create([
            'id' => $ids['node_b'],
            'cemetery_id' => $cemeteryId,
            'lat' => 16.02,
            'lng' => 121.02,
            'node_type' => 'path',
            'node_label' => "Path {$tag}",
        ]);

        PathConnection::create([
            'id' => $ids['path_connection'],
            'cemetery_id' => $cemeteryId,
            'from_node_id' => $ids['node_a'],
            'to_node_id' => $ids['node_b'],
            'distance_weight' => 10,
            'pathway_name' => "Walkway {$tag}",
        ]);

        BorderNode::create([
            'id' => $ids['border'],
            'cemetery_id' => $cemeteryId,
            'border_type' => 'cemetery_boundary',
            'label' => 'E-1',
            'sequence' => 1,
            'lat' => 16.0,
            'lng' => 121.0,
            'vertices' => [[16.0, 121.0], [16.1, 121.0], [16.1, 121.1]],
            'color' => '#22c55e',
        ]);

        Block::create([
            'id' => $ids['block'],
            'cemetery_id' => $cemeteryId,
            'border_id' => $ids['border'],
            'label' => "Block {$tag}",
            'section' => 'A',
            'lat' => 16.05,
            'lng' => 121.05,
            'polygon_vertices' => [[16.04, 121.04], [16.06, 121.04], [16.06, 121.06], [16.04, 121.04]],
            'capacity' => 40,
        ]);

        Plot::create([
            'id' => $ids['plot_1'],
            'plot_number' => "APT-{$tag}-1",
            'section' => 'A',
            'lot_type' => 'apartment',
            'lot_view' => 'apartment',
            'cemetery_id' => $cemeteryId,
            'block_id' => $ids['block'],
            'lat' => 16.05,
            'lng' => 121.05,
            'ordinance_id' => (int) $ids['ordinance'],
            'capacity' => 8,
            'stacks_count' => 2,
        ]);

        $stack = ApartmentStack::create([
            'plot_id' => $ids['plot_1'],
            'stack_number' => 1,
            'space_number' => "APT-{$tag}-S1",
            'capacity' => 4,
            'status' => 'occupied',
            'deceased_name' => "Deceased {$tag}",
            'deceased_names' => ["Deceased {$tag}"],
            'ordinance_id' => (int) $ids['ordinance'],
        ]);
        $ids['stack'] = (string) $stack->id;

        Plot::create([
            'id' => $ids['plot_2'],
            'plot_number' => "SGL-{$tag}-1",
            'section' => 'A',
            'lot_type' => 'single',
            'cemetery_id' => $cemeteryId,
            'block_id' => $ids['block'],
            'lat' => 16.051,
            'lng' => 121.051,
            'ordinance_id' => (int) $ids['ordinance'],
            'capacity' => 1,
        ]);

        PlotConnection::create([
            'id' => $ids['plot_connection'],
            'cemetery_id' => $cemeteryId,
            'from_plot_id' => $ids['plot_1'],
            'to_plot_id' => $ids['plot_2'],
        ]);

        return $ids;
    }

    /** @return array<string, mixed> */
    private function exportBundle(): array
    {
        $response = $this->actingAs($this->mapEditor())
            ->getJson('/api/cemetery-data/export')
            ->assertOk()
            ->assertJsonPath('success', true);

        return $response->json('data');
    }

    private function wipeMapTables(): void
    {
        // Children before parents so the (nullable) foreign keys never block a
        // delete mid-wipe.
        foreach ([
            'path_connections', 'plot_connections', 'apartment_stacks', 'plots',
            'blocks', 'border_nodes', 'path_nodes', 'cemetery_maps', 'ordinances',
            'reference_images',
        ] as $table) {
            DB::table($table)->delete();
        }
    }

    /**
     * Reduce a full export down to the rows belonging to one park, so the
     * non-destructiveness test can import a bundle that deliberately omits the
     * other park.
     *
     * @param  array<string, mixed>  $bundle
     * @return array<string, mixed>
     */
    private function bundleForCemetery(array $bundle, string $cemeteryId, array $parkIds): array
    {
        $scoped = [
            'cemetery_maps', 'path_nodes', 'border_nodes', 'blocks', 'plots',
            'path_connections', 'plot_connections', 'reference_images',
        ];

        foreach ($scoped as $table) {
            $bundle[$table] = array_values(array_filter(
                $bundle[$table] ?? [],
                fn (array $row): bool => ($row['cemetery_id'] ?? null) === $cemeteryId,
            ));
        }

        // Stacks carry no cemetery_id of their own; they hang off a plot.
        $bundle['apartment_stacks'] = array_values(array_filter(
            $bundle['apartment_stacks'] ?? [],
            fn (array $row): bool => ($row['plot_id'] ?? null) === $parkIds['plot_1'],
        ));

        return $bundle;
    }

    // --- export completeness -------------------------------------------------

    public function test_export_includes_every_map_collection(): void
    {
        $this->seedPark('cem-export', 'alpha');
        $bundle = $this->exportBundle();

        $this->assertSame(3, $bundle['version']);
        $this->assertNotEmpty($bundle['exported_at']);

        foreach ([
            'ordinances', 'cemetery_maps', 'path_nodes', 'border_nodes', 'blocks',
            'plots', 'apartment_stacks', 'path_connections', 'plot_connections',
            'reference_images',
        ] as $collection) {
            $this->assertArrayHasKey($collection, $bundle, "export must emit {$collection}");
        }

        $this->assertCount(1, $bundle['cemetery_maps']);
        $this->assertCount(2, $bundle['path_nodes']);
        $this->assertCount(1, $bundle['border_nodes']);
        $this->assertCount(1, $bundle['blocks']);
        $this->assertCount(2, $bundle['plots']);
        // The regression the old export had: stacks were accepted by import()
        // but never written by export(), so every apartment lost its occupancy.
        $this->assertCount(1, $bundle['apartment_stacks']);
        $this->assertSame('APT-alpha-S1', $bundle['apartment_stacks'][0]['space_number']);
        $this->assertCount(1, $bundle['path_connections']);
        $this->assertCount(1, $bundle['plot_connections']);
        $this->assertSame(
            ['ordinances', 'cemetery_maps', 'path_nodes', 'border_nodes', 'blocks', 'plots', 'apartment_stacks', 'path_connections', 'plot_connections', 'reference_images'],
            array_keys($bundle['summary']),
        );
    }

    public function test_export_keeps_border_polygon_vertices(): void
    {
        $this->seedPark('cem-vertices', 'bravo');
        $bundle = $this->exportBundle();

        $vertices = $bundle['border_nodes'][0]['vertices'];
        $this->assertIsString($vertices);
        // Loose comparison: PHP's json_encode renders a whole-number float as
        // an integer (16.0 -> 16), so the decoded coordinates are ints for the
        // cardinal values and floats only where there is a real fraction.
        $this->assertEquals(
            [[16.0, 121.0], [16.1, 121.0], [16.1, 121.1]],
            json_decode($vertices, true),
        );

        $polygon = $bundle['blocks'][0]['polygon_vertices'];
        $this->assertCount(4, json_decode((string) $polygon, true));
    }

    public function test_export_includes_soft_deleted_plots_as_deleted(): void
    {
        $ids = $this->seedPark('cem-soft', 'charlie');
        Plot::find($ids['plot_2'])->delete();

        $bundle = $this->exportBundle();

        $restored = collect($bundle['plots'])->firstWhere('id', $ids['plot_2']);
        $this->assertNotNull($restored, 'a soft-deleted plot is part of the park history');
        $this->assertNotNull($restored['deleted_at']);
    }

    public function test_export_embeds_reference_image_bytes(): void
    {
        $ids = $this->seedPark('cem-refimg', 'delta');

        $relativePath = self::STORAGE_DIR.'/export-fixture.png';
        $absolutePath = storage_path('app/public/'.$relativePath);
        if (! is_dir(dirname($absolutePath))) {
            mkdir(dirname($absolutePath), 0755, true);
        }
        file_put_contents($absolutePath, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='));

        ReferenceImage::create([
            'id' => 'refimg-export-fixture',
            'cemetery_id' => 'cem-refimg',
            'name' => 'Survey plan',
            'image_path' => $relativePath,
            'center_lat' => 16.05,
            'center_lng' => 121.05,
            'width_m' => 120,
            'height_m' => 90,
        ]);

        try {
            $bundle = $this->exportBundle();
            $image = $bundle['reference_images'][0];

            $this->assertArrayHasKey('image_data', $image);
            $this->assertArrayHasKey('image_mime', $image);
            $this->assertSame($relativePath, $image['image_path']);
            $this->assertStringContainsString('png', (string) $image['image_mime']);
            $this->assertNotEmpty($ids);
        } finally {
            @unlink($absolutePath);
        }
    }

    // --- round-trip fidelity -------------------------------------------------

    public function test_round_trip_restores_every_collection(): void
    {
        $ids = $this->seedPark('cem-round', 'echo');
        $bundle = $this->exportBundle();

        $this->wipeMapTables();
        $this->assertSame(0, Plot::withTrashed()->count());

        $response = $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk()
            ->assertJsonPath('success', true);

        $counts = $response->json('data.counts');
        $this->assertSame(2, $counts['plots']);
        $this->assertSame(1, $counts['apartment_stacks']);
        $this->assertSame(1, $counts['blocks']);
        $this->assertSame(1, $counts['border_nodes']);
        $this->assertSame(2, $counts['path_nodes']);
        $this->assertSame(1, $counts['path_connections']);
        $this->assertSame(1, $counts['plot_connections']);
        $this->assertSame(1, $counts['cemetery_maps']);

        $this->assertDatabaseHas('plots', ['id' => $ids['plot_1'], 'cemetery_id' => 'cem-round']);
        $this->assertDatabaseHas('apartment_stacks', ['space_number' => 'APT-echo-S1', 'status' => 'occupied']);
        // `vertices` is an array cast, so it is already decoded here.
        $this->assertEquals(
            [[16.0, 121.0], [16.1, 121.0], [16.1, 121.1]],
            BorderNode::find($ids['border'])->vertices,
        );
        $this->assertSame('Walkway echo', PathConnection::find($ids['path_connection'])->pathway_name);
        $this->assertSame('cem-round', PlotConnection::find($ids['plot_connection'])->cemetery_id);
    }

    public function test_round_trip_preserves_geometry_columns_exactly(): void
    {
        $ids = $this->seedPark('cem-geom', 'foxtrot');
        $bundle = $this->exportBundle();

        $this->wipeMapTables();
        $this->actingAs($this->mapEditor())->postJson('/api/cemetery-data/import', ['data' => $bundle])->assertOk();

        $block = Block::find($ids['block']);
        $this->assertSame(
            [[16.04, 121.04], [16.06, 121.04], [16.06, 121.06], [16.04, 121.04]],
            $block->polygon_vertices,
        );
        $this->assertSame('cem-geom', $block->cemetery_id);

        $stack = ApartmentStack::where('space_number', 'APT-foxtrot-S1')->firstOrFail();
        $this->assertSame(['Deceased foxtrot'], $stack->deceased_names);
        $this->assertSame($ids['plot_1'], $stack->plot_id);

        $map = CemeteryMap::find($ids['map']);
        $this->assertSame('Park foxtrot', $map->name);
        $this->assertSame('FeatureCollection', $map->boundary_data['type']);
    }

    // --- non-destructiveness -------------------------------------------------

    public function test_import_does_not_wipe_another_cemeterys_connections(): void
    {
        $alpha = $this->seedPark('cem-alpha', 'golf');
        $this->seedPark('cem-beta', 'hotel');

        $bundle = $this->bundleForCemetery($this->exportBundle(), 'cem-alpha', $alpha);

        // The bundle is now missing every beta row — exactly the shape of a
        // backup taken from a system that only ever held alpha.
        $this->assertSame(
            ['cem-alpha'],
            array_values(array_unique(array_column($bundle['path_connections'], 'cemetery_id'))),
        );

        $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk();

        // Beta's walkway graph survives; alpha's was replaced in place.
        $this->assertDatabaseHas('path_connections', ['id' => 'pc-hotel', 'cemetery_id' => 'cem-beta']);
        $this->assertDatabaseHas('path_connections', ['id' => 'pc-golf', 'cemetery_id' => 'cem-alpha']);
        $this->assertDatabaseHas('plot_connections', ['id' => 'plotconn-hotel', 'cemetery_id' => 'cem-beta']);
        $this->assertDatabaseHas('path_nodes', ['id' => 'node-hotel-a']);
        $this->assertDatabaseHas('plots', ['id' => 'plot-hotel-1']);
        $this->assertDatabaseHas('cemetery_maps', ['id' => 'map-hotel']);
    }

    public function test_import_does_not_touch_rows_outside_the_bundle_scope(): void
    {
        $alpha = $this->seedPark('cem-keep', 'india');

        // A stray walkway in a third park that the bundle knows nothing about.
        PathNode::create(['id' => 'node-stray-a', 'cemetery_id' => 'cem-stray', 'lat' => 16.9, 'lng' => 121.9, 'node_type' => 'path']);
        PathNode::create(['id' => 'node-stray-b', 'cemetery_id' => 'cem-stray', 'lat' => 16.91, 'lng' => 121.91, 'node_type' => 'path']);
        PathConnection::create(['id' => 'pc-stray', 'cemetery_id' => 'cem-stray', 'from_node_id' => 'node-stray-a', 'to_node_id' => 'node-stray-b']);

        $bundle = $this->bundleForCemetery($this->exportBundle(), 'cem-keep', $alpha);

        $this->actingAs($this->mapEditor())->postJson('/api/cemetery-data/import', ['data' => $bundle])->assertOk();

        $this->assertDatabaseHas('path_connections', ['id' => 'pc-stray', 'cemetery_id' => 'cem-stray']);
        $this->assertSame(1, PathConnection::where('cemetery_id', 'cem-stray')->count());
    }

    public function test_import_replaces_only_the_bundle_cemeterys_edges(): void
    {
        $alpha = $this->seedPark('cem-scope', 'juliet');
        $this->seedPark('cem-other', 'kilo');

        $bundle = $this->bundleForCemetery($this->exportBundle(), 'cem-scope', $alpha);

        // Pre-existing edge in the target park that the bundle does not carry:
        // it must be removed, because the bundle is the new truth for that park.
        PathConnection::create([
            'id' => 'pc-stale',
            'cemetery_id' => 'cem-scope',
            'from_node_id' => 'node-juliet-a',
            'to_node_id' => 'node-juliet-b',
        ]);
        $this->assertSame(2, PathConnection::where('cemetery_id', 'cem-scope')->count());

        $this->actingAs($this->mapEditor())->postJson('/api/cemetery-data/import', ['data' => $bundle])->assertOk();

        $this->assertDatabaseMissing('path_connections', ['id' => 'pc-stale']);
        $this->assertSame(1, PathConnection::where('cemetery_id', 'cem-scope')->count());
        $this->assertDatabaseHas('path_connections', ['id' => 'pc-kilo', 'cemetery_id' => 'cem-other']);
    }

    // --- cemetery scope / visibility ----------------------------------------

    public function test_import_derives_cemetery_scope_for_rows_that_arrive_unscoped(): void
    {
        $this->seedPark('cem-parent', 'lima');

        // A hand-built bundle whose block and plot carry no cemetery_id — they
        // only know their parent, which travels in the same bundle. Without
        // derivation these would land in the workspace's "Unassigned" bucket
        // and never render on the map they belong to.
        $bundle = [
            'version' => 3,
            'plots' => [[
                'id' => 'plot-unscoped',
                'plot_number' => 'X-1',
                'section' => 'X',
                'lot_type' => 'single',
                'block_id' => 'block-unscoped',
            ]],
            'border_nodes' => [[
                'id' => 'border-unscoped',
                'cemetery_id' => 'cem-parent',
                'border_type' => 'cemetery_boundary',
                'label' => 'E-1',
                'sequence' => 1,
                'lat' => 16.06,
                'lng' => 121.06,
            ]],
            'blocks' => [[
                'id' => 'block-unscoped',
                'border_id' => 'border-unscoped',
                'label' => 'Unscoped block',
                'section' => 'X',
                'lat' => 16.07,
                'lng' => 121.07,
            ]],
        ];

        $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk();

        $this->assertDatabaseHas('blocks', ['id' => 'block-unscoped', 'cemetery_id' => 'cem-parent']);
        $this->assertDatabaseHas('plots', ['id' => 'plot-unscoped', 'cemetery_id' => 'cem-parent']);
    }

    public function test_import_fills_null_connection_scope_from_its_endpoints(): void
    {
        $this->seedPark('cem-legacy', 'mike');

        $bundle = [
            'version' => 3,
            'plots' => [],
            'path_nodes' => [[
                'id' => 'node-legacy-a',
                'cemetery_id' => 'cem-legacy',
                'lat' => 16.03,
                'lng' => 121.03,
                'node_type' => 'path',
            ]],
            'path_connections' => [[
                // A version-2 bundle predates path_connections.cemetery_id, so
                // the edge arrives NULL and must inherit its node's park.
                'id' => 'pc-legacy',
                'from_node_id' => 'node-legacy-a',
                'to_node_id' => 'node-legacy-a',
                'distance_weight' => 5,
            ]],
        ];

        $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk();

        $this->assertDatabaseHas('path_connections', ['id' => 'pc-legacy', 'cemetery_id' => 'cem-legacy']);
    }

    public function test_import_reports_the_cemeteries_it_touched(): void
    {
        $alpha = $this->seedPark('cem-report', 'november');
        $bundle = $this->bundleForCemetery($this->exportBundle(), 'cem-report', $alpha);

        $response = $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk();

        $cemeteries = $response->json('data.cemeteries');
        $this->assertCount(1, $cemeteries);
        $this->assertSame('cem-report', $cemeteries[0]['id']);
        $this->assertSame('Park november', $cemeteries[0]['name']);
    }

    public function test_import_can_pour_the_bundle_into_one_existing_cemetery(): void
    {
        $alpha = $this->seedPark('cem-source', 'oscar');
        $this->seedPark('cem-target', 'papa');

        $bundle = $this->bundleForCemetery($this->exportBundle(), 'cem-source', $alpha);

        $response = $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', [
                'data' => $bundle,
                'target_cemetery_id' => 'cem-target',
            ])
            ->assertOk();

        // Retargeting re-homes the source's rows onto the target; it does not
        // delete the target's own rows, so each collection ends up holding the
        // union of the two parks. That non-destructive merge is the whole
        // reason the export of one park can be poured onto another safely.
        $this->assertSame(0, Plot::where('cemetery_id', 'cem-source')->count());
        $this->assertSame(4, Plot::where('cemetery_id', 'cem-target')->count());
        $this->assertSame(2, Block::where('cemetery_id', 'cem-target')->count());
        $this->assertSame(2, BorderNode::where('cemetery_id', 'cem-target')->count());
        $this->assertSame(4, PathNode::where('cemetery_id', 'cem-target')->count());
        $this->assertSame(2, PathConnection::where('cemetery_id', 'cem-target')->count());
        $this->assertDatabaseHas('path_connections', ['id' => 'pc-papa', 'cemetery_id' => 'cem-target']);

        // The target keeps its own boundary: retargeting must not import the
        // source's cemetery_maps row, which would create a second map row
        // pointing at the same park.
        $this->assertSame(0, CemeteryMap::where('cemetery_id', 'cem-target')->where('id', '!=', 'map-papa')->count());

        $cemeteries = $response->json('data.cemeteries');
        $this->assertSame('cem-target', $cemeteries[0]['id']);
        $this->assertSame('Park papa', $cemeteries[0]['name']);
    }

    // --- idempotency & collisions -------------------------------------------

    public function test_import_is_idempotent_across_repeated_restores(): void
    {
        $this->seedPark('cem-idem', 'quebec');
        $bundle = $this->exportBundle();

        $first = $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk();

        $second = $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk();

        $this->assertSame($first->json('data.counts'), $second->json('data.counts'));
        $this->assertSame(2, Plot::count());
        $this->assertSame(1, ApartmentStack::count());
        $this->assertSame(1, PathConnection::where('cemetery_id', 'cem-idem')->count());
        $this->assertSame(1, PlotConnection::count());
        $this->assertSame(1, CemeteryMap::count());
    }

    public function test_import_reuses_the_row_already_holding_an_apartment_slot(): void
    {
        $this->seedPark('cem-slot', 'romeo');

        // A stack that already occupies the slot under a *different* id, the way
        // two databases assign independent surrogate keys. Upserting by the
        // bundle's id would collide on the unique space_number index.
        ApartmentStack::create([
            'plot_id' => 'plot-romeo-1',
            'stack_number' => 2,
            'space_number' => 'APT-foreign-S9',
            'capacity' => 4,
            'status' => 'available',
        ]);
        $existingId = (string) ApartmentStack::where('space_number', 'APT-foreign-S9')->value('id');

        $bundle = [
            'version' => 3,
            'plots' => [],
            'apartment_stacks' => [[
                'id' => 'stack-from-other-db',
                'plot_id' => 'plot-romeo-1',
                'stack_number' => 9,
                'space_number' => 'APT-foreign-S9',
                'capacity' => 4,
                'status' => 'occupied',
                'deceased_name' => 'Moved in',
            ]],
        ];

        $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk();

        $this->assertSame(1, ApartmentStack::where('space_number', 'APT-foreign-S9')->count());
        $this->assertDatabaseHas('apartment_stacks', [
            'id' => $existingId,
            'status' => 'occupied',
            'deceased_name' => 'Moved in',
        ]);
    }

    public function test_import_duplicates_inside_one_bundle_collapse_to_a_single_row(): void
    {
        $this->seedPark('cem-dedupe', 'sierra');

        // `apartment_stacks.id` is an auto-incrementing integer, so a bundle
        // that carries its own surrogate keys has to use the column's type.
        $stackRow = [
            'id' => 9001,
            'plot_id' => 'plot-sierra-1',
            'stack_number' => 5,
            'space_number' => 'APT-dedupe-S5',
            'capacity' => 4,
            'status' => 'available',
        ];

        $bundle = [
            'version' => 3,
            'plots' => [],
            'apartment_stacks' => [$stackRow, array_merge($stackRow, ['id' => 9002, 'status' => 'occupied'])],
        ];

        $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk();

        $this->assertSame(1, ApartmentStack::where('space_number', 'APT-dedupe-S5')->count());
    }

    // --- authorization & validation -----------------------------------------

    public function test_export_and_import_require_an_authorised_map_editor(): void
    {
        $this->seedPark('cem-auth', 'tango');

        $this->getJson('/api/cemetery-data/export')->assertUnauthorized();
        $this->postJson('/api/cemetery-data/import', ['data' => ['version' => 3, 'plots' => []]])->assertUnauthorized();
    }

    public function test_engineer_role_can_export_and_import(): void
    {
        $ids = $this->seedPark('cem-engineer', 'uniform');

        // The engineer role reaches these endpoints through the per-role module
        // matrix; make the grant explicit so the test does not depend on whether
        // a row was seeded for it.
        FeatureService::setFlag('role.engineer.map_editor', true);

        $engineer = User::factory()->create([
            'role' => User::ROLE_ENGINEER,
            'email_verified_at' => now(),
        ]);

        $bundle = $this->actingAs($engineer)
            ->getJson('/api/cemetery-data/export')
            ->assertOk()
            ->json('data');

        $this->actingAs($engineer)
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertDatabaseHas('plots', ['id' => $ids['plot_1'], 'cemetery_id' => 'cem-engineer']);
    }

    public function test_import_rejects_a_payload_without_plots(): void
    {
        $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => ['version' => 3]])
            ->assertStatus(422)
            ->assertJsonValidationErrors('data.plots');
    }

    public function test_import_rejects_a_non_integer_version(): void
    {
        $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => ['version' => 'two', 'plots' => []]])
            ->assertStatus(422)
            ->assertJsonValidationErrors('data.version');
    }

    public function test_import_drops_rows_that_carry_no_primary_key(): void
    {
        $this->seedPark('cem-nokey', 'victor');

        $bundle = [
            'version' => 3,
            'plots' => [
                ['plot_number' => 'NO-ID', 'section' => 'A', 'lot_type' => 'single'],
                ['id' => 'plot-with-key', 'plot_number' => 'WITH-ID', 'section' => 'A', 'lot_type' => 'single', 'cemetery_id' => 'cem-nokey'],
            ],
        ];

        $this->actingAs($this->mapEditor())
            ->postJson('/api/cemetery-data/import', ['data' => $bundle])
            ->assertOk()
            ->assertJsonPath('data.counts.plots', 1);

        $this->assertDatabaseMissing('plots', ['plot_number' => 'NO-ID']);
        $this->assertDatabaseHas('plots', ['id' => 'plot-with-key']);
    }
}
