<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\UserInviteMail;
use App\Models\ActivityLog;
use App\Models\EmailLog;
use App\Models\Setting;
use App\Models\SocialAccount;
use App\Models\User;
use App\Models\UserInvite;
use App\Services\EmailDelivery;
use App\Support\InviteLink;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

class UserController extends Controller
{
    /**
     * Staff-account directory for the admin Users page. Omitting `page`
     * keeps the legacy full-listing shape (every existing test consumer
     * reads `data` without pagination); passing `page` returns a single
     * server-paginated slice plus the whole-table stat-card counts, which
     * the client can no longer derive from loaded rows.
     */
    public function index(Request $request): JsonResponse
    {
        $query = User::with(['socialAccounts', 'invites'])
            ->orderByDesc('created_at')
            ->orderBy('id');

        // The stat cards describe every account regardless of page —
        // computed once so both payload shapes carry it.
        $counts = $this->counts();

        if ($request->filled('page')) {
            $perPage = max(1, min(100, (int) $request->query('per_page', 10)));
            $users = $query->paginate($perPage)->withQueryString();

            return response()->json([
                'success' => true,
                'data' => $this->present($users->getCollection()),
                'pagination' => [
                    'page' => $users->currentPage(),
                    'perPage' => $users->perPage(),
                    'total' => $users->total(),
                    'totalPages' => $users->lastPage(),
                ],
                'counts' => $counts,
            ]);
        }

        return response()->json([
            'success' => true,
            'data' => $this->present($query->get()),
            'counts' => $counts,
        ]);
    }

    /**
     * Whole-table card counts (always the full roster, never the current
     * page). Five simple count queries beat one unreadable correlated
     * aggregate — the users table is dozens of rows, not millions.
     *
     * @return array{total: int, active: int, suspended: int, pendingFirstLogin: int, outstandingInvites: int}
     */
    private function counts(): array
    {
        return [
            'total' => User::count(),
            'active' => User::where('is_active', true)->count(),
            'suspended' => User::where('is_active', false)->count(),
            'pendingFirstLogin' => User::where('is_active', true)
                ->whereNull('email_verified_at')
                ->count(),
            'outstandingInvites' => User::whereHas('invites', function ($q) {
                $q->whereNull('used_at')->where('expires_at', '>', now());
            })->count(),
        ];
    }

    /**
     * Lightweight Cemetery Admin staff directory for preparer pickers on
     * Cemetery Admin-facing forms (the full users index stays super-admin only).
     */
    public function cemeteryAdminStaff(): JsonResponse
    {
        $staff = User::query()
            ->whereIn('role', [User::ROLE_CEMETERY_ADMIN, User::ROLE_SUPER_ADMIN])
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['id', 'name', 'role', 'title']);

