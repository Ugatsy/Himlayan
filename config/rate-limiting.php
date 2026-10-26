<?php

return [

    /*
    |--------------------------------------------------------------------------
    | API Rate Limits
    |--------------------------------------------------------------------------
    |
    | Budgets for the session-authenticated JSON API under the `api` prefix
    | in routes/web.php. Reads and writes are tiered separately: the map and
    | the dashboards fan out into a lot of GETs on every render, while the
    | writes are the ones worth protecting.
    |
    | These are env-configurable so a deployment can loosen them without a
    | redeploy — a shared-office NAT in front of the Engineer Workspace is the
    | realistic reason to raise `per_ip_ceiling`. Setting a value to 0
    | disables that individual limit rather than blocking every request.
    |
    | Credential endpoints (login, Google OAuth, password reset/change) are
    | NOT configured here: they are deliberately hardcoded in
    | AppServiceProvider::configureRateLimiting() so the numbers cannot be
    | raised away by a well-meaning env edit.
    |
    */

    'api' => [

        /*
        | Length of the rolling window, in minutes. `perMinute()` below is
        | exactly `perMinutes(1, …)`, so a window change only needs this one
        | value touched.
        */
        'decay_minutes' => (int) env('RATE_LIMIT_API_DECAY_MINUTES', 1),

        // Signed-in users — the identity is the account, not the address.
        //
        // The write budget is generous on purpose: the Engineer Workspace
        // legitimately spends dozens of writes a minute during normal editing
        // (drag-end PUTs, debounced replace-all connection syncs, bulk
        // duplicate/import batches). At 60/min a single busy session tripped
        // the limiter constantly, and the client used to compound it by
        // retrying every 429 — a self-sustaining storm. The client no longer
        // retries 429s, but the budget still has to fit real editing.
        'read_per_window' => (int) env('RATE_LIMIT_API_READ', 300),
        'write_per_window' => (int) env('RATE_LIMIT_API_WRITE', 240),

        /*
        | Guests only reach the public slice (plots, burials, pathfinding,
        | settings/public, the inquiry submissions), and there the IP is the
        | only identity available. Writes are tight because the two
        | POST endpoints here are anonymous form submissions — this is the
        | spam guard for them.
        */
        'guest_read_per_window' => (int) env('RATE_LIMIT_API_GUEST_READ', 60),
        'guest_write_per_window' => (int) env('RATE_LIMIT_API_GUEST_WRITE', 10),

        /*
        | Ceiling for a single IP across *all* signed-in identities. Without
        | it, one address behind a proxy or a compromised session could spend
        | a fresh per-user budget per account it holds. Sized above the sum of
        | a couple of engineer sessions so a shared-office NAT is not the
        | thing that throttles legitimate map editing.
        */
        'per_ip_ceiling' => (int) env('RATE_LIMIT_API_PER_IP', 600),

    ],

];