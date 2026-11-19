<?php

namespace Tests\Feature\Auth;

use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Public self-registration was removed — admin provisioning via
 * POST /api/users is the only account-creation path.
 */
class RegistrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_register_screen_is_not_available(): void
    {
        $this->get('/register')->assertNotFound();
    }

    public function test_register_post_is_not_available(): void
    {
        $this->post('/register', [
            'name' => 'Test User',
            'email' => 'test@example.com',
            'password' => 'password',
            'password_confirmation' => 'password',
        ])->assertNotFound();

        $this->assertGuest();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_guests_cannot_create_users(): void
    {
        $this->postJson('/api/users', [
            'full_name' => 'Sneaky Guest',
            'email' => 'sneaky@example.com',
            'role' => 'super_admin',
            'password' => 'sneaky-password',
        ])->assertUnauthorized();

        $this->assertDatabaseCount('users', 0);
    }

    public function test_non_super_admins_cannot_create_users(): void
    {
        $cemeteryAdmin = User::factory()->create(['role' => 'cemetery_admin']);

        $this->actingAs($cemeteryAdmin)
            ->postJson('/api/users', [
                'full_name' => 'Cemetery Admin Attempt',
                'email' => 'cemetery-admin.attempt@example.com',
                'role' => 'cemetery_admin',
                'password' => 'cemetery-admin-password',
            ])
            ->assertForbidden();

        $this->assertDatabaseCount('users', 1);
    }

    public function test_super_admin_pre_authorizes_google_user_without_password(): void
    {
        $admin = User::factory()->create(['role' => 'super_admin']);

        $this->actingAs($admin)
            ->postJson('/api/users', [
                'full_name' => 'Provisioned Staff',
                'email' => 'provisioned@example.com',
                'role' => 'cemetery_admin',
                'auth_method' => 'google',
            ])
            ->assertCreated()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.has_password', false)
            ->assertJsonPath('data.google_linked', false)
            ->assertJsonPath('data.must_set_password', false)
            ->assertJsonPath('data.invite_sent', false);

        $this->assertDatabaseHas('users', [
            'email' => 'provisioned@example.com',
            'role' => 'cemetery_admin',
            'password' => null,
            'must_set_password' => false,
            'authorized_by_user_id' => $admin->id,
        ]);

        self::assertNotNull(User::where('email', 'provisioned@example.com')->first()->authorized_at);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'USER_PRE_AUTHORIZED',
            'user_email' => $admin->email,
        ]);
    }

    public function test_super_admin_pre_authorizes_password_user_and_sends_invite(): void
    {
        \Illuminate\Support\Facades\Mail::fake();
        $admin = User::factory()->create(['role' => 'super_admin']);

        $this->actingAs($admin)
            ->postJson('/api/users', [
                'full_name' => 'Invite Staff',
                'email' => 'invite.staff@example.com',
                'role' => 'engineer',
                'auth_method' => 'password',
            ])
            ->assertCreated()
            ->assertJsonPath('data.has_password', false)
            ->assertJsonPath('data.must_set_password', true)
            ->assertJsonPath('data.invite_sent', true);

        $this->assertDatabaseHas('users', [
            'email' => 'invite.staff@example.com',
            'password' => null,
            'must_set_password' => true,
            'authorized_by_user_id' => $admin->id,
        ]);

        $this->assertDatabaseCount('user_invites', 1);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'USER_INVITE_SENT',
            'user_email' => $admin->email,
        ]);
    }

    public function test_super_admin_create_requires_auth_method(): void
    {
        $admin = User::factory()->create(['role' => 'super_admin']);

        $this->actingAs($admin)
            ->postJson('/api/users', [
                'full_name' => 'No Auth Method',
                'email' => 'noauthmethod@example.com',
                'role' => 'cemetery_admin',
            ])
            ->assertJsonValidationErrors(['auth_method']);

        $this->assertDatabaseMissing('users', ['email' => 'noauthmethod@example.com']);
    }

    public function test_update_persists_title_department_and_phone(): void
    {
        $admin = User::factory()->create(['role' => 'super_admin']);
        $staff = User::factory()->create([
            'role' => 'cemetery_admin',
            'email' => 'profile.fields@example.com',
            'title' => 'Recorder',
            'department' => 'Cemetery Admin',
            'phone' => '09171234567',
        ]);

        $this->actingAs($admin)
            ->putJson('/api/users/'.$staff->id, [
                'name' => $staff->name,
                'email' => $staff->email,
                'role' => $staff->role,
                'title' => 'Senior Recorder',
                'department' => 'Records',
                'phone' => '09987654321',
            ])
            ->assertOk()
            ->assertJsonPath('data.title', 'Senior Recorder')
            ->assertJsonPath('data.department', 'Records')
            ->assertJsonPath('data.phone', '09987654321');

        // Omitting the fields on a later update must not wipe them.
        $this->actingAs($admin)
            ->putJson('/api/users/'.$staff->id, [
                'name' => 'Renamed Staff',
                'email' => $staff->email,
                'role' => $staff->role,
            ])
            ->assertOk();

        $this->assertDatabaseHas('users', [
            'id' => $staff->id,
            'title' => 'Senior Recorder',
            'department' => 'Records',
            'phone' => '09987654321',
        ]);
    }

    public function test_update_rejects_password_field(): void
    {
        $admin = User::factory()->create(['role' => 'super_admin']);
        $staff = User::factory()->create([
            'role' => 'cemetery_admin',
            'email' => 'profile.change@example.com',
            'password' => 'OriginalPass1!',
        ]);

        $this->actingAs($admin)
            ->putJson('/api/users/'.$staff->id, [
                'name' => $staff->name,
                'email' => $staff->email,
                'role' => $staff->role,
                'password' => 'HijackedPass1!',
            ])
            ->assertStatus(422)
            ->assertJsonPath('error', 'Password changes must be done by the user in their profile.');

        self::assertTrue(\Illuminate\Support\Facades\Hash::check('OriginalPass1!', $staff->fresh()->password));
    }

    public function test_update_email_change_resets_verification_and_password_flag(): void
    {
        $admin = User::factory()->create(['role' => 'super_admin']);
        $staff = User::factory()->create([
            'role' => 'cemetery_admin',
            'email' => 'old.address@example.com',
        ]);
        $staff->forceFill(['email_verified_at' => now(), 'must_set_password' => false])->save();

        $this->actingAs($admin)
            ->putJson('/api/users/'.$staff->id, [
                'name' => $staff->name,
                'email' => 'new.address@example.com',
                'role' => $staff->role,
            ])
            ->assertOk();

        $this->assertDatabaseHas('users', [
            'id' => $staff->id,
            'email' => 'new.address@example.com',
            'must_set_password' => true,
            'email_verified_at' => null,
        ]);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'USER_EMAIL_CHANGED',
            'risk_level' => 'high',
        ]);
    }

    public function test_user_list_hides_oauth_internals_and_exposes_flags(): void
    {
        $admin = User::factory()->create(['role' => 'super_admin']);
        $linked = User::factory()->create(['email' => 'linked@example.com']);
        $linked->socialAccounts()->create([
            'provider' => 'google',
            'provider_id' => 'gid-1',
        ]);

        $data = $this->actingAs($admin)
            ->getJson('/api/users')
            ->assertOk()
            ->json('data');

        $linkedPayload = collect($data)->firstWhere('email', 'linked@example.com');

        self::assertNotNull($linkedPayload);
        self::assertTrue($linkedPayload['google_linked']);
        self::assertTrue($linkedPayload['has_password']);
        self::assertArrayNotHasKey('social_accounts', $linkedPayload);
        self::assertArrayNotHasKey('password', $linkedPayload);
    }

    public function test_suspend_and_reactivate_are_audited_and_revoke_sessions(): void
    {
        $admin = User::factory()->create(['role' => 'super_admin']);
        $cemeteryAdmin = User::factory()->create(['role' => 'cemetery_admin', 'email' => 'suspend.audit@example.com']);

        $this->actingAs($admin)
            ->postJson('/api/users/'.$cemeteryAdmin->id.'/suspend')
            ->assertOk();

        $this->assertDatabaseHas('users', ['id' => $cemeteryAdmin->id, 'is_active' => false]);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'ACCOUNT_SUSPENDED',
            'description' => 'Super Admin suspended account suspend.audit@example.com (cemetery_admin)',
        ]);

        // The suspended user's open session row is gone.
        self::assertSame(0, \Illuminate\Support\Facades\DB::table('sessions')->where('user_id', $cemeteryAdmin->id)->count());

        $this->actingAs($admin)
            ->postJson('/api/users/'.$cemeteryAdmin->id.'/reactivate')
            ->assertOk();

        $this->assertDatabaseHas('users', ['id' => $cemeteryAdmin->id, 'is_active' => true]);
        $this->assertDatabaseHas('activity_logs', ['action' => 'ACCOUNT_REACTIVATED']);

        // No OAuth tokens or secrets ever land in the audit trail.
        self::assertSame(
            0,
            ActivityLog::where('description', 'like', '%client_secret%')
                ->orWhere('description', 'like', '%access_token%')
                ->count()
        );
    }
}
