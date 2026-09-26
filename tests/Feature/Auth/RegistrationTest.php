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
        $rcc = User::factory()->create(['role' => 'rcc']);

        $this->actingAs($rcc)
            ->postJson('/api/users', [
                'full_name' => 'RCC Attempt',
                'email' => 'rcc.attempt@example.com',
                'role' => 'rcc',
                'password' => 'rcc-password',
            ])
            ->assertForbidden();

        $this->assertDatabaseCount('users', 1);
    }

    public function test_super_admin_creates_user_with_required_password_and_audits_it(): void
    {
        $admin = User::factory()->create(['role' => 'super_admin']);

        $this->actingAs($admin)
            ->postJson('/api/users', [
                'full_name' => 'Provisioned Staff',
                'email' => 'provisioned@example.com',
                'role' => 'rcc',
                'password' => 'Str0ngPass!',
            ])
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.has_password', true)
            ->assertJsonPath('data.google_linked', false);

        $this->assertDatabaseHas('users', [
            'email' => 'provisioned@example.com',
            'role' => 'rcc',
        ]);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'ACCOUNT_CREATED',
            'user_email' => $admin->email,
        ]);
    }

    public function test_super_admin_cannot_create_user_without_password(): void
    {
        $admin = User::factory()->create(['role' => 'super_admin']);

        $this->actingAs($admin)
            ->postJson('/api/users', [
                'full_name' => 'No Password',
                'email' => 'nopass@example.com',
                'role' => 'rcc',
            ])
            ->assertJsonValidationErrors(['password']);

        $this->assertDatabaseMissing('users', ['email' => 'nopass@example.com']);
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
        $rcc = User::factory()->create(['role' => 'rcc', 'email' => 'suspend.audit@example.com']);

        $this->actingAs($admin)
            ->postJson('/api/users/'.$rcc->id.'/suspend')
            ->assertOk();

        $this->assertDatabaseHas('users', ['id' => $rcc->id, 'is_active' => false]);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'ACCOUNT_SUSPENDED',
            'description' => 'Super Admin suspended account suspend.audit@example.com (rcc)',
        ]);

        // The suspended user's open session row is gone.
        self::assertSame(0, \Illuminate\Support\Facades\DB::table('sessions')->where('user_id', $rcc->id)->count());

        $this->actingAs($admin)
            ->postJson('/api/users/'.$rcc->id.'/reactivate')
            ->assertOk();

        $this->assertDatabaseHas('users', ['id' => $rcc->id, 'is_active' => true]);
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
