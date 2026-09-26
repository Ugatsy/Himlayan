<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Setting;
use App\Models\SocialAccount;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class UserController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => $this->present(User::with('socialAccounts')->orderBy('created_at')->get()),
        ]);
    }

    /**
     * Lightweight RCC staff directory for preparer pickers on RCC-facing
     * forms (the full users index stays super-admin only).
     */
    public function rccStaff(): JsonResponse
    {
        $staff = User::query()
            ->whereIn('role', [User::ROLE_RCC, User::ROLE_SUPER_ADMIN])
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['id', 'name', 'role', 'title']);

        return response()->json(['success' => true, 'data' => $staff]);
    }

    /**
     * Admin-created accounts are the authoritative provisioning path:
     * name, email, role, status, and password are all explicitly provided —
     * never defaulted to a known credential.
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'lowercase', 'email', 'max:255', 'unique:users,email'],
            'name' => ['required_without:full_name', 'string'],
            'full_name' => ['required_without:name', 'string'],
            'title' => ['nullable', 'string'],
            'role' => ['required', 'string', 'in:super_admin,rcc,engineer'],
            'password' => ['required', 'string', 'min:8'],
            'department' => ['nullable', 'string'],
            'phone' => ['nullable', 'string'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $user = User::create([
            'name' => $data['full_name'] ?? $data['name'],
            'title' => $data['title'] ?? null,
            'email' => $data['email'],
            'password' => $data['password'],
            'role' => $data['role'],
            'department' => $data['department'] ?? null,
            'phone' => $data['phone'] ?? null,
            'address' => Setting::get('address', ''),
            'is_active' => $data['is_active'] ?? true,
        ]);

        ActivityLog::record('ACCOUNT_CREATED', 'Users', "Super Admin created user {$user->email} ({$user->role})", $request);

        return response()->json(['success' => true, 'data' => $this->presentOne($user)]);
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

        $data = $request->validate([
            'email' => ['required', 'string', 'lowercase', 'email', 'max:255', 'unique:users,email,'.$id],
            'name' => ['required_without:full_name', 'string'],
            'full_name' => ['required_without:name', 'string'],
            'title' => ['nullable', 'string'],
            'role' => ['required', 'string', 'in:super_admin,rcc,engineer'],
            'password' => ['nullable', 'string', 'min:8'],
            'department' => ['nullable', 'string'],
            'phone' => ['nullable', 'string'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $wasActive = $user->is_active;

        $user->name = $data['full_name'] ?? $data['name'];
        $user->title = $data['title'] ?? $user->title;
        $user->email = $data['email'];
        $user->role = $data['role'];
        $user->department = $data['department'] ?? $user->department;
        $user->phone = $data['phone'] ?? $user->phone;
        $user->address = Setting::get('address', '');

        if (isset($data['is_active'])) {
            $user->is_active = $data['is_active'];
        }

        if (! empty($data['password'])) {
            $user->password = Hash::make($data['password']);
        }

        $user->save();

        if ($user->is_active !== $wasActive) {
            $this->recordStatusChange($user, $request);
        } else {
            ActivityLog::record('ACCOUNT_UPDATED', 'Users', "Super Admin updated user {$user->email} ({$user->role})", $request);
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

    private function recordStatusChange(User $user, Request $request): void
    {
        if ($user->is_active) {
            ActivityLog::record('ACCOUNT_REACTIVATED', 'Users', "Super Admin reactivated account {$user->email} ({$user->role})", $request);

            return;
        }

        $this->revokeSessions($user);

        ActivityLog::record('ACCOUNT_SUSPENDED', 'Users', "Super Admin suspended account {$user->email} ({$user->role})", $request, 'high');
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

            return $payload;
        })->values();
    }
}
