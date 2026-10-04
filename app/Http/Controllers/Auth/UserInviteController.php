<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\User;
use App\Models\UserInvite;
use App\Services\PostLoginRedirector;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Redeem a pre-authorization invite: the emailed, single-use token is the
 * proof of both identity and admin authorization, so a successful redemption
 * sets the password, verifies the email, and signs the user in.
 */
class UserInviteController extends Controller
{
    private const MAX_ATTEMPTS = 5;

    /**
     * Show the password form for a valid invite, or the reason-specific
     * invalid page when the token is unknown, expired, locked, or spent.
     *
     * An already-signed-in visitor may only see their own invite: without that
     * check, any authenticated user could open someone else's link and read the
     * invited account's email and name.
     */
    public function show(Request $request, string $token): Response
    {
        $invite = UserInvite::where('token', $token)->first();

        if ($invite === null || $invite->user === null) {
            return Inertia::render('Auth/InviteInvalid', ['reason' => 'not_found']);
        }

        // Signing in with Google first links the account and flips
        // auth_method to `both`, which must not hide a still-valid invite.
        if (Auth::check() && Auth::id() !== $invite->user_id) {
            return Inertia::render('Auth/InviteInvalid', ['reason' => 'not_found']);
        }

        $reason = $this->invalidReason($invite);

        if ($reason !== null) {
            return Inertia::render('Auth/InviteInvalid', ['reason' => $reason]);
        }

        return Inertia::render('Auth/SetPasswordFromInvite', [
            'token' => $invite->token,
            'email' => $invite->user->email,
            'name' => $invite->user->name,
        ]);
    }

    /**
     * Set the invited user's password and sign them in.
     *
     * Redeeming is allowed for a guest and for the invitee when they are
     * already signed in (the Google-first case) — nobody else.
     */
    public function store(Request $request, string $token): RedirectResponse
    {
        $invite = UserInvite::where('token', $token)->first();

        if ($invite === null || $invite->user === null || $this->invalidReason($invite) !== null) {
            return redirect()->route('invite.show', ['token' => $token]);
        }

        if (Auth::check() && Auth::id() !== $invite->user_id) {
            return redirect()->route('invite.show', ['token' => $token])
                ->withErrors(['password' => 'This invite belongs to a different account.']);
        }

        try {
            $data = $request->validate([
                'password' => ['required', 'string', 'confirmed', Password::defaults()],
            ]);
        } catch (ValidationException $e) {
            $invite->incrementAttempts();

            if ($invite->attempts >= self::MAX_ATTEMPTS) {
                $invite->markUsed();

                ActivityLog::record(
                    'INVITE_LOCKED',
                    'Users',
                    "Invite for {$invite->user->email} locked after {$invite->attempts} failed attempts",
                    $request,
                    'high'
                );
            }

            return redirect()->back()->withErrors($e->errors());
        }

        $user = $invite->user;

        $user->password = Hash::make($data['password']);
        $user->must_set_password = false;
        $user->password_changed_at = now();
        $user->auth_method = $user->hasGoogleLinked() ? 'both' : 'password';
        $user->email_verified_at = now();
        $user->save();

        $invite->markUsed();

        Auth::login($user, remember: true);
        $request->session()->regenerate();

        ActivityLog::record(
            'PASSWORD_SET_FROM_INVITE',
            'Users',
            "Password set from invite for {$user->email}",
            $request,
            'medium'
        );

        return $this->roleRedirect($user);
    }

    /**
     * A lockout is checked before "used" so a locked invite reports the
     * lockout reason instead of looking like a normal redemption.
     */
    private function invalidReason(UserInvite $invite): ?string
    {
        if ($invite->isExpired()) {
            return 'expired';
        }

        if ($invite->attempts >= self::MAX_ATTEMPTS) {
            return 'locked';
        }

        if ($invite->used_at !== null) {
            return 'used';
        }

        return null;
    }

    /**
     * Same role → home mapping as the password and Google logins, minus the
     * intended-URL handling (invite redemption never returns a deep link).
     */
    private function roleRedirect(User $user): RedirectResponse
    {
        return redirect()->to(app(PostLoginRedirector::class)->homeFor($user));
    }
}
