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
            ['usr-1', 'Super Admin User', 'admin@himlayan.gov.ph', 'super_admin', null, null, null, null],
            ['01m1hg7by55vnwk8baf19760we', 'Jameson Valera', 'jameson@example.com', 'engineer', 'Engineer III', 'Himlayan Admin', '09382483278', ''],
            ['01m1hg80ffs6qydhzfd0w14k18', 'Jose Victor Uy', 'jose@example.com', 'rcc', 'RCC II', 'Himlayan Admin', '09934893278', ''],
        ];

        foreach ($users as [$id, $name, $email, $role, $title, $department, $phone, $address]) {
            User::updateOrCreate(
                ['id' => $id],
                [
                    'name' => $name,
                    'email' => $email,
                    'password' => Hash::make('Admin@123'),
                    'role' => $role,
                    'title' => $title,
                    'department' => $department,
                    'phone' => $phone,
                    'address' => $address,
                    'is_active' => true,
                    'email_verified_at' => $id === 'usr-1' ? now() : null,
                ]
            );
        }
    }
}
