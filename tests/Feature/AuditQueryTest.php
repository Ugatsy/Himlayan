<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Setting;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * GET /api/audit — server-side filtering (category / account / search /
 * date window), the paginated shape with whole-table summary aggregates,
 * and the no-`page` full-listing fallback. Replaces the old AuditPage
 * behaviour of downloading every record and filtering in the browser.
 */
class AuditQueryTest extends TestCase
{
    use RefreshDatabase;

    private ?User $admin = null;

    private ?User $cemeteryAdmin = null;

    private function admin(): User
    {
        return $this->admin ??= User::create([
            'id' => 'test-admin-audit-query',
            'name' => 'Audit Query Admin',
            'email' => 'admin@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'super_admin',
            'is_active' => true,
        ]);
    }

    private function cemeteryAdmin(): User
    {
        return $this->cemeteryAdmin ??= User::create([
            'id' => 'test-cemetery-admin-audit-query',
            'name' => 'Audit Query Cemetery Admin',
            'email' => 'audit-cemetery-admin@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    private function log(string $suffix, string $action, array $overrides = []): ActivityLog
    {
        return ActivityLog::create(array_merge([
            'id' => 'act-test-'.$suffix,
            'user_email' => 'staff@himlayan.gov.ph',
            'action' => $action,
            'module' => 'Auth',
            'description' => 'Audit query fixture '.$suffix,
        ], $overrides));
    }

    /** One row per category: login (staff), login (admin@), failed, risk, system. */
    private function seedVariety(): void
    {
        $this->log('login', 'LOGIN_SUCCESS');
        $this->log('glogin', 'GOOGLE_LOGIN_SUCCESS', ['user_email' => 'admin@himlayan.gov.ph']);
        $this->log('failed', 'LOGIN_FAILED');
        $this->log('denied', 'ACCESS_DENIED', ['risk_level' => 'high']);
        $this->log('settings', 'SETTING_UPDATED', ['module' => 'Settings']);
    }

    /** @return list<string> */
    private function ids($response): array
    {
        $ids = array_column($response->json('data'), 'id');
        sort($ids);

        return $ids;
    }

    // ── Access control ──────────────────────────────────────────────────

    public function test_guests_are_unauthenticated(): void
    {
        $this->getJson('/api/audit')->assertUnauthorized();
    }

    public function test_audit_is_closed_to_cemetery_admin_even_with_a_stale_enabled_row(): void
    {
        // `audit` is not in the Cemetery Admin Control Panel matrix, so roleCan() denies
        // it regardless of any leftover settings row.
        Setting::set('role.cemetery_admin.audit', '1');

        $this->actingAs($this->cemeteryAdmin())->getJson('/api/audit')->assertForbidden();
        $this->actingAs($this->admin())->getJson('/api/audit')->assertOk();
    }

    // ── Category / account / search filters ─────────────────────────────

    public function test_category_filter_groups_the_action_sets(): void
    {
        $this->seedVariety();
        $acting = fn () => $this->actingAs($this->admin());

        $login = $acting()->getJson('/api/audit?category=login')->assertOk();
        $this->assertSame(['act-test-glogin', 'act-test-login'], $this->ids($login));

        $failed = $acting()->getJson('/api/audit?category=failed')->assertOk();
        $this->assertSame(['act-test-failed'], $this->ids($failed));

        $risk = $acting()->getJson('/api/audit?category=risk')->assertOk();
        $this->assertSame(['act-test-denied'], $this->ids($risk));

        // Everything that is not an auth event falls into "system".
        $system = $acting()->getJson('/api/audit?category=system')->assertOk();
        $this->assertSame(['act-test-settings'], $this->ids($system));
    }

    public function test_account_admin_and_free_text_search_filters(): void
    {
        $this->seedVariety();

        $account = $this->actingAs($this->admin())->getJson('/api/audit?account=admin')->assertOk();
        $this->assertSame(['act-test-glogin'], $this->ids($account));

        $byModule = $this->actingAs($this->admin())->getJson('/api/audit?q=setting')->assertOk();
        $this->assertSame(['act-test-settings'], $this->ids($byModule));

        $byAction = $this->actingAs($this->admin())->getJson('/api/audit?q=access_denied')->assertOk();
        $this->assertSame(['act-test-denied'], $this->ids($byAction));

        $byEmail = $this->actingAs($this->admin())->getJson('/api/audit?q=staff@himlayan')->assertOk();
        $this->assertCount(4, $byEmail->json('data'));
    }

    public function test_date_window_filters_on_created_at(): void
    {
        $this->seedVariety();

        $today = $this->actingAs($this->admin())
            ->getJson('/api/audit?from='.now()->toDateString())
            ->assertOk();
        $this->assertCount(5, $today->json('data'));

        $tomorrow = $this->actingAs($this->admin())
            ->getJson('/api/audit?from='.now()->addDay()->toDateString())
            ->assertOk();
        $this->assertCount(0, $tomorrow->json('data'));
    }

    // ── Pagination + summary ────────────────────────────────────────────

    public function test_pagination_returns_meta_and_whole_table_summary(): void
    {
        $this->seedVariety();
        foreach (range(1, 10) as $i) {
            $this->log('bulk'.$i, 'LOGIN_SUCCESS');
        }

        $res = $this->actingAs($this->admin())
            ->getJson('/api/audit?page=2&per_page=10')
            ->assertOk();

        $this->assertCount(5, $res->json('data'));
        $this->assertSame(2, $res->json('pagination.page'));
        $this->assertSame(10, $res->json('pagination.perPage'));
        $this->assertSame(15, $res->json('pagination.total'));
        $this->assertSame(2, $res->json('pagination.totalPages'));

        // Summary describes the archive, not the current page.
        $summary = $res->json('summary');
        $this->assertSame(15, $summary['total']);
        $this->assertSame(1, $summary['admin_logins']);
        $this->assertSame(1, $summary['failed_logins']);
        $this->assertSame(1, $summary['denied']);
    }

    public function test_summary_stays_unfiltered_and_without_page_returns_full_listing(): void
    {
        $this->seedVariety();

        $res = $this->actingAs($this->admin())
            ->getJson('/api/audit?category=failed&q=nothing-matches')
            ->assertOk();

        // No `page` param → the legacy full listing shape (rows only).
        $this->assertNull($res->json('pagination'));
        $this->assertCount(0, $res->json('data'));

        // The cards still count the whole table.
        $summary = $res->json('summary');
        $this->assertSame(5, $summary['total']);
        $this->assertSame(1, $summary['admin_logins']);
        $this->assertSame(1, $summary['failed_logins']);
        $this->assertSame(1, $summary['denied']);
    }
}
