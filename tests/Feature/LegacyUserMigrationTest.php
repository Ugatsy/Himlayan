<?php

namespace Tests\Feature;

use App\Models\SocialAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class LegacyUserMigrationTest extends TestCase
{
    use RefreshDatabase;

    private function runBackfill(): void
    {
        $migration = require database_path(
            'migrations/2026_09_26_000005_backfill_auth_method_for_existing_users.php'
        );

        $migration->up();
    }

    private function linkGoogle(User $user): void
    {
        SocialAccount::create([
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'gid-'.$user->id,
        ]);
    }

    public function test_user_with_social_account_and_password_gets_both(): void
    {
        $user = User::factory()->create();
        $this->linkGoogle($user);

        // Idempotency: running the backfill twice must not change the result.
        $this->runBackfill();
        $this->runBackfill();

        $fresh = $user->fresh();

        $this->assertSame('both', $fresh->auth_method);
        $this->assertFalse($fresh->must_set_password);
    }

    public function test_user_with_social_account_no_password_gets_google(): void
    {
        $user = User::factory()->create(['password' => null]);
        $this->linkGoogle($user);

        $this->runBackfill();

        $this->assertSame('google', $user->fresh()->auth_method);
    }

    public function test_user_with_password_only_gets_password(): void
    {
        $user = User::factory()->create();

        $this->runBackfill();

        $fresh = $user->fresh();

        $this->assertSame('password', $fresh->auth_method);
        $this->assertFalse($fresh->must_set_password);
    }

    public function test_user_with_neither_gets_password_and_must_set(): void
    {
        $user = User::factory()->create(['password' => null]);

        $this->runBackfill();

        $fresh = $user->fresh();

        $this->assertSame('password', $fresh->auth_method);
        $this->assertTrue($fresh->must_set_password);
    }

    public function test_legacy_sso_flag_set_for_orphaned_social_users(): void
    {
        $admin = User::factory()->create();

        // Google link, no authorizer, created after cutoff -> flagged.
        $flagged = User::factory()->create();
        $flagged->forceFill(['created_at' => Carbon::parse('2026-09-25 12:00:00')])->save();
        $this->linkGoogle($flagged);

        // Google link but created BEFORE the cutoff -> not flagged.
        $old = User::factory()->create();
        $old->forceFill(['created_at' => Carbon::parse('2026-09-19 12:00:00')])->save();
        $this->linkGoogle($old);

        // Google link with an authorizer -> not flagged.
        $authorized = User::factory()->create();
        $authorized->forceFill([
            'created_at' => Carbon::parse('2026-09-25 12:00:00'),
            'authorized_by_user_id' => $admin->id,
        ])->save();
        $this->linkGoogle($authorized);

        // No Google link -> never flagged.
        $noSocial = User::factory()->create();
        $noSocial->forceFill(['created_at' => Carbon::parse('2026-09-25 12:00:00')])->save();

        $this->runBackfill();

        $this->assertTrue($flagged->fresh()->is_legacy_sso);
        $this->assertFalse($old->fresh()->is_legacy_sso);
        $this->assertFalse($authorized->fresh()->is_legacy_sso);
        $this->assertFalse($noSocial->fresh()->is_legacy_sso);
    }

    public function test_self_linked_google_account_is_not_flagged_as_legacy(): void
    {
        $user = User::factory()->create();
        $user->forceFill(['created_at' => Carbon::parse('2026-09-25 12:00:00')])->save();

        SocialAccount::create([
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'gid-self-'.$user->id,
            'google_self_linked' => true,
        ]);

        $this->runBackfill();

        $fresh = $user->fresh();

        $this->assertFalse($fresh->is_legacy_sso);
        $this->assertSame('both', $fresh->auth_method);
    }

    public function test_self_linked_marker_does_not_change_auth_method_classification(): void
    {
        $user = User::factory()->create(['password' => null]);
        $user->forceFill(['created_at' => Carbon::parse('2026-09-25 12:00:00')])->save();

        SocialAccount::create([
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'gid-self-google-'.$user->id,
            'google_self_linked' => true,
        ]);

        $this->runBackfill();

        $fresh = $user->fresh();

        $this->assertSame('google', $fresh->auth_method);
        $this->assertFalse($fresh->is_legacy_sso);
    }

    public function test_artisan_audit_command_lists_legacy_users(): void
    {
        $legacyA = User::factory()->create();
        $legacyA->forceFill(['is_legacy_sso' => true])->save();

        $legacyB = User::factory()->create();
        $legacyB->forceFill(['is_legacy_sso' => true])->save();

        $clean = User::factory()->create();

        $this->artisan('auth:audit-legacy-users')
            ->expectsTable(
                ['Email', 'Created At', 'Last Login At', 'Self-Linked'],
                [
                    [$legacyA->email, $legacyA->created_at->format('Y-m-d H:i'), '-', 'No'],
                    [$legacyB->email, $legacyB->created_at->format('Y-m-d H:i'), '-', 'No'],
                ],
            )
            ->assertExitCode(0);

        // Listing must not modify anything.
        $this->assertTrue($legacyA->fresh()->is_active);
        $this->assertTrue($legacyB->fresh()->is_active);
        $this->assertTrue($clean->fresh()->is_active);
    }

    public function test_artisan_audit_command_suspend_flag_suspends_them(): void
    {
        $legacy = User::factory()->create();
        $legacy->forceFill(['is_legacy_sso' => true])->save();

        $clean = User::factory()->create();

        $this->artisan('auth:audit-legacy-users --suspend')
            ->assertExitCode(0);

        $this->assertFalse($legacy->fresh()->is_active);
        $this->assertTrue($clean->fresh()->is_active);
    }
}
