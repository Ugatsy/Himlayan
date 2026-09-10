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
        } else {
            DB::statement('ALTER TABLE contracts MODIFY contract_date DATE NULL');
        }
    }

    public function down(): void
    {
        $driver = DB::getDriverName();

        if ($driver === 'pgsql') {
            DB::statement('ALTER TABLE contracts ALTER COLUMN contract_date SET NOT NULL');
        } else {
            DB::statement('ALTER TABLE contracts MODIFY contract_date DATE NOT NULL');
        }
    }
};
