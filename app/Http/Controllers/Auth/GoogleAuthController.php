<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\SocialAccount;
use App\Models\User;
use App\Services\PostLoginRedirector;
use App\Support\GoogleRedirectUri;
use Illuminate\Auth\Events\Verified;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\InvalidStateException;
use Laravel\Socialite\Two\User as OAuth2User;

/**
 * Google OAuth SSO for the login page.
 *
 * Google is an AUTHENTICATION mechanism only — never a registration
 * mechanism. The Google email must match an existing, active user created
 * by an administrator; otherwise the attempt is rejected and audited.
 * Roles, status, and profile data always come from the users table.
 */
class GoogleAuthController extends Controller
{
    private const PROVIDER = 'google';

    private const NOT_AUTHORIZED_MESSAGE = 'Not Authorized — Your Google account is not authorized to access the Himlayan Cemetery Management System. Please contact the system administrator.';

    private const UNAUTHORIZED_MESSAGE = "Your email isn't authorized to use this system. Please contact an administrator to be added.";

    private const SUSPENDED_MESSAGE = 'Your account has been suspended. Please talk to the administrator.';

    /**
     * Send the user to Google's authorization screen.
     */
    public function redirect(): RedirectResponse
    {
        if (! $this->isConfigured()) {
            return $this->reject(
                'GOOGLE_LOGIN_REJECTED',
                'Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
                'oauth_not_configured',
                null,
                null
            );
        }

        return Socialite::driver(self::PROVIDER)
            ->redirectUrl(GoogleRedirectUri::normalize(config('services.google.redirect')))
            ->redirect();
    }

    /**
     * Handle Google's redirect back and sign the user in — only when the
     * verified Google email matches an existing active user.
     */
    public function callback(Request $request): RedirectResponse
    {
        // Google redirects back with ?error=... when the user cancels or
        // denies consent — there is no code to exchange in that case.
        if ($request->query('error') !== null) {
            return $this->reject(
                'GOOGLE_LOGIN_REJECTED',
                $this->cancelledMessage($request),
                'oauth_error:'.Str::limit((string) $request->query('error', ''), 80),
                null,
                null
            );
        }

        if (! $this->isConfigured()) {
            return $this->reject(
                'GOOGLE_LOGIN_REJECTED',
                'Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
                'oauth_not_configured',
                null,
                null
            );
        }

        try {
            // The token exchange must carry the exact redirect_uri the
            // authorization request used, or Google answers with
            // `redirect_uri_mismatch` — so normalise it here as well, not only
            // on the outbound redirect.
            $googleUser = Socialite::driver(self::PROVIDER)
                ->redirectUrl(GoogleRedirectUri::normalize(config('services.google.redirect')))
                ->user();
        } catch (InvalidStateException) {
            // Socialite validates the OAuth state against the session.
            return $this->reject(
                'GOOGLE_LOGIN_REJECTED',
                'Your Google sign-in session expired or was interrupted. Please try again.',
                'invalid_oauth_state',
                null,
                null
            );
        } catch (\InvalidArgumentException $e) {
            return $this->reject(
                'GOOGLE_LOGIN_REJECTED',
                'Google sign-in could not start: '.$e->getMessage(),
                'oauth_invalid_request',
                null,
                null
            );
        } catch (\Exception $e) {
            // Never let the reason reach the login form (an exception message
            // can leak the redirect URI or client id), but it must reach the
            // log — a bare "provider_error" with no trace is undiagnosable.
            report($e);

            return $this->reject(
                'GOOGLE_LOGIN_REJECTED',
                'Could not complete Google sign-in right now. Please try again later.',
                'provider_error',
                null,
                null
            );
        }

        $googleId = trim((string) $googleUser->getId());
        $email = Str::lower(trim((string) $googleUser->getEmail()));

        if ($googleId === '' || $email === '') {
            return $this->reject(
                'GOOGLE_LOGIN_REJECTED',
                'Your Google account did not provide a usable email address.',
                'missing_email',
                null,
                null
            );
        }

        // Never authenticate from an unverified Google identity — the
        // verified-email claim is what makes email matching trustworthy.
        $emailVerified = filter_var(
            $googleUser->getRaw()['email_verified'] ?? false,
            FILTER_VALIDATE_BOOLEAN
        );

        if (! $emailVerified) {
            return $this->reject(
                'GOOGLE_LOGIN_REJECTED',
                'Google could not verify the email address of this account. Sign in with a verified Google account.',
                'unverified_email',
                $email,
                null
            );
        }

        $user = $this->resolveExistingUser($request, $googleId, $email, $googleUser);

        if ($user instanceof RedirectResponse) {
            return $user; // rejection already audited
        }

        if ($user->is_active === false) {
            return $this->reject(
                'GOOGLE_LOGIN_INACTIVE_USER',
                self::SUSPENDED_MESSAGE,
                'account_inactive',
                $email,
                'high'
            );
        }

        if ($user->email_verified_at === null) {
            $user->forceFill(['email_verified_at' => now()])->save();
            event(new Verified($user));
        }

        Auth::login($user, $request->boolean('remember'));

        $request->session()->regenerate();

        try {
            $user->forceFill(['last_login_at' => now()])->save();
        } catch (\Throwable $e) {
            // Telemetry only — a failed timestamp write must never 500 an
            // otherwise successful sign-in (schema drift, read-only replica).
            report($e);
        }

        ActivityLog::record(
            'GOOGLE_LOGIN_SUCCESS',
            'Auth',
            "Google sign-in succeeded for {$user->email} (role: {$user->role})",
            $request
        );

        return app(PostLoginRedirector::class)->redirect($user);
    }

