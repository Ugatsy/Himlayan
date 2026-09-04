<?php

namespace Database\Seeders;

use App\Models\Plot;
use Illuminate\Database\Seeder;

class PlotSeeder extends Seeder
{
    public function run(): void
    {
        $cemeteryId = 'cemetery-1788367783073';

        // All plots share identical geometry — defined once, applied per lot.
        $shared = [
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'lot_view' => 'single',
            'capacity' => 5,
            'current_occupants' => 0,
            'status' => 'available',
            'price' => 2000,
            'width' => 0.66,
            'height' => 1.81,
            'rotation' => 114.03,
            'actual_width_m' => 1,
            'actual_length_m' => 2,
            'actual_area_sqm' => 2,
            'cemetery_id' => $cemeteryId,
        ];

        // [plot_number, lat, lng, original_id]
        $lots = [
            ['A-105', 16.5181672, 121.2097415, 'plot-84cb4eba-0c16-49dd-9afa-a4dee14d11cb'],
            ['A-106', 16.5181577, 121.2097371, 'plot-b7e3ec82-1248-4edf-8389-fca5f4e6a17c'],
            ['A-107', 16.5181486, 121.2097326, 'plot-02f23820-eb2d-41b7-acc2-3691a88d9322'],
            ['A-108', 16.5181392, 121.2097281, 'plot-05e64f23-149f-4d28-ad3b-72ead1ea7bc2'],
            ['A-109', 16.5181306, 121.2097233, 'plot-7055bca1-f179-4b04-acf7-446f0d32adbd'],
            ['A-110', 16.5181201, 121.2097192, 'plot-10bf262d-9375-4dc2-a05c-a70e25f93074'],
            ['A-111', 16.5181115, 121.2097153, 'plot-8f2966a0-9b64-4222-ab62-ade739b4fb04'],
            ['A-112', 16.5181018, 121.2097106, 'plot-0ce28b96-dcee-4cd0-974f-2cf07ab49a43'],
            ['A-113', 16.5180922, 121.2097064, 'plot-bb29302e-c445-4303-8979-f509f23908de'],
            ['A-114', 16.5180829, 121.2097023, 'plot-3659ccc8-844c-45d3-abad-002235f227de'],
            ['A-115', 16.5180737, 121.2096974, 'plot-d44c5a4f-e1ec-4412-ac9d-11a4a2792483'],
            ['A-116', 16.5180646, 121.2096933, 'plot-d3fe8b00-939c-43ff-9ef9-76f77cd3e812'],
            ['A-117', 16.5180553, 121.2096888, 'plot-459f9922-02ac-4d23-8d7f-cf9ba37783a5'],
            ['A-118', 16.5180461, 121.2096842, 'plot-9fc35b33-98c6-4832-9a60-dfe526417511'],
            ['A-119', 16.5180362, 121.2096808, 'plot-4b6d1bdf-f1cc-4961-a2c5-bd3c43c47481'],
            ['A-120', 16.5180275, 121.2096756, 'plot-5d475614-039a-4782-ba03-fc977376a7f5'],
            ['A-121', 16.5180179, 121.209671, 'plot-4f264415-8b7a-4947-b6cf-7165d9cf34dd'],
            ['A-122', 16.5180091, 121.209667, 'plot-4aa3f992-2924-4f33-879c-c7b1106bc9bd'],
            ['A-123', 16.5179997, 121.2096624, 'plot-5ff19a0c-fc28-4bce-850c-710925c370c7'],
            ['A-124', 16.5179901, 121.209658, 'plot-5e1ec467-90ac-46fe-b56e-637df7149373'],
            ['A-125', 16.5179809, 121.2096537, 'plot-262e2806-1519-431f-9727-25dbc756d567'],
            ['A-126', 16.5179715, 121.2096489, 'plot-60e0f251-192f-4ab0-a53d-52b78c01637e'],
            ['A-127', 16.5179617, 121.2096447, 'plot-a188864c-6301-4432-bda7-51b7e41fe9c7'],
        ];

        foreach ($lots as [$number, $lat, $lng, $id]) {
            Plot::updateOrCreate(
                ['id' => $id],
                array_merge($shared, [
                    'plot_number' => $number,
                    'section' => 'A',
                    'lat' => $lat,
                    'lng' => $lng,
                    'notes' => $number === 'A-105'
                        ? 'Created via GIS standard tool.'
                        : "Duplicated from Lot #A-" . str_pad((int) explode('-', $number)[1] - 1, 3, '0', STR_PAD_LEFT),
                ])
            );
        }
    }
}
