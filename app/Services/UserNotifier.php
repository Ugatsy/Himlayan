<?php

namespace App\Services;

use App\Models\User;
use App\Models\UserNotification;
use Illuminate\Support\Str;

/**
 * Broadcasts user-facing notifications to a whole role (Cemetery Admin / Engineer /
 * Super Admin) instead of a single recipient, so staff are always kept in
 * the loop about public inquiries and cemetery occupation changes.
 */
class UserNotifier
{
    /**
     * Create a notification for every active user of the given role(s).
     *
     * @param  string|array<int, string>  $roles
     */
    public static function notifyRole(string|array $roles, string $type, string $title, string $body = '', ?string $link = null): void
    {
        $roles = (array) $roles;

        $userIds = User::query()
            ->whereIn('role', $roles)
            ->where('is_active', true)
            ->pluck('id');

        if ($userIds->isEmpty()) {
            return;
        }

        foreach ($userIds as $userId) {
            UserNotification::create([
                'id' => 'ntf-'.Str::uuid(),
                'user_id' => $userId,
                'type' => $type,
                'title' => $title,
                'body' => $body,
                'link' => $link,
            ]);
        }
    }
}