<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * UpdateLastSeen — the offline half of the Staff User Accounts status column.
 *
 * The stamp has to be cheap enough to sit on the `web` group, so the whole
 * contract is: write on the first authenticated request, then stay quiet for
 * a minute, then write again.
 */
class UpdateLastSeenMiddlewareTest extends TestCase
{
    use RefreshDatabase;

    public function test_first_authenticated_request_stamps_last_seen_at(): void
    {
        $user = User::factory()->create(['role' => User::ROLE_SUPER_ADMIN]);

        self::assertNull($user->last_seen_at);

        $this->actingAs($user)->getJson('/api/users')->assertOk();

        $fresh = $user->fresh();
        self::assertNotNull($fresh->last_seen_at);
        self::assertTrue($fresh->last_seen_at->lessThanOrEqualTo(now()));
    }

    public function test_stamp_is_not_refreshed_within_sixty_seconds(): void
    {
        $user = User::factory()->create(['role' => User::ROLE_SUPER_ADMIN]);
        $user->forceFill(['last_seen_at' => now()->subSeconds(30)])->save();
        $before = $user->fresh()->last_seen_at;

        self::assertNotNull($before);

        $this->actingAs($user)->getJson('/api/users')->assertOk();

        self::assertTrue($before->equalTo($user->fresh()->last_seen_at));
    }

    public function test_stamp_is_refreshed_after_sixty_seconds(): void
    {
        $user = User::factory()->create(['role' => User::ROLE_SUPER_ADMIN]);
        $user->forceFill(['last_seen_at' => now()->subSeconds(61)])->save();
        $before = $user->fresh()->last_seen_at;

        $this->actingAs($user)->getJson('/api/users')->assertOk();

        $after = $user->fresh()->last_seen_at;

        self::assertTrue($after->greaterThan($before));
        self::assertTrue($after->lessThanOrEqualTo(now()));
    }

    public function test_unauthenticated_requests_never_touch_the_column(): void
    {
        $user = User::factory()->create(['role' => User::ROLE_SUPER_ADMIN]);

        $this->getJson('/api/users')->assertUnauthorized();

        self::assertNull($user->fresh()->last_seen_at);
    }
}
