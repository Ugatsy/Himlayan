<?php

namespace Tests\Feature;

use App\Models\SocialAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\InvalidStateException;
use Laravel\Socialite\Two\User as SocialiteUser;
use Tests\TestCase;

class LinkGoogleAccountTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
            // The login callback is the ONLY registered redirect by default; the
            // link flow must override it rather than reuse this one.
            'services.google.redirect' => 'http://localhost/auth/google/callback',
            'services.google.link_redirect' => null,
        ]);
    }

    public function test_link_redirect_targets_the_link_callback_not_the_login_callback(): void
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user)->get('/auth/google/link');

        $location = (string) $response->headers->get('Location');

        $response->assertRedirect();
        self::assertStringStartsWith('https://accounts.google.com/', $location);
        self::assertStringContainsString(
            'redirect_uri='.urlencode(route('google.link.callback')),
            $location
        );
        self::assertStringNotContainsString(
            urlencode((string) config('services.google.redirect')),
            $location
        );
        self::assertStringContainsString('prompt=select_account', $location);
    }

    public function test_link_redirect_honours_an_explicit_link_redirect_uri(): void
    {
        config(['services.google.link_redirect' => 'https://himlayan.test/auth/google/link/callback']);

        $user = User::factory()->create();

        $response = $this->actingAs($user)->get('/auth/google/link');

        $location = (string) $response->headers->get('Location');

        $response->assertRedirect();
        self::assertStringContainsString(
            'redirect_uri='.urlencode('https://himlayan.test/auth/google/link/callback'),
            $location
        );
    }

    public function test_authenticated_user_can_link_google(): void
    {
        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'password',
            'email_verified_at' => null,
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-link-1',
            'email' => 'alice@himlayan.test',
        ]));

        $response = $this->actingAs($user)
            ->withSession(['google_intent' => 'link'])
            ->get('/auth/google/link/callback');

        $response->assertRedirect('/profile');
        $response->assertSessionHas('status', 'Google account linked.');

        $this->assertDatabaseHas('social_accounts', [
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'google-uid-link-1',
            'google_self_linked' => true,
        ]);
        self::assertSame(1, SocialAccount::count());

        $fresh = $user->fresh();
        self::assertSame('both', $fresh->auth_method);
        self::assertNotNull($fresh->email_verified_at);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'GOOGLE_ACCOUNT_LINKED',
            'risk_level' => 'medium',
        ]);
    }

    public function test_link_fails_when_google_email_differs_from_account_email(): void
    {
        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'password',
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-mismatch',
            'email' => 'intruder@other.test',
        ]));

        $response = $this->actingAs($user)
            ->withSession(['google_intent' => 'link'])
            ->get('/auth/google/link/callback');

        $response->assertRedirect('/profile');
        $response->assertSessionHasErrors([
            'google_link' => 'This Google account uses a different email. Use an account matching alice@himlayan.test.',
        ]);

        $this->assertDatabaseCount('social_accounts', 0);
        self::assertSame('password', $user->fresh()->auth_method);
    }

    public function test_link_when_already_linked_shows_info(): void
    {
        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'password',
        ]);

        SocialAccount::create([
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'google-uid-existing',
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-existing',
            'email' => 'alice@himlayan.test',
        ]));

        $response = $this->actingAs($user)
            ->withSession(['google_intent' => 'link'])
            ->get('/auth/google/link/callback');

        $response->assertRedirect('/profile');
        $response->assertSessionHas('status', 'Google is already linked to your account.');

        self::assertSame(1, SocialAccount::count());
        self::assertSame('password', $user->fresh()->auth_method);
    }

    public function test_link_when_google_account_belongs_to_another_user(): void
    {
        $owner = User::factory()->create();

        SocialAccount::create([
            'user_id' => $owner->id,
            'provider' => 'google',
            'provider_id' => 'google-uid-owner',
        ]);

        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'password',
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-owner',
            'email' => 'alice@himlayan.test',
        ]));

        $response = $this->actingAs($user)
            ->withSession(['google_intent' => 'link'])
            ->get('/auth/google/link/callback');

        $response->assertRedirect('/profile');
        $response->assertSessionHasErrors([
            'google_link' => 'This Google account is already linked to another user.',
        ]);

        self::assertSame(1, SocialAccount::count());
        self::assertSame('password', $user->fresh()->auth_method);
        self::assertNotNull($owner->fresh()->socialAccounts()->where('provider', 'google')->first());
    }

    public function test_unlink_fails_when_user_has_no_password(): void
    {
        $user = User::factory()->create([
            'password' => null,
            'auth_method' => 'google',
        ]);

        SocialAccount::create([
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'google-uid-nopass',
        ]);

        $response = $this->actingAs($user)->delete('/auth/google/unlink');

        $response->assertRedirect('/profile');
        $response->assertSessionHasErrors([
            'google_link' => "You can't unlink Google because you don't have a password set. Set a password first.",
        ]);

        $this->assertDatabaseCount('social_accounts', 1);
        self::assertSame('google', $user->fresh()->auth_method);
    }

    public function test_unlink_succeeds_when_user_has_password(): void
    {
        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'both',
        ]);

        SocialAccount::create([
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'google-uid-unlink',
        ]);

        $response = $this->actingAs($user)->delete('/auth/google/unlink');

        $response->assertRedirect('/profile');
        $response->assertSessionHas('status', 'Google account unlinked.');

        $this->assertDatabaseCount('social_accounts', 0);
        self::assertSame('password', $user->fresh()->auth_method);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'GOOGLE_ACCOUNT_UNLINKED',
            'risk_level' => 'medium',
        ]);
    }

    public function test_link_callback_rejects_without_intent_session(): void
    {
        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
        ]);

        Socialite::fake('google', $this->googleProfile([
            'email' => 'alice@himlayan.test',
        ]));

        $response = $this->actingAs($user)->get('/auth/google/link/callback');

        $response->assertStatus(403);

        $this->assertDatabaseCount('social_accounts', 0);
    }

    public function test_link_redirect_fails_gracefully_when_oauth_not_configured(): void
    {
        config([
            'services.google.client_id' => null,
            'services.google.client_secret' => null,
        ]);

        $user = User::factory()->create();

        $response = $this->actingAs($user)->get('/auth/google/link');

        $response->assertRedirect('/profile');
        $response->assertSessionHasErrors([
            'google_link' => "Google sign-in isn't configured. Contact an administrator.",
        ]);
        $this->assertDatabaseCount('social_accounts', 0);
    }

    public function test_link_callback_handles_socialite_exception(): void
    {
        Socialite::fake('google', function (): SocialiteUser {
            throw new InvalidStateException('Invalid state.');
        });

        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
        ]);

        $response = $this->actingAs($user)
            ->withSession(['google_intent' => 'link'])
            ->get('/auth/google/link/callback');

        $response->assertRedirect('/profile');
        $response->assertSessionHasErrors([
            'google_link' => 'Google link failed. Please try again.',
        ]);
        $this->assertDatabaseCount('social_accounts', 0);
        self::assertNotNull($user->fresh());
    }

    public function test_link_cleans_up_orphaned_social_account(): void
    {
        SocialAccount::create([
            'user_id' => 'usr-ghost-deleted',
            'provider' => 'google',
            'provider_id' => 'google-uid-orphan',
        ]);

        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'password',
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-orphan',
            'email' => 'alice@himlayan.test',
        ]));

        $response = $this->actingAs($user)
            ->withSession(['google_intent' => 'link'])
            ->get('/auth/google/link/callback');

        $response->assertRedirect('/profile');
        $response->assertSessionHas('status', 'Google account linked.');

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'GOOGLE_LINK_ORPHAN_CLEANED',
            'risk_level' => 'low',
        ]);

        $this->assertDatabaseHas('social_accounts', [
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'google-uid-orphan',
        ]);
        self::assertSame(1, SocialAccount::count());
        self::assertSame('both', $user->fresh()->auth_method);
    }

    /**
     * Build a Socialite user the way Google's provider would map it.
     *
     * @param  array<string, mixed>  $overrides
     */
    private function googleProfile(array $overrides = []): SocialiteUser
    {
        $raw = array_merge([
            'sub' => 'google-uid-123',
            'name' => 'Google User',
            'email' => 'google.user@example.com',
            'email_verified' => true,
            'picture' => 'https://example.com/avatar.png',
        ], $overrides);

        $user = new SocialiteUser;
        $user->setRaw($raw);
        $user->map([
            'id' => $raw['sub'],
            'name' => $raw['name'],
            'email' => $raw['email'],
            'avatar' => $raw['picture'],
        ]);

        return $user;
    }
}
