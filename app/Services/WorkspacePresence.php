<?php

namespace App\Services;

use App\Models\CemeteryMap;
use App\Models\User;
use Illuminate\Support\Str;

/**
 * Single source of truth for "may this user enter the realtime workspace of
 * cemetery X?".
 *
 * It is the callback body of routes/channels.php, the Pusher presence
 * handshake at POST /broadcasting/auth - and that handshake is the whole
 * realtime surface Laravel owns. There is no session table, no lifecycle
 * endpoint and no server-published event: the channel's member list *is* the
 * roster. Authorization is derived server-side from the cemetery id embedded
 * in the channel name, so a browser-supplied id is never trusted.
 */
class WorkspacePresence
{
    /**
     * The built-in cemetery the map loads before any CemeteryMap row exists.
     *
     * Mirrors DEFAULT_CEMETERY_ID in resources/js/constants/geo.ts: the UI
     * boots on this id, and the first boundary save creates the matching
     * cemetery_maps row. It must therefore be treated as a real cemetery for
     * authorization purposes, or an engineer would be locked out of the
     * workspace on a fresh install.
     */
    public const DEFAULT_CEMETERY_ID = 'default-himlayan';

    /**
     * True when the cemetery id refers to a cemetery that actually exists.
     *
     * A CemeteryMap is keyed by `id`, but callers pass the UI's `cemetery_id`
     * too, so both columns are accepted.
     */
    public static function cemeteryExists(string $cemeteryId): bool
    {
        if ($cemeteryId === self::DEFAULT_CEMETERY_ID) {
            return true;
        }

        return CemeteryMap::query()
            ->where('id', $cemeteryId)
            ->orWhere('cemetery_id', $cemeteryId)
            ->exists();
    }

    /**
     * Whether this account may enter a cemetery workspace at all.
     *
     * Role-derived only: engineers and super admins may open any cemetery,
     * nobody else may. There is no per-cemetery collaborator grant any more,
     * so `$cemeteryId` is accepted purely so `authorize()` keeps one call
     * site for "exists && accessible".
     */
    public static function canAccess(User $user, string $cemeteryId): bool
    {
        return in_array($user->role, [User::ROLE_ENGINEER, User::ROLE_SUPER_ADMIN], true);
    }

    /**
     * Resolve the presence payload for a channel authorisation request.
     *
     * Returns the member info handed to every other subscriber, or false to
     * deny. Returning false for both "unknown cemetery" and "no access"
     * deliberately makes the two indistinguishable, so a probing account
     * cannot enumerate which cemetery ids exist.
     */
    public static function authorize(?User $user, string $cemeteryId): bool|array
    {
        if (! $user instanceof User) {
            return false;
        }

        if (! self::cemeteryExists($cemeteryId) || ! self::canAccess($user, $cemeteryId)) {
            return false;
        }

        return self::presenceInfoFor($user);
    }

    /**
     * The only fields other subscribers ever receive about a participant.
     *
     * Deliberately excludes email and role: presence on a shared map only
     * needs a face and a stable colour.
     */
    public static function presenceInfoFor(User $user): array
    {
        return [
            'id' => (string) $user->id,
            'name' => $user->name,
            'display_avatar_url' => self::avatarUrl($user),
            'profile_color' => $user->profile_color,
        ];
    }

    /**
     * Resolve the uploaded/Google avatar to a URL the browser can fetch.
     *
     * Mirrors resolveAvatarUrl() in resources/js/Components/AccountMenu.tsx
     * exactly: an uploaded photo is stored as a bare relative path (e.g.
     * "avatars/abc.jpg") which lives under /storage/, while Google serves an
     * absolute https URL and inline data: URIs pass straight through. Sending
     * the bare path over the wire would 404 on a nested route such as
     * /engineer/workspace.
     */
    public static function avatarUrl(User $user): ?string
    {
        $url = $user->display_avatar_url;

        if (! is_string($url) || trim($url) === '') {
            return null;
        }

        if (Str::startsWith($url, ['data:', 'http', '//', '/'])) {
            return $url;
        }

        return '/storage/'.$url;
    }
}
