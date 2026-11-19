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
        // The factory uses the DB default role (cemetery_admin) — role-based redirect.
        $response->assertRedirect(route('cemetery-admin.dashboard', absolute: false));
    }

    public function test_engineer_login_redirects_to_the_engineer_home(): void
    {
        $user = User::factory()->create([
            'email' => 'engineer.password@example.com',
            'role' => User::ROLE_ENGINEER,
        ]);

        $response = $this->post('/login', [
            'email' => $user->email,
            'password' => 'password',
        ]);

        $this->assertAuthenticatedAs($user);
        $response->assertRedirect(route('engineer.home', absolute: false));
    }

    public function test_super_admin_login_is_sent_to_the_admin_dashboard(): void
    {
        $user = User::factory()->create([
            'email' => 'super.admin.password@example.com',
            'role' => User::ROLE_SUPER_ADMIN,
        ]);

        $response = $this->post('/login', [
            'email' => $user->email,
            'password' => 'password',
        ]);

        $this->assertAuthenticatedAs($user);
        // /dashboard role-dispatches super_admins to /admin/dashboard.
        $response->assertRedirect(route('dashboard', absolute: false));
        $this->get('/dashboard')->assertRedirect(route('admin.dashboard', absolute: false));
    }

    public function test_login_ignores_an_intended_url_outside_the_users_role(): void
    {
        $user = User::factory()->create([
            'email' => 'engineer.stale.intended@example.com',
            'role' => User::ROLE_ENGINEER,
        ]);

        $response = $this->withSession(['url.intended' => route('cemetery-admin.map')])
            ->post('/login', [
                'email' => $user->email,
                'password' => 'password',
            ]);

        $this->assertAuthenticatedAs($user);
        $response->assertRedirect(route('engineer.home', absolute: false));
    }

    public function test_login_honors_an_intended_url_inside_the_users_role(): void
    {
        $user = User::factory()->create([
            'email' => 'cemetery-admin.deep.link@example.com',
            'role' => User::ROLE_CEMETERY_ADMIN,
        ]);

        $intended = route('cemetery-admin.contracts');

        $response = $this->withSession(['url.intended' => $intended])
            ->post('/login', [
                'email' => $user->email,
                'password' => 'password',
            ]);

        $this->assertAuthenticatedAs($user);
        $response->assertRedirect($intended);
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
