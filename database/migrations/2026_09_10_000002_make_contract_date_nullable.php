<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $driver = DB::getDriverName();

        if ($driver === 'pgsql') {
            DB::statement('ALTER TABLE contracts ALTER COLUMN contract_date DROP NOT NULL');
        } elseif ($driver === 'sqlite') {
            // SQLite cannot ALTER COLUMN directly; Laravel rebuilds the table
            // (no expression indexes on contracts, so the rebuild is safe).
            Schema::table('contracts', function (Blueprint $table) {
                $table->date('contract_date')->nullable()->change();
            });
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
            Schema::table('contracts', function (Blueprint $table) {
                $table->date('contract_date')->nullable(false)->change();
            });
        } else {
            DB::statement('ALTER TABLE contracts MODIFY contract_date DATE NOT NULL');
        }
    }
};