    /**
     * Start the Google account-linking flow from the profile page. A session
     * intent flag ties the callback to this browser session so it cannot be
     * invoked out-of-band; this is a link, not a login — the session stays.
     */
    public function redirectToGoogleForLink(Request $request): RedirectResponse
    {
        if (! $this->isConfigured()) {
            return redirect()->route('profile.edit')->withErrors([
                'google_link' => "Google sign-in isn't configured. Contact an administrator.",
            ]);
        }

        $request->session()->put('google_intent', 'link');

        return Socialite::driver(self::PROVIDER)
            ->redirectUrl($this->linkRedirectUrl())
            ->with(['prompt' => 'select_account'])
            ->redirect();
    }

    /**
     * Callback URL for the account-link flow.
     *
     * Google validates redirect_uri against the OAuth client's "Authorised
     * redirect URIs" list, so the link flow needs its OWN registered URI —
     * pointing it at the login callback would send the authorization code to
     * callback() and sign the user in instead of linking.
     *
     * Defaults to the current request's host so an ephemeral dev hostname
     * (Docker, a tunnel) works without extra configuration; set
     * GOOGLE_LINK_REDIRECT_URI to pin it explicitly.
     */
    private function linkRedirectUrl(): string
    {
        $configured = config('services.google.link_redirect');

        return filled($configured)
            ? GoogleRedirectUri::normalize((string) $configured)
            : route('google.link.callback');
    }

