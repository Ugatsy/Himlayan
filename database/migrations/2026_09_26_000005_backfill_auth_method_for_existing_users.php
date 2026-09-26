<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

/**
 * Backfills auth_method / must_set_password / is_legacy_sso for users that
 * existed before the invite-only auth model.
 *
 * Classifies every user from actual account state (social_accounts link +
 * password presence), so the migration is idempotent - re-running it on the
 * same data produces the same result.
 *
 * is_legacy_sso is a heuristic for admin review (never auto-suspends):
 * google link + no authorizer + created after the cutoff date.
 *
 * down() reverts ONLY the is_legacy_sso flag. auth_method and
 * must_set_password reflect real account state, so they are kept.
 *
 * NOTE: do not run on production without a database backup.
 */
return new class extends Migration
{
    private const CHUNK_SIZE = 100;

    public function up(): void
    {
        $cutoff = Carbon::parse(config('auth.legacy_sso_cutoff_date'));

        // 000005 sorts before 000006, so on a fresh database the marker
        // column does not exist yet when this migration first runs (fresh
        // runs also have zero users, so the skipped check is a no-op).
        // Direct re-runs after 000006 always see the column.
        $hasSelfLinkedColumn = Schema::hasColumn('social_accounts', 'google_self_linked');

        $counts = [
            'google' => 0,
            'password' => 0,
            'both' => 0,
            'legacy_sso_flagged' => 0,
            'forced_password_setup' => 0,
        ];

        DB::table('users')
            ->orderBy('id')
            ->chunkById(self::CHUNK_SIZE, function ($users) use ($cutoff, $hasSelfLinkedColumn, &$counts): void {
                $socialUserIds = DB::table('social_accounts')
                    ->whereIn('user_id', $users->pluck('id'))
                    ->where('provider', 'google')
                    ->distinct()
                    ->pluck('user_id')
                    ->flip();

                foreach ($users as $user) {
                    $hasSocial = isset($socialUserIds[$user->id]);
                    $hasPassword = $user->password !== null;

                    $authMethod = match (true) {
                        $hasSocial && $hasPassword => 'both',
                        $hasSocial => 'google',
                        default => 'password',
                    };

                    $socialIsSelfLinked = $hasSelfLinkedColumn
                        && DB::table('social_accounts')
                            ->where('user_id', $user->id)
                            ->where('provider', 'google')
                            ->where('google_self_linked', true)
                            ->exists();

                    $isLegacy = $hasSocial
                        && ! $socialIsSelfLinked
                        && $user->authorized_by_user_id === null
                        && $user->created_at !== null
                        && Carbon::parse($user->created_at)->greaterThan($cutoff);

                    $update = [
                        'auth_method' => $authMethod,
                        'is_legacy_sso' => $isLegacy,
                        'updated_at' => now(),
                    ];

                    if ($hasPassword) {
                        $update['must_set_password'] = false;
                    } elseif (! $hasSocial) {
                        // Neither password nor Google link: force the invite flow,
                        // otherwise this account could never authenticate.
                        $update['must_set_password'] = true;
                        $counts['forced_password_setup']++;
                    }

                    DB::table('users')->where('id', $user->id)->update($update);

                    $counts[$authMethod]++;

                    if ($isLegacy) {
                        $counts['legacy_sso_flagged']++;
                    }
                }
            });

        Log::channel('single')->info('[auth-method-backfill] Migration complete', $counts);
    }

    public function down(): void
    {
        DB::table('users')
            ->where('is_legacy_sso', true)
            ->update([
                'is_legacy_sso' => false,
                'updated_at' => now(),
            ]);

        Log::channel('single')->info('[auth-method-backfill] Rolled back is_legacy_sso flags');
    }
};
