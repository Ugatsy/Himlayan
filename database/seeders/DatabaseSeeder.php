<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

/**
 * Deliberately seeds nothing.
 *
 * `migrate --seed` on a fresh database must leave the system empty apart from
 * schema, so that the only thing an administrator has to bootstrap is their own
 * first account:
 *
 *     php artisan admin:create
 *
 * There used to be cemetery/reference seeders here (plots, cemetery sections,
 * an ordinance schedule and a "Curifang" cemetery map with border nodes, a
 * walkway graph and a reference overlay). They were demo scaffolding: real
 * cemetery geometry is entered through the Engineer workspace's GIS tools or
 * imported with the ledger importers, and mixing the two left placeholder
 * records that looked like genuine data on the public map. They have been
 * removed so a fresh migrate cannot resurrect them.
 *
 * SettingSeeder is intentionally NOT called from here either. Feature flags
 * already default to enabled when the row is absent (FeatureService::isEnabled
 * -> Setting::get($key, '1')), so seeding is not required to boot. It is kept
 * as an explicit, opt-in tool for operators who want the flags written out
 * so they are visible and toggleable in the settings table:
 *
 *     php artisan db:seed --class=SettingSeeder
 */
class DatabaseSeeder extends Seeder
{
    /**
     * @return void
     */
    public function run(): void
    {
        // Intentionally empty. See the class docblock.
    }
}