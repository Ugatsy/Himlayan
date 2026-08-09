<?php

use App\Models\Setting;
use App\Services\FeatureService;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Cache;

return new class extends Migration
{
    /**
     * Seed defaults for the control-panel feature flags, public map
     * visibility and the role permission matrix. Everything defaults ON so
     * existing behaviour is preserved until a super admin toggles it off.
     */
    public function up(): void
    {
        foreach (FeatureService::PUBLIC_TOOLS as $key => $meta) {
            Setting::set("feature.{$key}", '1');
        }

        foreach (FeatureService::MAP_VISIBILITY as $key => $meta) {
            Setting::set("map.show_{$key}", '1');
        }

        foreach (FeatureService::ENGINEER_TOOLS as $key => $meta) {
            Setting::set("tool.engineer.{$key}", '1');
        }

        foreach (FeatureService::MATRIX_ROLES as $role) {
            foreach (FeatureService::ADMIN_MODULES as $module => $meta) {
                Setting::set("role.{$role}.{$module}", '1');
            }
        }

        Cache::forget(FeatureService::CACHE_KEY);
    }

    public function down(): void
    {
        foreach (FeatureService::PUBLIC_TOOLS as $key => $meta) {
            Setting::where('key', "feature.{$key}")->delete();
        }

        foreach (FeatureService::MAP_VISIBILITY as $key => $meta) {
            Setting::where('key', "map.show_{$key}")->delete();
        }

        foreach (FeatureService::ENGINEER_TOOLS as $key => $meta) {
            Setting::where('key', "tool.engineer.{$key}")->delete();
        }

        foreach (FeatureService::MATRIX_ROLES as $role) {
            foreach (FeatureService::ADMIN_MODULES as $module => $meta) {
                Setting::where('key', "role.{$role}.{$module}")->delete();
            }
        }

        Cache::forget(FeatureService::CACHE_KEY);
    }
};
