<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class GoogleOAuthDiagnoseTest extends TestCase
{
    public function test_it_prints_both_redirect_uris_that_must_be_registered(): void
    {
        config([
            'app.url' => 'https://himlayan.test',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'client-secret',
            'services.google.redirect' => 'https://himlayan.test/auth/google/callback',
            'services.google.link_redirect' => 'https://himlayan.test/auth/google/link/callback',
        ]);

        $this->artisan('google-oauth:diagnose')
            ->expectsOutputToContain('https://himlayan.test/auth/google/callback')
            ->expectsOutputToContain('https://himlayan.test/auth/google/link/callback')
            ->expectsOutputToContain('Client ID     : client-id')
            ->assertExitCode(0);
    }

    public function test_it_warns_when_the_redirect_uri_is_not_absolute(): void
    {
        config([
            'app.url' => 'https://himlayan.test',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'client-secret',
            'services.google.redirect' => '/auth/google/callback',
            'services.google.link_redirect' => null,
        ]);

        $this->artisan('google-oauth:diagnose')
            ->expectsOutputToContain('is not absolute')
            ->assertExitCode(1);
    }

    public function test_it_warns_when_the_client_credentials_are_missing(): void
    {
        config([
            'services.google.client_id' => null,
            'services.google.client_secret' => null,
        ]);

        $this->artisan('google-oauth:diagnose')
            ->expectsOutputToContain('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are missing')
            ->assertExitCode(1);
    }

    public function test_it_derives_the_link_uri_from_app_url_when_unpinned(): void
    {
        config([
            'app.url' => 'https://himlayan.test',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'client-secret',
            'services.google.redirect' => 'https://himlayan.test/auth/google/callback',
            'services.google.link_redirect' => null,
        ]);

        $this->artisan('google-oauth:diagnose')
            ->expectsOutputToContain('https://himlayan.test/auth/google/link/callback')
            ->expectsOutputToContain('GOOGLE_LINK_REDIRECT_URI is empty')
            ->assertExitCode(1);
    }

    public function test_json_output_reports_both_uris_and_flags_ephemeral_tunnel_hosts(): void
    {
        config([
            'app.url' => 'https://abc-8000.asse.devtunnels.ms',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'client-secret',
            'services.google.redirect' => 'https://abc-8000.asse.devtunnels.ms/auth/google/callback',
            'services.google.link_redirect' => 'https://abc-8000.asse.devtunnels.ms/auth/google/link/callback',
        ]);

        $exitCode = Artisan::call('google-oauth:diagnose', ['--json' => true]);

        $payload = json_decode(Artisan::output(), true);

        self::assertIsArray($payload, 'JSON output should decode: '.Artisan::output());
        self::assertSame('client-id', $payload['client_id']);
        self::assertTrue($payload['configured']);
        self::assertSame('https://abc-8000.asse.devtunnels.ms/auth/google/callback', $payload['redirect_uris']['sign_in']);
        self::assertSame('https://abc-8000.asse.devtunnels.ms/auth/google/link/callback', $payload['redirect_uris']['link_account']);
        self::assertTrue($payload['redirect_uris']['link_account_pinned']);

        // An ephemeral tunnel host is informational, not a failure.
        self::assertSame([], $payload['warnings']);
        self::assertStringContainsString('ephemeral dev tunnel', implode("\n", $payload['notes']));
        self::assertSame(0, $exitCode);
    }

    public function test_it_normalises_a_repeated_slash_and_says_so(): void
    {
        config([
            'app.url' => 'http://127.0.0.1:8000/',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'client-secret',
            'services.google.redirect' => 'http://127.0.0.1:8000//auth/google/callback',
            'services.google.link_redirect' => null,
        ]);

        $exitCode = Artisan::call('google-oauth:diagnose');
        $output = str_replace("\r\n", "\n", Artisan::output());

        // The URI to register is the normalised one, never the doubled slash.
        self::assertStringContainsString("\n    http://127.0.0.1:8000/auth/google/callback\n", $output);
        self::assertStringContainsString("\n    http://127.0.0.1:8000/auth/google/link/callback\n", $output);
        self::assertStringContainsString('contains a repeated slash', $output);
        self::assertSame(1, $exitCode);
    }

    public function test_it_accepts_loopback_hosts_over_plain_http(): void
    {
        config([
            'app.url' => 'http://127.0.0.1:8000',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'client-secret',
            'services.google.redirect' => 'http://127.0.0.1:8000/auth/google/callback',
            'services.google.link_redirect' => 'http://127.0.0.1:8000/auth/google/link/callback',
        ]);

        $this->artisan('google-oauth:diagnose')
            ->expectsOutputToContain('No problems detected')
            ->assertExitCode(0);
    }

    public function test_it_rejects_plain_http_on_a_public_host(): void
    {
        config([
            'app.url' => 'http://cemetery.example',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'client-secret',
            'services.google.redirect' => 'http://cemetery.example/auth/google/callback',
            'services.google.link_redirect' => 'http://cemetery.example/auth/google/link/callback',
        ]);

        $this->artisan('google-oauth:diagnose')
            ->expectsOutputToContain('plain http on a non-loopback host')
            ->assertExitCode(1);
    }

    public function test_a_healthy_configuration_exits_zero(): void
    {
        config([
            'app.url' => 'https://himlayan.test',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'client-secret',
            'services.google.redirect' => 'https://himlayan.test/auth/google/callback',
            'services.google.link_redirect' => 'https://himlayan.test/auth/google/link/callback',
        ]);

        $this->artisan('google-oauth:diagnose')
            ->expectsOutputToContain('No problems detected')
            ->expectsOutputToContain('different URI')
            ->assertExitCode(0);
    }

    public function test_it_warns_when_app_url_and_the_redirect_uri_disagree(): void
    {
        config([
            'app.url' => 'https://himlayan.test',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'client-secret',
            'services.google.redirect' => 'https://tunnel.example/auth/google/callback',
            'services.google.link_redirect' => null,
        ]);

        $this->artisan('google-oauth:diagnose')
            ->expectsOutputToContain('APP_URL host')
            ->assertExitCode(1);
    }

    public function test_it_never_prints_the_client_secret(): void
    {
        config([
            'app.url' => 'https://himlayan.test',
            'services.google.client_id' => 'client-id',
            'services.google.client_secret' => 'super-secret-client-secret',
            'services.google.redirect' => 'https://himlayan.test/auth/google/callback',
            'services.google.link_redirect' => 'https://himlayan.test/auth/google/link/callback',
        ]);

        $this->artisan('google-oauth:diagnose')
            ->doesntExpectOutputToContain('super-secret-client-secret')
            ->assertExitCode(0);
    }
}