<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Suspended accounts (users.is_active = false) may not use the system.
 * If a session is still open when the flag flips, the very next request
 * logs the account out and lands it on the login page with an explanation.
 */
class EnsureUserIsActive
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        // Only an explicit false suspends; legacy NULL rows stay active.
        if ($user && $user->is_active === false) {
            // Always allow signing out; block everything else.
            if (! $request->routeIs('logout') && ! $request->is('logout')) {
                Auth::guard('web')->logout();
                $request->session()->invalidate();
                $request->session()->regenerateToken();

                return redirect('/login')->with(
                    'status',
                    'Your account has been suspended. Please talk to the administrator.'
                );
            }
        }

        return $next($request);
    }
}
