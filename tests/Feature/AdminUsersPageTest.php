<?php

namespace Tests\Feature;

use App\Mail\UserInviteMail;
use App\Models\User;
use App\Models\UserInvite;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Admin Users UI contract: /admin/users renders, and /api/users carries the
 * per-user auth/invite flags the table needs (auth_method, must_set_password,
 * has_password, google_linked, has_pending_invite) plus the invite_sent
 * response field the create/resend toasts depend on.
 */
class AdminUsersPageTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_users_page_renders_with_auth_method_props(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)
            ->get('/admin/users')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('Admin/UsersPage'));

        $user = User::factory()->create([
            'role' => 'cemetery_admin',
            'password' => null,
            'auth_method' => 'password',
            'must_set_password' => true,
            'email_verified_at' => null,
        ]);

        $payload = collect(
            $this->actingAs($admin)->getJson('/api/users')->assertOk()->json('data')
        )->firstWhere('id', $user->id);

        self::assertNotNull($payload);
        self::assertSame('password', $payload['auth_method']);
        self::assertTrue($payload['must_set_password']);
        self::assertFalse($payload['has_password']);
        self::assertFalse($payload['google_linked']);
        self::assertNull($payload['email_verified_at']);
        self::assertFalse($payload['has_pending_invite']);
        self::assertArrayNotHasKey('password', $payload);
        self::assertArrayNotHasKey('social_accounts', $payload);
    }

    public function test_admin_users_page_shows_pending_invite_flag(): void
    {
        $admin = $this->admin();
        $user = User::factory()->create([
            'role' => 'cemetery_admin',
            'password' => null,
            'auth_method' => 'password',
        ]);
        $invite = $this->makeInvite($user);

        self::assertTrue($this->flagFor($admin, $user->id)['has_pending_invite']);

        // A revoked (marked used) invite stops being "pending".
        $this->actingAs($admin)
            ->deleteJson("/api/users/{$user->id}/invites")
            ->assertOk();

        self::assertNotNull($invite->fresh()->used_at);
        self::assertFalse($this->flagFor($admin, $user->id)['has_pending_invite']);
    }

    public function test_send_invite_endpoint_returns_invite_sent_true_on_success(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $user = $this->preAuthorizedUser();

        $this->actingAs($admin)
            ->postJson("/api/users/{$user->id}/send-invite")
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('invite_sent', true)
            ->assertJsonPath('message', 'Invite sent');

        Mail::assertSent(UserInviteMail::class);
    }

    public function test_send_invite_endpoint_returns_invite_sent_false_on_mail_failure(): void
    {
        $admin = $this->admin();
        $user = $this->preAuthorizedUser();

        Mail::shouldReceive('to')->andThrow(new \RuntimeException('SMTP down'));

        $this->actingAs($admin)
            ->postJson("/api/users/{$user->id}/send-invite")
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('invite_sent', false)
            ->assertJsonStructure(['success', 'invite_sent', 'invite_url', 'expires_at', 'message']);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'USER_INVITE_MAIL_FAILED',
        ]);
    }

    public function test_revoke_invites_endpoint_works(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $user = $this->preAuthorizedUser();

        $this->actingAs($admin)
            ->postJson("/api/users/{$user->id}/send-invite")
            ->assertOk()
            ->assertJsonPath('invite_sent', true);

        self::assertTrue($this->flagFor($admin, $user->id)['has_pending_invite']);

        $this->actingAs($admin)
            ->deleteJson("/api/users/{$user->id}/invites")
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('revoked_count', 1);

        self::assertFalse($this->flagFor($admin, $user->id)['has_pending_invite']);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'USER_INVITE_REVOKED',
            'risk_level' => 'medium',
        ]);
    }

    public function test_users_index_paginates_and_carries_whole_table_counts(): void
    {
        $admin = $this->admin();
        User::factory()->count(11)->create(['role' => 'cemetery_admin']);

        $page1 = $this->actingAs($admin)
            ->getJson('/api/users?page=1&per_page=10')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('pagination.page', 1)
            ->assertJsonPath('pagination.perPage', 10)
            ->assertJsonPath('pagination.total', 12)
            ->assertJsonPath('pagination.totalPages', 2)
            ->assertJsonPath('counts.total', 12)
            ->assertJsonPath('counts.active', 12)
            ->assertJsonPath('counts.suspended', 0)
            ->assertJsonPath('counts.pendingFirstLogin', 0)
            ->assertJsonPath('counts.outstandingInvites', 0);

        self::assertCount(10, $page1->json('data'));

        $page2 = $this->actingAs($admin)
            ->getJson('/api/users?page=2&per_page=10')
            ->assertOk()
            ->assertJsonPath('pagination.page', 2)
            ->assertJsonPath('pagination.total', 12);

        self::assertCount(2, $page2->json('data'));

        // Newest-first: both pages together are the whole roster, no dupes.
        $ids = array_merge(
            array_column($page1->json('data'), 'id'),
            array_column($page2->json('data'), 'id'),
        );
        self::assertCount(12, array_unique($ids));

        // Omitting `page` keeps the legacy full-listing shape for older consumers.
        $legacy = $this->actingAs($admin)
            ->getJson('/api/users')
            ->assertOk()
            ->assertJsonPath('success', true);

        self::assertCount(12, $legacy->json('data'));
        self::assertArrayNotHasKey('pagination', $legacy->json());
    }

    private function admin(): User
    {
        return User::factory()->create(['role' => 'super_admin']);
    }

    private function preAuthorizedUser(array $overrides = []): User
    {
        return User::factory()->create(array_merge([
            'role' => 'cemetery_admin',
            'password' => null,
            'auth_method' => 'password',
            'must_set_password' => true,
        ], $overrides));
    }

    /**
     * Fetch one user's presented payload from the users index.
     *
     * @return array<string, mixed>
     */
    private function flagFor(User $admin, string $userId): array
    {
        $data = $this->actingAs($admin)->getJson('/api/users')->assertOk()->json('data');

        return collect($data)->firstWhere('id', $userId) ?? [];
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function makeInvite(User $user, array $overrides = []): UserInvite
    {
        return UserInvite::create(array_merge([
            'id' => 'uin-'.Str::ulid(),
            'user_id' => $user->id,
            'token' => Str::random(64),
            'expires_at' => now()->addHours(24),
            'created_by_user_id' => null,
        ], $overrides));
    }
}
