<?php

namespace App\Http\Requests\Auth;

use App\Models\ActivityLog;
use Illuminate\Auth\Events\Lockout;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class LoginRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
        ];
    }

    /**
     * Attempt to authenticate the request's credentials.
     *
     * @throws ValidationException
     */
    public function authenticate(): void
    {
        $this->ensureIsNotRateLimited();

        $attemptedEmail = Str::lower(trim((string) $this->string('email')));

        // Stored emails are lowercase (enforced at every write path) — match
        // case-insensitively so typed casing never fails a valid credential.
        $this->merge(['email' => $attemptedEmail]);

        if (! Auth::attempt($this->only('email', 'password'), $this->boolean('remember'))) {
            RateLimiter::hit($this->throttleKey());

            ActivityLog::record(
                'LOGIN_FAILED',
                'Auth',
                "Failed password login for {$attemptedEmail} — reason: invalid credentials",
                $this,
                'medium'
            );

            throw ValidationException::withMessages([
                'email' => trans('auth.failed'),
            ]);
        }

        $user = Auth::user();

        // Suspended accounts may not sign in at all.
        // Only an explicit false suspends; legacy NULL rows stay active.
        if ($user && $user->is_active === false) {
            ActivityLog::record(
                'LOGIN_FAILED',
                'Auth',
                "Rejected password login for {$user->email} — reason: account suspended",
                $this,
                'high'
            );

            Auth::guard('web')->logout();

            throw ValidationException::withMessages([
                'email' => 'Your account has been suspended. Please talk to the administrator.',
            ]);
        }

        RateLimiter::clear($this->throttleKey());

        if ($user) {
            try {
                $user->forceFill(['last_login_at' => now()])->save();
            } catch (\Throwable $e) {
                // Telemetry only — a failed timestamp write must never fail
                // an otherwise successful login (schema drift, etc.).
                report($e);
            }

            ActivityLog::record(
                'LOGIN_SUCCESS',
                'Auth',
                "Password login succeeded for {$user->email}",
                $this
            );
        }
    }

    /**
     * Ensure the login request is not rate limited.
     *
     * @throws ValidationException
     */
    public function ensureIsNotRateLimited(): void
    {
        if (! RateLimiter::tooManyAttempts($this->throttleKey(), 5)) {
            return;
        }

        event(new Lockout($this));

        $seconds = RateLimiter::availableIn($this->throttleKey());

        // Audit the lockout once per window (not on every blocked request)
        // so a flood of throttled attempts cannot drown the audit trail.
        $lockoutLogKey = 'login-lockout-logged:'.$this->throttleKey();
        if (! RateLimiter::tooManyAttempts($lockoutLogKey, 1)) {
            RateLimiter::hit($lockoutLogKey, max(60, $seconds));

            ActivityLog::record(
                'LOGIN_FAILED',
                'Auth',
                'Rejected password login — reason: too many attempts ('.ceil($seconds / 60).' minute(s) lockout)',
                $this,
                'high'
            );
        }

        throw ValidationException::withMessages([
            'email' => trans('auth.throttle', [
                'seconds' => $seconds,
                'minutes' => ceil($seconds / 60),
            ]),
        ]);
    }

    /**
     * Get the rate limiting throttle key for the request.
     */
    public function throttleKey(): string
    {
        return Str::transliterate(Str::lower(trim((string) $this->string('email'))).'|'.$this->ip());
    }
}
