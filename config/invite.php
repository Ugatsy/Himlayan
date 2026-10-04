<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Invite link host
    |--------------------------------------------------------------------------
    |
    | Password-invite links are opened on somebody else's machine, so they must
    | not inherit a local APP_URL: a dev box on http://127.0.0.1:8000 emits a
    | link only the sender can open — and Gmail treats a raw-IP, non-HTTPS link
    | as a strong spam signal. Pin the publicly reachable host here when APP_URL
    | is a local address; leave null to follow APP_URL.
    |
    */

    'base_url' => env('INVITE_BASE_URL'),

    /*
    |--------------------------------------------------------------------------
    | Reply-To for invite mail
    |--------------------------------------------------------------------------
    |
    | Where replies to an invite should land. Defaults to the From address.
    |
    */

    'reply_to' => env('INVITE_REPLY_TO'),

    /*
    |--------------------------------------------------------------------------
    | List-Unsubscribe endpoint
    |--------------------------------------------------------------------------
    |
    | One-click unsubscribe URL or mailto: address advertised in the
    | List-Unsubscribe header. Gmail and Yahoo require it of bulk senders and
    | its absence is a positive spam signal. Leave null to omit the header.
    |
    */

    'list_unsubscribe' => env('INVITE_LIST_UNSUBSCRIBE'),

];