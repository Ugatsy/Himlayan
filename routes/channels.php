<?php

/*
|--------------------------------------------------------------------------
| Broadcast Channels
|--------------------------------------------------------------------------
|
| Channel definitions live in this file rather than inline in
| bootstrap/app.php so they can be required on every application boot —
| including boots that read a cached route file, where the `then` routing
| callback never runs. This handshake is the *entire* realtime surface
| Laravel owns: App\Services\WorkspacePresence decides membership, Pusher
| holds the member list, and there is no session table, lifecycle endpoint
| or server-published event behind it.
|
| The cemetery id is taken from the channel name only. A browser-supplied
| cemetery id in a request body is never trusted.
|
| NOTE the missing `presence-` prefix: PusherBroadcaster::auth() calls
| normalizeChannelName() on the incoming channel_name before matching it
| against these patterns, so a pattern is always written WITHOUT the
| private-/presence- guard prefix. The prefix still appears on the wire —
| PresenceChannel::broadcastOn() prepends it when the event is triggered —
| it just never appears here.
|
*/

use App\Services\WorkspacePresence;
use Illuminate\Support\Facades\Broadcast;

Broadcast::channel('engineer.cemetery.{cemeteryId}', function ($user, string $cemeteryId) {
    return WorkspacePresence::authorize($user, $cemeteryId);
});
