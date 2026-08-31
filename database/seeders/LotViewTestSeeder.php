<?php

namespace Database\Seeders;

use App\Models\Plot;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

/**
 * Minimal seeder for verifying the lot_type / lot_kind / lot_view decoupling.
 *
 * Creates 6 burial plots — 2 per lot_view (single, ground, apartment),
 * one lot_kind=individual and one lot_kind=family — clustered in Section T
 * so they are easy to find and compare visually on the map.
 */
class LotViewTestSeeder extends Seeder
{
    public function run(): void
    {
        $baseLat = 14.6680;
        $baseLng = 121.0440;

        $plots = [
            // lot_view = single  (standard rectangle)
            [
                'lot_kind' => 'individual',
                'lot_type' => 'single',
                'lot_view' => 'single',
                'actual_w' => 1.0,
                'actual_l' => 2.0,
                'capacity' => 1,
            ],
            [
                'lot_kind' => 'family',
                'lot_type' => 'family',
                'lot_view' => 'single',
                'actual_w' => 3.0,
                'actual_l' => 5.0,
                'capacity' => 8,
            ],

            // lot_view = ground  (diamond)
            [
                'lot_kind' => 'individual',
                'lot_type' => 'single',
                'lot_view' => 'ground',
                'actual_w' => 1.0,
                'actual_l' => 2.0,
                'capacity' => 1,
            ],
            [
                'lot_kind' => 'family',
                'lot_type' => 'family',
                'lot_view' => 'ground',
                'actual_w' => 4.0,
                'actual_l' => 6.0,
                'capacity' => 8,
            ],

            // lot_view = apartment  (stacked grid)
            [
                'lot_kind' => 'individual',
                'lot_type' => 'apartment',
                'lot_view' => 'apartment',
                'actual_w' => 2.0,
                'actual_l' => 3.0,
                'capacity' => 8,
            ],
            [
                'lot_kind' => 'family',
                'lot_type' => 'apartment',
                'lot_view' => 'apartment',
                'actual_w' => 2.5,
                'actual_l' => 4.0,
                'capacity' => 8,
            ],
        ];

        foreach ($plots as $i => $p) {
            $row = (int) floor($i / 2);
            $col = $i % 2;

            Plot::create([
                'id' => 'lotview-test-' . ($i + 1),
                'plot_number' => 'TV-' . strtoupper($p['lot_view'][0]) . ($i + 1),
                'section' => 'T',
                'lot_type' => $p['lot_type'],
                'lot_kind' => $p['lot_kind'],
                'lot_view' => $p['lot_view'],
                'capacity' => $p['capacity'],
                'current_occupants' => 0,
                'status' => 'available',
                'price' => $p['lot_kind'] === 'family' ? 35000 : 15000,
                'lat' => round($baseLat + $row * 0.0004, 7),
                'lng' => round($baseLng + $col * 0.0005, 7),
                'width' => 4,
                'height' => 5,
                'actual_width_m' => $p['actual_w'],
                'actual_length_m' => $p['actual_l'],
                'actual_area_sqm' => round($p['actual_w'] * $p['actual_l'], 2),
                'notes' => "Test plot: lot_type={$p['lot_type']} lot_kind={$p['lot_kind']} lot_view={$p['lot_view']}",
            ]);
        }
    }
}
