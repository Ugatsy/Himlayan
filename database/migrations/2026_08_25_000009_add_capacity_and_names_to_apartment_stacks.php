<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Each apartment stack holds up to N deceased (default 8, per cemetery
 * policy). Adds the per-stack capacity and the authoritative deceased list;
 * `deceased_name` remains as a convenience mirror of the first entry.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('apartment_stacks', function (Blueprint $table) {
            $table->unsignedTinyInteger('capacity')->default(8)->after('stack_number');
            $table->json('deceased_names')->nullable()->after('deceased_name');
        });
    }

    public function down(): void
    {
        Schema::table('apartment_stacks', function (Blueprint $table) {
            $table->dropColumn(['capacity', 'deceased_names']);
        });
    }
};
