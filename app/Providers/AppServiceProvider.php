<?php

namespace App\Providers;

use App\Models\ActivityLog;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\EmailLog;
use App\Models\Plot;
use App\Observers\ContractObserver;
use App\Observers\DeceasedRecordObserver;
use App\Observers\PlotObserver;
use App\Services\PathfindingService;
use App\Support\GoogleRedirectUri;
use App\Support\Seo\PageMeta;
use App\Support\Seo\SsrGateway;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;
use Illuminate\Notifications\Events\NotificationFailed;
use Illuminate\Notifications\Events\NotificationSent;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Vite;
use Illuminate\Support\Facades\View;
use Illuminate\Support\ServiceProvider;
use Illuminate\Support\Str;
use Inertia\Ssr\Gateway;

class AppServiceProvider extends ServiceProvider
{
/**
     * Register the application services.
     */
    public function register(): void
    {
        // Bound as a singleton so PathfindingService's per-request graph memo is
        // actually shared: the same instance that answers `findPath` is the one
        // the mutation endpoints call `forget()` on after editing the network.
        $this->app->singleton(PathfindingService::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Vite::prefetch(concurrency: 3);

        Plot::observe(PlotObserver::class);
        Contract::observe(ContractObserver::class);
        DeceasedRecord::observe(DeceasedRecordObserver::class);

        // Replaces Inertia's own HttpGateway binding (registered in
        // `register()`, which always runs before any `boot()`) so SSR is only
        // attempted for routes whose component can actually be rendered in Node.
        $this->app->bind(Gateway::class, SsrGateway::class);

        $this->configureTrustedProxies();
        $this->configureRateLimiting();
        $this->configureEmailObservability();
        $this->normalizeGoogleRedirectUris();
        $this->sharePageMetaWithTheRootView();
        $this->brandPasswordResetMail();
    }

    /**
     * Swap Laravel's stock reset email for the Himlayan-branded template.
     * Only the mail body changes — the notification stays `ResetPassword`,
     * which EmailLog keys its PASSWORD_RESET type on.
     */
    private function brandPasswordResetMail(): void
    {
        ResetPassword::toMailUsing(function (object $notifiable, string $token): MailMessage {
            $url = url(route('password.reset', [
                'token' => $token,
                'email' => $notifiable->getEmailForPasswordReset(),
            ], false));
            $expiresIn = (int) config('auth.passwords.'.config('auth.defaults.passwords').'.expire');
            $data = ['user' => $notifiable, 'resetUrl' => $url, 'expiresIn' => $expiresIn];

            return (new MailMessage)
                ->subject('Reset your Himlayan password')
                ->view(['emails.password-reset', 'emails.password-reset-text'], $data);
        });
    }

    /**
     * Hand the root Blade view its `<head>` payload at render time.
     *
     * A view composer rather than a `View::share()` in HandleInertiaRequests,
     * because the Inertia middleware belongs to the `web` group — which only
     * runs once a route has *matched*. A 404 throws during route resolution,
     * so the middleware never executes and a shared variable would be undefined
     * on exactly the page that must still render (and must still carry
     * `noindex`). Composers run whenever the view is rendered, error page
     * included.
     */
    private function sharePageMetaWithTheRootView(): void
    {
        View::composer('app', function ($view): void {
            $view->with('seoMeta', PageMeta::forRequest(request()));
        });
    }

    /**
     * Central email delivery observability.
     *
     * Every notification that actually travels the 'mail' channel — the
     * synchronous password-reset notification and the queued business
     * notifications alike — leaves an email_logs row (sent or failed with a
     * safe error category). Permanently failed queued email jobs are also
     * escalated to activity_logs so a dead queue worker or dead SMTP
     * transport can never fail silently. Mailable sends are logged by
     * EmailDelivery at their call sites.
     */
    private function configureEmailObservability(): void
    {
        Event::listen(NotificationSent::class, function (NotificationSent $event): void {
            try {
                if ($event->channel !== 'mail') {
                    return;
                }

                $recipient = (string) ($event->notifiable->email ?? '');

                if ($recipient === '') {
                    return;
                }

                EmailLog::sent(
                    EmailLog::typeForNotification($event->notification),
                    $recipient,
                    EmailLog::subjectFor($event->notification, $event->notifiable),
                    EmailLog::relatedForNotification($event->notification),
                );
            } catch (\Throwable $e) {
                report($e);
            }
        });

        Event::listen(NotificationFailed::class, function (NotificationFailed $event): void {
            try {
                if ($event->channel !== 'mail') {
                    return;
                }

                $recipient = (string) ($event->notifiable->email ?? '');

                if ($recipient === '') {
                    return;
                }

                EmailLog::failed(
                    EmailLog::typeForNotification($event->notification),
                    $recipient,
                    EmailLog::subjectFor($event->notification, $event->notifiable),
                    EmailLog::relatedForNotification($event->notification),
                    $event->data['exception'] ?? null,
                );
            } catch (\Throwable $e) {
                report($e);
            }
        });

        // A queued email notification that exhausted its retries is a
        // permanent failure — surface it in the audit trail (email_logs
        // already has the per-attempt rows). Never throw: this listener
        // runs inside Job::fail()'s finally, where an exception would
        // abort failed_jobs logging and the other JobFailed listeners.
        Event::listen(JobFailed::class, function (JobFailed $event): void {
            try {
                $command = (string) ($event->job->payload()['data']['command'] ?? '');

                // A queued *mail* delivery: the serialized SendQueuedNotifications
                // command whose channels array is exactly the mail channel.
                if (! str_contains($command, 'SendQueuedNotifications') || ! str_contains($command, 's:4:"mail"')) {
                    return;
                }

                $exception = $event->exception;

                ActivityLog::record(
                    'QUEUED_EMAIL_FAILED',
                    'Mail',
                    Str::limit(
                        'Queued email job permanently failed ('.$event->job->uuid().'): '
                        .$exception::class.': '.EmailLog::scrub($exception->getMessage()),
                        250,
                    ),
                    null,
                    'medium',
                );
            } catch (\Throwable $e) {
                report($e);
            }
        });
    }

    /**
     * Trust forwarded headers only when explicitly configured: spoofed
     * X-Forwarded-For must not be able to fake client IPs for rate limiting
     * or the audit trail. Render sets TRUSTED_PROXIES="*" (only Render's
     * proxy reaches the container); leave unset for direct deployments.
     * Reads config (not env()) so it also works with a cached config.
     */
    private function configureTrustedProxies(): void
    {
        $proxies = config('app.trusted_proxies');

        if (! filled($proxies)) {
            return;
        }

        TrustProxies::at($proxies);
        TrustProxies::withHeaders(
            Request::HEADER_X_FORWARDED_FOR | Request::HEADER_X_FORWARDED_PROTO,
        );
    }

    /**
     * Normalise the Google OAuth redirect URIs once, at the config layer.
     *
     * Socialite reads `services.google.redirect` in TWO places: the outbound
     * authorization request, and the token exchange on the callback. Google
     * requires the `redirect_uri` on the token request to be identical to the
     * one the authorization request carried, so normalising only at the call
     * site that builds the redirect URL leaves the exchange sending the raw
     * (possibly `//`-laden) value — which Google answers with
     * `redirect_uri_mismatch`, surfacing as a bare provider error on the
     * login page. Normalising the config fixes every consumer at once.
     */
    private function normalizeGoogleRedirectUris(): void
    {
        foreach (['redirect', 'link_redirect'] as $key) {
            $configured = config("services.google.{$key}");

            if (! filled($configured)) {
                continue;
            }

            config()->set(
                "services.google.{$key}",
                GoogleRedirectUri::normalize((string) $configured)
            );
        }
    }

    /**
     * Named throttles for credential-entry endpoints. Keyed on email+IP (or
     * IP alone where no identifier is available) so a single attacker cannot
     * grind password or OAuth endpoints unbounded.
     */
    private function configureRateLimiting(): void
    {
        RateLimiter::for('login', function (Request $request) {
            $email = strtolower((string) $request->input('email'));

            return [
                Limit::perMinute(5)->by($email.'|'.$request->ip()),
                Limit::perMinute(20)->by($request->ip()),
            ];
        });

        RateLimiter::for('google-auth', function (Request $request) {
            return Limit::perMinute(10)->by($request->ip());
        });

        RateLimiter::for('password-reset', function (Request $request) {
            $email = strtolower((string) $request->input('email'));

            return [
                Limit::perMinute(5)->by($email.'|'.$request->ip()),
                Limit::perMinute(20)->by($request->ip()),
            ];
        });

        // PIN-confirmed password changes: 5 requests / 10 min per user
        // (a request that fails validation still consumes a slot — the
        // limiter runs before the controller).
        RateLimiter::for('password-change', function (Request $request) {
            return Limit::perMinutes(10, 5)->by(
                'password-change|'.($request->user()?->id ?? $request->ip())
            );
        });

        // PIN confirmation attempts: 10 / 10 min per user — a 6-digit PIN
        // has 1M combinations, so 10 tries per window is brute-force safe.
        RateLimiter::for('password-change-confirm', function (Request $request) {
            return Limit::perMinutes(10, 10)->by(
                'password-change-confirm|'.($request->user()?->id ?? $request->ip())
            );
        });

        // AI Help Bot: every request spends provider tokens, so this budget is
        // hardcoded like the credential endpoints above rather than configured
        // in config/rate-limiting.php — an env edit should not be able to uncap
        // a billable endpoint. 60 questions / 5 min per account is generous for
        // staff (public visitors no longer have access) and tight enough that a
        // runaway client cannot run up a bill. It stacks on the group's generic
        // `throttle:api` write budget instead of replacing it.
        RateLimiter::for('help-bot', function (Request $request) {
            return Limit::perMinutes(5, 60)->by(
                'help-bot|'.($request->user()?->getAuthIdentifier() ?? $request->ip())
            );
        });

        $this->configureApiRateLimiting();
    }

    /**
     * Throttles for the session-authenticated JSON API under the `api` prefix.
     *
     * One named limiter rather than two, because the read/write tier is a
     * property of the request method: a single `throttle:api` on the route
     * group in routes/web.php cannot drift out of sync with the numbers here
     * the way two per-route middleware strings can.
     *
     * Identity is the account when there is one, falling back to the IP for
     * the guest-only public slice. Every signed-in request is additionally
     * charged against a per-IP ceiling, so a single address cannot mint a
     * fresh per-user budget for every session it manages to hold.
     *
     * Must run inside the `web` middleware group (it is — the api prefix
     * applies `web` before `throttle:api`), otherwise `$request->user()` is
     * null for every call and the per-account budgets silently collapse into
     * the guest ones.
     */
    private function configureApiRateLimiting(): void
    {
        RateLimiter::for('api', function (Request $request) {
            $config = config('rate-limiting.api');

            $decay = max(1, (int) $config['decay_minutes']);
            $read = max(0, (int) $config['read_per_window']);
            $write = max(0, (int) $config['write_per_window']);
            $guestRead = max(0, (int) $config['guest_read_per_window']);
            $guestWrite = max(0, (int) $config['guest_write_per_window']);
            $perIp = max(0, (int) $config['per_ip_ceiling']);

            // HEAD/OPTIONS are preflights/shape probes, not reads of record.
            $isRead = in_array($request->getRealMethod(), ['GET', 'HEAD', 'OPTIONS'], true);

            $userId = $request->user()?->getAuthIdentifier();

            if ($userId === null) {
                // Guest: the IP is the only identity there is, so one limit
                // keyed on it — returning a second limit with the same key
                // would just double-charge the same bucket.
                $budget = $isRead ? $guestRead : $guestWrite;

                if ($budget > 0) {
                    return Limit::perMinutes($decay, $budget)->by('api|'.$request->ip());
                }

                // Tier switched off — fall back to the per-IP ceiling alone
                // if one is configured, otherwise genuinely unlimited.
                return $perIp > 0
                    ? Limit::perMinutes($decay, $perIp)->by('api|'.$request->ip())
                    : Limit::none();
            }

            $budget = $isRead ? $read : $write;
            $tier = $isRead ? 'read' : 'write';

            $limits = [];

            if ($budget > 0) {
                $limits[] = Limit::perMinutes($decay, $budget)->by("api|{$tier}|{$userId}");
            }

            if ($perIp > 0) {
                $limits[] = Limit::perMinutes($decay, $perIp)->by('api|all|'.$request->ip());
            }

            // Both budgets zeroed out via config means "no limit" — Limit::none()
            // rather than a limit with a nonsensical max of 0, which would
            // refuse every single request.
            return $limits === [] ? Limit::none() : $limits;
        });
    }
}
