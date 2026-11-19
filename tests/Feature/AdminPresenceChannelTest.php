<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Broadcasting\BroadcastManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Tests\TestCase;

/**
 * Staff presence: the Pusher handshake for `admin.presence`.
 *
 * The handshake is the whole realtime surface this feature owns — there is
 * no session row, no lifecycle endpoint and no server-published event behind
 * it, so every assertion here is about POST /broadcasting/auth and the
 * `user_info` payload other subscribers receive.
 *
 * The Pusher SDK signs presence channels locally (HMAC over socket_id +
 * channel + member data), so these tests run offline with dummy credentials.
 */
class AdminPresenceChannelTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->usePusherBroadcaster();
    }

    // ------------------------------------------------------------------
    // Channel authorisation
    // ------------------------------------------------------------------

    public function test_super_admin_may_authorize_the_admin_presence_channel(): void
    {
        $admin = User::factory()->create(['role' => User::ROLE_SUPER_ADMIN]);

        $response = $this->actingAs($admin)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-admin.presence',
        ]);

        $response->assertOk();

        $channelData = json_decode((string) $response->json('channel_data'), true);

        self::assertIsArray($channelData);
        self::assertSame((string) $admin->id, $channelData['user_id']);
    }

    public function test_cemetery_admin_user_may_authorize_the_admin_presence_channel(): void
    {
        $cemeteryAdmin = User::factory()->create(['role' => User::ROLE_CEMETERY_ADMIN]);

        $response = $this->actingAs($cemeteryAdmin)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-admin.presence',
        ]);

        $response->assertOk();

        $channelData = json_decode((string) $response->json('channel_data'), true);

        self::assertSame((string) $cemeteryAdmin->id, $channelData['user_id']);
    }

    public function test_engineer_may_authorize_the_admin_presence_channel(): void
    {
        $engineer = User::factory()->create(['role' => User::ROLE_ENGINEER]);

        $response = $this->actingAs($engineer)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-admin.presence',
        ]);

        $response->assertOk();

        $channelData = json_decode((string) $response->json('channel_data'), true);

        self::assertSame((string) $engineer->id, $channelData['user_id']);
    }

    public function test_unauthenticated_request_is_rejected_before_channel_evaluation(): void
    {
        $this->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-admin.presence',
        ])->assertUnauthorized();
    }

    // ------------------------------------------------------------------
    // Presence payload
    // ------------------------------------------------------------------

    public function test_payload_carries_id_name_role_and_never_email(): void
    {
        $admin = User::factory()->create(['role' => User::ROLE_SUPER_ADMIN]);

        $response = $this->actingAs($admin)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-admin.presence',
        ])->assertOk();

        $info = json_decode((string) $response->json('channel_data'), true)['user_info'];

        self::assertSame(['id', 'name', 'role'], array_keys($info));
        self::assertSame((string) $admin->id, $info['id']);
        self::assertSame($admin->name, $info['name']);
        self::assertSame(User::ROLE_SUPER_ADMIN, $info['role']);
        self::assertArrayNotHasKey('email', $info);
        self::assertArrayNotHasKey('password', $info);
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /**
     * Point the default broadcaster at Pusher with dummy credentials.
     *
     * phpunit.xml pins BROADCAST_CONNECTION=null, so routes/channels.php
     * registers its patterns on the NullBroadcaster when the app boots. The
     * channel registry lives on the broadcaster *instance*, so swapping the
     * driver afterwards would hand out a broadcaster that has never seen the
     * pattern and denies everything — hence forgetDrivers() + re-require.
     *
     * The Pusher SDK only signs locally on this path; the REST API is never
     * reached, so dummy credentials are enough and the suite stays offline.
     */
    private function usePusherBroadcaster(): void
    {
        Config::set('broadcasting.default', 'pusher');
        Config::set('broadcasting.connections.pusher', [
            'driver' => 'pusher',
            'key' => 'test-key',
            'secret' => 'test-secret',
            'app_id' => 'test-app-id',
            'options' => [
                'cluster' => 'ap1',
                'host' => 'api-ap1.pusher.com',
                'port' => 443,
                'scheme' => 'https',
                'encrypted' => true,
                'useTLS' => true,
            ],
            'client_options' => [],
        ]);

        app(BroadcastManager::class)->forgetDrivers();

        require base_path('routes/channels.php');
    }
}
