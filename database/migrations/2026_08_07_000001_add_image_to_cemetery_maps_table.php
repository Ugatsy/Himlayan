<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Add a cover image (base64 data URL or URL) so the engineer homescreen
     * cards and public lot cards can display a cemetery picture.
     */
    public function up(): void
    {
        Schema::table('cemetery_maps', function (Blueprint $table) {
            $table->text('image')->nullable()->after('description');
        });
    }

    public function down(): void
    {
        Schema::table('cemetery_maps', function (Blueprint $table) {
            $table->dropColumn('image');
        });
    }
};