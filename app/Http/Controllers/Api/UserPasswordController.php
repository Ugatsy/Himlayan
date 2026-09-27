<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PasswordChangePinMail;
use App\Mail\PasswordChangedNotification;
use App\Models\ActivityLog;
use App\Models\EmailLog;
use App\Models\PendingPasswordChange;
use App\Models\User;
use App\Services\EmailDelivery;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;

class UserPasswordController extends Controller
{
    /**
     * Change the authenticated user's password. Every user with an existing
     * password goes through the 6-digit email PIN confirmation step
     * (10-minute window) — a stolen session cookie alone cannot change a
     * password without mailbox access. A first-time set (account has no
     * password yet) applies immediately: the caller is authenticated and
     * there is no existing credential to protect.
     */
    public function update(Request $request): JsonResponse
    {
        $user = $request->user();

        try {
            $data = $request->validate([
                'current_password' => $user->hasPassword() ? ['required', 'current_password'] : ['nullable'],
                'password' => ['required', 'confirmed', Password::defaults(), 'different:current_password'],
            ]);
        } catch (ValidationException $e) {
            // Web-path route serving JSON: the global exception renderer only
            // JSON-ifies api/* requests, so return the 422 payload explicitly.
            return response()->json([
                'message' => $e->getMessage(),
                'errors' => $e->errors(),
            ], 422);
        }

        if ($user->hasPassword()) {
            PendingPasswordChange::where('user_id', $user->id)->delete();

            $pin = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);

            PendingPasswordChange::create([
                'id' => 'ppc-'.Str::ulid(),
                'user_id' => $user->id,
                'pin_hash' => Hash::make($pin),
                'new_password_hash' => Hash::make($data['password']),
                'expires_at' => now()->addMinutes(10),
            ]);

            $log = EmailDelivery::send(
                EmailLog::TYPE_PASSWORD_CHANGE_PIN,
                $user->email,
                'Your password change PIN',
                fn () => Mail::to($user->email)->send(
                    new PasswordChangePinMail($user, $pin, (string) $request->ip(), (string) $request->userAgent())
                ),
                $user,
            );

            if ($log->hasFailed()) {
                // The PIN never left the building — discard the pending change
                // and tell the truth instead of "check your email".
                PendingPasswordChange::where('user_id', $user->id)->delete();

                ActivityLog::record(
                    'PASSWORD_CHANGE_MAIL_FAILED',
                    'Auth',
                    'PIN email failed for '.EmailLog::maskAddress($user->email)." [{$log->error_code}]",
                    $request,
                    'high'
                );

                return response()->json([
                    'code' => 'EMAIL_DELIVERY_FAILED',
                    'message' => "We couldn't send the verification code. Please try again later.",
                ], 502);
            }

            ActivityLog::record(
                'PASSWORD_CHANGE_PENDING',
                'Auth',
                "Password change awaiting PIN confirmation for {$user->email}",
                $request,
                'medium'
            );

            return response()->json([
                'requires_confirmation' => true,
                'message' => 'Check your email for a 6-digit PIN to confirm.',
            ], 202);
        }

        $user->password = Hash::make($data['password']);
        $user->must_set_password = false;
        $user->password_changed_at = now();
        $user->auth_method = $user->hasGoogleLinked() ? 'both' : 'password';
        $user->save();

        $this->sendPasswordChangedNotification($user, $request);

        ActivityLog::record(
            'PASSWORD_CHANGED',
            'Auth',
            "Password set for {$user->email} (first-time)",
            $request,
            'medium'
        );

        return response()->json(['message' => 'Password set.']);
    }

    /**
     * Security notification after a successful password change. Failures are
     * audited but never undo the change — the password is already rotated and
     * other sessions are already revoked.
     */
    private function sendPasswordChangedNotification(User $user, Request $request): void
    {
        $log = EmailDelivery::send(
            EmailLog::TYPE_PASSWORD_CHANGED,
            $user->email,
            'Your password was changed',
            fn () => Mail::to($user->email)->send(new PasswordChangedNotification($user, $request)),
            $user,
        );

        if ($log->hasFailed()) {
            ActivityLog::record(
                'PASSWORD_CHANGED_NOTIFICATION_FAILED',
                'Auth',
                'Password-changed notice failed for '.EmailLog::maskAddress($user->email)." [{$log->error_code}]",
                $request,
                'medium'
            );
        }
    }

    /**
     * Apply a pending password change after the emailed PIN is verified.
     * Open to all users (the PIN is the authorization). On success every
     * other session for the user is logged out.
     */
    public function confirm(Request $request): JsonResponse
    {
        $user = $request->user();

        try {
            $data = $request->validate([
                'pin' => ['required', 'string', 'digits:6'],
            ]);
        } catch (ValidationException $e) {
            return response()->json([
                'message' => $e->getMessage(),
                'errors' => $e->errors(),
            ], 422);
        }

        $pending = PendingPasswordChange::where('user_id', $user->id)->first();

        if ($pending === null) {
            return response()->json(['message' => 'No pending password change.'], 422);
        }

        if ($pending->isExpired()) {
            $pending->delete();

            return response()->json(['message' => 'PIN has expired. Request a new password change.'], 422);
        }

        if (! Hash::check($data['pin'], $pending->pin_hash)) {
            return response()->json(['message' => 'Invalid PIN.'], 422);
        }

        $user->password = $pending->new_password_hash;
        $user->must_set_password = false;
        $user->password_changed_at = now();
        $user->save();

        $pending->delete();

        DB::table('sessions')
            ->where('user_id', $user->id)
            ->where('id', '!=', $request->session()->getId())
            ->delete();

        $this->sendPasswordChangedNotification($user, $request);

        ActivityLog::record(
            'PASSWORD_CHANGED_CONFIRMED',
            'Auth',
            "Password change confirmed for {$user->email}; other sessions logged out",
            $request,
            'medium'
        );

        return response()->json(['message' => 'Password changed.']);
    }
}