    /**
     * Attach the Google identity to the currently authenticated user after
     * verifying the session intent. The Google email must match the signed-in
     * user's email, and the Google identity must not belong to anyone else.
     */
    public function handleGoogleLinkCallback(Request $request): RedirectResponse
    {
        if ($request->session()->get('google_intent') !== 'link') {
            abort(403, 'Invalid link intent');
        }

        $request->session()->forget('google_intent');

        try {
            $googleUser = Socialite::driver(self::PROVIDER)
                ->redirectUrl($this->linkRedirectUrl())
                ->user();
        } catch (\Throwable $e) {
            // Covers InvalidStateException (stale/aborted OAuth state) and any
            // provider failure — never let a link attempt 500 the profile.
            report($e);

            return redirect()->route('profile.edit')->withErrors([
                'google_link' => 'Google link failed. Please try again.',
            ]);
        }

        $authUser = Auth::user();

        $googleEmail = Str::lower(trim((string) $googleUser->getEmail()));
        $profileEmail = Str::lower(trim((string) $authUser->email));

        if ($googleEmail !== $profileEmail) {
            return redirect()->route('profile.edit')->withErrors([
                'google_link' => "This Google account uses a different email. Use an account matching {$authUser->email}.",
            ]);
        }

        $linked = $authUser->socialAccounts()
            ->where('provider', self::PROVIDER)
            ->first();

        if ($linked !== null) {
            return redirect()->route('profile.edit')
                ->with('status', 'Google is already linked to your account.');
        }

        $claimed = SocialAccount::query()
            ->where('provider', self::PROVIDER)
            ->where('provider_id', trim((string) $googleUser->getId()))
            ->first();

        if ($claimed !== null && $claimed->user === null) {
            // Orphaned identity row (owner was deleted) — free the slot and
            // let this user claim it.
            $claimed->delete();

            ActivityLog::record(
                'GOOGLE_LINK_ORPHAN_CLEANED',
                'Auth',
                'Removed orphaned Google identity row during link (provider_id: '.trim((string) $googleUser->getId()).')',
                $request,
                'low'
            );

            $claimed = null;
        }

        if ($claimed !== null) {
            return redirect()->route('profile.edit')->withErrors([
                'google_link' => 'This Google account is already linked to another user.',
            ]);
        }

        $authUser->socialAccounts()->create([
            'provider' => self::PROVIDER,
            'provider_id' => trim((string) $googleUser->getId()),
            // Display-only profile picture, so the shell can fall back to it
            // when the account has no uploaded photo.
            'avatar_url' => $this->googleAvatarUrl($googleUser),
            'google_self_linked' => true,
        ]);

        $authUser->forceFill(['auth_method' => 'both']);

        if ($authUser->email_verified_at === null) {
            $authUser->email_verified_at = now();
        }

        $authUser->save();

        ActivityLog::record(
            'GOOGLE_ACCOUNT_LINKED',
            'Auth',
            "Google account linked for {$authUser->email}",
            $request,
            'medium'
        );

        return redirect()->route('profile.edit')->with('status', 'Google account linked.');
    }

    /**
     * Detach the Google identity. Only allowed when the user has a password
     * of their own — otherwise the account would become un-loginable.
     */
    public function unlinkGoogle(Request $request): RedirectResponse
    {
        $authUser = Auth::user();

        if (! $authUser->hasPassword()) {
            return redirect()->route('profile.edit')->withErrors([
                'google_link' => "You can't unlink Google because you don't have a password set. Set a password first.",
            ]);
        }

        $linked = $authUser->socialAccounts()
            ->where('provider', self::PROVIDER)
            ->first();

        if ($linked === null) {
            return redirect()->route('profile.edit')
                ->with('status', 'Google is not linked.');
        }

        $linked->delete();

        $authUser->forceFill(['auth_method' => 'password'])->save();

        ActivityLog::record(
            'GOOGLE_ACCOUNT_UNLINKED',
            'Auth',
            "Google account unlinked for {$authUser->email}",
            $request,
            'medium'
        );

        return redirect()->route('profile.edit')->with('status', 'Google account unlinked.');
    }