        return response()->json(['success' => true, 'data' => $staff]);
    }

    /**
     * Admin-created accounts are the authoritative provisioning path:
     * name, email, role, and auth_method are explicitly provided — no
     * credential is ever defaulted, the invite flow (Step 5) sets it later.
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'lowercase', 'email', 'max:255', 'unique:users,email'],
            'name' => ['required_without:full_name', 'string'],
            'full_name' => ['required_without:name', 'string'],
            'title' => ['nullable', 'string'],
            'role' => ['required', 'string', 'in:super_admin,cemetery_admin,engineer'],
            'auth_method' => ['required', 'in:google,password,both'],
            'department' => ['nullable', 'string'],
            'phone' => ['nullable', 'string'],
        ]);

        $authMethod = $data['auth_method'];

        $user = User::create([
            'name' => $data['full_name'] ?? $data['name'],
            'title' => $data['title'] ?? null,
            'email' => $data['email'],
            'password' => null,
            'role' => $data['role'],
            'department' => $data['department'] ?? null,
            'phone' => $data['phone'] ?? null,
            'address' => Setting::get('address', ''),
            'is_active' => true,
            'auth_method' => $authMethod,
            'must_set_password' => $authMethod !== 'google',
            'authorized_by_user_id' => $request->user()?->id,
            'authorized_at' => now(),
        ]);

        $user->email_verified_at = null;
        $user->save();

        ActivityLog::record(
            'USER_PRE_AUTHORIZED',
            'Users',
            "Super Admin pre-authorized {$user->email} ({$user->role}, auth: {$authMethod})",
            $request
        );

        $inviteSent = false;
        $inviteUrl = null;

        if (in_array($authMethod, ['password', 'both'], true)) {
            try {
                $result = $this->issueInvite($user, $request);
                $inviteSent = $result['mailed'];
                $inviteUrl = $result['invite_url'];
            } catch (\Throwable $e) {
                report($e);
                ActivityLog::record('USER_INVITE_SEND_FAILED', 'Users', "Invite send failed for {$user->email}", $request, 'high');
                $inviteSent = false;
            }
        }

        $payload = $this->presentOne($user);
        $payload['invite_sent'] = $inviteSent;
        $payload['invite_url'] = $inviteUrl;

        return response()->json(['success' => true, 'data' => $payload], 201);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $user = User::with('socialAccounts')->find($id);

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'User not found'], 404);
        }

        return response()->json(['success' => true, 'data' => $this->presentOne($user)]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'User not found'], 404);
        }

        if (array_key_exists('password', $request->all())) {
            return response()->json([
                'success' => false,
                'error' => 'Password changes must be done by the user in their profile.',
            ], 422);
        }

        $data = $request->validate([
            'email' => ['required', 'string', 'lowercase', 'email', 'max:255', 'unique:users,email,'.$id],
            'name' => ['required_without:full_name', 'string'],
            'full_name' => ['required_without:name', 'string'],
            'title' => ['nullable', 'string'],
            'role' => ['required', 'string', 'in:super_admin,cemetery_admin,engineer'],
            'department' => ['nullable', 'string'],
            'phone' => ['nullable', 'string'],
        ]);

        $originalEmail = $user->email;
        $emailChanged = $originalEmail !== $data['email'];

        $user->name = $data['full_name'] ?? $data['name'];
        $user->title = $data['title'] ?? $user->title;
        $user->email = $data['email'];
        $user->role = $data['role'];
        $user->department = $data['department'] ?? $user->department;
        $user->phone = $data['phone'] ?? $user->phone;
        $user->address = Setting::get('address', '');

        if ($emailChanged) {
            $user->email_verified_at = null;
            $user->must_set_password = true;
        }

        $user->save();

        ActivityLog::record('ACCOUNT_UPDATED', 'Users', "Super Admin updated user {$user->email} ({$user->role})", $request);

        if ($emailChanged) {
            ActivityLog::record(
                'USER_EMAIL_CHANGED',
                'Users',
                "Super Admin changed user email from {$originalEmail} to {$user->email}",
                $request,
                'high'
            );
        }

        return response()->json(['success' => true, 'data' => $this->presentOne($user->load('socialAccounts'))]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'User not found'], 404);
        }

        if ($request->user()?->id === $user->id) {
            return response()->json(['success' => false, 'error' => 'You cannot delete your own account'], 422);
        }

        $reference = $user->email ?? $user->id;

        ActivityLog::record('ACCOUNT_DELETED', 'Users', "Super Admin deleted user {$reference}", $request, 'high');

        $this->revokeSessions($user);

        $user->delete();

        return response()->json(['success' => true]);
    }

    /**
     * Suspend an account: it can no longer sign in, and any open session is
     * revoked immediately (plus the EnsureUserIsActive middleware keeps
     * catching sessions the database driver cannot see).
     */
    public function suspend(Request $request, string $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'User not found'], 404);
        }

        if ($request->user()?->id === $user->id) {
            return response()->json(['success' => false, 'error' => 'You cannot suspend your own account'], 422);
        }

        if ($user->role === User::ROLE_SUPER_ADMIN) {
            return response()->json(['success' => false, 'error' => 'Super Admin accounts cannot be suspended'], 422);
        }

        $user->is_active = false;
        $user->save();

        $this->revokeSessions($user);

        ActivityLog::record('ACCOUNT_SUSPENDED', 'Users', "Super Admin suspended account {$user->email} ({$user->role})", $request, 'high');

        return response()->json(['success' => true, 'data' => $this->presentOne($user)]);
    }

    /** Lift a suspension so the account can sign in again. */
    public function reactivate(Request $request, string $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'User not found'], 404);
        }

        $user->is_active = true;
        $user->save();

        ActivityLog::record('ACCOUNT_REACTIVATED', 'Users', "Super Admin reactivated account {$user->email} ({$user->role})", $request);

        return response()->json(['success' => true, 'data' => $this->presentOne($user)]);
    }

    /**
     * Email a password-setup invite to a pre-authorized (passwordless)
     * account. Any previous unused invite is invalidated first.
     */
    public function sendInvite(Request $request, string $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'User not found'], 404);
        }

        if ($user->hasPassword()) {
            return response()->json(['success' => false, 'error' => 'User already has a password'], 409);
        }

        $result = $this->issueInvite($user, $request);

        return response()->json([
            'success' => true,
            'invite_sent' => $result['mailed'],
            'invite_url' => $result['invite_url'],
            'expires_at' => $result['expires_at'],
            'message' => $result['mailed']
                ? 'Invite sent'
                : 'Invite email failed to send — copy the link manually',
        ]);
    }

    /**
     * The URL of the account's currently-valid invite, for manual delivery.
     *
     * Read-only on purpose: it never mints a new token, so it cannot invalidate
     * a link that is already sitting in the invitee's inbox. This is the escape
     * hatch whenever the email cannot be relied on — SMTP bounced, the message
     * landed in Spam, or the link host is only reachable from this machine.
     */
    public function inviteUrl(Request $request, string $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'User not found'], 404);
        }

        if ($user->hasPassword()) {
            return response()->json([
                'success' => false,
                'error' => 'This user has already set a password — no invite needed.',
            ], 409);
        }

        $invite = $user->invites()
            ->whereNull('used_at')
            ->where('expires_at', '>', now())
            ->orderByDesc('created_at')
            ->first();

        if (! $invite) {
            return response()->json([
                'success' => false,
                'error' => 'No valid invite — use "Resend invite" to issue a new link.',
            ], 404);
        }

        return response()->json([
            'success' => true,
            'data' => [
                'invite_url' => InviteLink::for($invite->token),
                'expires_at' => $invite->expires_at,
                'locally_reachable' => InviteLink::pointsToLoopback(),
            ],
        ]);
    }

    /**
     * Invalidate every unused invite for a user (invite links stop working
     * immediately; already-redeemed invites are untouched).
     */
    public function revokeInvites(Request $request, string $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['success' => false, 'error' => 'User not found'], 404);
        }

        $revoked = $user->invites()->whereNull('used_at')->update(['used_at' => now()]);

        ActivityLog::record(
            'USER_INVITE_REVOKED',
            'Users',
            "Super Admin revoked {$revoked} unused invite(s) for {$user->email}",
            $request,
            'medium'
        );

        return response()->json(['success' => true, 'revoked_count' => $revoked]);
    }

    /**
     * Create a fresh invite for the user (any prior unused invite is
     * invalidated first) and email the link. A mail failure never throws:
     * it is audited and the caller still gets the URL for manual delivery.
     *
     * @return array{invite: UserInvite, invite_url: string, expires_at: \Illuminate\Support\Carbon, mailed: bool}
     */
    private function issueInvite(User $user, Request $request): array
    {
        $user->invites()->whereNull('used_at')->update(['used_at' => now()]);

        $token = Str::random(64);

        $invite = UserInvite::create([
            'id' => 'uin-'.Str::ulid(),
            'user_id' => $user->id,
            'token' => $token,
            'expires_at' => now()->addHours($user->isSuperAdmin() ? 1 : 24),
            'created_by_user_id' => Auth::id(),
        ]);

        $inviteUrl = InviteLink::for($token);

        $log = EmailDelivery::send(
            EmailLog::TYPE_USER_INVITE,
            $user->email,
            "You've been invited to Himlayan Cemetery Management",
            fn () => Mail::to($user->email)->send(new UserInviteMail($user, $inviteUrl, $invite->expires_at)),
            $user,
        );

        $mailed = $log->status === EmailLog::STATUS_SENT;

        if ($mailed) {
            ActivityLog::record('USER_INVITE_SENT', 'Users', "Invite sent to {$user->email}", $request, 'medium');
        } else {
            ActivityLog::record(
                'USER_INVITE_MAIL_FAILED',
                'Users',
                "Invite email failed for {$user->email}: [{$log->error_code}] {$log->error_message}",
                $request,
                'high'
            );
        }

        return [
            'invite' => $invite,
            'invite_url' => $inviteUrl,
            'expires_at' => $invite->expires_at,
            'mailed' => $mailed,
        ];
    }

    /**
     * Kill every live session for a user so a suspension or deletion takes
     * effect immediately instead of on the account's next request.
     */
    private function revokeSessions(User $user): void
    {
        DB::table('sessions')->where('user_id', $user->id)->delete();
    }

    /**
     * Shape a user for the admin UI: never expose passwords or OAuth
     * internals — only whether a credential type exists.
     *
     * @return array<string, mixed>
     */
    private function presentOne(User $user): array
    {
        return $this->present(collect([$user]))->first();
    }

    /**
     * @param  \Illuminate\Support\Collection<int, User>  $users
     * @return \Illuminate\Support\Collection<int, array<string, mixed>>
     */
    private function present(Collection $users): Collection
    {
        return $users->map(function (User $user) {
            $payload = $user->toArray();

            unset($payload['social_accounts']);

            $payload['google_linked'] = $user->socialAccounts
                ->contains(fn (SocialAccount $account) => $account->provider === 'google');
            $payload['has_password'] = filled($user->password);
            $payload['has_pending_invite'] = $user->invites->contains(
                fn (UserInvite $invite) => $invite->used_at === null
                    && $invite->expires_at !== null
                    && $invite->expires_at->isFuture()
            );

            return $payload;
        })->values();
    }
}
