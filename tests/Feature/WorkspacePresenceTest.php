<?php

namespace Tests\Feature;

use App\Models\CemeteryMap;
use App\Models\User;
use App\Services\WorkspacePresence;
use Illuminate\Broadcasting\BroadcastManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Engineer Workspace realtime presence: the Pusher channel handshake.
 *
 * That handshake is the whole realtime surface Laravel owns - there is no
 * session table, no lifecycle endpoint, no server-published event and no
 * cron behind it, so every assertion here is about POST /broadcasting/auth.
 *
 * The Pusher SDK signs presence channels locally (HMAC over socket_id + channel
 * + member data), so these tests run offline with dummy credentials — the
 * Pusher REST API is never reached.
 */
class WorkspacePresenceTest extends TestCase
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

    public function test_engineer_may_authorize_the_presence_channel_of_an_existing_cemetery(): void
    {
        $cemetery = $this->cemetery();
        $engineer = User::factory()->create(['role' => User::ROLE_ENGINEER]);

        $response = $this->actingAs($engineer)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-engineer.cemetery.'.$cemetery->id,
        ]);

        $response->assertOk();

        $channelData = json_decode((string) $response->json('channel_data'), true);

        self::assertIsArray($channelData);
        self::assertSame((string) $engineer->id, $channelData['user_id']);
        self::assertSame($engineer->name, $channelData['user_info']['name']);
    }

    public function test_super_admin_may_authorize_the_presence_channel(): void
    {
        $cemetery = $this->cemetery();
        $admin = User::factory()->create(['role' => User::ROLE_SUPER_ADMIN]);

        $response = $this->actingAs($admin)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-engineer.cemetery.'.$cemetery->id,
        ]);

        $response->assertOk();

        $channelData = json_decode((string) $response->json('channel_data'), true);

        self::assertSame((string) $admin->id, $channelData['user_id']);
    }

    public function test_unrelated_cemetery_admin_user_is_denied_the_presence_channel(): void
    {
        $cemetery = $this->cemetery();
        $cemeteryAdmin = User::factory()->create(['role' => User::ROLE_CEMETERY_ADMIN]);

        $this->actingAs($cemeteryAdmin)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-engineer.cemetery.'.$cemetery->id,
        ])->assertForbidden();
    }

    public function test_unknown_cemetery_is_denied_the_presence_channel(): void
    {
        $engineer = User::factory()->create(['role' => User::ROLE_ENGINEER]);

        $this->actingAs($engineer)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-engineer.cemetery.cemetery-'.Str::uuid(),
        ])->assertForbidden();
    }

    public function test_unauthenticated_request_is_rejected_before_channel_evaluation(): void
    {
        $cemetery = $this->cemetery();

        $this->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-engineer.cemetery.'.$cemetery->id,
        ])->assertUnauthorized();
    }

    public function test_builtin_default_cemetery_is_authorizable_before_any_map_is_saved(): void
    {
        $engineer = User::factory()->create(['role' => User::ROLE_ENGINEER]);

        self::assertTrue(WorkspacePresence::cemeteryExists(WorkspacePresence::DEFAULT_CEMETERY_ID));

        $this->actingAs($engineer)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-engineer.cemetery.'.WorkspacePresence::DEFAULT_CEMETERY_ID,
        ])->assertOk();
    }

    // ------------------------------------------------------------------
    // Presence payload
    // ------------------------------------------------------------------

    public function test_presence_payload_never_leaks_email_or_role(): void
    {
        $cemetery = $this->cemetery();
        $engineer = User::factory()->create([
            'role' => User::ROLE_ENGINEER,
            'avatar' => 'avatars/abc.jpg',
        ]);

        $response = $this->actingAs($engineer)->postJson('/broadcasting/auth', [
            'socket_id' => '123.456',
            'channel_name' => 'presence-engineer.cemetery.'.$cemetery->id,
        ])->assertOk();

        $info = json_decode((string) $response->json('channel_data'), true)['user_info'];

        self::assertSame(
            ['id', 'name', 'display_avatar_url', 'profile_color'],
            array_keys($info),
        );
        self::assertSame('/storage/avatars/abc.jpg', $info['display_avatar_url']);
        self::assertContains($info['profile_color'], User::PROFILE_COLORS);
    }

    public function test_profile_color_is_stable_for_an_account_and_absent_from_green_amber_red_and_grey(): void
    {
        $user = User::factory()->create();

        self::assertSame($user->profile_color, $user->fresh()->profile_color);
        self::assertSame($user->profile_color, User::factory()->make(['id' => $user->id])->profile_color);

        $reserved = ['#00c853', '#ff1744', '#f59e0b', '#94a3b8', '#10b981', '#047857', '#14b8a6', '#0f766e', '#22c55e', '#1d4ed8'];

        foreach (User::PROFILE_COLORS as $colour) {
            self::assertNotContains($colour, $reserved);
        }
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /**
     * Point the default broadcaster at Pusher with dummy credentials.
     *
     * phpunit.xml pins BROADCAST_CONNECTION=null, so routes/channels.php
     * registers its patterns on the NullBroadcaster when the app boots. The
     * channel registry lives on the broadcaster *instance*, not on a shared
     * registrar, so swapping the driver afterwards would hand out a broadcaster
     * that has never seen the pattern and denies everything — hence the
     * forgetDrivers() + re-require below.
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

    private function cemetery(): CemeteryMap
    {
        return CemeteryMap::create([
            'id' => 'map-'.Str::uuid(),
            'name' => 'Test Garden',
            'boundary_data' => [],
        ]);
    }
}
