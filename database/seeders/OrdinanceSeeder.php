<?php

namespace Database\Seeders;

use App\Models\Ordinance;
use Illuminate\Database\Seeder;

class OrdinanceSeeder extends Seeder
{
    public function run(): void
    {
        $ordinances = [
            [
                'id' => 1,
                'name' => 'Before 2002',
                'start_year' => 1900,
                'end_year' => 2001,
                'new_lot_fee' => null,
                'individual_rate_per_year' => 20,
                'individual_decade_rate' => 200,
                'family_rate_per_sqm' => 8,
                'is_active' => false,
            ],
            [
                'id' => 2,
                'name' => '2002 - 2013',
                'start_year' => 2002,
                'end_year' => 2013,
                'new_lot_fee' => null,
                'individual_rate_per_year' => 70,
                'individual_decade_rate' => 700,
                'family_rate_per_sqm' => 28,
                'is_active' => false,
            ],
            [
                'id' => 3,
                'name' => '2013 - Present',
                'start_year' => 2013,
                'end_year' => null,
                'new_lot_fee' => 2000,
                'individual_rate_per_year' => 200,
                'individual_decade_rate' => 2000,
                'family_rate_per_sqm' => 80,
                'is_active' => true,
            ],
        ];

        foreach ($ordinances as $data) {
            Ordinance::updateOrCreate(['id' => $data['id']], $data);
        }
    }
}
