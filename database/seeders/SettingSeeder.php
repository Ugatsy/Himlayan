<?php

namespace Database\Seeders;

use App\Models\Setting;
use Illuminate\Database\Seeder;

class SettingSeeder extends Seeder
{
    public function run(): void
    {
        $settings = [
            // Feature flags
            'feature.inquirer_form' => '1',
            'feature.inquirer_family_lot' => '1',
            'feature.map' => '1',

            // Map display settings
            'map.show_available' => '1',
            'map.show_dates' => '1',
            'map.show_deceased_names' => '1',
            'map.show_occupied' => '1',
            'map.show_prices' => '1',
            'map_usage_count' => '0',

            // Cemetery Admin role permissions
            'role.cemetery_admin.contracts' => '1',
            'role.cemetery_admin.dashboard' => '1',
            'role.cemetery_admin.map' => '1',
            'role.cemetery_admin.ordinance' => '1',
            'role.cemetery_admin.reports' => '1',

            // Engineer tools
            'tool.engineer.apartment' => '1',
            'tool.engineer.block' => '1',
            'tool.engineer.border' => '1',
            'tool.engineer.entrance' => '1',
            'tool.engineer.ground' => '1',
            'tool.engineer.point' => '1',
            'tool.engineer.standard' => '1',
        ];

        foreach ($settings as $key => $value) {
            Setting::set($key, $value);
        }
    }
}
