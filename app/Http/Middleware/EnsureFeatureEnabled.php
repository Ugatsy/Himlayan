<?php

namespace App\Http\Middleware;

use App\Services\FeatureService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureFeatureEnabled
{
    public function handle(Request $request, Closure $next, string ...$features): Response
    {
        foreach ($features as $feature) {
            if (! FeatureService::isEnabled("feature.{$feature}")) {
                $user = $request->user();
                \App\Models\ActivityLog::record(
                    'ACCESS_DENIED',
                    'RBAC',
                    sprintf(
                        'Blocked %s (%s) from %s — feature "%s" is disabled',
                        $user?->email ?? 'guest',
                        $user?->role ?? 'unauthenticated',
                        $request->getPathInfo(),
                        $feature
                    ),
                    $request,
                    'high'
                );

                abort(404);
            }
        }

        return $next($request);
    }
}
