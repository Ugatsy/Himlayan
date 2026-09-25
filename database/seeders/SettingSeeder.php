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
            'feature.columbarium' => '1',
            'feature.gallery' => '1',
            'feature.inquirer_form' => '1',
            'feature.inquiry' => '1',
            'feature.lots' => '1',
            'feature.map' => '1',
            'feature.plans' => '1',
            'feature.reserve' => '1',
            'feature.stay_updated' => '1',

            // Map display settings
            'map.show_available' => '1',
            'map.show_burial_schedule' => '1',
            'map.show_dates' => '1',
            'map.show_deceased_names' => '1',
            'map.show_occupied' => '1',
            'map.show_prices' => '1',
            'map_usage_count' => '0',

            // RCC role permissions
            'role.rcc.audit' => '1',
            'role.rcc.burials' => '1',
            'role.rcc.contracts' => '1',
            'role.rcc.dashboard' => '1',
            'role.rcc.inquiries' => '1',
            'role.rcc.map' => '1',
            'role.rcc.map_editor' => '1',
            'role.rcc.ordinance' => '1',
            'role.rcc.pathways' => '1',
            'role.rcc.payments' => '1',
            'role.rcc.plots' => '1',
            'role.rcc.records' => '1',
            'role.rcc.reports' => '1',

            // Engineer tools
            'tool.engineer.apartment' => '1',
            'tool.engineer.block' => '1',
            'tool.engineer.border' => '1',
            'tool.engineer.entrance' => '1',
            'tool.engineer.ground' => '1',
            'tool.engineer.pan' => '1',
            'tool.engineer.point' => '1',
            'tool.engineer.select' => '1',
            'tool.engineer.standard' => '1',
        ];

        foreach ($settings as $key => $value) {
            Setting::set($key, $value);
        }
    }
}
