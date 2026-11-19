<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureUserRole
{
    /**
     * Usage: `role:cemetery_admin,super_admin` logs denials as HIGH-risk security events.
     * Append the special token `silent` (e.g. `role:engineer,silent`) to deny
     * WITHOUT writing an activity-log entry — used for areas like the
     * engineer workspace where staff pokes are not security-relevant.
     */
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $silent = in_array('silent', $roles, true);
        $roles = array_values(array_filter($roles, fn ($r) => $r !== 'silent'));

        $user = $request->user();

        if (! $user || ! in_array($user->role, $roles, true)) {
            if (! $silent) {
                // Security trail: every blocked access attempt is logged as a
                // high-risk event so admins can track probing accounts.
                \App\Models\ActivityLog::record(
                    'ACCESS_DENIED',
                    'RBAC',
                    sprintf(
                        'Blocked %s (%s) from accessing %s — required role: %s',
                        $user?->email ?? 'guest',
                        $user?->role ?? 'unauthenticated',
                        $request->getPathInfo(),
                        implode(',', $roles)
                    ),
                    $request,
                    'high'
                );
            }

            abort(403);
        }

        return $next($request);
    }
}
