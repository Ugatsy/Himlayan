<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Driver-specific pieces of the users table that cannot live inside the
 * main create:
 *
 * - `users_email_lower_unique` expression index: SQLite/PostgreSQL only
 *   (MySQL's case-insensitive collation already treats 'A@x' = 'a@x').
 * - the self-referencing FK on `authorized_by_user_id`: everything except
 *   SQLite (adding it there would rebuild the table and recompile the
 *   expression index with an empty column list — a hard error).
 *
 * (Extracted from 2026_09_25_000004 + 2026_09_26_000001.)
 */
return new class extends Migration
{
    public function up(): void
    {
        $driver = DB::getDriverName();

        if ($driver !== 'mysql') {
            DB::statement('CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email))');
        }

        if ($driver === 'sqlite') {
            return;
        }

        Schema::table('users', function (Blueprint $table) {
            $table->foreign('authorized_by_user_id')->references('id')->on('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        $driver = DB::getDriverName();

        if ($driver === 'sqlite') {
            return;
        }

        Schema::table('users', function (Blueprint $table) {
            $table->dropForeign(['authorized_by_user_id']);
        });

        if ($driver !== 'mysql') {
            try {
                DB::statement('DROP INDEX users_email_lower_unique');
            } catch (\Throwable) {
                // Index may not exist on this environment.
            }
        }
    }
};
