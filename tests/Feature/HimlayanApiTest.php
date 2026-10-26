<?php

namespace Tests\Feature;

use App\Models\CemeteryMap;
use App\Models\PathConnection;
use App\Models\PathNode;
use App\Models\Plot;
use App\Models\Setting;
use App\Models\User;
use App\Services\PathfindingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class HimlayanApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        User::forceCreate([
            'id' => 'test-admin-api',
            'name' => 'Super Admin User',
            'email' => 'admin@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'super_admin',
            'is_active' => true,
            'email_verified_at' => now(),
        ]);
    }

    private function admin(): User
    {
        return User::where('email', 'admin@himlayan.gov.ph')->firstOrFail();
    }

    private function rccUser(): User
    {
        return User::create([
            'id' => 'test-rcc-1',
            'name' => 'Test RCC Clerk',
            'email' => 'test-rcc@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'rcc',
            'is_active' => true,
        ]);
    }

    public function test_plots_index_returns_paginated_data(): void
    {
        Plot::factory()->count(12)->create(['section' => 'A']);
        Plot::factory()->count(5)->create(['section' => 'B']);

        $response = $this->getJson('/api/plots');

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('pagination.total', 17);

        $section = $this->getJson('/api/plots?section=A&limit=5');

        $section->assertOk()
            ->assertJsonPath('pagination.total', 12)
            ->assertJsonCount(5, 'data');
    }

    public function test_plot_show_by_id_and_plot_number(): void
    {
        $plot = Plot::factory()->create([
            'plot_number' => 'X-01',
            'section' => 'X',
        ]);

        $this->getJson("/api/plots/{$plot->id}")
            ->assertOk()
            ->assertJsonPath('data.plot_number', 'X-01');

        $this->getJson("/api/plots/{$plot->plot_number}")
            ->assertOk()
            ->assertJsonPath('data.id', $plot->id);

        $this->getJson('/api/plots/does-not-exist')
            ->assertNotFound();
    }

    public function test_pathfinding_returns_astar_path(): void
    {
        $nodes = [
            ['id' => 'node-gate-1', 'cemetery_id' => 'default-himlayan', 'lat' => 16.5180, 'lng' => 121.1806, 'node_label' => 'Gate', 'node_type' => 'entrance', 'is_accessible' => true],
            ['id' => 'node-1', 'cemetery_id' => 'default-himlayan', 'lat' => 16.5181, 'lng' => 121.1807, 'node_label' => 'N1', 'node_type' => 'path', 'is_accessible' => true],
            ['id' => 'node-12', 'cemetery_id' => 'default-himlayan', 'lat' => 16.5190, 'lng' => 121.1820, 'node_label' => 'N12', 'node_type' => 'path', 'is_accessible' => true],
        ];
        foreach ($nodes as $n) {
            \App\Models\PathNode::create($n);
        }
        \App\Models\PathConnection::create([
            'id' => 'pc-test-1',
            'cemetery_id' => 'default-himlayan',
            'from_node_id' => 'node-gate-1',
            'to_node_id' => 'node-1',
            'distance_weight' => 150,
        ]);
        \App\Models\PathConnection::create([
            'id' => 'pc-test-2',
            'cemetery_id' => 'default-himlayan',
            'from_node_id' => 'node-1',
            'to_node_id' => 'node-12',
            'distance_weight' => 200,
        ]);

        $response = $this->getJson('/api/pathfinding/find-path?cemetery_id=default-himlayan&from=node-gate-1&to=node-12');

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.reachable', true)
            ->assertJsonStructure([
                'data' => [
                    'path' => [['nodeId', 'lat', 'lng', 'label', 'distanceFromPrevious']],
                    'totalDistance',
                    'nodesVisited',
                    'reachable',
                    'reason',
                ],
            ]);

        $this->assertNotEmpty($response->json('data.path'));
        $this->assertSame('node-gate-1', $response->json('data.path.0.nodeId'));
        $this->assertSame('node-12', last($response->json('data.path'))['nodeId']);

        // These three nodes are seeded with real labels, so the label carries
        // the engineer's own name through rather than a node id. The case where
        // a node has no label at all is covered by
        // test_pathfinding_never_returns_a_node_id_as_a_label.
        $this->assertSame(
            ['Gate', 'N1', 'N12'],
            array_column($response->json('data.path'), 'label'),
        );

        // The route must follow the saved walkway (gate -> N1 -> N12), not a
        // straight line between the two endpoints.
        $this->assertSame(
            ['node-gate-1', 'node-1', 'node-12'],
            array_column($response->json('data.path'), 'nodeId'),
        );

        $this->getJson('/api/pathfinding/find-path')
            ->assertStatus(400);
    }

    /**
     * A node id is an internal identifier, never something to show a visitor.
     *
     * The graph used to fall back to the id when a walkway node had no label,
     * which surfaced as "Continue along the pathway to pn-f7d6712c-...". An
     * unlabelled walkway node now reports a null label so the client can say
     * something human instead, while an unlabelled gate still reads as
     * "Entrance" because that name is true of every entrance.
     */
    public function test_pathfinding_never_returns_a_node_id_as_a_label(): void
    {
        $nodes = [
            ['id' => 'pn-unlabelled-gate', 'cemetery_id' => 'default-himlayan', 'lat' => 16.5180, 'lng' => 121.1806, 'node_label' => null, 'node_type' => 'entrance', 'is_accessible' => true],
            ['id' => 'pn-f7d6712c-8b1a-4c02-9f77-0a1b2c3d4e5f', 'cemetery_id' => 'default-himlayan', 'lat' => 16.5181, 'lng' => 121.1807, 'node_label' => null, 'node_type' => 'path', 'is_accessible' => true],
            ['id' => 'pn-labelled-end', 'cemetery_id' => 'default-himlayan', 'lat' => 16.5190, 'lng' => 121.1820, 'node_label' => 'Chapel Corner', 'node_type' => 'path', 'is_accessible' => true],
        ];
        foreach ($nodes as $node) {
            PathNode::create($node);
        }

        PathConnection::create([
            'id' => 'pc-label-1',
            'cemetery_id' => 'default-himlayan',
            'from_node_id' => 'pn-unlabelled-gate',
            'to_node_id' => 'pn-f7d6712c-8b1a-4c02-9f77-0a1b2c3d4e5f',
            'distance_weight' => 150,
        ]);
        PathConnection::create([
            'id' => 'pc-label-2',
            'cemetery_id' => 'default-himlayan',
            'from_node_id' => 'pn-f7d6712c-8b1a-4c02-9f77-0a1b2c3d4e5f',
            'to_node_id' => 'pn-labelled-end',
            'distance_weight' => 200,
        ]);

        $response = $this->getJson(
            '/api/pathfinding/find-path?cemetery_id=default-himlayan'
            .'&from=pn-unlabelled-gate&to=pn-labelled-end'
        );

        $response->assertOk()->assertJsonPath('success', true);

        $path = $response->json('data.path');

        // An unlabelled walkway node reports no label at all rather than its id.
        $this->assertSame(
            ['Entrance', null, 'Chapel Corner'],
            array_column($path, 'label'),
        );

        // The id is still returned as the node reference, which is what the
        // client keys geometry on. It is simply never a label.
        $this->assertSame(
            ['pn-unlabelled-gate', 'pn-f7d6712c-8b1a-4c02-9f77-0a1b2c3d4e5f', 'pn-labelled-end'],
            array_column($path, 'nodeId'),
        );

        foreach ($path as $step) {
            $this->assertNotSame($step['nodeId'], $step['label']);
        }

        // The graph itself agrees, so anything reading it directly is safe too.
        $graph = app(PathfindingService::class)->graph('default-himlayan');

        $this->assertSame('Entrance', $graph['nodes']['node:pn-unlabelled-gate']['label']);
        $this->assertNull($graph['nodes']['node:pn-f7d6712c-8b1a-4c02-9f77-0a1b2c3d4e5f']['label']);
        $this->assertSame('Chapel Corner', $graph['nodes']['node:pn-labelled-end']['label']);
    }

    public function test_map_usage_and_cemetery_map_endpoints(): void
    {
        Setting::set('map_usage_count', 0);
        CemeteryMap::create([
            'id' => 'map-test-1',
            'name' => 'Test Cemetery Boundary',
            'boundary_data' => ['type' => 'FeatureCollection', 'features' => []],
        ]);

        $this->getJson('/api/stats/map-usage')
            ->assertOk()
            ->assertJsonPath('count', 0);

        $this->getJson('/api/cemetery-map')
            ->assertOk()
            ->assertJsonPath('data.0.name', 'Test Cemetery Boundary');
    }

    public function test_public_inquiry_submission_creates_inquiry_without_client(): void
    {
        $plot = Plot::factory()->create();

        $response = $this->postJson('/api/inquiries', [
            'full_name' => 'Pedro Bautista',
            'contact_number' => '+63 900 111 2222',
            'email' => 'pedro.bautista@gmail.com',
            'plot_id' => $plot->id,
            'message' => 'Interested in a lot.',
            'deceased_first_name' => 'Maria',
            'deceased_last_name' => 'Bautista',
            'deceased_gender' => 'female',
        ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.status', 'pending');

        $this->assertDatabaseHas('inquiries', ['contact_number' => '+63 900 111 2222']);
        $this->assertDatabaseCount('clients', 0);
    }

    public function test_authenticated_dashboard_returns_stats(): void
    {
        Plot::factory()->count(5)->create();
        Plot::factory()->count(3)->occupied()->create();

        $this->actingAs($this->admin())
            ->getJson('/api/dashboard')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonStructure([
                'data' => [
                    'totalPlots',
                    'availablePlots',
                    'occupiedPlots',
                    'occupancyRate',
                    'totalRevenue',
                    'pendingInquiries',
                    'activeContracts',
                    'completedBurials',
                    'scheduledBurials',
                    'recentActivity',
                ],
            ])
            ->assertJsonPath('data.totalPlots', 8);

        auth()->logout();

        $this->getJson('/api/dashboard')->assertUnauthorized();
    }

    public function test_authenticated_contract_flow(): void
    {
        $client = \App\Models\Client::factory()->create();
        $plot = Plot::factory()->create(['capacity' => 1]);
        $user = $this->rccUser();

        $this->actingAs($user)
            ->postJson('/api/contracts', [
                'client_id' => $client->id,
                'plot_id' => $plot->id,
                'contract_type' => 'new',
                'total_amount' => 15000,
                'payment_type' => 'cash',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'draft');

        // The draft holds the single slot (free_slots = 0) without flipping
        // the derived plot status away from available.
        $this->assertDatabaseHas('plots', ['id' => $plot->id, 'status' => 'available']);
        $this->assertSame(0, $plot->refresh()->free_slots);

        $this->actingAs($user)
            ->getJson('/api/contracts')
            ->assertOk()
            ->assertJsonCount(1, 'data');
    }

    public function test_contract_from_inquiry_holds_plot_without_flipping_status(): void
    {
        $plot = Plot::factory()->create(['capacity' => 1]);
        $user = $this->rccUser();

        $client = \App\Models\Client::factory()->create();
        $inquiry = \App\Models\Inquiry::create([
            'id' => 'inq-test-1',
            'client_id' => $client->id,
            'full_name' => 'Test Inquiry',
            'contact_number' => '+63 911 111 1111',
            'plot_id' => $plot->id,
            'inquiry_date' => now()->toDateString(),
            'status' => 'pending',
        ]);

        // The inquiry itself never occupies the plot — occupancy is
        // contract-driven.
        $plot->refresh();
        $this->assertSame('available', $plot->status);
        $this->assertSame(1, $plot->free_slots);

        // Creating the contract from that inquiry holds the slot, still
        // without flipping the derived plot status away from available.
        $this->actingAs($user)
            ->postJson('/api/contracts', [
                'client_id' => $client->id,
                'inquiry_id' => $inquiry->id,
                'plot_id' => $plot->id,
                'contract_type' => 'new',
                'total_amount' => 15000,
                'payment_type' => 'cash',
            ])
            ->assertOk();

        $plot->refresh();
        $this->assertSame('available', $plot->status);
        $this->assertSame(0, $plot->free_slots);
    }

    public function test_plot_mutation_requires_auth(): void
    {
        $this->postJson('/api/plots', [
            'plot_number' => 'Z-99',
            'section' => 'Z',
            'lot_type' => 'single',
        ])->assertUnauthorized();

        $this->getJson('/api/audit')->assertUnauthorized();
        $this->getJson('/api/users')->assertUnauthorized();
    }

    public function test_super_admin_can_save_and_read_cemetery_address_setting(): void
    {
        $this->actingAs($this->admin())
            ->putJson('/api/settings', [
                'cemetery_name' => 'Himlayan Memorial Park',
                'address' => 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines',
            ])
            ->assertOk()
            ->assertJsonPath('data.address', 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines');

        $this->actingAs($this->admin())
            ->getJson('/api/settings')
            ->assertOk()
            ->assertJsonPath('data.address', 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines');
    }

    public function test_settings_geocode_returns_philippine_suggestions(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::response([
                [
                    'display_name' => 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines',
                    'lat' => '16.5180604',
                    'lon' => '121.1806163',
                    'addresstype' => 'town',
                ],
            ]),
        ]);

        $this->actingAs($this->admin())
            ->getJson('/api/settings/geocode?q=Solano')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.0.display_name', 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines')
            ->assertJsonPath('data.0.lat', '16.5180604');
    }

    public function test_settings_geocode_requires_super_admin(): void
    {
        $staff = $this->rccUser();

        $this->actingAs($staff)
            ->getJson('/api/settings/geocode?q=Solano')
            ->assertForbidden();
    }

    public function test_created_user_address_is_forced_from_settings(): void
    {
        $this->actingAs($this->admin())
            ->putJson('/api/settings', [
                'address' => 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines',
            ])
            ->assertOk();

        $response = $this->actingAs($this->admin())
            ->postJson('/api/users', [
                'name' => 'Address Forced Staff',
                'email' => 'forced-address@himlayan.gov.ph',
                'role' => 'engineer',
                'auth_method' => 'google',
                'address' => 'Some Random Street, Manila',
            ]);

        $response->assertCreated()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.address', 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines');

        $this->assertDatabaseHas('users', [
            'email' => 'forced-address@himlayan.gov.ph',
            'address' => 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines',
        ]);
    }

    public function test_updated_user_address_is_forced_from_settings(): void
    {
        $staff = $this->rccUser();

        $this->actingAs($this->admin())
            ->putJson('/api/settings', [
                'address' => 'Bayombong, Nueva Vizcaya, Cagayan Valley, 3700, Philippines',
            ])
            ->assertOk();

        $this->actingAs($this->admin())
            ->putJson("/api/users/{$staff->id}", [
                'name' => $staff->name,
                'email' => $staff->email,
                'role' => $staff->role,
                'address' => 'Should Be Ignored',
            ])
            ->assertOk()
            ->assertJsonPath('data.address', 'Bayombong, Nueva Vizcaya, Cagayan Valley, 3700, Philippines');

        $this->assertDatabaseHas('users', [
            'id' => $staff->id,
            'address' => 'Bayombong, Nueva Vizcaya, Cagayan Valley, 3700, Philippines',
        ]);
    }

    public function test_profile_address_is_forced_from_settings(): void
    {
        $staff = $this->rccUser();

        $this->actingAs($this->admin())
            ->putJson('/api/settings', [
                'address' => 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines',
            ])
            ->assertOk();

        $this->actingAs($staff)
            ->putJson('/api/profile', [
                'name' => $staff->name,
                'email' => $staff->email,
                'address' => 'Hacker Address, Manila',
            ])
            ->assertOk()
            ->assertJsonPath('data.address', 'Solano, Nueva Vizcaya, Cagayan Valley, 3709, Philippines');
    }

    public function test_profile_update_ignores_password_fields(): void
    {
        $staff = $this->rccUser();
        $before = $staff->password;

        $this->actingAs($staff)
            ->putJson('/api/profile', [
                'name' => $staff->name,
                'email' => $staff->email,
                'current_password' => 'Admin@123',
                'new_password' => 'brand-new-secret',
                'new_password_confirmation' => 'brand-new-secret',
            ])
            ->assertOk();

        $fresh = $staff->fresh();
        $this->assertSame($before, $fresh->password);
        $this->assertTrue(Hash::check('Admin@123', $fresh->password));
        $this->assertFalse(Hash::check('brand-new-secret', $fresh->password));
    }

    public function test_profile_show_reports_has_password(): void
    {
        $staff = $this->rccUser();

        $this->actingAs($staff)
            ->getJson('/api/profile')
            ->assertOk()
            ->assertJsonPath('data.has_password', true);

        $googleUser = User::factory()->create([
            'password' => null,
            'auth_method' => 'google',
            'must_set_password' => true,
        ]);

        $this->actingAs($googleUser)
            ->getJson('/api/profile')
            ->assertOk()
            ->assertJsonPath('data.has_password', false);
    }

    public function test_profile_show_is_reachable_by_engineer(): void
    {
        $engineer = User::factory()->create(['role' => 'engineer']);

        $this->actingAs($engineer)
            ->getJson('/api/profile')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.has_password', true);
    }

    public function test_profile_department_is_forced_from_settings(): void
    {
        $staff = $this->rccUser();

        $this->actingAs($this->admin())
            ->putJson('/api/settings', [
                'default_department' => 'Himlayan Memorial Park',
            ])
            ->assertOk();

        $this->actingAs($staff)
            ->putJson('/api/profile', [
                'name' => $staff->name,
                'email' => $staff->email,
                'department' => 'Should Be Ignored',
            ])
            ->assertOk()
            ->assertJsonPath('data.department', 'Himlayan Memorial Park');

        $this->assertDatabaseHas('users', [
            'id' => $staff->id,
            'department' => 'Himlayan Memorial Park',
        ]);
    }
}
