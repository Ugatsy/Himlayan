<?php

namespace App\Http\Middleware;

use App\Models\Setting;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class CountWebsiteVisits
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        // Count public page views, excluding prefetches and Inertia data refreshes.
        if ($request->isMethod('GET') && $response->isSuccessful()
            && $request->routeIs('home', 'map', 'inquiry', 'inquirer-form')
            && ! $request->hasHeader('X-Inertia-Partial-Data')
            && ! str_contains(strtolower($request->header('Purpose', '').$request->header('Sec-Purpose', '')), 'prefetch')) {
            try {
                Setting::incrementCounter('website_visit_count');
            } catch (\Throwable $exception) {
                // Analytics failures must not replace a successfully rendered page.
                report($exception);
            }
        }

        return $response;
    }
}
