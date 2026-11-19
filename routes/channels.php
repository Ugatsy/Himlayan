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

use App\Models\User;
use App\Services\WorkspacePresence;
use Illuminate\Support\Facades\Broadcast;

Broadcast::channel('engineer.cemetery.{cemeteryId}', function ($user, string $cemeteryId) {
    return WorkspacePresence::authorize($user, $cemeteryId);
});

/*
| Staff presence for the Admin User Accounts page: "who has a tab open right
| now". Open to every role that can appear in that table, so the roster shows
| admins, Cemetery Admins and engineers alike. Unlike the workspace channel above
| there is no id to derive anything from — the role gate and the payload are
| the whole callback.
|
| `full_name` (the name accessor) and `role` are all the directory needs to
| label a live badge; email is deliberately never handed to other subscribers.
*/
Broadcast::channel('admin.presence', function ($user) {
    if (! $user instanceof User || ! in_array($user->role, User::ROLES, true)) {
        return false;
    }

    return [
        'id' => (string) $user->id,
        'name' => $user->full_name,
        'role' => $user->role,
    ];
});
