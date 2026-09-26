<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AuthenticationTest extends TestCase
{
    use RefreshDatabase;

    public function test_login_screen_can_be_rendered(): void
    {
        $response = $this->get('/login');

        $response->assertStatus(200);
    }

    public function test_users_can_authenticate_using_the_login_screen(): void
    {
        $user = User::factory()->create();

        $response = $this->post('/login', [
            'email' => $user->email,
            'password' => 'password',
        ]);

        $this->assertAuthenticated();
        // The factory uses the DB default role (rcc) — role-based redirect.
        $response->assertRedirect(route('rcc.dashboard', absolute: false));
    }

    public function test_users_can_not_authenticate_with_invalid_password(): void
    {
        $user = User::factory()->create();

        $this->post('/login', [
            'email' => $user->email,
            'password' => 'wrong-password',
        ]);

        $this->assertGuest();
    }

    public function test_users_can_logout(): void
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user)->post('/logout');

        $this->assertGuest();
        $response->assertRedirect('/');
    }

    public function test_login_success_failure_and_logout_are_audited(): void
    {
        $user = User::factory()->create(['email' => 'audit.subject@example.com']);

        $this->post('/login', [
            'email' => $user->email,
            'password' => 'wrong-password',
        ]);
        $this->assertGuest();
        $this->assertDatabaseHas('activity_logs', ['action' => 'LOGIN_FAILED']);

        $this->post('/login', [
            'email' => $user->email,
            'password' => 'password',
        ]);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'LOGIN_SUCCESS',
            'user_email' => 'audit.subject@example.com',
        ]);

        $this->post('/logout');
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'LOGOUT',
            'user_email' => 'audit.subject@example.com',
        ]);
    }

    public function test_login_audit_never_records_passwords(): void
    {
        $user = User::factory()->create(['email' => 'secret.check@example.com']);

        $this->post('/login', [
            'email' => $user->email,
            'password' => 'wrong-password-value',
        ]);

        $descriptions = \App\Models\ActivityLog::pluck('description')->implode(' ');
        self::assertStringNotContainsString('wrong-password-value', $descriptions);
        self::assertStringContainsString('secret.check@example.com', $descriptions);
    }
}
