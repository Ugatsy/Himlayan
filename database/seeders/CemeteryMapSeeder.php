<?php

namespace Database\Seeders;

use App\Models\BorderNode;
use App\Models\CemeteryMap;
use App\Models\ReferenceImage;
use Illuminate\Database\Seeder;

class CemeteryMapSeeder extends Seeder
{
    public function run(): void
    {
        $cemeteryId = 'cemetery-1788367783073';

        CemeteryMap::updateOrCreate(
            ['id' => 'map-aa5d2f7c-cc41-4f36-9b7e-70a8ff034cfc'],
            [
                'cemetery_id' => $cemeteryId,
                'name' => 'Curifang',
                'description' => null,
                'image' => null,
                'lat' => '16.5180103',
                'lng' => '121.2089127',
                'location' => 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines',
                'zoom' => 16,
                'boundary_data' => [
                    'type' => 'FeatureCollection',
                    'features' => [],
                ],
                'created_by' => '01m1hg7by55vnwk8baf19760we',
            ]
        );

        $borderNodes = [
            ['id' => 'bn-a3dfa4c1-d09d-4499-93af-71fd6fa0f9a0', 'section' => 'E', 'border_type' => 'section_border', 'label' => 'E-1', 'sequence' => 0, 'lat' => 16.5197282, 'lng' => 121.2080864, 'width' => 2, 'height' => 2],
            ['id' => 'bn-97974ed5-6e5a-4f71-b5e6-9f4ac38da13f', 'section' => 'E', 'border_type' => 'section_border', 'label' => 'E-2', 'sequence' => 0, 'lat' => 16.5180824, 'lng' => 121.2109624, 'width' => 2, 'height' => 2],
            ['id' => 'bn-f1f4924c-e292-4276-9816-7a9f28a92f7f', 'section' => 'E', 'border_type' => 'section_border', 'label' => 'E-3', 'sequence' => 0, 'lat' => 16.5154492, 'lng' => 121.2096532, 'width' => 2, 'height' => 2],
            ['id' => 'bn-68f8d322-44cb-45f8-b135-0ba8f89cacb4', 'section' => 'E', 'border_type' => 'section_border', 'label' => 'E-4', 'sequence' => 0, 'lat' => 16.5175553, 'lng' => 121.2069683, 'width' => 2, 'height' => 2],
        ];

        foreach ($borderNodes as $node) {
            BorderNode::updateOrCreate(
                ['id' => $node['id']],
                array_merge($node, ['cemetery_id' => $cemeteryId])
            );
        }

        ReferenceImage::updateOrCreate(
            ['id' => 'refimg-c086ea6e-bc09-460f-9ef9-817e0ecccf6d'],
            [
                'cemetery_id' => $cemeteryId,
                'name' => 'curifang_overlay',
                'image_path' => 'reference-images/refimg-8f6cfd1e-071a-45ff-aea1-7494c8bb3bde.png',
                'width_m' => 310.9107,
                'height_m' => 184.626,
                'center_lat' => 16.5178035,
                'center_lng' => 121.2090381,
                'rotation' => 0,
                'opacity' => 50,
                'locked' => true,
                'visible' => true,
                'z_index' => 0,
                'flip_horizontal' => false,
                'flip_vertical' => false,
            ]
        );
    }
}
