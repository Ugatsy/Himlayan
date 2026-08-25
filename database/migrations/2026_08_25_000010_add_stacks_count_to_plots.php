<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Apartment structures display their stack/space count on the map instead of
 * the deceased capacity. The count is persisted so markers stay cheap+cacheable.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('plots', function (Blueprint $table) {
            $table->unsignedTinyInteger('stacks_count')->nullable()->after('capacity');
        });

        // Backfill from existing apartment stacks.
        DB::statement(
            'UPDATE plots SET stacks_count = (
                SELECT COUNT(*) FROM apartment_stacks WHERE apartment_stacks.plot_id = plots.id
            ) WHERE lot_view = \'apartment\''
        );
    }

    public function down(): void
    {
        Schema::table('plots', function (Blueprint $table) {
            $table->dropColumn('stacks_count');
        });
    }
};
