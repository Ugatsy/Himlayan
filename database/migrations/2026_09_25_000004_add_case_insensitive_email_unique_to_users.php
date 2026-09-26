<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Enforce case-insensitive email uniqueness at the database level and
     * normalize stored emails to lowercase. Password login is exact-match,
     * Google sign-in resolves by LOWER(email) — the index keeps both paths
     * unable to collide with a case-variant duplicate.
     *
     * Expression indexes (lower(email)) are SQLite/PostgreSQL-only; MySQL
     * with a case-insensitive collation already treats 'A@x' = 'a@x'.
     */
    public function up(): void
    {
        if (DB::getDriverName() === 'mysql') {
            return;
        }

        $duplicates = DB::select(
            'SELECT lower(email) AS email, count(*) AS total FROM users GROUP BY lower(email) HAVING count(*) > 1'
        );

        if ($duplicates !== []) {
            // Creating the index (or normalizing) would fail/merge accounts —
            // surface it instead of breaking `migrate --force` on deploy.
            echo "  WARNING: case-variant duplicate emails exist; skipping lower(email) unique index.\n";

            return;
        }

        DB::update('UPDATE users SET email = lower(email) WHERE email <> lower(email)');

        DB::statement('CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email))');
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'mysql') {
            return;
        }

        try {
            DB::statement('DROP INDEX users_email_lower_unique');
        } catch (\Throwable) {
            // Index was skipped on this environment (duplicates/MySQL).
        }
    }
};
