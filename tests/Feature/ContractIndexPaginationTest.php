<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\ContractController;
use App\Models\Client;
use App\Models\Contract;
use App\Models\Inquiry;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use ReflectionMethod;
use Tests\TestCase;

/**
 * Paginated contracts list (Cemetery Admin workspace): page/meta contract, unified
 * inquiry+contract rows, server-side q/status/renewal filters, stats-chip
 * parity with the filters, and the slim single-row show endpoint.
 */
class ContractIndexPaginationTest extends TestCase
{
    use RefreshDatabase;

    private ?User $cemeteryAdmin = null;

    private function cemeteryAdminUser(): User
    {
        return $this->cemeteryAdmin ??= User::create([
            'id' => 'test-cemetery-admin-index-pagination',
            'name' => 'Test Cemetery Admin Clerk',
            'email' => 'test-cemetery-admin-index-pagination@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    private function makeContract(string $suffix, array $overrides = []): Contract
    {
        $client = Client::create([
            'id' => 'cli-idx-'.$suffix,
            'full_name' => 'Index Pagination Client '.$suffix,
            'first_name' => 'Index',
            'last_name' => 'Client '.$suffix,
            'contact_number' => '0917000200'.$suffix,
            'email' => 'index-'.$suffix.'@example.com',
        ]);

        $plot = Plot::create([
            'id' => 'plot-idx-'.$suffix,
            'plot_number' => 'IDX-'.$suffix,
            'section' => 'B',
            'lat' => 16.5,
            'lng' => 121.17,
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 1,
            'status' => 'available',
        ]);

        return Contract::create(array_merge([
            'id' => 'ctr-idx-'.$suffix,
            'contract_number' => 'HMC-IDX-'.$suffix,
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->subYears(11),
            'contract_type' => 'new',
            'commencement_date' => now()->subYears(11),
            'expiration_date' => now()->addYear(),
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => 'released',
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'term_status' => 'expiring_soon',
        ], $overrides));
    }

    public function test_default_page_is_25_with_meta_and_source_tagged_rows(): void
    {
        foreach (range(1, 30) as $i) {
            $this->makeContract(str_pad((string) $i, 2, '0', STR_PAD_LEFT));
        }

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts')->assertOk();

        $this->assertCount(25, $res->json('data'));
        $this->assertSame(1, $res->json('meta.current_page'));
        $this->assertSame(25, $res->json('meta.per_page'));
        $this->assertSame(30, $res->json('meta.total'));
        $this->assertSame(2, $res->json('meta.last_page'));
        $this->assertSame('contract', $res->json('data.0.source'));
        $this->assertNotEmpty($res->json('data.0.data.id'));
        $this->assertArrayHasKey('next_action', $res->json('data.0.data'));
    }

    public function test_page_two_returns_the_remainder(): void
    {
        foreach (range(1, 30) as $i) {
            $this->makeContract(str_pad((string) $i, 2, '0', STR_PAD_LEFT));
        }

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?page=2')->assertOk();

        $this->assertCount(5, $res->json('data'));
        $this->assertSame(2, $res->json('meta.current_page'));
    }

    public function test_per_page_all_returns_every_row_and_clamps_large_values(): void
    {
        foreach (range(1, 120) as $i) {
            $this->makeContract(str_pad((string) $i, 3, '0', STR_PAD_LEFT));
        }

        $all = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?per_page=all')->assertOk();
        $this->assertCount(120, $all->json('data'));
        $this->assertSame(1, $all->json('meta.last_page'));

        // Values above MAX_PER_PAGE (100) are clamped, never unbounded.
        $clamped = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?per_page=9999')->assertOk();
        $this->assertCount(100, $clamped->json('data'));
        $this->assertSame(100, $clamped->json('meta.per_page'));
    }

    public function test_status_filter_matches_grouped_status_and_stats_agree(): void
    {
        $this->makeContract('rel', ['status' => 'released']);
        $this->makeContract('canc', ['status' => 'cancelled']);
        $this->makeContract('draft-p', ['status' => 'draft', 'plot_id' => null]);
        $this->makeContract('paid', ['status' => 'paid']);

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?status=release')->assertOk();

        $this->assertSame(1, $res->json('meta.total'));
        $this->assertSame('HMC-IDX-rel', $res->json('data.0.data.contract_number'));

        // Chip counts cover the whole table, not just the filtered page.
        $stats = $res->json('stats');
        $this->assertSame(1, $stats['release']);
        $this->assertSame(1, $stats['cancelled']);
        $this->assertSame(1, $stats['plot']); // draft without a plot groups under Plot
        $this->assertSame(1, $stats['print']); // paid groups under Print
        $this->assertSame(4, $stats['all']);
    }

    public function test_search_filters_on_contract_number_client_and_plot(): void
    {
        $this->makeContract('aaa');
        $this->makeContract('bbb');

        $byNumber = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?q=HMC-IDX-bbb')->assertOk();
        $this->assertSame(1, $byNumber->json('meta.total'));
        $this->assertSame('HMC-IDX-bbb', $byNumber->json('data.0.data.contract_number'));

        // Case-insensitive client-name match (parity with the old client-side search).
        $byClient = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?q=client aaa')->assertOk();
        $this->assertSame(1, $byClient->json('meta.total'));

        $byPlot = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?q=idx-aaa')->assertOk();
        $this->assertSame(1, $byPlot->json('meta.total'));
    }

    public function test_inquiries_merge_ahead_of_contracts_and_page_across_both(): void
    {
        foreach (range(1, 3) as $i) {
            Inquiry::create([
                'id' => 'inq-idx-'.$i,
                'inquirer_first_name' => 'Inquirer',
                'inquirer_last_name' => 'Merge '.$i,
                'contact_number' => '0917000300'.$i,
                'inquiry_date' => now()->toDateString(),
                'status' => 'pending',
            ]);
        }
        $this->makeContract('one');

        $page1 = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?per_page=2')->assertOk();
        $this->assertSame(4, $page1->json('meta.total'));
        $this->assertSame(2, $page1->json('meta.last_page'));
        $this->assertSame(['inquiry', 'inquiry'], array_column($page1->json('data'), 'source'));

        // Page 2 continues the window: one leftover inquiry, then contracts.
        $page2 = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?per_page=2&page=2')->assertOk();
        $this->assertSame(['inquiry', 'contract'], array_column($page2->json('data'), 'source'));

        $inquiryOnly = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?status=inquiry')->assertOk();
        $this->assertSame(3, $inquiryOnly->json('meta.total'));
        // Newest inquiry first (created_at desc, id desc tiebreak).
        $this->assertStringContainsString('Merge 3', $inquiryOnly->json('data.0.data.full_name'));
    }

    public function test_renewal_tab_filters_and_stats_match(): void
    {
        $this->makeContract('ready', ['status' => 'approved', 'term_status' => 'expired']);
        $this->makeContract('locked', ['status' => 'approved', 'term_status' => 'expired', 'contract_date' => now()->subYears(4)]);
        $this->makeContract('active', ['status' => 'approved', 'term_status' => 'active']);
        $this->makeContract('cancelled', ['status' => 'cancelled', 'term_status' => 'expired']);

        $all = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?tab=renewal')->assertOk();
        // Non-cancelled with expiring/expired term only: ready + locked.
        $this->assertSame(2, $all->json('meta.total'));

        $ready = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?tab=renewal&renewal=ready')->assertOk();
        $this->assertSame(1, $ready->json('meta.total'));
        $this->assertSame('HMC-IDX-ready', $ready->json('data.0.data.contract_number'));

        $locked = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?tab=renewal&renewal=locked')->assertOk();
        $this->assertSame(1, $locked->json('meta.total'));
        $this->assertSame('HMC-IDX-locked', $locked->json('data.0.data.contract_number'));

        $stats = $all->json('stats.renewals');
        $this->assertSame(2, $stats['all']);
        $this->assertSame(1, $stats['ready']);
        $this->assertSame(1, $stats['locked']);
        $this->assertSame(2, $stats['expired']);
    }

    public function test_unreminded_chip_counts_contracts_without_a_notice(): void
    {
        $reminded = $this->makeContract('rem');
        $this->makeContract('unrem');

        SentClientNotification::query()->insert([
            'id' => (string) Str::ulid(),
            'client_id' => $reminded->client_id,
            'type' => 'renewal',
            'channel' => 'database',
            'subject' => 'Reminder',
            'body' => 'Body',
            'reference_type' => 'plot',
            'reference_id' => $reminded->plot_id,
            'status' => 'sent',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?tab=renewal&renewal=unreminded')->assertOk();
        $this->assertSame(1, $res->json('meta.total'));
        $this->assertSame('HMC-IDX-unrem', $res->json('data.0.data.contract_number'));
        $this->assertSame(1, $res->json('stats.renewals.unreminded'));

        // The reminded contract surfaces its notice payload for the Cemetery Admin.
        $all = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?tab=renewal')->assertOk();
        $remindedRow = collect($all->json('data'))->firstWhere('data.contract_number', 'HMC-IDX-rem');
        $this->assertSame('renewal', $remindedRow['data']['renewal_email']['type'] ?? null);
    }

    public function test_show_returns_one_slim_row(): void
    {
        $contract = $this->makeContract('show');

        $res = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/contracts/'.$contract->id)
            ->assertOk();

        $this->assertSame($contract->id, $res->json('data.id'));
        $this->assertSame('HMC-IDX-show', $res->json('data.contract_number'));
        $this->assertSame('IDX-show', $res->json('data.plot.plot_number'));
        $this->assertNotEmpty($res->json('data.next_action'));
        $this->assertArrayNotHasKey('payments', $res->json('data'));
    }

    public function test_status_grouping_php_fold_matches_the_sql_case(): void
    {
        // Pin the PHP fold (stats) to the SQL CASE (filters): seed one
        // contract per status/plot combination, ask the filtered list which
        // group claims it, and compare with the fold's answer. Only
        // plot_id nullability matters to the grouping.
        $samples = [
            'cancelled' => ['cancelled', false],
            'for_plot_assignment' => ['for_plot_assignment', false],
            'draft_no_plot' => ['draft', true],
            'draft' => ['draft', false],
            'permit_issued' => ['permit_issued', false],
            'rental_computed' => ['rental_computed', false],
            'paid' => ['paid', false],
            'pending_approval' => ['pending_approval', false],
            'approved' => ['approved', false],
            'released' => ['released', false],
            'unknown' => ['something_unknown', false],
        ];

        $contracts = [];
        foreach ($samples as $key => [$status, $withoutPlot]) {
            $overrides = ['status' => $status];
            if ($withoutPlot) {
                $overrides['plot_id'] = null;
            }
            $contracts[$key] = $this->makeContract($key, $overrides);
        }

        $groups = ['cancelled', 'contract', 'plot', 'payment', 'print', 'approval', 'release'];
        $claimedBy = [];
        foreach ($groups as $group) {
            $res = $this->actingAs($this->cemeteryAdminUser())->getJson('/api/contracts?status='.$group)->assertOk();
            foreach ($res->json('data') as $row) {
                foreach ($contracts as $key => $contract) {
                    if (($row['data']['id'] ?? null) === $contract->id) {
                        $claimedBy[$key] = $group;
                    }
                }
            }
        }

        $method = new ReflectionMethod(ContractController::class, 'groupedStatusOf');
        foreach ($samples as $key => [$status, $withoutPlot]) {
            $this->assertArrayHasKey($key, $claimedBy, "no SQL filter claimed sample {$key}");
            $this->assertSame(
                $claimedBy[$key],
                $method->invoke(new ContractController, $status, $withoutPlot ? null : $contracts[$key]->plot_id),
                "grouping mismatch for sample {$key} (status={$status})",
            );
        }
    }
}
