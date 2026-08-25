<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Rotation columns were originally created as unsignedInteger (0 → 4 294 967 295)
 * but Leaflet's drag-rotate handler can produce negative values (-180..+180).
 * MySQL rejects those with "Out of range value for column 'rotation'".
 *
 * Widen all three rotation columns to FLOAT so negative and fractional degrees
 * are accepted.  On MySQL this issues MODIFY; on SQLite the column is already
 * flexible-typed so we skip the statement.
 */
return new class extends Migration
{
    public function up(): void
    {
        $driver = DB::getDriverName();

        if ($driver === 'mysql') {
            DB::statement('ALTER TABLE plots MODIFY COLUMN rotation FLOAT NULL');
            DB::statement('ALTER TABLE border_nodes MODIFY COLUMN rotation FLOAT NULL');
            DB::statement('ALTER TABLE path_nodes MODIFY COLUMN rotation FLOAT NULL');
        }
        // SQLite uses dynamic typing — no schema change needed.
    }

    public function down(): void
    {
        $driver = DB::getDriverName();

        if ($driver === 'mysql') {
            DB::statement('ALTER TABLE plots MODIFY COLUMN rotation UNSIGNED INTEGER NULL');
            DB::statement('ALTER TABLE border_nodes MODIFY COLUMN rotation UNSIGNED INTEGER NULL');
            DB::statement('ALTER TABLE path_nodes MODIFY COLUMN rotation UNSIGNED INTEGER NULL');
        }
    }
};
