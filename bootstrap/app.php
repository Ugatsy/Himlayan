<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->web(append: [
            \App\Http\Middleware\HandleInertiaRequests::class,
            \App\Http\Middleware\EnsureUserIsActive::class,
            \Illuminate\Http\Middleware\AddLinkHeadersForPreloadedAssets::class,
        ]);

        if (env('APP_ENV') === 'testing') {
            $middleware->preventRequestForgery(except: ['*']);
        }

        // Proxy trust is applied in AppServiceProvider::boot() from
        // config('app.trusted_proxies') — the config repository is not
        // loaded yet when this middleware closure runs.

        $middleware->alias([
            'role' => \App\Http\Middleware\EnsureUserRole::class,
            'feature' => \App\Http\Middleware\EnsureFeatureEnabled::class,
            'feature_for_role' => \App\Http\Middleware\EnsureFeatureForRole::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*'),
        );

        // Friendly branded pages for HTTP errors instead of raw Laravel views.
        // API routes keep their JSON error payloads.
        $exceptions->respond(function (
            \Illuminate\Http\Response|\Symfony\Component\HttpFoundation\Response $response,
            \Throwable $exception,
            \Illuminate\Http\Request $request,
        ) {
            $status = $response->getStatusCode();

            if (! $request->is('api/*') && in_array($status, [403, 404, 500, 503], true)) {
                return Inertia\Inertia::render('Public/ErrorPage', ['status' => $status])
                ->toResponse($request)
                ->setStatusCode($status);
            }

            if ($status === 419) {
                return redirect()->back()
                    ->with('message', 'The page expired — please try again.');
            }

            return $response;
        });
    })->create();
