<?php

namespace Tests\Feature;

use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class LoginJsonTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        User::forceCreate([
            'id' => 'test-admin-login',
            'name' => 'Super Admin User',
            'email' => 'admin@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'super_admin',
            'is_active' => true,
            'email_verified_at' => now(),
        ]);
    }

    public function test_json_login_authenticates_and_dashboard_accessible(): void
    {
        Plot::factory()->count(5)->create();

        $this->postJson('/login', [
            'email' => 'admin@himlayan.gov.ph',
            'password' => 'Admin@123',
        ])->assertRedirect(route('dashboard'));

        $this->assertAuthenticated();

        $this->getJson('/api/dashboard')
            ->assertOk()
            ->assertJsonPath('data.totalPlots', 5);

        $this->getJson('/api/audit')->assertOk();
        // Only the super_admin created in setUp() exists.
        $this->getJson('/api/users')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_json_login_with_bad_credentials_stays_guest(): void
    {
        $response = $this->postJson('/login', [
            'email' => 'admin@himlayan.gov.ph',
            'password' => 'wrong-password',
        ]);

        $this->assertContains($response->status(), [302, 422]);
        $this->assertGuest();
    }
}
