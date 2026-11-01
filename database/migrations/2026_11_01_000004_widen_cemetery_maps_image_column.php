<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * MySQL's TEXT column caps at 65,535 bytes, which a base64 cover-photo
     * data URL routinely exceeds — the save then throws "Data too long for
     * column 'image'" as an uncaught 500. Postgres/SQLite TEXT has no such
     * limit, so this is a no-op there. doctrine/dbal isn't installed, so this
     * uses raw SQL instead of ->change().
     */
    public function up(): void
    {
        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE cemetery_maps MODIFY image LONGTEXT NULL');
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE cemetery_maps MODIFY image TEXT NULL');
        }
    }
};
