<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\SocialAccount;
use App\Models\User;
use Illuminate\Auth\Events\Verified;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\InvalidStateException;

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

        return Socialite::driver(self::PROVIDER)->redirect();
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
            $googleUser = Socialite::driver(self::PROVIDER)->user();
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
        } catch (\Exception) {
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

        $user = $this->resolveExistingUser($request, $googleId, $email);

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

        return $this->intendedRedirect($user);
    }

    /**
     * Find the existing local user for this Google identity or verified
     * email. Never creates a user, a social-account row, or a session.
     *
     * Returns the existing User, or a RedirectResponse rejection when the
     * identity/email is unknown, unverified, or conflicts with a link.
     */
    private function resolveExistingUser(Request $request, string $googleId, string $email): User|RedirectResponse
    {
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
            // Unknown Google account: no users row, no social_accounts row,
            // no session — just an audited rejection.
            return $this->reject(
                'GOOGLE_LOGIN_UNKNOWN_USER',
                self::NOT_AUTHORIZED_MESSAGE,
                'no_matching_user',
                $email,
                'high'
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
        }

        return $user;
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

    /**
     * Mirror AuthenticatedSessionController's role-based landing pages.
     * The role always comes from the existing user record.
     */
    private function intendedRedirect(User $user): RedirectResponse
    {
        if ($user->role === User::ROLE_ENGINEER) {
            return redirect()->intended(route('engineer.home', absolute: false));
        }

        if ($user->role === User::ROLE_RCC) {
            return redirect()->intended(route('rcc.dashboard', absolute: false));
        }

        return redirect()->intended(route('dashboard', absolute: false));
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
