<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database with the admin user only.
     * For full demo data, run: php artisan db:seed --class=DemoDataSeeder
     */
    public function run(): void
    {
        $this->call(UserSeeder::class);
    }
}
