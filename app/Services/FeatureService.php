<?php

namespace App\Services;

use App\Models\Setting;
use Illuminate\Support\Facades\Cache;

/**
 * Central registry + access for feature flags, public map visibility and the
 * role-to-feature permission matrix.
 *
 * Values are persisted in the `settings` table under well-namespaced keys and
 * cached under a single key so public pages can read them cheaply.
 */
class FeatureService
{
    public const CACHE_KEY = 'features.config';

    public const CACHE_TTL_SECONDS = 3600;

    /** Tools a super admin can turn on/off site-wide. */
    public const PUBLIC_TOOLS = [
        'map'         => ['label' => 'Interactive Map', 'description' => 'The GIS memorial map page and its public APIs.'],
        'lots'        => ['label' => 'Memorial Lots Catalog', 'description' => 'The /lots catalog and lot detail pages.'],
        'plans'       => ['label' => 'Pre-Need Plans', 'description' => 'The /plans catalog and plan detail pages.'],
        'columbarium' => ['label' => 'Columbarium', 'description' => 'The /columbarium page.'],
        'reserve'     => ['label' => 'Reservation', 'description' => 'The /reserve flow (lot, columbary, plan reservation).'],
        'inquiry'     => ['label' => 'Inquiry Form', 'description' => 'The /inquiry contact form and its API.'],
        'inquirer_form' => ['label' => 'Inquirer Form', 'description' => 'The /inquirer-form screen where inquirers submit their details, choose a cemetery and attach the certificate of death.'],
        'gallery'     => ['label' => 'Memorial Grounds Gallery', 'description' => 'The photo gallery section on the public landing page.'],
        'stay_updated' => ['label' => 'Stay Updated / Request Info', 'description' => 'The newsletter subscription and request-info box on the public landing page.'],
    ];

    /** Which plot details to show on the public map. */
    public const MAP_VISIBILITY = [
        'prices'             => ['label' => 'Prices', 'description' => 'Show lot prices on available plots and in popups.'],
        'deceased_names'     => ['label' => 'Deceased Names', 'description' => 'Show deceased names on occupied/reserved markers.'],
        'dates'              => ['label' => 'Born / Died Dates', 'description' => 'Show birth/death dates in popups and the navigator.'],
        'burial_schedule'    => ['label' => 'Burial Schedule Dates', 'description' => 'Show scheduled burial date/time for reserved plots.'],
        'available'          => ['label' => 'Available Plots (Green)', 'description' => 'Color available plots green. Turn off to render them neutral gray.'],
        'reserved'           => ['label' => 'Reserved Plots (Yellow)', 'description' => 'Color reserved plots amber. Turn off to render reserved plots like available ones.'],
        'occupied'           => ['label' => 'Occupied Plots (Red)', 'description' => 'Color occupied plots red. Turn off to render occupied plots like available ones.'],
    ];

    /** Admin modules that can be gated per-role. */
    public const ADMIN_MODULES = [
        'dashboard'           => ['label' => 'Dashboard'],
        'records'             => ['label' => 'Deceased Records'],
        'inquiries'           => ['label' => 'Inquiries'],
        'contracts'           => ['label' => 'Contracts'],
        'payments'            => ['label' => 'Payments'],
        'burials'             => ['label' => 'Burial Scheduling'],
        'reports'             => ['label' => 'Reports'],
        'map_editor'          => ['label' => 'Map Editor'],
        'plots'               => ['label' => 'Plots Inventory'],
        'pathways'            => ['label' => 'Pathways Graph'],
        'audit'               => ['label' => 'Audit Logs'],
        'ordinance'           => ['label' => 'Ordinance'],
    ];

    /** GIS toolkit tools in the Engineer workspace that can be gated per-role. */
    public const ENGINEER_TOOLS = [
        'standard'  => ['label' => 'Standard Plot', 'description' => 'Draw a standard burial plot.'],
        'apartment' => ['label' => 'Apartment Type Plot', 'description' => 'Draw an apartment-type (multi-level) plot.'],
        'ground'    => ['label' => 'Ground Type Plot', 'description' => 'Draw a ground-type burial plot.'],
        'block'     => ['label' => 'Block Border', 'description' => 'Draw a cemetery block border.'],
        'entrance'  => ['label' => 'Entrance Node', 'description' => 'Place a cemetery entrance node.'],
        'point'     => ['label' => 'Path / Point', 'description' => 'Place a pathway or point node.'],
        'border'    => ['label' => 'Border Point', 'description' => 'Place a cemetery boundary point.'],
        'select'    => ['label' => 'Select Tool', 'description' => 'Select and inspect existing plots.'],
        'pan'       => ['label' => 'Pan Tool', 'description' => 'Pan and navigate the map.'],
    ];

    /** Roles that appear in the per-role matrix (super_admin is implicit-all). */
    public const MATRIX_ROLES = ['rcc'];

    /**
     * Get the fully resolved feature configuration: public tools, map
     * visibility and the role matrix. Cached.
     *
     * @return array<string, mixed>
     */
    public static function all(): array
    {
        return Cache::remember(self::CACHE_KEY, self::CACHE_TTL_SECONDS, function () {
            $tools = [];
            foreach (self::PUBLIC_TOOLS as $key => $meta) {
                $tools[$key] = [
                    ...$meta,
                    'enabled' => self::isEnabled("feature.{$key}"),
                ];
            }

            $mapVisibility = [];
            foreach (self::MAP_VISIBILITY as $key => $meta) {
                $mapVisibility[$key] = [
                    ...$meta,
                    'enabled' => self::isEnabled("map.show_{$key}"),
                ];
            }

            $roles = [];
            foreach (self::MATRIX_ROLES as $role) {
                $modules = [];
                foreach (self::ADMIN_MODULES as $module => $meta) {
                    $modules[$module] = [
                        ...$meta,
                        'enabled' => self::roleCan($role, $module),
                    ];
                }
                $roles[$role] = $modules;
            }

            $engineerTools = [];
            foreach (self::ENGINEER_TOOLS as $tool => $meta) {
                $engineerTools[$tool] = [
                    ...$meta,
                    'enabled' => self::isEnabled("tool.engineer.{$tool}"),
                ];
            }

            return [
                'tools' => $tools,
                'map_visibility' => $mapVisibility,
                'roles' => $roles,
                'engineer_tools' => $engineerTools,
                'admin_modules' => array_map(
                    fn (array $meta, string $key) => [...$meta, 'key' => $key],
                    self::ADMIN_MODULES,
                    array_keys(self::ADMIN_MODULES),
                ),
            ];
        });
    }

    public static function isEnabled(string $key): bool
    {
        return (bool) Setting::get($key, '1');
    }

    /**
     * Whether a role is allowed to use an admin module.
     * Super admins always have access.
     */
    public static function roleCan(string $role, string $module): bool
    {
        if ($role === 'super_admin') {
            return true;
        }

        return self::isEnabled("role.{$role}.{$module}");
    }

    /**
     * Set a single setting key and clear the cache.
     */
    public static function setFlag(string $key, bool $value): void
    {
        Setting::set($key, $value ? '1' : '0');

        Cache::forget(self::CACHE_KEY);
    }

    public static function forget(): void
    {
        Cache::forget(self::CACHE_KEY);
    }
}
