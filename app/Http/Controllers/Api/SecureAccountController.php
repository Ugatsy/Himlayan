<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;

class SecureAccountController extends Controller
{
    /**
     * Secure an account: revoke every session, force a password re-set,
     * and email the standard password-reset link.
     *
     * Reachable two ways: authenticated (a "Secure my account" action) or
     * via the signed link in the password-changed notification. When the
     * caller is authenticated, their own identity always wins — a stolen
     * signed link can never secure someone else's account.
     */
    public function secure(Request $request): RedirectResponse
    {
        $user = $request->user();

        if ($user === null) {
            if (! $request->hasValidSignature()) {
                abort(403);
            }

            $user = User::find($request->route('user'));

            if ($user === null) {
                abort(404);
            }

            // Email-triggered: revoke every session for the account.
            DB::table('sessions')->where('user_id', $user->id)->delete();
        } else {
            // Authenticated: revoke every session except this one.
            DB::table('sessions')
                ->where('user_id', $user->id)
                ->where('id', '!=', $request->session()->getId())
                ->delete();
        }

        $user->must_set_password = true;
        $user->save();

        try {
            Password::sendResetLink(['email' => $user->email]);
        } catch (\Throwable $e) {
            // A mail outage must never 500 the security action itself.
            report($e);
        }

        ActivityLog::record(
            'ACCOUNT_SECURED',
            'Auth',
            "Account secured for {$user->email}; sessions revoked and reset link sent",
            $request,
            'high'
        );

        return redirect()->route('login')->with(
            'status',
            'Your account has been secured. Check your email to reset your password.'
        );
    }
}
