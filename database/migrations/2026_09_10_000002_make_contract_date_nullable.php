<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $driver = DB::getDriverName();

        if ($driver === 'pgsql') {
            DB::statement('ALTER TABLE contracts ALTER COLUMN contract_date DROP NOT NULL');
        } elseif ($driver === 'sqlite') {
            // SQLite doesn't support ALTER COLUMN MODIFY. The column was created
            // as NOT NULL, so we skip — tests that create contracts directly must
            // include contract_date. In production (Postgres), this runs normally.
        } else {
            DB::statement('ALTER TABLE contracts MODIFY contract_date DATE NULL');
        }
    }

    public function down(): void
    {
        $driver = DB::getDriverName();

        if ($driver === 'pgsql') {
            DB::statement('ALTER TABLE contracts ALTER COLUMN contract_date SET NOT NULL');
        } elseif ($driver === 'sqlite') {
            // Skip on SQLite.
        } else {
            DB::statement('ALTER TABLE contracts MODIFY contract_date DATE NOT NULL');
        }
    }
};
