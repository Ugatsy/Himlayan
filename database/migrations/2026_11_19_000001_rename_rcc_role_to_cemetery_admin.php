<?php

use App\Services\FeatureService;
use App\Support\Migrations\RebuildsEnumCheck;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Renames the `rcc` user role to `cemetery_admin` ("Cemetery Admin"), and the
 * `role.rcc.*` settings keys it owns to `role.cemetery_admin.*`.
 *
 * The enum/CHECK constraint on `users.role` is widened to allow both values
 * before the data backfill, then narrowed back down to drop `rcc` — never a
 * raw `->enum()->change()`, which fails on Postgres (see RebuildsEnumCheck).
 */
return new class extends Migration
{
    use RebuildsEnumCheck;

    private const OLD_ROLE = 'rcc';

    private const NEW_ROLE = 'cemetery_admin';

    public function up(): void
    {
        $this->changeRoleEnum(['super_admin', self::OLD_ROLE, self::NEW_ROLE, 'engineer'], self::NEW_ROLE);

        DB::table('users')->where('role', self::OLD_ROLE)->update(['role' => self::NEW_ROLE]);

        $this->changeRoleEnum(['super_admin', self::NEW_ROLE, 'engineer'], self::NEW_ROLE);

        $this->renameSettingsPrefix('role.'.self::OLD_ROLE.'.', 'role.'.self::NEW_ROLE.'.');

        FeatureService::forget();
    }

    public function down(): void
    {
        $this->changeRoleEnum(['super_admin', self::OLD_ROLE, self::NEW_ROLE, 'engineer'], self::OLD_ROLE);

        DB::table('users')->where('role', self::NEW_ROLE)->update(['role' => self::OLD_ROLE]);

        $this->changeRoleEnum(['super_admin', self::OLD_ROLE, 'engineer'], self::OLD_ROLE);

        $this->renameSettingsPrefix('role.'.self::NEW_ROLE.'.', 'role.'.self::OLD_ROLE.'.');

        FeatureService::forget();
    }

    /**
     * On SQLite, `enum()->change()` rebuilds the whole table, and in doing so
     * loses the raw `users_email_lower_unique` expression index that
     * 2026_10_01_000035 created outside the schema builder (Laravel's
     * rebuild can't reintrospect it, so it gets recreated with an empty
     * column list — a hard error on the next write). Drop it first and
     * recreate it after, on SQLite only; every other driver is unaffected.
     */
    private function changeRoleEnum(array $allowed, string $default): void
    {
        $sqlite = DB::getDriverName() === 'sqlite';

        if ($sqlite) {
            DB::statement('DROP INDEX IF EXISTS users_email_lower_unique');
        }

        $this->replaceEnumValues('users', 'role', $allowed, $default);

        if ($sqlite) {
            DB::statement('CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email))');
        }
    }

    /** Settings keys are plain strings (no enum) — a per-row rename works on every driver. */
    private function renameSettingsPrefix(string $from, string $to): void
    {
        DB::table('settings')
            ->where('key', 'like', $from.'%')
            ->get(['key'])
            ->each(function ($row) use ($from, $to) {
                DB::table('settings')->where('key', $row->key)->update([
                    'key' => $to.substr($row->key, strlen($from)),
                ]);
            });
    }
};
