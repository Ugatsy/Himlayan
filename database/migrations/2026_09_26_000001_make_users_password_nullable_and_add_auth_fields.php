<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // `password` is already nullable via 2026_09_25_000001 — only change
        // it when a database somehow still declares it NOT NULL, so this
        // migration never performs a redundant (and driver-fragile) change().
        $password = collect(Schema::getColumns('users'))->firstWhere('name', 'password');

        if ($password !== null && ! ($password['nullable'] ?? true)) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('password')->nullable()->change();
            });
        }

        Schema::table('users', function (Blueprint $table) {
            // Which onboarding path this pre-authorized account may use.
            $table->enum('auth_method', ['google', 'password', 'both'])->default('both');
            // True until the user has set/confirmed their own password.
            $table->boolean('must_set_password')->default(false);
            // Admin who pre-authorized this account (self-referencing FK).
            $table->string('authorized_by_user_id')->nullable();
            $table->timestamp('authorized_at')->nullable();
            // Flags accounts created by the old open Google auto-provisioning
            // flow so administrators can audit them.
            $table->boolean('is_legacy_sso')->default(false);

            $table->index('authorized_by_user_id');

            // SQLite rebuilds the whole table to add a foreign key, and the
            // rebuild re-compiles the raw expression index from
            // 2026_09_25_000004 (`lower(email)`) with an empty column list —
            // a hard syntax error. Skip the constraint there (tests run on
            // SQLite); MySQL/PostgreSQL add it in place. social_accounts.user_id
            // follows the same no-FK precedent on SQLite-sensitive tables.
            if (DB::getDriverName() !== 'sqlite') {
                $table->foreign('authorized_by_user_id')->references('id')->on('users')->nullOnDelete();
            }
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // SQLite cannot drop foreign keys in place (table rebuild covers
            // it) — skip the explicit dropForeign there.
            if (DB::getDriverName() !== 'sqlite') {
                $table->dropForeign(['authorized_by_user_id']);
            }

            $table->dropColumn([
                'auth_method',
                'must_set_password',
                'authorized_by_user_id',
                'authorized_at',
                'is_legacy_sso',
            ]);
        });
    }
};
