<?php

namespace App\Http\Middleware;

use App\Services\FeatureService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureFeatureForRole
{
    public function handle(Request $request, Closure $next, string $module): Response
    {
        $user = $request->user();

        if (! $user || ! FeatureService::roleCan($user->role, $module)) {
            \App\Models\ActivityLog::record(
                'ACCESS_DENIED',
                'RBAC',
                sprintf(
                    'Blocked %s (%s) from %s — module "%s" not permitted for role',
                    $user?->email ?? 'guest',
                    $user?->role ?? 'unauthenticated',
                    $request->getPathInfo(),
                    $module
                ),
                $request,
                'high'
            );

            abort(403);
        }

        return $next($request);
    }
}
