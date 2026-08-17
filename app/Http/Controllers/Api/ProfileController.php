<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Setting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

class ProfileController extends Controller
{
    /**
     * Get the currently authenticated user's profile.
     */
    public function show(Request $request): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $request->user()]);
    }

    /**
     * Update the currently authenticated user's own profile.
     */
    public function update(Request $request): JsonResponse
    {
        $user = $request->user();

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'unique:users,email,'.$user->id],
            'phone' => ['nullable', 'string', 'regex:/^\d{11}$/'],
            'department' => ['nullable', 'string'],
            'address' => ['nullable', 'string'],
            'avatar' => ['nullable', 'string'],
            'current_password' => ['nullable', 'string'],
            'new_password' => ['nullable', 'string', 'min:8', 'confirmed'],
        ]);

        if (! empty($data['current_password']) || ! empty($data['new_password'])) {
            if (empty($data['current_password']) || ! Hash::check($data['current_password'], $user->password)) {
                return response()->json(['success' => false, 'message' => 'Current password is incorrect.'], 422);
            }
        }

        $user->name = $data['name'];
        $user->email = $data['email'];
        $user->phone = $data['phone'] ?? $user->phone;
        $user->department = $data['department'] ?? $user->department;
        $user->address = Setting::get('address', '');

        if (array_key_exists('avatar', $data)) {
            $user->avatar = ($data['avatar'] === null || $data['avatar'] === '') ? null : $data['avatar'];
        }

        if (! empty($data['new_password'])) {
            $user->password = Hash::make($data['new_password']);
        }

        $user->save();

        ActivityLog::record('UPDATE_PROFILE', 'Profile', "User updated their own profile ({$user->email})", $request);

        return response()->json(['success' => true, 'data' => $user]);
    }
}
