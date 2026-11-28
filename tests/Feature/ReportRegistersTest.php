<?php

namespace Tests\Feature;

use App\Models\Burial;
use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\Setting;
use App\Models\User;
use App\Services\ContractRenewalService;
use Illuminate\Support\Facades\Mail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Reports Center registers (`/api/reports/{contracts,burials,deceased,occupancy}`):
 * pagination + meta, `per_page=all` export fetch, per-report filters, slim
 * rows, SQL-side summary aggregates, and the role-module kill switch.
 */
class ReportRegistersTest extends TestCase
{
    use RefreshDatabase;

    private ?User $cemeteryAdmin = null;

    private function cemeteryAdminUser(): User
    {
        return $this->cemeteryAdmin ??= User::create([
            'id' => 'test-cemetery-admin-report-registers',
            'name' => 'Test Cemetery Admin Reports',
            'email' => 'test-cemetery-admin-report-registers@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    private function makePlot(string $suffix, string $section = 'B', array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-rpt-'.$suffix,
            'plot_number' => 'RPT-'.$suffix,
            'section' => $section,
            'lat' => 16.5,
            'lng' => 121.17,
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 1,
            'status' => 'available',
        ], $overrides));
    }

    private function makeContract(string $suffix, array $overrides = [], string $section = 'B', ?Plot $plot = null): Contract
    {
        $client = Client::create([
            'id' => 'cli-rpt-'.$suffix,
            'full_name' => 'Report Client '.$suffix,
            'first_name' => 'Report',
            'last_name' => 'Client '.$suffix,
            'contact_number' => '0917000400'.substr($suffix, -2),
            'email' => 'report-'.$suffix.'@example.com',
        ]);

        return Contract::create(array_merge([
            'id' => 'ctr-rpt-'.$suffix,
            'contract_number' => 'HMC-RPT-'.$suffix,
            'client_id' => $client->id,
            'plot_id' => ($plot ?? $this->makePlot($suffix, $section))->id,
            'contract_date' => now()->subYears(2),
            'contract_type' => 'new',
            'commencement_date' => now()->subYears(2),
            'expiration_date' => now()->addYears(8),
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => 'released',
            'amount_paid' => 15000,
            'balance_remaining' => 0,
        ], $overrides));
    }

    private function makeBurial(string $suffix, array $overrides = []): Burial
    {
        return Burial::create(array_merge([
            'id' => 'bur-rpt-'.$suffix,
            'deceased_name' => 'Burial '.$suffix,
            'burial_date' => now()->subMonths(3),
            'burial_status' => 'completed',
            'section' => 'A',
            'ledger_number' => str_pad($suffix, 4, '0', STR_PAD_LEFT),
        ], $overrides));
    }

    private function makeDeceased(string $suffix, array $overrides = []): DeceasedRecord
    {
        return DeceasedRecord::create(array_merge([
            'id' => 'dec-rpt-'.$suffix,
            'first_name' => 'Deceased',
            'last_name' => 'Report '.$suffix,
            'full_name' => 'Deceased Report '.$suffix,
            'gender' => 'male',
            'date_of_death' => now()->subYear(),
        ], $overrides));
    }

    // ── Access control ──────────────────────────────────────────────────

    public function test_guests_are_unauthenticated_on_all_four_registers(): void
    {
        $this->getJson('/api/reports/contracts')->assertUnauthorized();
        $this->getJson('/api/reports/burials')->assertUnauthorized();
        $this->getJson('/api/reports/deceased')->assertUnauthorized();
        $this->getJson('/api/reports/occupancy')->assertUnauthorized();
    }

    public function test_registers_obey_the_reports_role_module_flag(): void
    {
        // feature_for_role:reports resolves to Setting::get('role.cemetery_admin.reports', '1').
        Setting::set('role.cemetery_admin.reports', '0');

        $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts')->assertForbidden();
        $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/burials')->assertForbidden();
        $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/deceased')->assertForbidden();
        $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/occupancy')->assertForbidden();
    }

    // ── Contracts register ──────────────────────────────────────────────

    public function test_contracts_register_paginates_with_meta_and_slim_rows(): void
    {
        foreach (range(1, 30) as $i) {
            $this->makeContract(str_pad((string) $i, 2, '0', STR_PAD_LEFT));
        }

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts')->assertOk();

        $this->assertTrue($res->json('success'));
        $this->assertCount(25, $res->json('data'));
        $this->assertSame(1, $res->json('meta.current_page'));
        $this->assertSame(25, $res->json('meta.per_page'));
        $this->assertSame(30, $res->json('meta.total'));
        $this->assertSame(2, $res->json('meta.last_page'));
        $this->assertSame('HMC-RPT-30', $res->json('data.0.contract_number'));
        $this->assertArrayNotHasKey('payments', $res->json('data.0'));
        $this->assertNotEmpty($res->json('data.0.client.last_name'));
        $this->assertSame('RPT-30', $res->json('data.0.plot.plot_number'));
    }

    public function test_contracts_register_per_page_all_returns_every_row(): void
    {
        foreach (range(1, 30) as $i) {
            $this->makeContract(str_pad((string) $i, 2, '0', STR_PAD_LEFT));
        }

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?per_page=all')->assertOk();

        $this->assertCount(30, $res->json('data'));
        $this->assertSame(1, $res->json('meta.last_page'));
        $this->assertSame(30, $res->json('meta.per_page'));
    }

    public function test_contracts_register_summary_sums_amounts(): void
    {
        $this->makeContract('one', ['total_amount' => 15000, 'amount_paid' => 15000, 'balance_remaining' => 0]);
        $this->makeContract('two', ['total_amount' => 10000, 'amount_paid' => 4000, 'balance_remaining' => 6000]);

        $summary = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/contracts')
            ->assertOk()
            ->json('summary');

        $this->assertSame(2, $summary['total']);
        $this->assertSame(25000.0, (float) $summary['total_due']);
        $this->assertSame(19000.0, (float) $summary['total_paid']);
        $this->assertSame(6000.0, (float) $summary['balance']);
    }

    public function test_contract_report_due_includes_fees_in_summary_and_detail(): void
    {
        $this->makeContract('with-fees', [
            'total_amount' => 1000, 'additional_fees_total' => 200,
            'amount_paid' => 500, 'balance_remaining' => 700,
        ]);

        $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?per_page=all')->assertOk()
            ->assertJsonPath('summary.total_due', 1200)->assertJsonPath('data.0.total_due', 1200)
            ->assertJsonPath('summary.total_paid', 500)->assertJsonPath('data.0.amount_paid', 500)
            ->assertJsonPath('summary.balance', 700)->assertJsonPath('data.0.balance_remaining', 700);
    }

    public function test_contracts_register_status_type_and_payment_filters(): void
    {
        $this->makeContract('rel', ['status' => 'released']);
        $this->makeContract('canc', ['status' => 'cancelled']);
        $this->makeContract('renew', ['status' => 'approved', 'contract_type' => 'renewal']);
        $this->makeContract('out', ['status' => 'paid', 'amount_paid' => 5000, 'balance_remaining' => 10000]);
        $this->makeContract('unpaid', ['status' => 'paid', 'amount_paid' => 0, 'balance_remaining' => 15000]);

        $released = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?status=released')->assertOk();
        $this->assertSame(1, $released->json('meta.total')); // rel only — renew is approved.
        $this->assertSame(
            ['HMC-RPT-rel'],
            array_column($released->json('data'), 'contract_number'),
        );

        $renewal = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?contract_type=renewal')->assertOk();
        $this->assertSame(1, $renewal->json('meta.total'));
        $this->assertSame('HMC-RPT-renew', $renewal->json('data.0.contract_number'));

        $paid = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?payment=paid')->assertOk();
        $paidNumbers = array_column($paid->json('data'), 'contract_number');
        sort($paidNumbers);
        // canc keeps the helper's default full payment — the payment filter is
        // orthogonal to status.
        $this->assertSame(['HMC-RPT-canc', 'HMC-RPT-rel', 'HMC-RPT-renew'], $paidNumbers);

        $outstanding = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?payment=outstanding')->assertOk();
        $this->assertSame(['HMC-RPT-out'], array_column($outstanding->json('data'), 'contract_number'));

        $unpaid = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?payment=unpaid')->assertOk();
        $this->assertSame(['HMC-RPT-unpaid'], array_column($unpaid->json('data'), 'contract_number'));
    }

    public function test_contract_report_treats_fully_credited_renewal_as_paid(): void
    {
        $source = $this->makeContract('credit-source');
        $this->makeContract('credited', [
            'contract_type' => 'renewal', 'renewal_kind' => ContractRenewalService::KIND_NEW_DECEASED, 'renewed_from_contract_id' => $source->id,
            'total_amount' => 0, 'amount_paid' => 0, 'balance_remaining' => 0, 'prepaid_credit_amount' => 1000,
        ]);
        $this->makeContract('draft-zero', ['contract_type' => 'renewal', 'status' => 'draft', 'total_amount' => 0, 'amount_paid' => 0]);

        $url = '/api/reports/contracts?contract_type=renewal&per_page=all&payment=';
        $this->actingAs($this->cemeteryAdminUser())->getJson($url.'paid')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.contract_number', 'HMC-RPT-credited');
        $this->getJson($url.'unpaid')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.contract_number', 'HMC-RPT-draft-zero');
    }

    public function test_contracts_register_section_plot_or_and_date_filters(): void
    {
        $this->makeContract('in-b', [], 'B');
        $this->makeContract('in-a', [
            'or_number' => 'OR-777',
            'date_paid' => now()->subDays(3),
        ], 'A');

        $sectionB = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?section=b')->assertOk();
        $this->assertSame(['HMC-RPT-in-b'], array_column($sectionB->json('data'), 'contract_number'));

        $plot = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?plot=rpt-in-a')->assertOk();
        $this->assertSame(['HMC-RPT-in-a'], array_column($plot->json('data'), 'contract_number'));

        $or = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?or_number=777')->assertOk();
        $this->assertSame(['HMC-RPT-in-a'], array_column($or->json('data'), 'contract_number'));

        // Date window uses coalesce(date_paid, contract_date): in-a pays this
        // month, in-b falls back to its contract_date two years ago.
        $window = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/contracts?date_from='.now()->subMonth()->toDateString())
            ->assertOk();
        $this->assertSame(['HMC-RPT-in-a'], array_column($window->json('data'), 'contract_number'));
    }

    public function test_contracts_register_search_matches_number_client_and_deceased(): void
    {
        $target = $this->makeContract('find', ['deceased_name_new' => 'Juan Dela Cruz']);
        $this->makeContract('other');

        $byNumber = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?q=HMC-RPT-find')->assertOk();
        $this->assertSame(1, $byNumber->json('meta.total'));

        $byClient = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?q=client find')->assertOk();
        $this->assertSame(1, $byClient->json('meta.total'));
        $this->assertSame($target->id, $byClient->json('data.0.id'));

        $byDeceased = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/contracts?q=dela cruz')->assertOk();
        $this->assertSame(1, $byDeceased->json('meta.total'));
    }

    // ── Burials register (history + ledger dialects) ────────────────────

    public function test_burials_history_paginates_and_summarises(): void
    {
        foreach (range(1, 20) as $i) {
            $this->makeBurial('c'.str_pad((string) $i, 2, '0', STR_PAD_LEFT), ['burial_status' => 'completed', 'section' => 'A']);
        }
        foreach (range(1, 10) as $i) {
            $this->makeBurial('s'.str_pad((string) $i, 2, '0', STR_PAD_LEFT), ['burial_status' => 'scheduled', 'section' => 'B']);
        }

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/burials')->assertOk();

        $this->assertCount(25, $res->json('data'));
        $this->assertSame(30, $res->json('meta.total'));
        $this->assertSame(2, $res->json('meta.last_page'));
        $summary = $res->json('summary');
        $this->assertSame(30, $summary['total']);
        $this->assertSame(20, $summary['completed']);
        $this->assertSame(10, $summary['scheduled']);
        $this->assertSame(2, $summary['sections']);
    }

    public function test_burial_sections_summary_includes_the_displayed_plot_fallback(): void
    {
        $plot = $this->makePlot('section-fallback', 'Z');
        $this->makeBurial('001', ['section' => null, 'plot_id' => $plot->id]);
        $this->makeBurial('002', ['section' => 'Z']);

        $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/burials?section=Z&per_page=all')->assertOk()
            ->assertJsonPath('summary.total', 2)->assertJsonPath('summary.sections', 1)
            ->assertJsonPath('data.0.plot.section', 'Z');
        $this->getJson('/api/reports/burials?plot=section-fallback&per_page=all')->assertOk()
            ->assertJsonPath('summary.total', 1)->assertJsonPath('summary.sections', 1);
    }

    public function test_burials_history_status_and_date_filters(): void
    {
        $this->makeBurial('done', ['burial_status' => 'completed', 'burial_date' => now()->subMonths(2)]);
        $this->makeBurial('plan', ['burial_status' => 'scheduled', 'burial_date' => now()->addMonth()]);

        $completed = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/burials?status=completed')->assertOk();
        $this->assertSame(['bur-rpt-done'], array_column($completed->json('data'), 'id'));

        // History date window keys on burial_date.
        $past = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/burials?date_to='.now()->toDateString())
            ->assertOk();
        $this->assertSame(['bur-rpt-done'], array_column($past->json('data'), 'id'));
    }

    public function test_finalizing_preserves_old_and_new_deceased_names_in_both_reports(): void
    {
        Mail::fake();
        $contract = $this->makeContract('with-new-deceased', [
            'status' => 'approved', 'contract_type' => 'renewal',
            'renewal_kind' => ContractRenewalService::KIND_NEW_DECEASED,
            'deceased_name_old' => 'Old Person', 'deceased_name_new' => 'New Person',
            'approved_by_treasurer_at' => now(), 'approved_by_mayor_at' => now(),
        ]);
        $this->makeDeceased('new-person', [
            'contract_id' => $contract->id, 'first_name' => 'New', 'last_name' => 'Person',
        ]);

        $this->actingAs($this->cemeteryAdminUser())->postJson("/api/contracts/{$contract->id}/finalize")->assertOk();
        foreach (['history', 'ledger'] as $report) {
            $this->getJson("/api/reports/burials?report=$report")->assertOk()
                ->assertJsonPath('data.0.deceased_name', 'Old Person')
                ->assertJsonPath('data.0.deceased_name_new', 'New Person');
        }
    }

    public function test_snapshot_repair_lists_before_writing_and_only_updates_affected_rows(): void
    {
        $contract = $this->makeContract('repair', ['deceased_name_old' => 'Old Person', 'deceased_name_new' => 'New Person']);
        $data = ['contract_id' => $contract->id, 'deceased_name' => 'New Person', 'deceased_name_new' => 'New Person'];
        $affected = $this->makeBurial('001', $data + ['notes' => "Finalized from contract {$contract->contract_number}"]);
        $manual = $this->makeBurial('002', $data);

        $this->artisan('reports:repair-burial-names')->expectsOutputToContain($affected->id)->assertSuccessful();
        $this->assertSame('New Person', $affected->fresh()->deceased_name);

        $this->artisan('reports:repair-burial-names', ['--apply' => true])
            ->expectsOutputToContain($affected->id)
            ->expectsConfirmation('Apply the corrections listed above?', 'yes')->assertSuccessful();
        $this->assertSame('Old Person', $affected->fresh()->deceased_name);
        $this->assertSame('New Person', $affected->fresh()->deceased_name_new);
        $this->assertSame('New Person', $manual->fresh()->deceased_name);
        $this->artisan('reports:repair-burial-names')->expectsOutput('No affected burial snapshots found.')->assertSuccessful();
    }

    public function test_burial_and_legacy_ledger_end_date_includes_the_afternoon(): void
    {
        $this->makeBurial('001', ['burial_date' => '2026-11-24 14:30:00']);
        $this->makeBurial('002', ['burial_date' => '2026-11-25 00:00:00']);

        foreach (['history', 'ledger'] as $report) {
            $this->actingAs($this->cemeteryAdminUser())
                ->getJson("/api/reports/burials?report=$report&date_from=2026-11-24&date_to=2026-11-24&per_page=all")
                ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', 'bur-rpt-001');
        }
    }

    public function test_financial_register_counts_renewal_payments_and_does_not_double_count_snapshots(): void
    {
        $renewal = $this->makeContract('paid-renewal', ['contract_type' => 'renewal', 'renewal_kind' => 'renew_only']);
        $released = $this->makeContract('paid-released');
        $this->makeBurial('001', ['contract_id' => $released->id, 'amount_paid' => 300, 'receipt_number' => 'SNAPSHOT']);
        foreach ([[$renewal, 500], [$released, 300], [$released, 100]] as $i => [$contract, $amount]) {
            Payment::create([
                'id' => "pay-rpt-$i", 'contract_id' => $contract->id, 'amount' => $amount,
                'payment_date' => '2026-11-24', 'receipt_number' => "OR-RPT-$i",
            ]);
        }

        $url = '/api/reports/burials?report=ledger&per_page=all';
        $report = $this->actingAs($this->cemeteryAdminUser())->getJson($url)->assertOk();
        $report->assertJsonPath('summary.total', 3)->assertJsonPath('summary.total_paid', 900);
        $this->assertSame(900.0, array_sum(array_map('floatval', array_column($report->json('data'), 'amount_paid'))));
        $this->getJson($url.'&or_number=OR-RPT-0&date_from=2026-11-24&date_to=2026-11-24')
            ->assertOk()->assertJsonPath('summary.total_paid', 500)->assertJsonCount(1, 'data');
    }

    public function test_burials_ledger_dialect_payment_filters_and_summary(): void
    {
        $this->makeBurial('paid', [
            'amount_paid' => 5000,
            'date_paid' => now()->subMonth(),
            'receipt_number' => 'OR-9001',
        ]);
        $this->makeBurial('free', ['amount_paid' => 0, 'date_paid' => null, 'receipt_number' => null]);

        $ledger = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/burials?report=ledger')->assertOk();
        $summary = $ledger->json('summary');
        $this->assertSame(2, $summary['total']);
        $this->assertSame(1, $summary['with_payment']);
        $this->assertSame(1, $summary['without_payment']);
        $this->assertSame(5000.0, (float) $summary['total_paid']);

        $paid = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/burials?report=ledger&status=paid')->assertOk();
        $this->assertSame(['bur-rpt-paid'], array_column($paid->json('data'), 'id'));

        // Ledger OR number keys on receipt_number.
        $or = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/burials?report=ledger&or_number=9001')->assertOk();
        $this->assertSame(['bur-rpt-paid'], array_column($or->json('data'), 'id'));

        // Ledger date window uses coalesce(date_paid, burial_date): "free"
        // falls back to burial_date (3 months ago) and stays inside.
        $window = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/burials?report=ledger&date_from='.now()->subMonths(6)->toDateString())
            ->assertOk();
        $this->assertSame(2, $window->json('meta.total'));

        // History dialect ignores the ledger-only OR number.
        $historyOr = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/burials?report=history&or_number=9001')->assertOk();
        $this->assertSame(2, $historyOr->json('meta.total'));
    }

    // ── Deceased register ───────────────────────────────────────────────

    public function test_deceased_register_paginates_with_nested_contract(): void
    {
        $contract = $this->makeContract('dec');
        foreach (range(1, 30) as $i) {
            $this->makeDeceased(str_pad((string) $i, 2, '0', STR_PAD_LEFT), [
                // A distinct, newest death date pins the linked row to the
                // top of the date_of_death-desc ordering.
                'contract_id' => $i === 30 ? $contract->id : null,
                'date_of_death' => $i === 30 ? now()->subDays(5) : now()->subYear(),
            ]);
        }

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/deceased')->assertOk();

        $this->assertCount(25, $res->json('data'));
        $this->assertSame(30, $res->json('meta.total'));
        $this->assertSame('HMC-RPT-dec', $res->json('data.0.contract.contract_number'));
        $this->assertSame('RPT-dec', $res->json('data.0.contract.plot.plot_number'));
        $this->assertSame('Client dec', $res->json('data.0.contract.client.last_name'));
    }

    public function test_deceased_register_gender_date_and_summary(): void
    {
        $this->makeDeceased('m1', ['gender' => 'male', 'date_of_death' => now()->subMonths(2)]);
        $this->makeDeceased('f1', ['gender' => 'female', 'date_of_death' => now()->subMonths(1)]);
        $linked = $this->makeContract('linked');
        $this->makeDeceased('m2', ['gender' => 'male', 'contract_id' => $linked->id]);

        $male = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/deceased?gender=male')->assertOk();
        $this->assertSame(2, $male->json('meta.total'));

        // f1 died a month ago and m2 has no date_of_death — a 1-week window
        // matches nothing; a 6-month window matches both dated rows.
        $window = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/deceased?date_from='.now()->subWeek()->toDateString())
            ->assertOk();
        $this->assertSame(0, $window->json('meta.total'));

        $wider = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/deceased?date_from='.now()->subMonths(6)->toDateString())
            ->assertOk();
        $this->assertSame(2, $wider->json('meta.total'));

        $summary = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/deceased')
            ->assertOk()
            ->json('summary');
        $this->assertSame(3, $summary['total']);
        $this->assertSame(1, $summary['with_contract']);
        $this->assertSame(2, $summary['male']);
        $this->assertSame(1, $summary['female']);
    }

    public function test_deceased_register_search_matches_names_without_a_contract(): void
    {
        $this->makeDeceased('solo', ['full_name' => 'Solo Searchable']);
        $this->makeDeceased('other');

        // The name columns alone must satisfy the search — no linked
        // contract or inquiry required.
        $res = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/deceased?q=solo searchable')
            ->assertOk();
        $this->assertSame(['dec-rpt-solo'], array_column($res->json('data'), 'id'));
    }

    public function test_deceased_register_section_filter_and_ordering(): void
    {
        $contractA = $this->makeContract('sec-a', [], 'A');
        $this->makeDeceased('old', ['date_of_death' => now()->subYears(2)]);
        $this->makeDeceased('new', [
            'date_of_death' => now()->subMonth(),
            'contract_id' => $contractA->id,
        ]);

        // Newest date_of_death first.
        $all = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/deceased')->assertOk();
        $this->assertSame('dec-rpt-new', $all->json('data.0.id'));

        // Section travels through contract → plot.
        $sectionA = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/deceased?section=a')->assertOk();
        $this->assertSame(['dec-rpt-new'], array_column($sectionA->json('data'), 'id'));
    }

    // ── Occupancy register ──────────────────────────────────────────────

    public function test_deceased_report_filters_by_direct_plot_without_a_contract(): void
    {
        $plot = $this->makePlot('direct', 'Z');
        $this->makeDeceased('direct', ['plot_id' => $plot->id]);
        $this->makeDeceased('unmapped');

        foreach (['section=z', 'plot=rpt-direct', 'q=rpt-direct'] as $filter) {
            $this->actingAs($this->cemeteryAdminUser())->getJson("/api/reports/deceased?per_page=all&$filter")
                ->assertOk()->assertJsonPath('summary.total', 1)->assertJsonPath('data.0.plot.id', $plot->id);
        }
    }

    public function test_occupancy_report_individual_filter_returns_single_plots(): void
    {
        $single = $this->makePlot('single');
        $this->makePlot('family', 'B', ['lot_type' => 'family']);
        $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/occupancy?lot_type=individual&per_page=all')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $single->id);
    }

    public function test_occupancy_report_date_window_uses_last_update(): void
    {
        $old = $this->makePlot('old-updated');
        $new = $this->makePlot('newer-update');
        Plot::query()->whereKey($old->id)->update(['created_at' => '2025-01-01', 'updated_at' => '2026-11-24 14:30:00']);
        Plot::query()->whereKey($new->id)->update(['created_at' => '2026-11-24', 'updated_at' => '2026-11-25']);

        $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/occupancy?date_from=2026-11-24&date_to=2026-11-24&per_page=all')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $old->id);
    }

    public function test_occupancy_register_paginates_and_derives_status_in_sql(): void
    {
        $available = $this->makePlot('avail', 'C');
        $occupied = $this->makePlot('occ', 'C', ['capacity' => 2]);
        $full = $this->makePlot('full', 'C');
        $this->makeContract('on-full', [], 'C', $full);
        $this->makeContract('on-occ', [], 'C', $occupied);

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/reports/occupancy')->assertOk();

        $this->assertSame(3, $res->json('meta.total'));
        $this->assertSame(25, $res->json('meta.per_page'));
        $this->assertSame(1, $res->json('meta.last_page'));

        $summary = $res->json('summary');
        $this->assertSame(3, $summary['total']);
        $this->assertSame(1, $summary['available']);
        $this->assertSame(1, $summary['occupied']);
        $this->assertSame(1, $summary['full']);

        $byId = collect($res->json('data'))->keyBy('id');
        $this->assertSame('available', $byId[$available->id]['computed_status']);
        $this->assertSame(0, $byId[$available->id]['occupant_count']);
        $this->assertSame(1, $byId[$available->id]['remaining_capacity']);
        $this->assertSame('occupied', $byId[$occupied->id]['computed_status']);
        $this->assertSame(1, $byId[$occupied->id]['occupant_count']);
        $this->assertSame(1, $byId[$occupied->id]['remaining_capacity']);
        $this->assertSame('full', $byId[$full->id]['computed_status']);
        $this->assertSame(1, $byId[$full->id]['occupant_count']);
        $this->assertSame(0, $byId[$full->id]['remaining_capacity']);

        // Slim rows: occupancy is precomputed in SQL — no lazy accessor payloads.
        $this->assertArrayNotHasKey('occupying_contracts', $byId[$full->id]);
        $this->assertArrayNotHasKey('occupants_list', $byId[$full->id]);
    }

    public function test_occupancy_register_filters_sections_and_per_page_all(): void
    {
        $this->makePlot('a1', 'A');
        $this->makePlot('b1', 'B');
        $this->makePlot('fam', 'A', ['lot_type' => 'family']);
        $fullA = $this->makePlot('afull', 'A');
        $this->makeContract('afull', [], 'A', $fullA);

        $acting = fn (string $query = '') => $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/reports/occupancy'.$query)
            ->assertOk();

        $this->assertSame(3, $acting('?status=available')->json('meta.total'));
        $this->assertSame(
            ['plot-rpt-afull'],
            array_column($acting('?status=full')->json('data'), 'id'),
        );

        // Section is a case-insensitive exact match; lot type and plot are exact/substring.
        $this->assertSame(3, $acting('?section=a')->json('meta.total'));
        $this->assertSame(
            ['plot-rpt-fam'],
            array_column($acting('?lot_type=family')->json('data'), 'id'),
        );
        $this->assertSame(
            ['plot-rpt-a1'],
            array_column($acting('?plot=a1')->json('data'), 'id'),
        );
        $this->assertSame(
            ['plot-rpt-b1'],
            array_column($acting('?q=b1')->json('data'), 'id'),
        );

        // The section dropdown lists the whole inventory even under a filter.
        $this->assertSame(['A', 'B'], $acting('?section=a')->json('sections'));

        // Date window keys on created_at (all fixtures are created today).
        $this->assertSame(4, $acting('?date_from='.now()->toDateString())->json('meta.total'));
        $this->assertSame(0, $acting('?date_from='.now()->addDay()->toDateString())->json('meta.total'));

        $page2 = $acting('?page=2&per_page=3');
        $this->assertSame(2, $page2->json('meta.current_page'));
        $this->assertSame(4, $page2->json('meta.total'));
        $this->assertSame(2, $page2->json('meta.last_page'));
        $this->assertCount(1, $page2->json('data'));

        $all = $acting('?per_page=all');
        $this->assertCount(4, $all->json('data'));
        $this->assertSame(1, $all->json('meta.last_page'));
        $this->assertSame(4, $all->json('meta.per_page'));
    }
}
