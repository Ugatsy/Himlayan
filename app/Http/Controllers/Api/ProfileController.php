<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Setting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ProfileController extends Controller
{
    /**
     * Get the currently authenticated user's profile.
     */
    public function show(Request $request): JsonResponse
    {
        $user = $request->user();

        return response()->json([
            'success' => true,
            'data' => [...$user->toArray(), 'has_password' => $user->hasPassword()],
        ]);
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
        ]);

        $user->name = $data['name'];
        $user->email = $data['email'];
        $user->phone = $data['phone'] ?? $user->phone;
        // Institution is globally managed, never taken from the payload.
        $user->department = Setting::get('default_department', $user->department);
        $user->address = Setting::get('address', '');

        if (array_key_exists('avatar', $data)) {
            $user->avatar = ($data['avatar'] === null || $data['avatar'] === '') ? null : $data['avatar'];
        }

        $user->save();

        ActivityLog::record('UPDATE_PROFILE', 'Profile', "User updated their own profile ({$user->email})", $request);

        return response()->json(['success' => true, 'data' => $user]);
    }
}
