<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Http\RedirectResponse;

/**
 * Single source of truth for "where does a user land right after signing in?"
 * — used by the password login, the Google SSO callback, and the invite
 * acceptance flow so the role-based decision can never drift between them.
 *
 * The role home always wins when the session holds no deep link. A stored
 * "intended" URL is honored only when it points inside an area the user's own
 * role may reach — otherwise a stale deep link (e.g. /cemetery-admin/map opened while
 * logged out) would override the role decision and bounce any user into a
 * 403 regardless of who they are.
 */
class PostLoginRedirector
{
    /**
     * Redirect a freshly authenticated user: their role home, or the intended
     * deep link when that destination is reachable for their role.
     */
    public function redirect(User $user): RedirectResponse
    {
        $intended = session()->pull('url.intended');

        if (is_string($intended) && $intended !== '' && $this->isReachableBy($intended, $user)) {
            return redirect()->to($intended);
        }

        return redirect()->to($this->homeFor($user));
    }

    /**
     * The role home destination — no session (intended URL) involved.
     * engineer → /engineer, cemetery_admin → /cemetery-admin/dashboard, everyone else → /dashboard
     * (which itself role-dispatches to /admin/dashboard).
     */
    public function homeFor(User $user): string
    {
        if ($user->isEngineer()) {
            return route('engineer.home', absolute: false);
        }

        if ($user->isCemeteryAdmin()) {
            return route('cemetery-admin.dashboard', absolute: false);
        }

        return route('dashboard', absolute: false);
    }

    /**
     * Role-namespaced areas (/engineer, /cemetery-admin, /admin) are private to their
     * role; everything else (shared pages such as /dashboard or /profile,
     * legacy paths, public pages) stays reachable for any signed-in user.
     */
    private function isReachableBy(string $url, User $user): bool
    {
        $path = parse_url($url, PHP_URL_PATH);

        if (! is_string($path) || $path === '') {
            $path = '/';
        }

        if ($this->within($path, '/engineer')) {
            return $user->isEngineer();
        }

        if ($this->within($path, '/cemetery-admin')) {
            return $user->isCemeteryAdmin();
        }

        if ($this->within($path, '/admin')) {
            return $user->isSuperAdmin();
        }

        return true;
    }

    private function within(string $path, string $prefix): bool
    {
        return $path === $prefix || str_starts_with($path, $prefix.'/');
    }
}
