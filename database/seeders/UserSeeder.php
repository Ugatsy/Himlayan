<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class UserSeeder extends Seeder
{
    /**
     * Creates the initial admin accounts — but ONLY on an empty database.
     * A no-op when users already exist so re-running seeds (or a deploy)
     * never resets an existing account's password.
     */
    public function run(): void
    {
        if (User::query()->exists()) {
            $this->command?->info('UserSeeder: users already exist — skipping (seeds only an empty database).');

            return;
        }

        $password = $this->resolvePassword();

        if ($password === null) {
            return;
        }

        $users = [
            ['usr-1', 'Super Admin User', 'admin@himlayan.gov.ph', 'super_admin', null, null, null, null],
            ['01m1hg7by55vnwk8baf19760we', 'Jameson Valera', 'jameson@example.com', 'engineer', 'Engineer III', 'Himlayan Admin', '09382483278', ''],
            ['01m1hg80ffs6qydhzfd0w14k18', 'Jose Victor Uy', 'jose@example.com', 'rcc', 'RCC II', 'Himlayan Admin', '09934893278', ''],
        ];

        foreach ($users as [$id, $name, $email, $role, $title, $department, $phone, $address]) {
            // forceCreate: `id` is not mass-assignable, and other seeders
            // reference these fixed ids (prepared_by/created_by/user_id).
            User::forceCreate([
                'id' => $id,
                'name' => $name,
                'email' => $email,
                'password' => $password,
                'role' => $role,
                'title' => $title,
                'department' => $department,
                'phone' => $phone,
                'address' => $address,
                'is_active' => true,
                'email_verified_at' => $id === 'usr-1' ? now() : null,
            ]);
        }

        $this->command?->info('UserSeeder: initial users created.');
    }

    /**
     * Explicit password everywhere it matters; production has no default.
     */
    private function resolvePassword(): ?string
    {
        $password = config('seed.user_password');

        if (filled($password)) {
            return Hash::make($password);
        }

        if (app()->environment('production')) {
            $this->command?->warn(
                'UserSeeder: SEED_USER_PASSWORD is not set — skipping user creation. '
                .'Set SEED_USER_PASSWORD in the environment, then run: php artisan db:seed --class=UserSeeder'
            );

            return null;
        }

        // Local/test convenience only (never used when APP_ENV=production).
        return Hash::make('Admin@123');
    }
}
