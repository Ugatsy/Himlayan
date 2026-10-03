<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Burial;
use App\Models\Client;
use App\Models\Contract;
use App\Models\Inquiry;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\Setting;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The two dashboards are served by separate, role-gated endpoints. These
 * tests pin down three things:
 *
 *   1. every metric is a real aggregate over seeded records (and a genuine
 *      zero stays zero rather than becoming a placeholder);
 *   2. the RCC payload carries no organisation-wide admin data;
 *   3. neither endpoint is reachable by the wrong role — authorization is
 *      server-side, not a hidden menu item.
 */
class DashboardApiTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        return User::forceCreate([
            'id' => 'test-dash-admin',
            'name' => 'Dashboard Admin',
            'email' => 'dash-admin@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => User::ROLE_SUPER_ADMIN,
            'is_active' => true,
            'email_verified_at' => now(),
        ]);
    }

    private function rcc(): User
    {
        return User::create([
            'id' => 'test-dash-rcc',
            'name' => 'Dashboard Clerk',
            'email' => 'dash-rcc@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => User::ROLE_RCC,
            'is_active' => true,
        ]);
    }

    private function engineer(): User
    {
        return User::create([
            'id' => 'test-dash-engr',
            'name' => 'Dashboard Engineer',
            'email' => 'dash-engr@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => User::ROLE_ENGINEER,
            'is_active' => true,
        ]);
    }

    // ── Admin dashboard ────────────────────────────────────────────────

    public function test_admin_dashboard_requires_authentication(): void
    {
        $this->getJson('/api/admin/dashboard')->assertUnauthorized();
    }

    public function test_admin_dashboard_is_forbidden_for_rcc_and_engineer(): void
    {
        $this->actingAs($this->rcc())
            ->getJson('/api/admin/dashboard')
            ->assertForbidden();

        $this->actingAs($this->engineer())
            ->getJson('/api/admin/dashboard')
            ->assertForbidden();
    }

    public function test_admin_dashboard_reports_real_plot_occupancy(): void
    {
        $client = Client::factory()->create();

        // 4 untouched plots → available.
        Plot::factory()->count(4)->create(['capacity' => 2]);

        // 2 plots with one occupying contract each → occupied (1 of 2 slots).
        foreach (Plot::factory()->count(2)->create(['capacity' => 2]) as $plot) {
            $this->occupyingContract($client->id, $plot->id);
        }

        // 1 plot at capacity → full.
        $full = Plot::factory()->create(['capacity' => 1]);
        $this->occupyingContract($client->id, $full->id);

        $response = $this->actingAs($this->admin())
            ->getJson('/api/admin/dashboard')
            ->assertOk()
            ->assertJsonPath('success', true);

        $summary = $response->json('data.summary');

        $this->assertSame(7, $summary['totalPlots']);
        $this->assertSame(4, $summary['availablePlots']);
        $this->assertSame(2, $summary['occupiedPlots']);
        $this->assertSame(1, $summary['fullPlots']);
        // (2 occupied + 1 full) of 7 mapped plots.
        $this->assertSame(43, $summary['occupancyRate']);
    }

    public function test_plot_occupancy_ignores_draft_and_cancelled_contracts(): void
    {
        $client = Client::factory()->create();
        $plot = Plot::factory()->create(['capacity' => 2]);

        // Neither status holds a slot: draft is incomplete and cancelled is void.
        Contract::factory()->create([
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'status' => Contract::STATUS_DRAFT,
        ]);
        Contract::factory()->create([
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'status' => Contract::STATUS_CANCELLED,
        ]);

        $summary = $this->actingAs($this->admin())
            ->getJson('/api/admin/dashboard')
            ->assertOk()
            ->json('data.summary');

        $this->assertSame(1, $summary['availablePlots']);
        $this->assertSame(0, $summary['occupiedPlots']);
    }

    /** A contract whose status counts toward plot occupancy. */
    private function occupyingContract(string $clientId, string $plotId): Contract
    {
        return Contract::factory()->create([
            'client_id' => $clientId,
            'plot_id' => $plotId,
            'status' => Contract::STATUS_RELEASED,
        ]);
    }

    public function test_admin_dashboard_keeps_genuine_zeroes_as_zero(): void
    {
        // Deliberately empty database: nothing may be substituted with a
        // placeholder (no `|| 80`, no `|| '12,500'`, no invented series).
        $response = $this->actingAs($this->admin())
            ->getJson('/api/admin/dashboard')
            ->assertOk();

        $summary = $response->json('data.summary');

        $this->assertSame(0, $summary['totalPlots']);
        $this->assertSame(0, $summary['occupancyRate']);
        $this->assertEquals(0.0, $summary['totalRevenue']);
        $this->assertSame(0, $summary['totalContracts']);
        $this->assertSame(0, $summary['pendingInquiries']);
        $this->assertSame(0, $summary['scheduledBurials']);
        $this->assertSame(0, $summary['completedBurials']);
    }

    public function test_admin_dashboard_totals_collections_from_payments(): void
    {
        $client = Client::factory()->create();
        $contract = Contract::factory()->create([
            'client_id' => $client->id,
            'total_amount' => 10000,
            'status' => Contract::STATUS_PAID,
        ]);

        Payment::create([
            'id' => 'pay-dash-1',
            'contract_id' => $contract->id,
            'amount' => 4000,
            'payment_date' => now()->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-DASH-1',
        ]);
        Payment::create([
            'id' => 'pay-dash-2',
            'contract_id' => $contract->id,
            'amount' => 2500,
            'payment_date' => now()->subMonths(2)->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-DASH-2',
        ]);

        $response = $this->actingAs($this->admin())
            ->getJson('/api/admin/dashboard')
            ->assertOk();

        $this->assertEquals(6500.0, $response->json('data.summary.totalRevenue'));
        $this->assertSame(2, $response->json('data.summary.totalPayments'));
    }

    public function test_collections_series_is_twelve_real_zero_filled_months(): void
    {
        $client = Client::factory()->create();
        $contract = Contract::factory()->create(['client_id' => $client->id]);

        Payment::create([
            'id' => 'pay-dash-series',
            'contract_id' => $contract->id,
            'amount' => 1234.5,
            'payment_date' => now()->startOfMonth()->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-DASH-SERIES',
        ]);

        $series = $this->actingAs($this->admin())
            ->getJson('/api/admin/dashboard')
            ->assertOk()
            ->json('data.collections');

        $this->assertCount(12, $series);

        // Oldest first, ending on the current month.
        $this->assertSame(now()->startOfMonth()->subMonths(11)->format('Y-m'), $series[0]['month']);
        $this->assertSame(now()->format('Y-m'), $series[11]['month']);

        // The seeded payment lands in the final bucket.
        $this->assertEquals(1234.5, $series[11]['total']);

        // Months with no payments are present as 0, not omitted.
        $this->assertEquals(0.0, $series[0]['total']);
        foreach ($series as $point) {
            $this->assertArrayHasKey('label', $point);
            $this->assertIsNumeric($point['total']);
        }
    }

    public function test_admin_dashboard_counts_accounts_from_the_users_table(): void
    {
        $admin = $this->admin();
        $this->rcc();
        $suspended = $this->engineer();
        $suspended->forceFill(['is_active' => false])->save();

        $response = $this->actingAs($admin)
            ->getJson('/api/admin/dashboard')
            ->assertOk();

        $users = $response->json('data.users');

        $this->assertSame(3, $users['totalUsers']);
        $this->assertSame(2, $users['activeUsers']);
        $this->assertSame(1, $users['suspendedUsers']);
        // Never logged in: only the suspended account has no last_login_at.
        $this->assertSame(3, $users['neverSignedIn']);
    }

    public function test_admin_dashboard_surfaces_high_risk_activity_first(): void
    {
        ActivityLog::create([
            'id' => 'act-dash-low',
            'action' => 'UPDATE_PROFILE',
            'module' => 'Profile',
            'description' => 'Routine profile edit',
            'risk_level' => null,
            'created_at' => now(),
        ]);
        ActivityLog::create([
            'id' => 'act-dash-high',
            'action' => 'ACCESS_DENIED',
            'module' => 'RBAC',
            'description' => 'Blocked a role probe',
            'risk_level' => 'high',
            'created_at' => now()->subMinute(),
        ]);

        $response = $this->actingAs($this->admin())
            ->getJson('/api/admin/dashboard')
            ->assertOk();

        $security = $response->json('data.security');

        $this->assertSame(1, $security['highRiskEvents24h']);
        $this->assertSame(1, $security['blockedAccess7d']);
        $this->assertSame(2, $security['totalAuditEvents']);

        // Risk-first ordering: the denial must lead, despite being older.
        $this->assertSame('act-dash-high', $security['recentActivity'][0]['id']);
    }

    public function test_admin_dashboard_exposes_configuration_state(): void
    {
        $response = $this->actingAs($this->admin())
            ->getJson('/api/admin/dashboard')
            ->assertOk();

        $config = $response->json('data.configuration');

        // No address seeded → reported as unconfigured rather than invented.
        $this->assertFalse($config['addressConfigured']);
        $this->assertSame('', $config['settings']['address']);
        $this->assertIsArray($config['disabledFlags']);
    }

    // ── RCC dashboard ──────────────────────────────────────────────────

    public function test_rcc_dashboard_requires_authentication(): void
    {
        $this->getJson('/api/rcc/dashboard')->assertUnauthorized();
    }

    public function test_rcc_dashboard_is_forbidden_for_admin_and_engineer(): void
    {
        $this->actingAs($this->admin())
            ->getJson('/api/rcc/dashboard')
            ->assertForbidden();

        $this->actingAs($this->engineer())
            ->getJson('/api/rcc/dashboard')
            ->assertForbidden();
    }

    public function test_rcc_dashboard_never_exposes_admin_only_data(): void
    {
        $response = $this->actingAs($this->rcc())
            ->getJson('/api/rcc/dashboard')
            ->assertOk();

        $data = $response->json('data');

        // Account counts, audit volume and configuration are super_admin-only.
        $this->assertArrayNotHasKey('users', $data);
        $this->assertArrayNotHasKey('configuration', $data);
        $this->assertArrayNotHasKey('security', $data);

        $summary = $response->json('data.summary');
        $this->assertArrayNotHasKey('totalUsers', $summary);
        $this->assertArrayNotHasKey('totalAuditEvents', $summary);
    }

    public function test_rcc_dashboard_reports_real_contract_queues(): void
    {
        $client = Client::factory()->create();

        // Needs a plot.
        Contract::factory()->create([
            'client_id' => $client->id,
            'status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT,
            'plot_id' => null,
            'assignment_status' => null,
        ]);
        // Approved, plot assigned and payment recorded — every earlier stage
        // is complete, so the cascade falls through to Release.
        $releasedPlot = Plot::factory()->create(['capacity' => 2]);
        Contract::factory()->create([
            'client_id' => $client->id,
            'plot_id' => $releasedPlot->id,
            'status' => Contract::STATUS_APPROVED,
            'or_number' => 'OR-DASH-RELEASE',
            'date_paid' => now()->toDateString(),
            'amount_paid' => 1000,
        ]);
        // Terminal — must not appear in any queue or the needs-action count.
        Contract::factory()->create([
            'client_id' => $client->id,
            'status' => Contract::STATUS_RELEASED,
        ]);

        $response = $this->actingAs($this->rcc())
            ->getJson('/api/rcc/dashboard')
            ->assertOk();

        $summary = $response->json('data.summary');

        $this->assertSame(3, $summary['totalContracts']);
        $this->assertSame(2, $summary['needsAction'], 'released contracts are terminal');
        $this->assertSame(1, $summary['awaitingPlot']);
        $this->assertSame(1, $summary['readyForRelease']);

        // Queue rows mirror the workspace's own next-action cascade.
        $queues = collect($response->json('data.queues'))->keyBy('key');
        $this->assertSame(1, $queues['assign_plot']['count']);
        $this->assertSame(1, $queues['finalize_release']['count']);
        $this->assertSame(0, $queues['renew']['count']);
    }

    public function test_rcc_dashboard_counts_only_unconverted_inquiries(): void
    {
        $pending = Inquiry::create([
            'id' => 'inq-dash-1',
            'status' => 'pending',
            'full_name' => 'Pending Walker',
            'inquiry_date' => now()->toDateString(),
        ]);

        $converted = Inquiry::create([
            'id' => 'inq-dash-2',
            'status' => 'pending',
            'full_name' => 'Already Converted',
            'inquiry_date' => now()->toDateString(),
        ]);
        $client = Client::factory()->create();
        Contract::factory()->create([
            'client_id' => $client->id,
            'inquiry_id' => $converted->id,
        ]);

        $summary = $this->actingAs($this->rcc())
            ->getJson('/api/rcc/dashboard')
            ->assertOk()
            ->json('data.summary');

        // Ticket semantics: once an inquiry has a contract it leaves the queue.
        $this->assertSame(1, $summary['pendingInquiries']);
        $this->assertSame(1, $summary['openInquiries']);
    }

    public function test_rcc_dashboard_totals_payments_and_balances(): void
    {
        $client = Client::factory()->create();
        $contract = Contract::factory()->create([
            'client_id' => $client->id,
            'status' => Contract::STATUS_RENTAL_COMPUTED,
            'total_amount' => 20000,
            'balance_remaining' => 15000,
        ]);

        Payment::create([
            'id' => 'pay-dash-rcc',
            'contract_id' => $contract->id,
            'amount' => 5000,
            'payment_date' => now()->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-RCC-1',
        ]);

        $summary = $this->actingAs($this->rcc())
            ->getJson('/api/rcc/dashboard')
            ->assertOk()
            ->json('data.summary');

        $this->assertEquals(5000.0, $summary['totalRevenue']);
        $this->assertEquals(5000.0, $summary['collectedThisMonth']);
        $this->assertEquals(15000.0, $summary['outstandingBalance']);
        $this->assertSame(1, $summary['awaitingPayment']);
    }

    public function test_rcc_dashboard_reports_scheduled_interments_within_the_window(): void
    {
        $plot = Plot::factory()->create(['capacity' => 4]);

        Burial::create([
            'id' => 'bur-dash-soon',
            'plot_id' => $plot->id,
            'deceased_name' => 'Upcoming Interment',
            'burial_date' => now()->addDays(3)->toDateString(),
            'burial_status' => 'scheduled',
        ]);
        Burial::create([
            'id' => 'bur-dash-far',
            'plot_id' => $plot->id,
            'deceased_name' => 'Far Future Interment',
            'burial_date' => now()->addDays(90)->toDateString(),
            'burial_status' => 'scheduled',
        ]);

        $response = $this->actingAs($this->rcc())
            ->getJson('/api/rcc/dashboard')
            ->assertOk();

        $this->assertSame(2, $response->json('data.summary.scheduledBurials'));
        // Only the 3-day one is inside the 14-day window.
        $this->assertSame(1, $response->json('data.summary.upcomingBurials'));

        $upcoming = $response->json('data.upcomingInterments');
        $this->assertCount(1, $upcoming);
        // plot_number must be the human-readable lot, never the internal ULID.
        $this->assertSame($plot->plot_number, $upcoming[0]['plot_number']);
        $this->assertSame('Upcoming Interment', $upcoming[0]['deceased_name']);
    }

    public function test_rcc_dashboard_keeps_genuine_zeroes_as_zero(): void
    {
        $summary = $this->actingAs($this->rcc())
            ->getJson('/api/rcc/dashboard')
            ->assertOk()
            ->json('data.summary');

        $this->assertSame(0, $summary['needsAction']);
        $this->assertSame(0, $summary['renewalsDue']);
        $this->assertSame(0, $summary['readyForRelease']);
        $this->assertSame(0, $summary['upcomingBurials']);
        $this->assertSame(0, $summary['occupancyRate']);
        $this->assertEquals(0.0, $summary['totalRevenue']);
    }

    // ── Legacy endpoint hardening ──────────────────────────────────────

    public function test_rcc_dashboard_respects_the_dashboard_module_flag(): void
    {
        // feature_for_role:dashboard resolves to Setting::get('role.rcc.dashboard', '1'),
        // so an explicit '0' must still switch the RCC payload off. The role gate
        // is what stops cross-role access; this flag is the module kill-switch.
        Setting::set('role.rcc.dashboard', '0');

        $this->actingAs($this->rcc())
            ->getJson('/api/rcc/dashboard')
            ->assertForbidden();

        // Admin is unaffected — super_admin short-circuits roleCan().
        $this->actingAs($this->admin())
            ->getJson('/api/admin/dashboard')
            ->assertOk();
    }

    public function test_legacy_dashboard_endpoint_is_closed_to_engineers(): void
    {
        // role.engineer.dashboard is unseeded and unwritable, and the feature
        // flag defaults to enabled — so this endpoint used to leak
        // organisation-wide revenue and audit rows to engineer sessions.
        $this->actingAs($this->engineer())
            ->getJson('/api/dashboard')
            ->assertForbidden();
    }

    public function test_legacy_dashboard_endpoint_still_serves_both_dashboard_roles(): void
    {
        $this->actingAs($this->admin())->getJson('/api/dashboard')->assertOk();
        $this->actingAs($this->rcc())->getJson('/api/dashboard')->assertOk();
    }
}
