<?php

namespace App\Http\Controllers;

use App\Http\Requests\ProfileUpdateRequest;
use App\Models\ActivityLog;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Redirect;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use Inertia\Response;

class ProfileController extends Controller
{
    /**
     * Display the user's profile form.
     */
    public function edit(Request $request): Response
    {
        $user = $request->user();

        $googleLinked = $user->socialAccounts()
            ->where('provider', 'google')
            ->exists();

        return Inertia::render('Profile/Edit', [
            'mustVerifyEmail' => $request->user() instanceof MustVerifyEmail,
            'status' => session('status'),
            'hasPassword' => $user->hasPassword(),
            'googleLinked' => $googleLinked,
            // Linking requires a Google email matching the account email,
            // so the account email is the linked Google email.
            'googleEmail' => $googleLinked ? $user->email : null,
            'authMethod' => $user->auth_method,
            'lastPasswordChange' => $user->password_changed_at?->toIso8601String(),
        ]);
    }

    /**
     * Update the user's profile information.
     */
    public function update(ProfileUpdateRequest $request): RedirectResponse
    {
        $user = $request->user();
        $data = $request->validated();

        if (isset($data['avatar'])) {
            if ($data['avatar'] === '' || $data['avatar'] === null) {
                unset($data['avatar']);
            } elseif ($request->hasFile('avatar')) {
                if ($user->avatar && Storage::disk('public')->exists($user->avatar)) {
                    Storage::disk('public')->delete($user->avatar);
                }

                $data['avatar'] = $request->file('avatar')->store('avatars', 'public');
            }
        }

        if (isset($data['phone']) && $data['phone'] === '') {
            $data['phone'] = null;
        }

        $user->fill($data);

        if ($user->isDirty('email')) {
            $user->email_verified_at = null;
        }

        $user->save();

        ActivityLog::record('UPDATE_PROFILE', 'Profile', "User {$user->email} updated their profile via the settings page.", $request);

        return Redirect::route('profile.edit');
    }

    /**
     * Delete the user's account.
     */
    public function destroy(Request $request): RedirectResponse
    {
        $request->validate([
            'password' => ['required', 'current_password'],
        ]);

        $user = $request->user();

        ActivityLog::record('DELETE_ACCOUNT', 'Profile', "User {$user->email} deleted their own account.", $request, 'high');

        Auth::logout();

        $user->delete();

        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return Redirect::to('/');
    }
}
