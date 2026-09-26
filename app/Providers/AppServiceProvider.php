<?php

namespace App\Providers;

use App\Models\Contract;
use App\Models\Plot;
use App\Observers\ContractObserver;
use App\Observers\PlotObserver;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Vite;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Vite::prefetch(concurrency: 3);

        Plot::observe(PlotObserver::class);
        Contract::observe(ContractObserver::class);

        $this->configureTrustedProxies();
        $this->configureRateLimiting();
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
    }
}
