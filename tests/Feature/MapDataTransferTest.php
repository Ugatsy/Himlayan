<?php

namespace Tests\Feature;

use App\Models\Block;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\ReferenceImage;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class MapDataTransferTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create(['role' => 'engineer']));
        Storage::fake('public');
    }

    private function seedMap(): void
    {
        foreach (['a' => 10, 'b' => 20] as $id => $lat) {
            Block::create(['id' => $id, 'cemetery_id' => 'source', 'lat' => $lat, 'lng' => 10,
                'polygon_vertices' => [[$lat - 1, 9], [$lat - 1, 11], [$lat + 1, 11], [$lat + 1, 9]]]);
            foreach (['single', 'family', 'apartment'] as $type) {
                Plot::create(['id' => "$id-$type", 'plot_number' => "$id-$type", 'section' => $id,
                    'cemetery_id' => 'source', 'lot_type' => $type, 'lot_view' => $type === 'family' ? 'ground' : $type,
                    'lot_kind' => $type === 'family' ? 'family' : 'individual', 'lat' => $lat, 'lng' => 10]);
            }
            foreach (['path', 'entrance'] as $type) {
                PathNode::create(['id' => "$id-$type", 'cemetery_id' => 'source', 'lat' => $lat, 'lng' => 10, 'node_type' => $type]);
            }
            Storage::disk('public')->put("$id.png", 'image-bytes');
            ReferenceImage::create(['id' => "$id-image", 'cemetery_id' => 'source', 'image_path' => "$id.png", 'center_lat' => $lat, 'center_lng' => 10]);
        }
        Plot::where('id', 'a-single')->update(['nearest_path_node_id' => 'b-path']);
        DB::table('path_connections')->insert([
            ['id' => 'inside', 'cemetery_id' => 'source', 'from_node_id' => 'a-path', 'to_node_id' => 'a-entrance'],
            ['id' => 'cross', 'cemetery_id' => 'source', 'from_node_id' => 'a-path', 'to_node_id' => 'b-path'],
        ]);
        DB::table('plot_connections')->insert([
            ['id' => 'adjacent', 'cemetery_id' => 'source', 'from_plot_id' => 'a-single', 'to_plot_id' => 'a-path'],
            ['id' => 'outside', 'cemetery_id' => 'source', 'from_plot_id' => 'a-single', 'to_plot_id' => 'b-single'],
        ]);
    }

    public function test_selected_blocks_export_every_plot_kind_and_only_contained_dependents(): void
    {
        $this->seedMap();
        $bundle = $this->getJson('/api/cemetery-data/export?cemetery_id=source&block_ids[]=a')->assertOk()->json('data');
        $this->assertSame(['version', 'exported_at', 'blocks', 'path_nodes', 'plots', 'reference_images'], array_keys($bundle));
        $this->assertSame(['a'], array_column($bundle['blocks'], 'id'));
        $this->assertCount(3, $bundle['plots']);
        $this->assertEqualsCanonicalizing(['single', 'family', 'apartment'], array_column($bundle['plots'], 'lot_type'));
        $this->assertEqualsCanonicalizing(['a-path', 'a-entrance'], array_column($bundle['path_nodes'], 'id'));
        $this->assertSame(['a-image'], array_column($bundle['reference_images'], 'id'));
        $this->assertSame(base64_encode('image-bytes'), $bundle['reference_images'][0]['image_data']);
        $this->assertStringNotContainsString('cemetery_id', json_encode($bundle));
        $this->assertStringNotContainsString('cemeteryId', json_encode($bundle));
        $path = collect($bundle['path_nodes'])->firstWhere('id', 'a-path');
        $this->assertSame(['a-entrance'], array_column($path['connections'], 'to_node_id'));
        $plot = collect($bundle['plots'])->firstWhere('id', 'a-single');
        $this->assertNull($plot['nearest_path_node_id']);
        $this->assertSame(['a-path'], array_column($plot['connections'], 'to_plot_id'));
    }

    public function test_export_without_selection_includes_all_current_map_entities_only(): void
    {
        $this->seedMap();
        PathNode::create(['id' => 'unattached', 'cemetery_id' => 'source', 'lat' => 40, 'lng' => 40]);
        PathNode::create(['id' => 'other', 'cemetery_id' => 'other', 'lat' => 10, 'lng' => 10]);
        $bundle = $this->getJson('/api/cemetery-data/export?cemetery_id=source')->assertOk()->json('data');
        $this->assertCount(2, $bundle['blocks']);
        $this->assertCount(6, $bundle['plots']);
        $this->assertCount(5, $bundle['path_nodes']);
        $this->assertCount(2, $bundle['reference_images']);
    }

    public function test_export_rejects_unknown_or_foreign_blocks_and_requires_context(): void
    {
        $this->seedMap();
        $this->getJson('/api/cemetery-data/export?cemetery_id=other&block_ids[]=a')->assertUnprocessable();
        $this->getJson('/api/cemetery-data/export')->assertUnprocessable();
    }

    public function test_explicit_empty_block_selection_exports_nothing(): void
    {
        $this->seedMap();
        $bundle = $this->call('GET', '/api/cemetery-data/export', ['cemetery_id' => 'source', 'block_ids' => []])->assertOk()->json('data');
        foreach (['plots', 'blocks', 'path_nodes', 'reference_images'] as $key) {
            $this->assertSame([], $bundle[$key]);
        }
    }

    public function test_portable_import_restores_entities_images_and_relationships_in_destination(): void
    {
        $this->seedMap();
        ReferenceImage::where('id', 'a-image')->update(['public_visible' => false]);
        $bundle = $this->getJson('/api/cemetery-data/export?cemetery_id=source&block_ids[]=a')->json('data');
        DB::table('plot_connections')->delete();
        DB::table('plots')->delete();
        DB::table('blocks')->delete();
        DB::table('path_nodes')->delete();
        DB::table('reference_images')->delete();
        $this->postJson('/api/cemetery-data/import', ['cemetery_id' => 'destination', 'data' => $bundle])->assertOk();
        foreach (['blocks', 'plots', 'path_nodes', 'reference_images', 'path_connections', 'plot_connections'] as $table) {
            $this->assertGreaterThan(0, DB::table($table)->where('cemetery_id', 'destination')->count());
            $this->assertSame(0, DB::table($table)->where('cemetery_id', 'source')->count());
        }
        $this->assertDatabaseHas('plots', ['id' => 'a-family', 'block_id' => 'a', 'lot_view' => 'ground']);
        $image = ReferenceImage::findOrFail('a-image');
        $this->assertFalse($image->public_visible);
        $this->assertSame('image-bytes', Storage::disk('public')->get($image->image_path));
        $filesBefore = Storage::disk('public')->allFiles();
        $this->postJson('/api/cemetery-data/import', ['cemetery_id' => 'destination', 'data' => $bundle])->assertOk();
        $this->assertSame(1, DB::table('path_connections')->count());
        $this->assertSame($filesBefore, Storage::disk('public')->allFiles());
    }

    public function test_legacy_cemetery_fields_and_unrelated_collections_are_ignored(): void
    {
        $bundle = ['version' => 2, 'cemeteryId' => 'wrong', 'cemetery_id' => 'wrong',
            'cemetery_maps' => [['id' => 'wrong-map']], 'ordinances' => [['id' => 987]],
            'plots' => [['id' => 'legacy', 'plot_number' => 'L-1', 'section' => 'L', 'lot_type' => 'single', 'cemetery_id' => 'wrong', 'cemeteryId' => 'wrong']]];
        $this->postJson('/api/cemetery-data/import', ['cemetery_id' => 'current', 'data' => $bundle])->assertOk();
        $this->assertDatabaseHas('plots', ['id' => 'legacy', 'cemetery_id' => 'current']);
        $this->assertDatabaseMissing('cemetery_maps', ['id' => 'wrong-map']);
        $this->assertDatabaseMissing('ordinances', ['id' => 987]);
    }

    public function test_partial_import_preserves_other_entities_connections_and_maps(): void
    {
        $this->seedMap();
        $bundle = $this->getJson('/api/cemetery-data/export?cemetery_id=source&block_ids[]=b')->json('data');
        $this->postJson('/api/cemetery-data/import', ['cemetery_id' => 'source', 'data' => $bundle])->assertOk();
        $this->assertDatabaseHas('path_connections', ['id' => 'inside']);
        $this->assertDatabaseHas('plot_connections', ['id' => 'adjacent']);
        $this->assertDatabaseHas('plots', ['id' => 'a-single']);
        $this->postJson('/api/cemetery-data/import', ['cemetery_id' => 'other', 'data' => $bundle])->assertUnprocessable();
        $this->assertDatabaseHas('blocks', ['id' => 'b', 'cemetery_id' => 'source']);
    }

    public function test_import_rejects_orphan_connections_before_writing(): void
    {
        $this->postJson('/api/cemetery-data/import', ['cemetery_id' => 'current', 'data' => [
            'version' => 3, 'plots' => [], 'path_nodes' => [['id' => 'node', 'lat' => 1, 'lng' => 1,
                'connections' => [['from_node_id' => 'node', 'to_node_id' => 'missing']]]],
        ]])->assertUnprocessable();
        $this->assertDatabaseMissing('path_nodes', ['id' => 'node']);
    }

    public function test_multiple_selected_blocks_preserve_edges_between_them(): void
    {
        $this->seedMap();
        $bundle = $this->getJson('/api/cemetery-data/export?cemetery_id=source&block_ids[]=a&block_ids[]=b')->assertOk()->json('data');
        $this->assertCount(2, $bundle['blocks']);
        $this->assertCount(6, $bundle['plots']);
        $node = collect($bundle['path_nodes'])->firstWhere('id', 'a-path');
        $this->assertCount(2, $node['connections']);
    }

    public function test_malformed_relationships_are_validation_errors(): void
    {
        foreach (['invalid', [['from_node_id' => ['invalid'], 'to_node_id' => 'node']]] as $connections) {
            $this->postJson('/api/cemetery-data/import', ['cemetery_id' => 'current', 'data' => [
                'version' => 3, 'plots' => [], 'path_nodes' => [['id' => 'node', 'lat' => 1, 'lng' => 1, 'connections' => $connections]],
            ]])->assertUnprocessable();
        }
        $this->assertDatabaseMissing('path_nodes', ['id' => 'node']);
    }

    public function test_empty_import_is_valid_and_does_not_clear_existing_connections(): void
    {
        $this->seedMap();
        $this->postJson('/api/cemetery-data/import', ['cemetery_id' => 'source', 'data' => ['version' => 3, 'plots' => []]])->assertOk();
        $this->assertDatabaseHas('path_connections', ['id' => 'inside']);
        $this->assertDatabaseHas('plot_connections', ['id' => 'adjacent']);
    }
}
