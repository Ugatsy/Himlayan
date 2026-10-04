<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Retires the features that were cut from the product:
 *
 *   - plot_assignments  — the standalone Plot Assignment page. Plot assignment
 *     survives inside the Contract workspace and still writes the
 *     `contracts.assignment_status / assigned_* / verified_*` columns; only the
 *     separate history table is gone.
 *   - pre_need_plans    — the public Pre-Need Plans catalog (/plans) and its
 *     reservation tab. The /reserve flow was its only writer.
 *   - columbary_niches  — the public Columbarium page (/columbarium) and its
 *     reservation tab. Same.
 *
 * `plots`, `clients`, `contracts`, `inquiries`, `burials` and `payments` are all
 * untouched: they back the public Memorial Map, Contracts, Reports and the
 * contract finalization flow.
 *
 * The two dropped FK columns on `contracts` were silently inert — neither was
 * ever in Contract::$fillable, so mass assignment dropped them on write.
 */
return new class extends Migration
{
    /** Setting keys owned by the retired features. */
    private const RETIRED_SETTING_KEYS = [
        'feature.lots',
        'feature.plans',
        'feature.columbarium',
        'feature.reserve',
        'role.rcc.payments',
        'role.rcc.burials',
        'role.rcc.inquiries',
    ];

    public function up(): void
    {
        $this->dropContractsReservationColumns();

        Schema::dropIfExists('plot_assignments');
        Schema::dropIfExists('pre_need_plans');
        Schema::dropIfExists('columbary_niches');

        if (Schema::hasTable('settings')) {
            DB::table('settings')->whereIn('key', self::RETIRED_SETTING_KEYS)->delete();
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('settings')) {
            foreach (self::RETIRED_SETTING_KEYS as $key) {
                DB::table('settings')->updateOrInsert(['key' => $key], ['value' => '1']);
            }
        }

        Schema::create('columbary_niches', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('section')->nullable();
            $table->string('lot_number')->nullable();
            $table->string('lot_type')->nullable();
            $table->string('status', 20)->default('available');
            $table->decimal('price', 12, 2)->nullable();
            $table->timestamps();
        });

        Schema::create('pre_need_plans', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('name');
            $table->string('slug')->unique();
            $table->enum('type', ['burial', 'funeral', 'memorial'])->default('memorial');
            $table->decimal('price', 12, 2)->nullable();
            $table->text('description')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('plot_assignments', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('contract_id');
            $table->string('plot_id')->nullable();
            $table->string('status', 20)->default('assigned');
            $table->string('reason')->nullable();
            $table->string('assigned_by')->nullable();
            $table->string('verified_by')->nullable();
            $table->string('unassigned_by')->nullable();
            $table->dateTime('assigned_at')->nullable();
            $table->dateTime('verified_at')->nullable();
            $table->dateTime('unassigned_at')->nullable();
            $table->timestamps();

            $table->foreign('contract_id')->references('id')->on('contracts')->cascadeOnDelete();
            $table->foreign('plot_id')->references('id')->on('plots')->nullOnDelete();
            $table->foreign('assigned_by')->references('id')->on('users')->nullOnDelete();
            $table->foreign('verified_by')->references('id')->on('users')->nullOnDelete();
            $table->foreign('unassigned_by')->references('id')->on('users')->nullOnDelete();

            $table->index('contract_id');
            $table->index('plot_id');
            $table->index('status');
        });

        Schema::table('contracts', function (Blueprint $table) {
            $table->string('pre_need_plan_id')->nullable();
            $table->string('columbary_niche_id')->nullable();
        });

        if (DB::getDriverName() !== 'sqlite') {
            Schema::table('contracts', function (Blueprint $table) {
                $table->foreign('pre_need_plan_id')->references('id')->on('pre_need_plans')->nullOnDelete();
                $table->foreign('columbary_niche_id')->references('id')->on('columbary_niches')->nullOnDelete();
            });
        }
    }

/**
 * Drop the reservation foreign keys before their columns.
 *
 * Each constraint is dropped on its own: Blueprint::dropForeign() with an
 * array derives a single index name by concatenating the columns, which is
 * only correct when the columns share one constraint.
 *
 * Driver notes:
 *  - MySQL/PostgreSQL issue a plain `DROP FOREIGN KEY`.
 *  - SQLite has no such statement, so Laravel routes dropForeign through its
 *    table-rebuild path, which regenerates the table (columns, remaining FKs
 *    and indexes) without them. That rebuild is also what unblocks the
 *    following native `DROP COLUMN` — SQLite refuses to drop a column while a
 *    foreign key still names it.
 */
private function dropContractsReservationColumns(): void
{
    if (! Schema::hasTable('contracts')) {
        return;
    }

    $columns = array_values(array_filter(
        ['pre_need_plan_id', 'columbary_niche_id'],
        fn (string $column) => Schema::hasColumn('contracts', $column)
    ));

    if ($columns === []) {
        return;
    }

    foreach ($columns as $column) {
        Schema::table('contracts', function (Blueprint $table) use ($column) {
            $table->dropForeign([$column]);
        });
    }

    Schema::table('contracts', function (Blueprint $table) use ($columns) {
        $table->dropColumn($columns);
    });
}
};