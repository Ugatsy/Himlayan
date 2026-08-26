<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AdminPagesSmokeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_super_admin_tabs_are_accessible_and_rcc_tabs_denied(): void
    {
        $user = User::where('role', 'super_admin')->first()
            ?? User::factory()->create(['role' => 'super_admin']);

        // His five tabs.
        foreach (['admin/dashboard', 'admin/audit', 'admin/users', 'admin/control-panel', 'admin/settings'] as $uri) {
            $this->actingAs($user)->get('/'.$uri)->assertOk();
        }

        // RCC-only tabs are denied to him (risk-logged).
        foreach (['admin/inquiries', 'admin/contracts', 'admin/records', 'admin/payments'] as $uri) {
            $this->actingAs($user)->get('/'.$uri)->assertForbidden();
        }
    }

    public function test_rcc_tabs_are_accessible_and_super_tabs_denied(): void
    {
        $staff = User::where('role', 'rcc')->first()
            ?? User::factory()->create(['role' => 'rcc']);

        // Her eight tabs.
        foreach ([
            'admin/dashboard', 'admin/inquiries', 'admin/contracts',
            'admin/records', 'admin/payments', 'admin/burials',
            'admin/ordinance', 'admin/reports',
        ] as $uri) {
            $this->actingAs($staff)->get('/'.$uri)->assertOk();
        }

        // Super-admin tabs + retired map tools are denied.
        foreach (['admin/audit', 'admin/users', 'admin/control-panel', 'admin/settings', 'admin/map-editor', 'admin/plots', 'admin/pathways'] as $uri) {
            $this->actingAs($staff)->get('/'.$uri)->assertForbidden();
        }
    }

    public function test_super_admin_can_access_settings_but_staff_cannot(): void
    {
        $superAdmin = User::where('role', 'super_admin')->first()
            ?? User::factory()->create(['role' => 'super_admin']);
        $staff = User::factory()->create(['role' => 'rcc']);

        $this->actingAs($superAdmin)->get('/admin/settings')->assertOk();
        $this->actingAs($staff)->get('/admin/settings')->assertForbidden();
    }    public function test_super_admin_can_access_users_page_but_staff_cannot(): void
    {
        $superAdmin = User::where('role', 'super_admin')->first()
            ?? User::factory()->create(['role' => 'super_admin']);
        $staff = User::factory()->create(['role' => 'rcc']);

        $this->actingAs($superAdmin)->get('/admin/users')->assertOk();
        $this->actingAs($staff)->get('/admin/users')->assertForbidden();
    }

    public function test_engineer_workspace_role_guards(): void
    {
        $engineer = User::factory()->create(['role' => 'engineer']);
        $staff = User::factory()->create(['role' => 'rcc']);
        $superAdmin = User::factory()->create(['role' => 'super_admin']);

        // Engineer-only: staff AND super_admin get the warning page (silent).
        $this->actingAs($engineer)->get('/engineer/workspace')->assertOk();
        $this->actingAs($superAdmin)->get('/engineer/workspace')->assertForbidden();
        $this->actingAs($staff)->get('/engineer/workspace')->assertForbidden();
    }

    public function test_unauthenticated_admin_redirects_to_login(): void
    {
        $this->get('/admin/dashboard')->assertRedirect('/login');
    }
}
