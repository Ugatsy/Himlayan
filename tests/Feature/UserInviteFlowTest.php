<?php

namespace Tests\Feature;

use App\Mail\UserInviteMail;
use App\Models\CemeteryCollaborator;
use App\Models\User;
use App\Models\UserInvite;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class UserInviteFlowTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_sends_invite_email_with_valid_url(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $user = $this->preAuthorizedUser();

        $response = $this->actingAs($admin)
            ->postJson("/api/users/{$user->id}/send-invite")
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('message', 'Invite sent')
            ->assertJsonStructure(['success', 'invite_url', 'expires_at', 'message']);

        $invite = UserInvite::sole();

        self::assertStringContainsString($invite->token, $response->json('invite_url'));
        self::assertNull($invite->used_at);
        self::assertNotNull($invite->expires_at);
        self::assertNotNull($invite->created_by_user_id);

        Mail::assertSent(UserInviteMail::class, function (UserInviteMail $mail) use ($user, $invite) {
            return $mail->hasTo($user->email)
                && str_contains($mail->inviteUrl, $invite->token);
        });

        $this->assertDatabaseHas('email_logs', [
            'email_type' => 'USER_INVITE',
            'recipient' => $user->email,
            'status' => 'sent',
        ]);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'USER_INVITE_SENT',
            'risk_level' => 'medium',
        ]);
    }

    public function test_user_clicks_invite_link_and_sees_password_form(): void
    {
        $user = $this->preAuthorizedUser([
            'email' => 'invitee@himlayan.test',
            'name' => 'Invitee Name',
        ]);
        $invite = $this->makeInvite($user);

        $this->get('/invite/'.$invite->token)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Auth/SetPasswordFromInvite')
                ->where('token', $invite->token)
                ->where('email', 'invitee@himlayan.test')
                ->where('name', 'Invitee Name'));
    }

    public function test_user_sets_password_and_is_logged_in(): void
    {
        $user = $this->preAuthorizedUser(['role' => 'rcc']);
        $invite = $this->makeInvite($user);

        $this->post('/invite/'.$invite->token, [
            'password' => 'Sup3rSecret!',
            'password_confirmation' => 'Sup3rSecret!',
        ])->assertRedirect(route('rcc.dashboard'));

        $this->assertAuthenticatedAs($user);

        $fresh = $user->fresh();
        self::assertTrue(Hash::check('Sup3rSecret!', $fresh->password));
        self::assertFalse($fresh->must_set_password);
        self::assertSame('password', $fresh->auth_method);
        self::assertNotNull($fresh->email_verified_at);
        self::assertNotNull($invite->fresh()->used_at);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PASSWORD_SET_FROM_INVITE',
            'risk_level' => 'medium',
        ]);
    }

    public function test_expired_invite_shows_invalid_page(): void
    {
        $invite = $this->makeInvite(
            $this->preAuthorizedUser(),
            ['expires_at' => now()->subHour()]
        );

        $this->get('/invite/'.$invite->token)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Auth/InviteInvalid')
                ->where('reason', 'expired'));
    }

    public function test_used_invite_shows_invalid_page(): void
    {
        $invite = $this->makeInvite($this->preAuthorizedUser());
        $invite->markUsed();

        $this->get('/invite/'.$invite->token)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Auth/InviteInvalid')
                ->where('reason', 'used'));
    }

    public function test_new_invite_invalidates_previous_unused_invites(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $user = $this->preAuthorizedUser();

        $this->actingAs($admin)
            ->postJson("/api/users/{$user->id}/send-invite")
            ->assertOk();

        $first = $user->invites()->sole();

        $this->actingAs($admin)
            ->postJson("/api/users/{$user->id}/send-invite")
            ->assertOk();

        $second = $user->invites()->where('id', '!=', $first->id)->sole();

        self::assertNotNull($first->fresh()->used_at, 'First invite must be invalidated');
        self::assertNull($second->fresh()->used_at, 'Second invite must be valid');
    }

    public function test_five_failed_attempts_locks_invite(): void
    {
        $invite = $this->makeInvite($this->preAuthorizedUser());

        foreach (range(1, 5) as $attempt) {
            $this->from('/invite/'.$invite->token)
                ->post('/invite/'.$invite->token, [
                    'password' => 'abc',
                    'password_confirmation' => 'abc',
                ])
                ->assertRedirect('/invite/'.$invite->token)
                ->assertSessionHasErrors('password');
        }

        $invite->refresh();
        self::assertSame(5, $invite->attempts);
        self::assertNotNull($invite->used_at);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'INVITE_LOCKED',
            'risk_level' => 'high',
        ]);

        $this->get('/invite/'.$invite->token)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Auth/InviteInvalid')
                ->where('reason', 'locked'));
    }

    public function test_revoke_marks_invites_used(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $user = $this->preAuthorizedUser();

        $this->actingAs($admin)
            ->postJson("/api/users/{$user->id}/send-invite")
            ->assertOk();

        $invite = UserInvite::sole();

        $this->actingAs($admin)
            ->deleteJson("/api/users/{$user->id}/invites")
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('revoked_count', 1);

        self::assertNotNull($invite->fresh()->used_at);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'USER_INVITE_REVOKED',
            'risk_level' => 'medium',
        ]);
    }

    public function test_admin_send_invite_rejects_user_who_already_has_password(): void
    {
        $admin = $this->admin();
        $user = User::factory()->create();

        $this->actingAs($admin)
            ->postJson("/api/users/{$user->id}/send-invite")
            ->assertStatus(409)
            ->assertJsonPath('error', 'User already has a password');

        $this->assertDatabaseCount('user_invites', 0);
    }

    public function test_super_admin_invite_expires_in_one_hour(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $superAdmin = User::factory()->create([
            'role' => 'super_admin',
            'password' => null,
            'email' => 'super.invitee@example.com',
        ]);

        $this->actingAs($admin)
            ->postJson("/api/users/{$superAdmin->id}/send-invite")
            ->assertOk();

        $invite = UserInvite::sole();

        self::assertTrue(
            $invite->expires_at->between(now()->addMinutes(59), now()->addMinutes(61)),
            'Super Admin invites must expire in one hour'
        );
    }

    public function test_mail_failure_still_returns_invite_url(): void
    {
        $admin = $this->admin();
        $user = $this->preAuthorizedUser();

        Mail::shouldReceive('to')->andThrow(new \RuntimeException('SMTP down'));

        $response = $this->actingAs($admin)
            ->postJson("/api/users/{$user->id}/send-invite")
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonStructure(['success', 'invite_url', 'expires_at', 'message']);

        $invite = UserInvite::sole();

        self::assertStringContainsString($invite->token, $response->json('invite_url'));

        $this->assertDatabaseHas('email_logs', [
            'email_type' => 'USER_INVITE',
            'recipient' => $user->email,
            'status' => 'failed',
            'error_message' => 'SMTP down',
        ]);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'USER_INVITE_MAIL_FAILED',
        ]);
    }

    public function test_legacy_collab_invite_redirects_to_engineer_path(): void
    {
        $token = Str::random(40);

        CemeteryCollaborator::create([
            'cemetery_id' => 'cem-test-1',
            'token' => $token,
            'inviter_id' => 'system',
            'email' => null,
            'role' => CemeteryCollaborator::ROLE_EDITOR,
            'status' => CemeteryCollaborator::STATUS_PENDING,
            'expires_at' => now()->addDays(7),
        ]);

        $this->get('/invite/'.$token)
            ->assertRedirect('/engineer/invite/'.$token, 301);
    }

    public function test_password_invite_still_works_at_root_invite_path(): void
    {
        $user = $this->preAuthorizedUser(['email' => 'fallthrough@himlayan.test']);
        $invite = $this->makeInvite($user);

        $this->get('/invite/'.$invite->token)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Auth/SetPasswordFromInvite')
                ->where('token', $invite->token)
                ->where('email', 'fallthrough@himlayan.test'));
    }

    private function admin(): User
    {
        return User::factory()->create(['role' => 'super_admin']);
    }

    private function preAuthorizedUser(array $overrides = []): User
    {
        return User::factory()->create(array_merge([
            'role' => 'rcc',
            'password' => null,
            'auth_method' => 'password',
            'must_set_password' => true,
        ], $overrides));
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
