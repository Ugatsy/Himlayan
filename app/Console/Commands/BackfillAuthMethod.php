<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

/**
 * Backfills auth_method / must_set_password / is_legacy_sso for users that
 * existed before the invite-only auth model (extracted from the
 * 2026_09_26_000005 backfill migration so tests and one-off runs no longer
 * depend on a migration filename).
 *
 * Classifies every user from actual account state (social_accounts link +
 * password presence), so it is idempotent - re-running it on the same data
 * produces the same result.
 *
 * is_legacy_sso is a heuristic for admin review (never auto-suspends):
 * google link + no authorizer + created after the cutoff date.
 *
 * NOTE: do not run on production without a database backup.
 */
class BackfillAuthMethod extends Command
{
    protected $signature = 'auth:backfill-auth-method';

    protected $description = 'Backfill auth_method / must_set_password / is_legacy_sso for pre-invite-only users (idempotent)';

    private const CHUNK_SIZE = 100;

    public function handle(): int
    {
        $cutoff = Carbon::parse(config('auth.legacy_sso_cutoff_date'));

        // The google_self_linked marker column may not exist on databases
        // created before 2026_09_26_000006; classification then skips it.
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

        Log::channel('single')->info('[auth-method-backfill] Complete', $counts);

        return self::SUCCESS;
    }
}
