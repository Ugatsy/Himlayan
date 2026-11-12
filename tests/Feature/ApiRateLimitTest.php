<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * Rate limiting for the `api` prefix group (throttle:api) and the credential
 * endpoints that already had named limiters.
 *
 * The two properties worth pinning are the tiering and the identity. The
 * limiter picks its budget from the HTTP method and keys on the *account*
 * rather than the address — get either wrong and a legitimate multi-tab user
 * locks themselves out, or one shared office IP throttles the whole office.
 */
class ApiRateLimitTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        return User::factory()->create([
            'role' => 'super_admin',
            'email_verified_at' => now(),
            'password' => Hash::make('password'),
        ]);
    }

    /**
     * Overwrite the live config so the test does not depend on the shipped
     * defaults (which are deliberately generous and would need hundreds of
     * requests to trip).
     */
    private function budget(int $read = 5, int $write = 3, int $guestRead = 4, int $guestWrite = 2, int $perIp = 0): void
    {
        config([
            'rate-limiting.api.read_per_window' => $read,
            'rate-limiting.api.write_per_window' => $write,
            'rate-limiting.api.guest_read_per_window' => $guestRead,
            'rate-limiting.api.guest_write_per_window' => $guestWrite,
            'rate-limiting.api.per_ip_ceiling' => $perIp,
        ]);
    }

    public function test_reads_are_throttled_for_guests_on_the_public_slice(): void
    {
        $this->budget();

        // 4 allowed, the 5th is over the guest read budget.
        foreach (range(1, 4) as $ignored) {
            $this->getJson('/api/settings/public')->assertOk();
        }

        $this->getJson('/api/settings/public')->assertStatus(429);
    }

    public function test_guest_writes_get_a_tighter_budget_than_guest_reads(): void
    {
        $this->budget();

        // guest_write_per_window = 2, so the 3rd POST is throttled.
        $this->postJson('/api/inquirer-inquiries', ['name' => 'A'])->assertStatus(422);
        $this->postJson('/api/inquirer-inquiries', ['name' => 'B'])->assertStatus(422);
        $this->postJson('/api/inquirer-inquiries', ['name' => 'C'])->assertStatus(429);
    }

    public function test_a_throttled_api_response_carries_retry_after_and_json(): void
    {
        $this->budget();

        foreach (range(1, 5) as $ignored) {
            $this->getJson('/api/settings/public');
        }

        $response = $this->getJson('/api/settings/public');

        $response->assertStatus(429);
        // Clients surface this header in logs/debugging even though they no
        // longer auto-retry 429s (retrying re-spends an exhausted budget).
        $response->assertHeader('Retry-After');
        // A 429 on /api must be JSON — an error page would break every
        // Promise.all batch on the page rather than just the one call.
        $response->assertHeader('Content-Type', 'application/json');
        $this->assertSame(
            'Too Many Attempts.',
            $response->json('message'),
        );
    }

    public function test_read_and_write_budgets_are_separate_for_a_signed_in_user(): void
    {
        $this->budget();

        $admin = $this->admin();

        // Exhaust the read budget (5) — writes have their own bucket, so a
        // POST immediately afterwards must still get through.
        foreach (range(1, 5) as $ignored) {
            $this->actingAs($admin)->getJson('/api/settings')->assertOk();
        }

        $this->actingAs($admin)->getJson('/api/settings')->assertStatus(429);

        // Writes draw on a separate bucket, so the exhausted read budget
        // must not block a POST. (The status itself is irrelevant here —
        // only that the limiter let it through.)
        $this->actingAs($admin)
            ->putJson('/api/settings', [])
            ->assertSuccessful();
    }

    public function test_the_budget_is_keyed_on_the_account_not_the_address(): void
    {
        $this->budget();

        $first = $this->admin();
        $second = User::factory()->create([
            'role' => 'super_admin',
            'email_verified_at' => now(),
            'password' => Hash::make('password'),
        ]);

        foreach (range(1, 5) as $ignored) {
            $this->actingAs($first)->getJson('/api/settings')->assertOk();
        }

        $this->actingAs($first)->getJson('/api/settings')->assertStatus(429);

        // Same IP (the test client does not change it), different account —
        // so a second session on one machine must not inherit the lockout.
        $this->actingAs($second)->getJson('/api/settings')->assertOk();
    }

    public function test_per_ip_ceiling_applies_across_identities(): void
    {
        // A ceiling of 3 is well below both users' own budgets (5 reads each).
        $this->budget(read: 50, perIp: 3);

        $first = $this->admin();
        $second = User::factory()->create([
            'role' => 'super_admin',
            'email_verified_at' => now(),
            'password' => Hash::make('password'),
        ]);

        $this->actingAs($first)->getJson('/api/settings')->assertOk();
        $this->actingAs($first)->getJson('/api/settings')->assertOk();
        $this->actingAs($second)->getJson('/api/settings')->assertOk();

        // The fourth request over this address is refused even though only
        // the second account has spent anything at all.
        $this->actingAs($second)->getJson('/api/settings')->assertStatus(429);
    }

    public function test_a_zero_budget_disables_that_limit_rather_than_blocking_everything(): void
    {
        $this->budget(read: 0, write: 0, guestRead: 0, guestWrite: 0);

        foreach (range(1, 12) as $ignored) {
            $this->getJson('/api/settings/public')->assertOk();
        }
    }

    public function test_login_still_locks_out_after_five_failed_attempts(): void
    {
        User::factory()->create([
            'email' => 'target@example.com',
            'email_verified_at' => now(),
            'password' => Hash::make('correct-password'),
        ]);

        foreach (range(1, 5) as $ignored) {
            $this->post('/login', [
                'email' => 'target@example.com',
                'password' => 'wrong-password',
            ]);
        }

        // The point of the lockout: the CORRECT password is refused too, so
        // an attacker cannot use the window to keep probing. Layer-agnostic on
        // purpose — whichever limiter (route `throttle:login` or
        // LoginRequest::ensureIsNotRateLimited) trips first, the request dies.
        $this->post('/login', [
            'email' => 'target@example.com',
            'password' => 'correct-password',
        ])->assertStatus(429);

        $this->assertGuest();
    }
}