<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     *
     * @return void
     */
    public function run(): void
    {
        $this->call([
            UserSeeder::class,
            SettingSeeder::class,
            CemeterySectionSeeder::class,
            OrdinanceSeeder::class,
            CemeteryMapSeeder::class,
            PlotSeeder::class,
        ]);
    }
}
