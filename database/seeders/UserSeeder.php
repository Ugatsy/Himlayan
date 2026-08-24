<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class UserSeeder extends Seeder
{
    public function run(): void
    {
        $users = [
            ['usr-1', 'Super Admin User', 'admin@himlayan.gov.ph', 'super_admin'],
        ];

        foreach ($users as [$id, $name, $email, $role]) {
            User::updateOrCreate(
                ['id' => $id],
                [
                    'name' => $name,
                    'email' => $email,
                    'password' => Hash::make('Admin@123'),
                    'role' => $role,
                    'is_active' => true,
                    'email_verified_at' => now(),
                ]
            );
        }
    }
}
