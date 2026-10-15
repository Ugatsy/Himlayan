<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Enlarged from the original ENUM to a free-form varchar so unknown
     * statuses (e.g. data-imported / legacy rows) can be stored and folded
     * by the application layer.
     */
    public function up(): void
    {
        if (! Schema::hasTable('contracts')) {
            return;
        }

        $backup = 'status_backup';

        // 1. Back up existing values.
        Schema::table('contracts', function (Blueprint $table) use ($backup) {
            $table->string($backup, 32)->nullable();
        });

        DB::statement("UPDATE contracts SET {$backup} = status");

        // 2. Drop the enum (and its CHECK constraint / allowed list).
        Schema::table('contracts', function (Blueprint $table) {
            $table->dropColumn('status');
        });

        // 3. Add a plain VARCHAR(32) column.
        Schema::table('contracts', function (Blueprint $table) {
            $table->string('status', 32)->default('draft');
        });

        // 4. Copy values back from the backup column.
        DB::statement("UPDATE contracts SET status = {$backup}");

        // 5. Drop the backup column.
        Schema::table('contracts', function (Blueprint $table) use ($backup) {
            $table->dropColumn($backup);
        });
    }

    /**
     * Reverse the migration best-effort.
     */
    public function down(): void
    {
        if (! Schema::hasTable('contracts')) {
            return;
        }

        $allowed = [
            'draft', 'permit_issued', 'rental_computed', 'paid',
            'pending_approval', 'approved', 'released', 'active',
            'completed', 'cancelled', 'for_plot_assignment',
        ];

        $backup = 'status_backup';

        Schema::table('contracts', function (Blueprint $table) use ($backup) {
            $table->string($backup, 32)->nullable();
        });

        DB::statement("UPDATE contracts SET {$backup} = status");

        Schema::table('contracts', function (Blueprint $table) {
            $table->dropColumn('status');
        });

        Schema::table('contracts', function (Blueprint $table) use ($allowed) {
            $table->enum('status', $allowed)->default('draft');
        });

        $list = implode(',', array_map(fn ($v) => "'".addslashes($v)."'", $allowed));
        DB::statement("UPDATE contracts SET status = {$backup} WHERE {$backup} IN ({$list})");
        DB::statement("UPDATE contracts SET status = 'draft' WHERE status IS NULL");

        Schema::table('contracts', function (Blueprint $table) use ($backup) {
            $table->dropColumn($backup);
        });
    }
};
