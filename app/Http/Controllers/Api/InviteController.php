<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\CemeteryCollaborator;
use App\Models\CemeteryMap;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

class InviteController extends Controller
{
    private const CEMETERY_MAP_CACHE_KEY = 'cemetery_maps.public';

    /**
     * List collaborators (including pending invites) for a cemetery.
     */
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'cemetery_id' => ['required', 'string'],
        ]);

        $rows = CemeteryCollaborator::active()
            ->with(['user:id,name,email,avatar', 'inviter:id,name,email'])
            ->where('cemetery_id', $data['cemetery_id'])
            ->orderByDesc('created_at')
            ->get()
            ->map(function (CemeteryCollaborator $row) {
                return $this->serialize($row);
            });

        return response()->json(['success' => true, 'data' => $rows]);
    }

    /**
     * Create an invite. Without an email this just generates a shareable
     * link; with an email it records a direct invite for that address.
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'cemetery_id' => ['required', 'string'],
            'email' => ['nullable', 'email'],
            'role' => ['required', 'string', 'in:editor,viewer'],
        ]);

        $user = $request->user();

        $token = 'ENG-'.strtoupper(Str::random(10));

        $collaborator = CemeteryCollaborator::create([
            'cemetery_id' => $data['cemetery_id'],
            'token' => $token,
            'inviter_id' => $user?->id ?? 'system',
            'email' => $data['email'] ?? null,
            'role' => $data['role'],
            'status' => CemeteryCollaborator::STATUS_PENDING,
            'expires_at' => now()->addDays(CemeteryCollaborator::INVITE_TTL_DAYS),
        ]);

        ActivityLog::record(
            'CREATE_INVITE',
            'Collaboration',
            ($data['email'] ?? 'Link') . " invite created for cemetery {$data['cemetery_id']}",
            $request
        );

        return response()->json([
            'success' => true,
            'data' => $this->serialize($collaborator->fresh()),
            'link' => url('/engineer/invite/'.$collaborator->token),
        ]);
    }

    /**
     * Revoke an invite or remove a collaborator from the cemetery.
     */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $collaborator = CemeteryCollaborator::find($id);

        if (! $collaborator) {
            return response()->json(['success' => false, 'error' => 'Collaborator not found'], 404);
        }

        $collaborator->update(['status' => CemeteryCollaborator::STATUS_REVOKED]);

        Cache::forget(self::CEMETERY_MAP_CACHE_KEY);

        ActivityLog::record(
            'REVOKE_INVITE',
            'Collaboration',
            "Revoked collaborator access for cemetery {$collaborator->cemetery_id}",
            $request
        );

        return response()->json(['success' => true, 'data' => $this->serialize($collaborator->fresh())]);
    }

    /**
     * Accept a pending invite (authenticated user). Grants them access to
     * the cemetery by binding their user id to the collaborator row.
     */
    public function accept(Request $request, string $token): JsonResponse
    {
        $user = $request->user();

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'Authentication required'], 401);
        }

        $collaborator = CemeteryCollaborator::where('token', $token)
            ->where('status', CemeteryCollaborator::STATUS_PENDING)
            ->first();

        if (! $collaborator) {
            return response()->json(['success' => false, 'error' => 'Invite is invalid or expired'], 404);
        }

        if ($collaborator->expires_at && $collaborator->expires_at->isPast()) {
            return response()->json(['success' => false, 'error' => 'Invite has expired'], 410);
        }

        // If the email was pre-bound, make sure the acceptee matches it.
        if ($collaborator->email && strtolower((string) $collaborator->email) !== strtolower((string) $user->email)) {
            return response()->json([
                'success' => false,
                'error' => "This invite was sent to {$collaborator->email}. Use that account to accept.",
            ], 403);
        }

        $collaborator->update([
            'user_id' => $user->id,
            'status' => CemeteryCollaborator::STATUS_ACCEPTED,
            'accepted_at' => now(),
            'last_seen_at' => now(),
        ]);

        Cache::forget(self::CEMETERY_MAP_CACHE_KEY);

        ActivityLog::record(
            'ACCEPT_INVITE',
            'Collaboration',
            "{$user->email} accepted invite for cemetery {$collaborator->cemetery_id}",
            $request
        );

        return response()->json([
            'success' => true,
            'data' => $this->serialize($collaborator->fresh()),
            'cemetery_id' => $collaborator->cemetery_id,
        ]);
    }

    /**
     * Presence heartbeat. Frontend calls this periodically while a user is
     * in the workspace so collaborators can be shown as online.
     */
    public function heartbeat(Request $request): JsonResponse
    {
        $data = $request->validate([
            'cemetery_id' => ['required', 'string'],
        ]);

        $user = $request->user();

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'Authentication required'], 401);
        }

        CemeteryCollaborator::where('cemetery_id', $data['cemetery_id'])
            ->where('user_id', $user->id)
            ->where('status', CemeteryCollaborator::STATUS_ACCEPTED)
            ->update(['last_seen_at' => now()]);

        return response()->json(['success' => true]);
    }

    /**
     * Look up the cemetery identity for an invite token so the accept page
     * can render a friendly name.
     */
    public function preview(string $token): JsonResponse
    {
        $collaborator = CemeteryCollaborator::where('token', $token)
            ->where('status', CemeteryCollaborator::STATUS_PENDING)
            ->first();

        if (! $collaborator) {
            return response()->json(['success' => false, 'error' => 'Invite is invalid or expired'], 404);
        }

        $maps = Cache::remember(self::CEMETERY_MAP_CACHE_KEY, 3600, function () {
            return CemeteryMap::orderByDesc('created_at')->get()->toArray();
        });

        $map = collect($maps)
            ->first(fn (array $m) => $m['cemetery_id'] === $collaborator->cemetery_id || $m['id'] === $collaborator->cemetery_id);

        $inviter = $collaborator->inviter()->first();

        return response()->json([
            'success' => true,
            'data' => $this->serialize($collaborator),
            'cemetery' => [
                'id' => $collaborator->cemetery_id,
                'name' => $map['name'] ?? 'Himlayan Cemetery',
            ],
            'inviter' => $inviter ? $inviter->only(['name', 'email']) : null,
        ]);
    }

    private function serialize(CemeteryCollaborator $collaborator): array
    {
        $user = $collaborator->user;

        $isOnline = $collaborator->status === CemeteryCollaborator::STATUS_ACCEPTED
            && $collaborator->last_seen_at
            && $collaborator->last_seen_at->gt(now()->subSeconds(CemeteryCollaborator::ONLINE_WINDOW_SECONDS));

        return [
            'id' => $collaborator->id,
            'cemetery_id' => $collaborator->cemetery_id,
            'token' => $collaborator->token,
            'email' => $collaborator->email,
            'role' => $collaborator->role,
            'status' => $collaborator->status,
            'expires_at' => $collaborator->expires_at?->toIso8601String(),
            'accepted_at' => $collaborator->accepted_at?->toIso8601String(),
            'last_seen_at' => $collaborator->last_seen_at?->toIso8601String(),
            'is_online' => $isOnline,
            'user' => $user ? [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'avatar' => $user->avatar,
            ] : null,
            'inviter' => $collaborator->inviter ? $collaborator->inviter->only(['id', 'name', 'email']) : null,
        ];
    }
}
