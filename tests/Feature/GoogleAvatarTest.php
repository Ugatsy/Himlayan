<?php

namespace Tests\Feature;

use App\Models\SocialAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The shell can show a Google profile picture when the signed-in account has
 * Google linked. These tests pin the precedence rules and — importantly — that
 * exposing the value on auth.user cannot introduce an N+1 anywhere else.
 */
class GoogleAvatarTest extends TestCase
{
    use RefreshDatabase;

    private const GOOGLE_PHOTO = 'https://lh3.googleusercontent.com/a/ACg8oc/example=s96-c';

    private function user(array $attributes = []): User
    {
        return User::forceCreate(array_merge([
            'id' => 'avatar-user',
            'name' => 'Avatar Tester',
            'email' => 'avatar-tester@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => User::ROLE_CEMETERY_ADMIN,
            'is_active' => true,
            'email_verified_at' => now(),
        ], $attributes));
    }

    private function linkGoogle(User $user, ?string $avatarUrl = self::GOOGLE_PHOTO): SocialAccount
    {
        return $user->socialAccounts()->create([
            'provider' => 'google',
            'provider_id' => 'google-'.uniqid(),
            'avatar_url' => $avatarUrl,
            'google_self_linked' => true,
        ]);
    }

    public function test_no_google_link_exposes_no_google_avatar(): void
    {
        $user = $this->user();
        $user->load('socialAccounts');

        $this->assertNull($user->google_avatar_url);
        $this->assertNull($user->display_avatar_url);
    }

    public function test_linked_google_photo_is_exposed(): void
    {
        $user = $this->user();
        $this->linkGoogle($user);

        $fresh = User::with('socialAccounts')->find($user->id);

        $this->assertSame(self::GOOGLE_PHOTO, $fresh->google_avatar_url);
        $this->assertSame(self::GOOGLE_PHOTO, $fresh->display_avatar_url);
    }

    public function test_uploaded_photo_wins_over_the_google_photo(): void
    {
        $user = $this->user(['avatar' => 'avatars/mine.jpg']);
        $this->linkGoogle($user);

        $fresh = User::with('socialAccounts')->find($user->id);

        // The Google picture is still available...
        $this->assertSame(self::GOOGLE_PHOTO, $fresh->google_avatar_url);
        // ...but a deliberate upload is never silently replaced by it.
        $this->assertSame('avatars/mine.jpg', $fresh->display_avatar_url);
    }

    public function test_blank_or_missing_provider_photo_yields_null(): void
    {
        $user = $this->user();
        $link = $this->linkGoogle($user, null);

        $this->assertNull(
            User::with('socialAccounts')->find($user->id)->google_avatar_url
        );

        // Whitespace is not a picture either. social_accounts enforces one
        // row per (provider, user), so update in place.
        $link->forceFill(['avatar_url' => '   '])->save();

        $this->assertNull(
            User::with('socialAccounts')->find($user->id)->google_avatar_url
        );
    }

    public function test_non_google_provider_is_ignored(): void
    {
        $user = $this->user();
        $user->socialAccounts()->create([
            'provider' => 'other',
            'provider_id' => 'other-1',
            'avatar_url' => self::GOOGLE_PHOTO,
            'google_self_linked' => false,
        ]);

        $fresh = User::with('socialAccounts')->find($user->id);
        $this->assertNull($fresh->google_avatar_url);
    }

    /**
     * The accessors are appended to every User serialisation, so they must
     * not query when the relation is absent — otherwise the admin user list
     * and the staff picker would silently gain an N+1.
     */
    public function test_exposing_the_avatar_never_introduces_an_n_plus_one(): void
    {
        $this->user();
        $this->user(['id' => 'avatar-user-2', 'email' => 'avatar2@himlayan.gov.ph']);
        $this->user(['id' => 'avatar-user-3', 'email' => 'avatar3@himlayan.gov.ph']);
        $this->user(['id' => 'avatar-user-4', 'email' => 'avatar4@himlayan.gov.ph']);
        $this->user(['id' => 'avatar-user-5', 'email' => 'avatar5@himlayan.gov.ph']);

        // Fetch outside the log, then serialise.
        $bulk = User::limit(5)->get();

        DB::flushQueryLog();
        DB::enableQueryLog();
        foreach ($bulk as $user) {
            $user->toArray();
        }
        $queries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertSame(0, $queries, 'serialising users must not query social_accounts');
    }

    public function test_auth_user_shared_prop_carries_the_google_photo(): void
    {
        $user = $this->user();
        $this->linkGoogle($user);

        $this->actingAs($user)
            ->get('/cemetery-admin/dashboard')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('CemeteryAdmin/CemeteryAdminDashboardPage')
                ->where('auth.user.google_avatar_url', self::GOOGLE_PHOTO)
                ->where('auth.user.display_avatar_url', self::GOOGLE_PHOTO)
            );
    }

    public function test_auth_user_shared_prop_is_null_without_a_link(): void
    {
        $user = $this->user();

        $this->actingAs($user)
            ->get('/cemetery-admin/dashboard')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('auth.user.google_avatar_url', null)
                ->where('auth.user.display_avatar_url', null)
            );
    }
}
