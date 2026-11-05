<?php

namespace Tests\Feature;

use App\Models\BorderNode;
use App\Models\CemeteryMap;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * `GET /api/pathfinding/boundary` — the saved boundary the public map's
 * "navigate from my location" geofence checks against (in the browser).
 */
class CemeteryBoundaryEndpointTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY = 'cem-geo';

    /** @param  array<string, mixed>  $geometry */
    private function mapWith(array $geometry): void
    {
        CemeteryMap::create([
            'id' => 'map-geo',
            'cemetery_id' => self::CEMETERY,
            'name' => 'Geo park',
            'boundary_data' => [
                'type' => 'FeatureCollection',
                'features' => [['type' => 'Feature', 'properties' => [], 'geometry' => $geometry]],
            ],
        ]);
    }

    public function test_it_requires_a_cemetery_scope(): void
    {
        $this->getJson('/api/pathfinding/boundary')->assertStatus(400);
    }

    public function test_geojson_polygon_with_a_hole_is_returned_as_lat_lng_rings_without_the_closing_point(): void
    {
        $this->mapWith([
            'type' => 'Polygon',
            'coordinates' => [
                [[121.1880, 16.5240], [121.1900, 16.5240], [121.1900, 16.5260], [121.1880, 16.5260], [121.1880, 16.5240]],
                [[121.1888, 16.5248], [121.1892, 16.5248], [121.1892, 16.5252], [121.1888, 16.5252], [121.1888, 16.5248]],
            ],
        ]);

        $data = $this->getJson('/api/pathfinding/boundary?cemetery_id='.self::CEMETERY)->assertOk()->json('data');

        $this->assertSame('boundary_data', $data['source']);
        $this->assertCount(1, $data['polygons']);
        $this->assertCount(2, $data['polygons'][0], 'outer ring + one hole');
        $this->assertCount(4, $data['polygons'][0][0]);
        $this->assertEquals([16.5240, 121.1880], $data['polygons'][0][0][0]);
    }

    public function test_multipolygon_keeps_every_part(): void
    {
        $square = fn (float $lng, float $lat) => [[[$lng, $lat], [$lng + 0.001, $lat], [$lng + 0.001, $lat + 0.001], [$lng, $lat + 0.001]]];
        $this->mapWith(['type' => 'MultiPolygon', 'coordinates' => [$square(121.18, 16.52), $square(121.19, 16.53)]]);

        $data = $this->getJson('/api/pathfinding/boundary?cemetery_id='.self::CEMETERY)->assertOk()->json('data');

        $this->assertCount(2, $data['polygons']);
    }

    public function test_a_self_intersecting_geojson_ring_is_not_a_valid_boundary(): void
    {
        $this->mapWith([
            'type' => 'Polygon',
            'coordinates' => [[[121.1880, 16.5240], [121.1900, 16.5260], [121.1900, 16.5240], [121.1880, 16.5260]]],
        ]);

        $this->getJson('/api/pathfinding/boundary?cemetery_id='.self::CEMETERY)->assertOk()->assertJsonPath('data', null);
    }

    public function test_no_saved_boundary_returns_null(): void
    {
        $this->getJson('/api/pathfinding/boundary?cemetery_id=nowhere')->assertOk()->assertJsonPath('data', null);
    }

    public function test_border_nodes_take_precedence_over_boundary_data(): void
    {
        $this->mapWith([
            'type' => 'Polygon',
            'coordinates' => [[[121.0, 16.0], [121.1, 16.0], [121.1, 16.1]]],
        ]);
        foreach ([[16.5240, 121.1880], [16.5240, 121.1900], [16.5260, 121.1900], [16.5260, 121.1880]] as $i => [$lat, $lng]) {
            BorderNode::create(['id' => "bn-$i", 'cemetery_id' => self::CEMETERY, 'sequence' => $i + 1, 'lat' => $lat, 'lng' => $lng]);
        }

        $data = $this->getJson('/api/pathfinding/boundary?cemetery_id='.self::CEMETERY)->assertOk()->json('data');

        $this->assertSame('border_nodes', $data['source']);
        $this->assertEquals([16.5240, 121.1880], $data['polygons'][0][0][0]);
    }
}
