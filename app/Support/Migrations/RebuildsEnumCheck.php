<?php

namespace App\Support\Migrations;

use Illuminate\Support\Facades\DB;

/**
 * Rebuild an enum-style column across database drivers.
 *
 * Laravel's `->enum()->change()` works on MySQL/SQLite but fails on PostgreSQL
 * because the existing CHECK constraint must be dropped before the column can
 * be altered. This trait swaps the constrained value list atomically per
 * driver so migrations stay cross-database.
 */
trait RebuildsEnumCheck
{
    /**
     * Replace the allowed values of a CHECK-constrained column.
     *
     * @param  string  $table  Table name.
     * @param  string  $column  Column name.
     * @param  string[]  $allowed  New list of allowed values.
     * @param  string  $default  Default value for the column.
     */
    protected function replaceEnumValues(string $table, string $column, array $allowed, string $default): void
    {
        if (DB::getDriverName() === 'pgsql') {
            $this->replacePostgresEnum($table, $column, $allowed, $default);
            return;
        }

        DB::transaction(function () use ($table, $column, $allowed, $default) {
            \Illuminate\Support\Facades\Schema::table($table, function ($t) use ($column, $allowed, $default) {
                $t->enum($column, $allowed)->default($default)->change();
            });
        });
    }

    private function replacePostgresEnum(string $table, string $column, array $allowed, string $default): void
    {
        $constraint = "{$table}_{$column}_check";
        $values = implode(', ', array_map(fn ($v) => "'".addslashes((string) $v)."'", $allowed));

        DB::statement("ALTER TABLE {$table} DROP CONSTRAINT IF EXISTS {$constraint}");
        DB::statement("ALTER TABLE {$table} ALTER COLUMN {$column} DROP DEFAULT");
        DB::statement("ALTER TABLE {$table} ALTER COLUMN {$column} TYPE varchar(255) USING {$column}::varchar(255)");
        DB::statement("ALTER TABLE {$table} ALTER COLUMN {$column} SET DEFAULT '".addslashes($default)."'");
        DB::statement("ALTER TABLE {$table} ADD CONSTRAINT {$constraint} CHECK ({$column} IN ({$values}))");
    }
}
