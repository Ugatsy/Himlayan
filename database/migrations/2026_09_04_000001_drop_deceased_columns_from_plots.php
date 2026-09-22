<?php

use App\Support\Migrations\RebuildsEnumCheck;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    use RebuildsEnumCheck;

    public function up(): void
    {
        // Log any non-null data in columns being dropped for manual
        // reconciliation into deceased_records if needed.
        $columnsToDrop = ['deceased_names', 'deceased_name', 'burial_date', 'burial_time', 'inquirer_name'];

        foreach ($columnsToDrop as $col) {
            $sample = DB::select("SELECT id, plot_number, {$col} FROM plots WHERE {$col} IS NOT NULL LIMIT 10");
            if ($sample) {
                Log::info("[Migration 2026_09_04] Dropping plots.{$col} — sample data:", (array) $sample);
            }
        }

        $occupantsSample = DB::select("SELECT id, plot_number, current_occupants FROM plots WHERE current_occupants > 0 LIMIT 10");
        if ($occupantsSample) {
            Log::info("[Migration 2026_09_04] Dropping plots.current_occupants — non-zero values:", (array) $occupantsSample);
        }

        // Drop the now-unnecessary index on [status, burial_date] BEFORE
        // dropping the column. SQLite fails to rebuild the index when the
        // referenced column is dropped, so we must remove the index first.
        if (Schema::hasIndex('plots', 'plots_status_burial_date_index')) {
            Schema::table('plots', function ($table) {
                $table->dropIndex(['status', 'burial_date']);
            });
        }

        Schema::table('plots', function ($table) {
            $table->dropColumn([
                'deceased_names',
                'deceased_name',
                'burial_date',
                'burial_time',
                'inquirer_name',
                'current_occupants',
            ]);
        });

        // Extend the status enum to include 'full'.
        $this->replaceEnumValues('plots', 'status', ['available', 'occupied', 'full'], 'available');
    }

    public function down(): void
    {
        Schema::table('plots', function ($table) {
            $table->json('deceased_names')->nullable()->after('cemetery_id');
            $table->string('deceased_name')->nullable()->after('deceased_names');
            $table->dateTime('burial_date')->nullable()->after('deceased_name');
            $table->string('burial_time')->nullable()->after('burial_date');
            $table->string('inquirer_name')->nullable()->after('burial_time');
            $table->unsignedInteger('current_occupants')->default(0)->after('stacks_count');
        });

        $this->replaceEnumValues('plots', 'status', ['available', 'occupied'], 'available');

        Schema::table('plots', function ($table) {
            $table->index(['status', 'burial_date']);
        });
    }
};
