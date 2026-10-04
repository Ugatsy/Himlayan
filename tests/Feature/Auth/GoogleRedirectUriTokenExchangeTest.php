<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Socialite\Contracts\Provider;
use Laravel\Socialite\Contracts\User as ProviderUser;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\User as SocialiteUser;
use Tests\TestCase;

/**
 * Google requires the `redirect_uri` on the token exchange to be identical to
 * the one carried by the authorization request. Socialite reads
 * `services.google.redirect` in its constructor and sends it again on the
 * callback, so a value that differs between the two requests (the classic
 * `//auth/google/callback` produced by an APP_URL with a trailing slash) makes
 * Google reject the exchange with `redirect_uri_mismatch` — which the login
 * page can only report as an opaque provider error.
 */
class GoogleRedirectUriTokenExchangeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
        ]);
    }

    public function test_the_callback_exchanges_the_code_with_the_normalised_redirect_uri(): void
    {
        config([
            'services.google.redirect' => 'http://127.0.0.1:8000//auth/google/callback',
        ]);

        $provider = $this->recordGoogleRedirectUri();

        $this->get('/auth/google/callback?code=test-code&state=test-state');

        self::assertSame(
            'http://127.0.0.1:8000/auth/google/callback',
            $provider->capturedRedirectUri,
            'The token exchange must send the same redirect_uri the authorization request sent.'
        );
    }

    public function test_the_callback_exchanges_the_code_with_a_clean_redirect_uri_untouched(): void
    {
        config([
            'services.google.redirect' => 'https://cemetery.test/auth/google/callback',
        ]);

        $provider = $this->recordGoogleRedirectUri();

        $this->get('/auth/google/callback?code=test-code&state=test-state');

        self::assertSame(
            'https://cemetery.test/auth/google/callback',
            $provider->capturedRedirectUri
        );
    }

    public function test_the_link_callback_exchanges_the_code_with_the_normalised_redirect_uri(): void
    {
        config([
            'services.google.link_redirect' => 'http://127.0.0.1:8000//auth/google/link/callback',
        ]);

        $user = User::factory()->create(['email' => 'link@example.test']);

        $provider = $this->recordGoogleRedirectUri();

        $this->actingAs($user)
            ->withSession(['google_intent' => 'link'])
            ->get('/auth/google/link/callback?code=test-code&state=test-state');

        self::assertSame(
            'http://127.0.0.1:8000/auth/google/link/callback',
            $provider->capturedRedirectUri
        );
    }

    /**
     * Swap the Socialite google driver for a stub that records the redirect URI
     * the controller applies before exchanging the authorization code, so the
     * token-exchange URL can be asserted without a live round trip to Google.
     */
    private function recordGoogleRedirectUri(): RecordingGoogleProvider
    {
        $provider = new RecordingGoogleProvider;

        Socialite::extend('google', fn () => $provider);

        return $provider;
    }
}

/**
 * Records the `redirectUrl()` the controller applies before exchanging the
 * authorization code, then hands back a known Google identity.
 */
class RecordingGoogleProvider implements Provider
{
    public ?string $capturedRedirectUri = null;

    public function redirect()
    {
        return redirect('/');
    }

    public function user(): ProviderUser
    {
        $user = new SocialiteUser;
        $user->id = 'google-sub-123';
        $user->email = 'link@example.test';
        $user->user = ['email_verified' => true];

        return $user;
    }

    public function redirectUrl(string $url): static
    {
        $this->capturedRedirectUri = $url;

        return $this;
    }

    public function with(array $parameters): static
    {
        return $this;
    }
}
