<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use DateTimeInterface;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\Response;

/**
 * Stamp users.last_seen_at for the signed-in account on authenticated
 * requests, at most once a minute.
 *
 * This is the offline half of the Staff User Accounts status column: the
 * `admin.presence` Pusher channel says who has a tab open right now, while
 * this column says who was around recently even after they signed out or
 * closed the browser, and it survives logout.
 *
 * Cost is bounded deliberately — it runs on the `web` group, so it sits on
 * every JSON and Inertia request: at most one indexed single-row UPDATE per
 * account per minute, and nothing at all in the common case (no second
 * query, no save when the value is fresh).
 */
class UpdateLastSeen
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user instanceof User && $this->stale($user->last_seen_at)) {
            // forceFill, not fill(): last_seen_at is deliberately absent from
            // User::$fillable, so no request payload can ever set or clear it.
            // saveQuietly skips model events and the updated_at touch — this
            // must never look like an account edit to the audit trail.
            $user->forceFill(['last_seen_at' => now()])->saveQuietly();
        }

        return $next($request);
    }

    /**
     * True when the stored value is absent, unparseable, or older than
     * (roughly) a minute.
     *
     * User::casts() normally hands us a Carbon instance, but the parse below
     * still accepts a raw string so an uncast attribute can never throw
     * inside the request cycle — a broken stamp must degrade to "re-stamp"
     * rather than to a 500. The window is measured on epoch seconds so clock
     * skew (a stamp marginally in the future) re-stamps instead of freezing.
     */
    private function stale(mixed $lastSeenAt): bool
    {
        if ($lastSeenAt instanceof DateTimeInterface) {
            $seenAt = $lastSeenAt->getTimestamp();
        } elseif (is_string($lastSeenAt) && $lastSeenAt !== '') {
            try {
                $seenAt = Carbon::parse($lastSeenAt)->getTimestamp();
            } catch (\Throwable) {
                return true;
            }
        } else {
            return true;
        }

        return abs(now()->getTimestamp() - $seenAt) >= 60;
    }
}
