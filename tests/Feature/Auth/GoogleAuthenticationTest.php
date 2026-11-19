<?php

namespace Tests\Feature\Auth;

use App\Models\ActivityLog;
use App\Models\SocialAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\InvalidStateException;
use Laravel\Socialite\Two\User as SocialiteUser;
use Tests\TestCase;

class GoogleAuthenticationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
            'services.google.redirect' => 'http://localhost/auth/google/callback',
        ]);
    }

    public function test_login_screen_exposes_the_google_sign_in_flag(): void
    {
        $response = $this->get('/login');

        $response->assertOk();
        $response->assertInertia(
            fn (Assert $page) => $page->component('Auth/Login')->where('googleAuthEnabled', true)
        );
    }

    public function test_google_redirect_sends_the_user_to_google_with_a_state(): void
    {
        $response = $this->get('/auth/google');

        $location = (string) $response->headers->get('Location');

        $response->assertRedirect();
        self::assertStringStartsWith('https://accounts.google.com/', $location);
        self::assertStringContainsString('client_id=test-client-id', $location);
        self::assertStringContainsString('response_type=code', $location);
        self::assertStringContainsString(
            'redirect_uri='.urlencode('http://localhost/auth/google/callback'),
            $location
        );
        $response->assertSessionHas('state');
    }

    public function test_google_redirect_normalises_a_repeated_slash_from_app_url(): void
    {
        // APP_URL ending in "/" plus "/auth/google/callback" is the common
        // misconfiguration; Google matches redirect URIs exactly, so the
        // doubled slash would break an otherwise correct registration.
        config(['services.google.redirect' => 'http://127.0.0.1:8000//auth/google/callback']);

        $response = $this->get('/auth/google');

        $location = (string) $response->headers->get('Location');

        self::assertStringContainsString(
            'redirect_uri='.urlencode('http://127.0.0.1:8000/auth/google/callback'),
            $location
        );
        self::assertStringNotContainsString('8000%2F%2Fauth', $location);
    }

    public function test_google_redirect_fails_gracefully_when_oauth_is_not_configured(): void
    {
        config([
            'services.google.client_id' => null,
            'services.google.client_secret' => null,
        ]);

        $response = $this->get('/auth/google');

        $response->assertRedirect(route('login'));
        $response->assertSessionHasErrors('email');
        $this->assertGuest();
    }

    public function test_cancelled_authorization_redirects_to_login_with_an_error(): void
    {
        $response = $this->get('/auth/google/callback?error=access_denied&error_description=User+denied+access');

        $response->assertRedirect(route('login'));
        $response->assertSessionHasErrors(['email' => 'Google sign-in was cancelled.']);
        $this->assertGuest();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_invalid_oauth_state_is_rejected(): void
    {
        Socialite::fake('google', function (): SocialiteUser {
            throw new InvalidStateException('Invalid state.');
        });

        $response = $this->get('/auth/google/callback?state=stale&code=abc');

        $response->assertRedirect(route('login'));
        $response->assertSessionHasErrors('email');
        $this->assertGuest();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_existing_password_user_is_linked_and_can_still_use_password_login(): void
    {
        $user = User::factory()->create(['email' => 'linked@example.com']);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-123',
            'email' => 'linked@example.com',
        ]));

        $response = $this->get('/auth/google/callback');

        $response->assertRedirect(route('cemetery-admin.dashboard', absolute: false));
        $this->assertAuthenticatedAs($user);

        $this->assertDatabaseHas('social_accounts', [
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'google-uid-123',
        ]);
        self::assertSame(1, SocialAccount::count());
        self::assertNotNull($user->fresh()->password);

        $this->post('/logout');

        $this->post('/login', [
            'email' => 'linked@example.com',
            'password' => 'password',
        ])->assertRedirect(route('cemetery-admin.dashboard', absolute: false));

        $this->assertAuthenticatedAs($user);
    }

    public function test_google_callback_rejects_unknown_email_creates_no_user(): void
    {
        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-new',
            'email' => 'fresh.google@example.com',
            'name' => 'Fresh Google',
            'email_verified' => true,
        ]));

        $response = $this->get('/auth/google/callback');

        $response->assertRedirect(route('login'));
        $response->assertSessionHasErrors('email');
        self::assertSame(
            "Your email isn't authorized to use this system. Please contact an administrator to be added.",
            session('errors')->getBag('default')->first('email')
        );
        $this->assertGuest();

        // No account, no identity link, no session — only an audit record.
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('social_accounts', 0);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'SSO_REJECTED_UNAUTHORIZED',
            'risk_level' => 'medium',
        ]);
        self::assertStringContainsString(
            'fresh.google@example.com',
            ActivityLog::where('action', 'SSO_REJECTED_UNAUTHORIZED')->value('description')
        );
    }

    public function test_google_callback_links_existing_user_by_email(): void
    {
        $user = User::factory()->create([
            'email' => 'link.by.email@example.com',
            'auth_method' => 'password',
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-link-by-email',
            'email' => 'link.by.email@example.com',
        ]));

        $this->get('/auth/google/callback')
            ->assertRedirect(route('cemetery-admin.dashboard', absolute: false));

        $this->assertAuthenticatedAs($user);

        $this->assertDatabaseHas('social_accounts', [
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'google-uid-link-by-email',
            'google_self_linked' => false,
        ]);

        $fresh = $user->fresh();
        self::assertSame('both', $fresh->auth_method);
        self::assertNotNull($fresh->last_login_at);
        self::assertNotNull($fresh->email_verified_at);
    }

    public function test_google_callback_existing_link_logs_in(): void
    {
        $user = User::factory()->create(['email' => 'returning.link@example.com']);
        $user->socialAccounts()->create([
            'provider' => 'google',
            'provider_id' => 'google-uid-returning',
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-returning',
            'email' => 'returning.link@example.com',
        ]));

        $this->get('/auth/google/callback')
            ->assertRedirect(route('cemetery-admin.dashboard', absolute: false));

        $this->assertAuthenticatedAs($user);
        self::assertSame(1, SocialAccount::count());
        self::assertNotNull($user->fresh()->last_login_at);
    }

    public function test_unverified_google_email_is_rejected(): void
    {
        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-unverified',
            'email' => 'unverified@example.com',
            'email_verified' => false,
        ]));

        $this->get('/auth/google/callback')
            ->assertRedirect(route('login'))
            ->assertSessionHasErrors('email');

        $this->assertGuest();
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'GOOGLE_LOGIN_REJECTED',
            'risk_level' => null,
        ]);
    }

    public function test_google_sign_in_matches_existing_users_case_insensitively_and_audits_success(): void
    {
        $user = User::factory()->create(['email' => 'case.match@example.com']);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-case',
            'email' => 'CASE.Match@example.com',
        ]));

        $this->get('/auth/google/callback')
            ->assertRedirect(route('cemetery-admin.dashboard', absolute: false));

        $this->assertAuthenticatedAs($user);
        self::assertNotNull($user->fresh()->last_login_at);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'GOOGLE_LOGIN_SUCCESS',
            'user_email' => 'case.match@example.com',
        ]);
    }

    public function test_verified_google_email_marks_an_existing_unverified_user_verified(): void
    {
        $user = User::factory()->unverified()->create(['email' => 'needs.verify@example.com']);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-verify',
            'email' => 'needs.verify@example.com',
        ]));

        $this->get('/auth/google/callback')
            ->assertRedirect(route('cemetery-admin.dashboard', absolute: false));

        self::assertNotNull($user->fresh()->email_verified_at);
        $this->assertAuthenticatedAs($user);
    }

    public function test_already_linked_google_account_signs_in_without_duplicate_rows(): void
    {
        $user = User::factory()->create(['email' => 'returning@example.com']);
        $user->socialAccounts()->create([
            'provider' => 'google',
            'provider_id' => 'google-uid-123',
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-123',
            'email' => 'returning@example.com',
        ]));

        $this->get('/auth/google/callback')
            ->assertRedirect(route('cemetery-admin.dashboard', absolute: false));

        $this->assertAuthenticatedAs($user);
        self::assertSame(1, SocialAccount::count());
    }

    public function test_email_already_linked_to_a_different_google_account_is_rejected(): void
    {
        $user = User::factory()->create(['email' => 'conflict@example.com']);
        $user->socialAccounts()->create([
            'provider' => 'google',
            'provider_id' => 'google-uid-other',
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-new',
            'email' => 'conflict@example.com',
        ]));

        $response = $this->get('/auth/google/callback');

        $response->assertRedirect(route('login'));
        $response->assertSessionHasErrors('email');
        $this->assertGuest();
        self::assertSame(1, SocialAccount::count());
        self::assertSame('google-uid-other', $user->socialAccounts()->first()->provider_id);
    }

    public function test_suspended_user_cannot_sign_in_via_google(): void
    {
        User::factory()->create([
            'email' => 'suspended@example.com',
            'is_active' => false,
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-suspended',
            'email' => 'suspended@example.com',
        ]));

        $response = $this->get('/auth/google/callback');

        $response->assertRedirect('/login');
        $response->assertSessionHasErrors([
            'email' => 'Your account has been suspended. Please talk to the administrator.',
        ]);
        $this->assertGuest();
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'GOOGLE_LOGIN_INACTIVE_USER',
            'risk_level' => 'high',
        ]);
    }

    public function test_google_login_redirects_an_engineer_to_the_engineer_home(): void
    {
        $user = User::factory()->create([
            'email' => 'engineer.google@example.com',
            'role' => User::ROLE_ENGINEER,
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-engineer',
            'email' => 'engineer.google@example.com',
        ]));

        $this->get('/auth/google/callback')
            ->assertRedirect(route('engineer.home', absolute: false));

        $this->assertAuthenticatedAs($user);
    }

    public function test_google_login_lands_a_super_admin_on_the_admin_dashboard(): void
    {
        $user = User::factory()->create([
            'email' => 'super.admin.google@example.com',
            'role' => User::ROLE_SUPER_ADMIN,
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-super-admin',
            'email' => 'super.admin.google@example.com',
        ]));

        // /dashboard role-dispatches super_admins to /admin/dashboard.
        $this->followingRedirects()
            ->get('/auth/google/callback')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('Admin/DashboardPage'));

        $this->assertAuthenticatedAs($user);
    }

    public function test_google_login_redirects_cemetery_admin_staff_to_the_cemetery_admin_dashboard(): void
    {
        $user = User::factory()->create([
            'email' => 'cemetery-admin.google@example.com',
            'role' => User::ROLE_CEMETERY_ADMIN,
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-cemetery-admin',
            'email' => 'cemetery-admin.google@example.com',
        ]));

        $this->get('/auth/google/callback')
            ->assertRedirect(route('cemetery-admin.dashboard', absolute: false));

        $this->assertAuthenticatedAs($user);
    }

    public function test_google_login_ignores_an_intended_url_outside_the_users_role(): void
    {
        $user = User::factory()->create([
            'email' => 'engineer.stale.intended@example.com',
            'role' => User::ROLE_ENGINEER,
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-stale-intended',
            'email' => 'engineer.stale.intended@example.com',
        ]));

        // A deep link captured while logged out must not override the role
        // home — this is the "engineer lands on /cemetery-admin/map" regression.
        $this->withSession(['url.intended' => route('cemetery-admin.map')])
            ->get('/auth/google/callback')
            ->assertRedirect(route('engineer.home', absolute: false));

        $this->assertAuthenticatedAs($user);
    }

    public function test_google_login_honors_an_intended_url_inside_the_users_role(): void
    {
        $user = User::factory()->create([
            'email' => 'cemetery-admin.deep.link@example.com',
            'role' => User::ROLE_CEMETERY_ADMIN,
        ]);

        Socialite::fake('google', $this->googleProfile([
            'sub' => 'google-uid-deep-link',
            'email' => 'cemetery-admin.deep.link@example.com',
        ]));

        $intended = route('cemetery-admin.contracts');

        $this->withSession(['url.intended' => $intended])
            ->get('/auth/google/callback')
            ->assertRedirect($intended);

        $this->assertAuthenticatedAs($user);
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
