<?php

namespace Tests\Feature;

use App\Models\SocialAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class ProfilePageSmokeTest extends TestCase
{
    use RefreshDatabase;

    public function test_profile_page_renders_with_sign_in_method_props(): void
    {
        $user = User::factory()->create([
            'password' => null,
            'auth_method' => 'google',
        ]);

        $response = $this->actingAs($user)->get('/profile');

        $response->assertOk();
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Profile/Edit')
            ->where('hasPassword', false)
            ->where('googleLinked', false)
            ->where('googleEmail', null)
            ->where('authMethod', 'google')
            ->where('lastPasswordChange', null));
    }

    public function test_profile_page_shows_google_linked_when_social_account_exists(): void
    {
        $user = User::factory()->create(['email' => 'linked@himlayan.test']);
        SocialAccount::create([
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'g-uid-1',
        ]);

        $response = $this->actingAs($user)->get('/profile');

        $response->assertOk();
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Profile/Edit')
            ->where('hasPassword', true)
            ->where('googleLinked', true)
            ->where('googleEmail', 'linked@himlayan.test'));
    }

    public function test_profile_page_exposes_last_password_change(): void
    {
        $user = User::factory()->create([
            'password_changed_at' => now()->subDay(),
        ]);

        $response = $this->actingAs($user)->get('/profile');

        $response->assertOk();
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Profile/Edit')
            ->where('hasPassword', true)
            ->where('lastPasswordChange', $user->password_changed_at->toIso8601String()));
    }
}
