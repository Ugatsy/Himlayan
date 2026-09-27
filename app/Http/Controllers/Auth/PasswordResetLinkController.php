<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\EmailLog;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Password;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class PasswordResetLinkController extends Controller
{
    /**
     * Display the password reset link request view.
     */
    public function create(): Response
    {
        return Inertia::render('Auth/ForgotPassword', [
            'status' => session('status'),
        ]);
    }

    /**
     * Handle an incoming password reset link request.
     *
     * A transport failure (SMTP down, bad credentials, timeout) must never
     * surface as a raw 500: report it, audit it (email_logs is written by the
     * NotificationFailed listener), and return one safe generic message that
     * leaks neither the exception nor whether the address exists.
     *
     * @throws ValidationException
     */
    public function store(Request $request): RedirectResponse
    {
        $request->validate([
            'email' => 'required|email',
        ]);

        try {
            $status = Password::sendResetLink(
                $request->only('email')
            );
        } catch (\Throwable $e) {
            report($e);

            ActivityLog::record(
                'PASSWORD_RESET_MAIL_FAILED',
                'Auth',
                'Reset email failed for '.EmailLog::maskAddress((string) $request->input('email'))
                    .' ['.EmailLog::classify($e).']',
                $request,
                'high'
            );

            throw ValidationException::withMessages([
                'email' => "We couldn't send the password reset email right now. Please try again later.",
            ]);
        }

        if ($status == Password::RESET_LINK_SENT) {
            return back()->with('status', __($status));
        }

        throw ValidationException::withMessages([
            'email' => [trans($status)],
        ]);
    }
}
