<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     *
     * Production runs `php artisan admin:create` for accounts; reference data
     * (ordinances, plots, maps, sections) is imported via the GIS tools.
     *
     * @return void
     */
    public function run(): void
    {
        $this->call([
            SettingSeeder::class,
        ]);
    }
}
