<?php

namespace App\Console\Commands;

use App\Support\GoogleRedirectUri;
use Illuminate\Console\Command;

/**
 * Print the exact "Authorised redirect URIs" the Google Cloud Console OAuth
 * client needs, and flag the usual causes of `Error 400: redirect_uri_mismatch`.
 *
 * Google rejects the authorization request BEFORE it reaches this app, so the
 * failure surfaces on Google's error page with no Laravel log entry. This command
 * exists so the fix is copy-paste rather than guesswork — especially on ephemeral
 * dev hostnames (Docker, *.devtunnels.ms), where the registered URI goes stale on
 * every tunnel restart.
 */
class DiagnoseGoogleOAuth extends Command
{
    protected $signature = 'google-oauth:diagnose
                            {--json : Emit machine-readable output instead of a report}';

    protected $description = 'Show the Google OAuth client id, the redirect URIs this app sends, and any redirect_uri_mismatch risks';

    public function handle(): int
    {
        $clientId = (string) config('services.google.client_id');
        $clientSecret = (string) config('services.google.client_secret');
        $rawLoginRedirect = (string) config('services.google.redirect');
        $configuredLinkRedirect = config('services.google.link_redirect');

        $loginRedirect = GoogleRedirectUri::normalize($rawLoginRedirect);

        // The link flow falls back to the current request's host, which a CLI
        // invocation has no notion of — resolve it against APP_URL instead so the
        // printed value matches what the running app sends.
        $linkRedirect = filled($configuredLinkRedirect)
            ? GoogleRedirectUri::normalize((string) $configuredLinkRedirect)
            : GoogleRedirectUri::join((string) config('app.url'), '/auth/google/link/callback');

        [$warnings, $notes] = $this->findIssues($clientId, $clientSecret, $rawLoginRedirect, $loginRedirect, $linkRedirect, $configuredLinkRedirect);

        if ($this->option('json')) {
            $this->line((string) json_encode([
                'client_id' => $clientId,
                'configured' => filled($clientId) && filled($clientSecret),
                'redirect_uris' => [
                    'sign_in' => $loginRedirect,
                    'link_account' => $linkRedirect,
                    'link_account_pinned' => filled($configuredLinkRedirect),
                ],
                'warnings' => $warnings,
                'notes' => $notes,
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

            return $warnings === [] ? self::SUCCESS : self::FAILURE;
        }

        $this->line('');
        $this->line('  Google OAuth SSO — redirect URI diagnostics');
        $this->line('  -----------------------------------------');

        if (! filled($clientId)) {
            $this->line('  Client ID     : (not set)');
        } else {
            $this->line('  Client ID     : '.$clientId);
            $this->line('  Client secret : '.(filled($clientSecret) ? 'set' : '(not set)'));
        }

        $this->line('  APP_URL       : '.config('app.url'));

        $this->line('');
        $this->line('  Add BOTH of these to the OAuth client under');
        $this->line('  "Google Auth Platform → Clients → [your client] → Authorised redirect URIs":');
        $this->line('');

        foreach ([
            'sign-in ("Sign in with Google")' => $loginRedirect,
            'account link (profile page)' => $linkRedirect,
        ] as $label => $uri) {
            $this->line('    '.$uri);
            $this->line('      '.$label);
        }

        $this->line('');

        foreach ($warnings as $warning) {
            $this->warn('  ! '.$warning);
        }

        foreach ($notes as $note) {
            $this->line('  - '.$note);
        }

        if ($warnings === []) {
            $this->info('  No problems detected. If Google still returns');
            $this->info('  redirect_uri_mismatch, the URIs above are almost certainly');
            $this->info('  registered against a DIFFERENT OAuth client id.');
        }

        $this->line('');

        return $warnings === [] ? self::SUCCESS : self::FAILURE;
    }

    /**
     * Split findings into real problems (fail the exit code) and informational
     * notes. A correctly configured app should exit 0.
     *
     * @return array{0: list<string>, 1: list<string>}
     */
    private function findIssues(
        string $clientId,
        string $clientSecret,
        string $rawLoginRedirect,
        string $loginRedirect,
        string $linkRedirect,
        mixed $configuredLinkRedirect,
    ): array {
        $notes = [];
        $warnings = [];

        if (! filled($clientId) || ! filled($clientSecret)) {
            $warnings[] = 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are missing — "Sign in with Google" is disabled and the login page hides the button.';

            return [$warnings, $notes];
        }

        if ($rawLoginRedirect !== $loginRedirect) {
            $warnings[] = 'GOOGLE_REDIRECT_URI contains a repeated slash ("'.$rawLoginRedirect.'"). Google matches redirect URIs character-for-character, so it has been normalised to "'.$loginRedirect.'" — register the normalised form.';
        }

        if (! str_starts_with($loginRedirect, 'http://') && ! str_starts_with($loginRedirect, 'https://')) {
            $warnings[] = 'GOOGLE_REDIRECT_URI is not absolute ("'.$loginRedirect.'"). Google requires a full https URL here.';
        } elseif (str_starts_with($loginRedirect, 'http://') && ! $this->isLoopback((string) parse_url($loginRedirect, PHP_URL_HOST))) {
            $warnings[] = 'GOOGLE_REDIRECT_URI uses plain http on a non-loopback host ("'.$loginRedirect.'"). Google only permits http for localhost/127.0.0.1/[::1]; every other host must use https.';
        }

        if (str_ends_with($loginRedirect, '/')) {
            $warnings[] = 'GOOGLE_REDIRECT_URI has a trailing slash. Google matches redirect URIs character-for-character, so the registered value must keep it too.';
        }

        $appHost = parse_url((string) config('app.url'), PHP_URL_HOST);
        $redirectHost = parse_url($loginRedirect, PHP_URL_HOST);

        if ($appHost !== null && $redirectHost !== null && $appHost !== $redirectHost) {
            $warnings[] = 'APP_URL host ('.$appHost.') differs from GOOGLE_REDIRECT_URI host ('.$redirectHost.'). Register the GOOGLE_REDIRECT_URI host — that is the one sent to Google.';
        }

        if (str_contains((string) $redirectHost, 'devtunnels.ms') || str_contains((string) $redirectHost, 'trycloudflare.com') || str_contains((string) $redirectHost, 'loca.lt')) {
            $notes[] = 'This host ('.$redirectHost.') is an ephemeral dev tunnel. It changes on every tunnel restart, so the registered URIs must be re-registered each time — or deploy and use a stable host.';
        }

        if (filled($configuredLinkRedirect)) {
            $notes[] = 'The account-link callback is a different URI ('.$linkRedirect.') and must be registered alongside the sign-in URI.';
        }

        if (! filled($configuredLinkRedirect)) {
            $warnings[] = 'GOOGLE_LINK_REDIRECT_URI is empty, so the link flow derives its URI from the incoming request host. That drifts from the value printed here whenever the app is reached on another host (e.g. 127.0.0.1) — pin it to APP_URL to keep both URIs on one host.';
        }

        return [$warnings, $notes];
    }

    /**
     * Google permits plain http only for loopback hosts.
     */
    private function isLoopback(?string $host): bool
    {
        return in_array(strtolower((string) $host), ['localhost', '127.0.0.1', '[::1]', '::1'], true);
    }
}