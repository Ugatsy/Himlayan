<?php

use App\Services\FeatureService;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Removes Control Panel toggles that switched nothing: no Stay Updated box
 * exists, RCC has no screen for these modules (FeatureService::roleCan now
 * denies them outright), and Select/Pan are always-on workspace basics.
 */
return new class extends Migration
{
    private const RETIRED_SETTING_KEYS = [
        'feature.stay_updated',
        'map.show_burial_schedule',
        'role.rcc.records',
        'role.rcc.map_editor',
        'role.rcc.plots',
        'role.rcc.pathways',
        'role.rcc.audit',
        'tool.engineer.select',
        'tool.engineer.pan',
    ];

    public function up(): void
    {
        if (Schema::hasTable('settings')) {
            DB::table('settings')->whereIn('key', self::RETIRED_SETTING_KEYS)->delete();
        }

        FeatureService::forget();
    }

    public function down(): void
    {
        if (Schema::hasTable('settings')) {
            foreach (self::RETIRED_SETTING_KEYS as $key) {
                DB::table('settings')->updateOrInsert(['key' => $key], ['value' => '1']);
            }
        }
    }
};