    /**
     * Find the existing local user for this Google identity or verified
     * email. Never creates a user, a social-account row, or a session.
     *
     * Returns the existing User, or a RedirectResponse rejection when the
     * identity/email is unknown, unverified, or conflicts with a link.
     */
    private function resolveExistingUser(
        Request $request,
        string $googleId,
        string $email,
        OAuth2User $googleUser
    ): User|RedirectResponse {
        $account = SocialAccount::query()
            ->where('provider', self::PROVIDER)
            ->where('provider_id', $googleId)
            ->first();

        if ($account !== null) {
            if ($account->user === null) {
                // Orphaned identity row (user was deleted) — drop it so the
                // provider_id slot is free; the email lookup below decides
                // whether any existing account may use this identity.
                $account->delete();
            } else {
                return $account->user;
            }
        }

        $user = User::query()->whereRaw('LOWER(email) = ?', [$email])->first();

        if ($user === null) {
            // REMOVED: Auto-provisioning disabled for security. Any user must
            // be pre-authorized by an admin first. See ACCOUNT_SECURITY_AUDIT.md.
            return $this->reject(
                'SSO_REJECTED_UNAUTHORIZED',
                self::UNAUTHORIZED_MESSAGE,
                'no_matching_user',
                $email,
                'medium'
            );
        }

        $linked = $user->socialAccounts()
            ->where('provider', self::PROVIDER)
            ->first();

        if ($linked !== null && $linked->provider_id !== $googleId) {
            // This user already linked a different Google identity — never
            // silently re-associate an account (account-takeover vector).
            return $this->reject(
                'GOOGLE_LOGIN_REJECTED',
                self::NOT_AUTHORIZED_MESSAGE,
                'user_already_linked_to_different_google_identity',
                $email,
                'high'
            );
        }

        if ($linked === null) {
            try {
                $user->socialAccounts()->create([
                    'provider' => self::PROVIDER,
                    'provider_id' => $googleId,
                    'avatar_url' => $this->googleAvatarUrl($googleUser),
                    'google_self_linked' => false,
                ]);
            } catch (UniqueConstraintViolationException) {
                // Concurrent first-sign-in: someone else claimed the slot.
                return $this->reject(
                    'GOOGLE_LOGIN_REJECTED',
                    self::NOT_AUTHORIZED_MESSAGE,
                    'concurrent_identity_link_conflict',
                    $email,
                    'high'
                );
            }

            // Only widen auth_method to `both` when a password really exists.
            // A password-authorized account that has not redeemed its invite
            // yet still has password = NULL; flipping it to `both` would claim
            // password login works when it cannot. `UserInviteController::store`
            // performs the real promotion once the password is set.
            if ($user->auth_method === 'password' && $user->hasPassword()) {
                $user->forceFill(['auth_method' => 'both'])->save();
            }
        } else {
            // Already linked: refresh the display picture so a Google profile
            // photo change is picked up on the next sign-in. Display-only, so a
            // failure here must never block authentication.
            $this->refreshGoogleAvatar($linked, $googleUser);
        }

        return $user;
    }

    /**
     * Google's profile picture URL, or null when the provider returned none.
     *
     * Display-only. External URLs are only ever rendered in an <img>; the
     * server never fetches or proxies them.
     */
    private function googleAvatarUrl(OAuth2User $googleUser): ?string
    {
        try {
            $url = $googleUser->getAvatar();
        } catch (\Throwable) {
            return null;
        }

        if (! is_string($url) || trim($url) === '') {
            return null;
        }

        // Only ever an https URL from the provider.
        return str_starts_with($url, 'https://') ? $url : null;
    }

    /**
     * Best-effort refresh of an existing link's picture. Never throws.
     */
    private function refreshGoogleAvatar(SocialAccount $linked, OAuth2User $googleUser): void
    {
        try {
            $url = $this->googleAvatarUrl($googleUser);

            if ($url === null || $linked->avatar_url === $url) {
                return;
            }

            $linked->forceFill(['avatar_url' => $url])->save();
        } catch (\Throwable $e) {
            report($e);
        }
    }

    /**
     * Audit a rejected attempt and redirect to the login page with a clear,
     * non-enumerating message. Never stores OAuth tokens or secrets — only
     * the event type, attempted email, reason, IP, and request context.
     */
    private function reject(
        string $event,
        string $userMessage,
        string $reason,
        ?string $attemptedEmail,
        ?string $riskLevel,
    ): RedirectResponse {
        $emailLabel = $attemptedEmail !== null ? " (attempted email: {$attemptedEmail})" : '';

        ActivityLog::record(
            $event,
            'Auth',
            "Google sign-in rejected{$emailLabel} — reason: {$reason}",
            request(),
            $riskLevel
        );

        return redirect()->route('login')->withErrors(['email' => $userMessage]);
    }

    private function isConfigured(): bool
    {
        // `filled()` so an empty GOOGLE_CLIENT_ID= in .env counts as disabled.
        return filled(config('services.google.client_id'))
            && filled(config('services.google.client_secret'));
    }

    private function cancelledMessage(Request $request): string
    {
        if ($request->query('error') === 'access_denied') {
            return 'Google sign-in was cancelled.';
        }

        return 'Google sign-in failed: '.Str::limit((string) $request->query('error_description', 'unknown error'), 160);
    }
}
