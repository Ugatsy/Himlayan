<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rules\Password;

class CreateAdminUser extends Command
{
    protected $signature = 'admin:create
                            {--email= : Email address for the admin}
                            {--name= : Display name}
                            {--role=super_admin : Role (super_admin, cemetery_admin, engineer)}
                            {--password= : Password; falls back to a hidden prompt, then ADMIN_PASSWORD env}';

    protected $description = 'Create one initial admin account (invite-only bootstrap) — everyone else is invited from /admin/users';

    public function handle(): int
    {
        $role = (string) $this->option('role');
        if (! in_array($role, User::ROLES, true)) {
            $this->error('Invalid role "'.$role.'". Allowed: '.implode(', ', User::ROLES));

            return self::FAILURE;
        }

        $email = $this->option('email') ?: env('ADMIN_EMAIL') ?: $this->ask('Email address');
        if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $this->error('Not a valid email address: '.$email);

            return self::FAILURE;
        }

        if (User::query()->where('email', $email)->exists()) {
            $this->error('A user with that email already exists: '.$email);

            return self::FAILURE;
        }

        $name = $this->option('name') ?: env('ADMIN_NAME') ?: $this->ask('Display name', 'Super Admin User');

        $password = $this->option('password') ?: env('ADMIN_PASSWORD');
        if ($password === null) {
            $password = $this->secret('Password');
            if ($password !== $this->secret('Repeat password')) {
                $this->error('Passwords do not match.');

                return self::FAILURE;
            }
        }

        $validator = Validator::make(
            ['password' => $password],
            ['password' => ['required', Password::defaults()]],
        );
        if ($validator->fails()) {
            $this->error('Password rejected: '.$validator->errors()->first('password'));

            return self::FAILURE;
        }

        // forceCreate: email_verified_at is not mass assignable; HasUlids
        // generates the string primary key.
        $user = User::forceCreate([
            'name' => $name,
            'email' => $email,
            'password' => Hash::make($password),
            'role' => $role,
            'auth_method' => 'password',
            'must_set_password' => false,
            'is_active' => true,
            'email_verified_at' => now(),
        ]);

        $this->info("Created {$role} account {$user->email} (id {$user->id}).");
        $this->line('Create everyone else from /admin/users via invites — never share this password.');

        return self::SUCCESS;
    }
}
