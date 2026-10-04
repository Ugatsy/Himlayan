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

        // His five tabs (super-only /admin routes).
        foreach (['admin/dashboard', 'admin/audit', 'admin/users', 'admin/control-panel', 'admin/settings'] as $uri) {
            $this->actingAs($user)->get('/'.$uri)->assertOk();
        }

        // RCC-only tabs (the /rcc area) are denied to him (risk-logged).
        foreach (['rcc/contracts', 'rcc/records', 'rcc/map'] as $uri) {
            $this->actingAs($user)->get('/'.$uri)->assertForbidden();
        }
    }

    public function test_rcc_tabs_are_accessible_and_super_tabs_denied(): void
    {
        $staff = User::where('role', 'rcc')->first()
            ?? User::factory()->create(['role' => 'rcc']);

        // Her five tabs (the /rcc nav).
        foreach ([
            'rcc/dashboard', 'rcc/contracts',
            'rcc/ordinance', 'rcc/reports',
        ] as $uri) {
            $this->actingAs($staff)->get('/'.$uri)->assertOk();
        }

        // /rcc/records is a legacy alias that redirects into the Reports
        // Center — follow it to assert the final page.
        $this->actingAs($staff)->followingRedirects()->get('/rcc/records')->assertOk();

        // Super-admin tabs are denied.
        foreach (['admin/audit', 'admin/users', 'admin/control-panel', 'admin/settings'] as $uri) {
            $this->actingAs($staff)->get('/'.$uri)->assertForbidden();
        }

        // Retired map tools no longer have routes (404, not 403).
        foreach (['admin/map-editor', 'admin/plots', 'admin/pathways'] as $uri) {
            $this->actingAs($staff)->get('/'.$uri)->assertNotFound();
        }

        // The retired feature pages are gone entirely (404, not 403).
        foreach ([
            'rcc/payments', 'rcc/burials', 'rcc/inquiries', 'rcc/assign-plot',
            'lots', 'lots/plot-1', 'plans', 'columbarium', 'reserve',
            'reserve/confirmation',
        ] as $uri) {
            $this->actingAs($staff)->get('/'.$uri)->assertNotFound();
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
