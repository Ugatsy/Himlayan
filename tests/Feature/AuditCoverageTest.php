<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * Activity-log coverage for every mutation controller that writes tables.
 *
 * The audit trail is the system's permanent security evidence (records are
 * never pruned — see ActivityLog::record), so each module that mutates data
 * must write a row. This test pins the newly added coverage for the GIS /
 * map-editor controllers, the import + data-transfer endpoints, and the
 * self-service profile/password flows. Login, contracts, payments, clients,
 * inquiries, settings and control-panel logging are covered by their own
 * feature tests.
 */
class AuditCoverageTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY = 'audit-coverage-cemetery';

    private ?User $admin = null;

    private function admin(): User
    {
        return $this->admin ??= User::factory()->create([
            'role' => 'super_admin',
            'email_verified_at' => now(),
            'password' => Hash::make('password'),
        ]);
    }

    private function assertLogged(string $action, string $module): void
    {
        $this->assertDatabaseHas('activity_logs', [
            'action' => $action,
            'module' => $module,
        ]);
    }

    // ── GIS / map-editor controllers ───────────────────────────────────

    public function test_plot_mutations_are_audited(): void
    {
        $admin = $this->admin();

        $res = $this->actingAs($admin)->postJson('/api/plots', [
            'plot_number' => 'A-01',
            'section' => 'A',
            'lot_type' => 'single',
            'cemetery_id' => self::CEMETERY,
        ])->assertOk();

        $id = $res->json('data.id');
        $this->assertLogged('CREATE_PLOT', 'Map');

        $this->actingAs($admin)
            ->putJson("/api/plots/{$id}", ['notes' => 'audited edit'])
            ->assertOk();
        $this->assertLogged('UPDATE_PLOT', 'Map');

        $this->actingAs($admin)
            ->deleteJson("/api/plots/{$id}")
            ->assertOk();
        $this->assertLogged('DELETE_PLOT', 'Map');
    }

    public function test_block_mutations_are_audited(): void
    {
        $admin = $this->admin();

        $res = $this->actingAs($admin)->postJson('/api/blocks', [
            'label' => 'Block A',
            'section' => 'A',
            'lat' => 16.52,
            'lng' => 121.18,
            'cemetery_id' => self::CEMETERY,
        ])->assertOk();

        $id = $res->json('data.id');
        $this->assertLogged('CREATE_BLOCK', 'Map');

        $this->actingAs($admin)
            ->putJson("/api/blocks/{$id}", ['label' => 'Block A1'])
            ->assertOk();
        $this->assertLogged('UPDATE_BLOCK', 'Map');

        $this->actingAs($admin)
            ->deleteJson("/api/blocks/{$id}")
            ->assertOk();
        $this->assertLogged('DELETE_BLOCK', 'Map');
    }

    public function test_border_node_mutations_are_audited(): void
    {
        $admin = $this->admin();

        $res = $this->actingAs($admin)->postJson('/api/border-nodes', [
            'lat' => 16.52,
            'lng' => 121.18,
            'section' => 'A',
            'border_type' => 'section_border',
            'cemetery_id' => self::CEMETERY,
        ])->assertOk();

        $id = $res->json('data.id');
        $this->assertLogged('CREATE_BORDER_NODE', 'Map');

        $this->actingAs($admin)
            ->putJson("/api/border-nodes/{$id}", ['label' => 'North corner'])
            ->assertOk();
        $this->assertLogged('UPDATE_BORDER_NODE', 'Map');

        $this->actingAs($admin)
            ->deleteJson("/api/border-nodes/{$id}")
            ->assertOk();
        $this->assertLogged('DELETE_BORDER_NODE', 'Map');
    }

    public function test_path_node_and_pathway_mutations_are_audited(): void
    {
        $admin = $this->admin();

        $res = $this->actingAs($admin)->postJson('/api/path-nodes', [
            'cemetery_id' => self::CEMETERY,
            'lat' => 16.5180,
            'lng' => 121.1806,
            'node_label' => 'Audit Gate',
            'node_type' => 'entrance',
        ])->assertOk();

        $nodeId = $res->json('data.id');
        $this->assertLogged('CREATE_PATH_NODE', 'Map');

        $this->actingAs($admin)
            ->putJson("/api/path-nodes/{$nodeId}", ['node_label' => 'Audit Gate Renamed'])
            ->assertOk();
        $this->assertLogged('UPDATE_PATH_NODE', 'Map');

        $bulk = $this->actingAs($admin)->postJson('/api/path-nodes/bulk', [
            'cemetery_id' => self::CEMETERY,
            'pathway_name' => 'Audit Walk',
            'nodes' => [
                ['lat' => 16.5185, 'lng' => 121.1812],
                ['lat' => 16.5190, 'lng' => 121.1818],
            ],
        ])->assertCreated();
        $this->assertLogged('CREATE_PATHWAY', 'Map');

        $this->actingAs($admin)->postJson('/api/path-connections', [
            'cemetery_id' => self::CEMETERY,
            'from_node_id' => $nodeId,
            'to_node_id' => $bulk->json('data.nodes.0.id'),
        ])->assertCreated();
        $this->assertLogged('CONNECT_PATH_NODES', 'Map');

        $this->actingAs($admin)
            ->deleteJson("/api/path-nodes/{$nodeId}?cemetery_id=".self::CEMETERY)
            ->assertOk();
        $this->assertLogged('DELETE_PATH_NODE', 'Map');
    }

    public function test_plot_adjacency_sync_is_audited(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->postJson('/api/plot-connections/sync', [
            'cemetery_id' => self::CEMETERY,
            'connections' => [],
        ])->assertOk();

        $this->assertLogged('SYNC_PLOT_CONNECTIONS', 'Map');
    }

    public function test_cemetery_map_create_and_delete_are_audited(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->postJson('/api/cemetery-map', [
            'cemetery_id' => self::CEMETERY,
            'name' => 'Audit Map',
        ])->assertOk();
        $this->assertLogged('CREATE_MAP', 'Map');

        $this->actingAs($admin)->deleteJson('/api/cemetery-map', [
            'cemetery_id' => self::CEMETERY,
        ])->assertOk();
        $this->assertLogged('DELETE_MAP', 'Map');
    }

    public function test_map_data_export_and_import_are_audited(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)
            ->getJson('/api/cemetery-data/export?cemetery_id=default-himlayan')
            ->assertOk();
        $this->assertLogged('EXPORT_MAP_DATA', 'Map');

        $this->actingAs($admin)->postJson('/api/cemetery-data/import', [
            'cemetery_id' => 'default-himlayan',
            'data' => [
                'version' => 2,
                'plots' => [
                    ['id' => 'plot-audit-import', 'plot_number' => 'IMP-1', 'section' => 'IMP', 'lot_type' => 'single'],
                ],
            ],
        ])->assertOk();
        $this->assertLogged('IMPORT_MAP_DATA', 'Map');
    }

    // ── Contract import ────────────────────────────────────────────────

    public function test_contract_import_is_audited(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->postJson('/api/import/contracts', [
            'source_file' => 'legacy-audit.xlsx',
            'rows' => [
                ['client_name' => 'Audit Client', 'deceased_name' => 'Audit Deceased'],
            ],
        ])->assertOk();

        $this->assertLogged('IMPORT_CONTRACTS', 'Contracts');
    }

    // ── Self-service profile / password ────────────────────────────────

    public function test_profile_update_via_settings_page_is_audited(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->patch('/profile', [
            'name' => $admin->name,
            'email' => $admin->email,
            'phone' => '09171234567',
        ])->assertRedirect(route('profile.edit'));

        $this->assertLogged('UPDATE_PROFILE', 'Profile');
    }

    public function test_password_change_is_audited(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->put('/password', [
            'current_password' => 'password',
            'password' => 'NewPass123!',
            'password_confirmation' => 'NewPass123!',
        ])->assertRedirect();

        $this->assertLogged('CHANGE_PASSWORD', 'Auth');
    }

    public function test_account_self_deletion_is_audited(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->delete('/profile', [
            'password' => 'password',
        ])->assertRedirect('/');

        $this->assertLogged('DELETE_ACCOUNT', 'Profile');
    }
}
