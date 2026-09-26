<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;

class AuditLegacyUsers extends Command
{
    protected $signature = 'auth:audit-legacy-users
                            {--suspend : Suspend every listed legacy SSO account (is_active = false)}';

    protected $description = 'List users flagged as legacy SSO (is_legacy_sso) for admin review; modifies nothing unless --suspend is passed';

    public function handle(): int
    {
        $users = User::where('is_legacy_sso', true)
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();

        if ($users->isEmpty()) {
            $this->info('No legacy SSO users found.');

            return self::SUCCESS;
        }

        $this->table(
            ['Email', 'Created At', 'Last Login At', 'Self-Linked'],
            $users->map(fn (User $user): array => [
                $user->email,
                $user->created_at?->format('Y-m-d H:i') ?? '-',
                $user->last_login_at?->format('Y-m-d H:i') ?? '-',
                $user->socialAccounts()
                    ->where('provider', 'google')
                    ->where('google_self_linked', true)
                    ->exists() ? 'Yes' : 'No',
            ])->all(),
        );

        if (! $this->option('suspend')) {
            $this->line(
                "{$users->count()} account(s) listed. Nothing was modified. "
                .'Re-run with --suspend to suspend them all.'
            );

            return self::SUCCESS;
        }

        User::whereKey($users->pluck('id'))->update(['is_active' => false]);

        $this->warn("Suspended {$users->count()} legacy SSO account(s).");

        return self::SUCCESS;
    }
}
