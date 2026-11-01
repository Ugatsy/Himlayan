<?php

use Illuminate\Broadcasting\BroadcastController;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

$app = Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        then: function (): void {
            /*
            |----------------------------------------------------------------------
            | Broadcast channel authentication
            |----------------------------------------------------------------------
            | Registered here instead of Broadcast::routes() so the endpoint
            | keeps the `auth` guard and the CSRF check that helper strips:
            | it has to behave like every other session-authenticated endpoint
            | under /api (web + auth + PreventRequestForgery). The socket
            | handshake is a POST carrying a Pusher socket_id and channel_name
            | from the browser's own session, so it is exactly as forgery-
            | sensitive as any other state-bearing request.
            |
            | Channel *definitions* are not routes and therefore cannot live
            | here — see the $app->booted() below.
            */
            Route::middleware(['web', 'auth'])->match(
                ['get', 'post'],
                '/broadcasting/auth',
                [BroadcastController::class, 'authenticate'],
            );
        },
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->web(append: [
            \App\Http\Middleware\HandleInertiaRequests::class,
            \App\Http\Middleware\EnsureUserIsActive::class,
            \Illuminate\Http\Middleware\AddLinkHeadersForPreloadedAssets::class,
            \App\Http\Middleware\UpdateLastSeen::class,
            \App\Http\Middleware\CountWebsiteVisits::class,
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
        // /broadcasting/auth is a web route (session cookie + CSRF) but it
        // is consumed by an XHR from the socket client, not by a browser
        // navigation. Without the second predicate an unauthenticated
        // handshake would 302 to the Inertia login page and the client would
        // try to parse HTML as a Pusher auth response.
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->is('broadcasting/auth'),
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

/*
|--------------------------------------------------------------------------
| Broadcast channel definitions
|--------------------------------------------------------------------------
| Broadcast::channel() is not a route, so it has to run on *every* boot —
| including boots that read a cached route file, where the `then` callback
| above is skipped (see RouteServiceProvider::loadCachedRoutes()). Without
| this hook, `php artisan route:cache` in deploy.yml would silently drop
| presence authorisation and every socket would be denied.
|
| Registered before the RouteServiceProvider's own booted callback, so the
| definitions are in place before any request is handled. setCompiledRoutes()
| replaces only the route collection, so it cannot undo them.
*/
$app->booted(static function (): void {
    require __DIR__.'/../routes/channels.php';
});

return $app;
