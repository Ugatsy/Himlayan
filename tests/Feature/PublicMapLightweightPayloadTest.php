<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Phase 10 (docs/automatic-plot-matching-implementation.md): the public map's
 * lightweight list projection (PlotController::presentPublicList(), used only by
 * index() for guests) versus the on-demand detail projection
 * (presentPublicDetail(), used by show()). Pins the exact shape split, that
 * occupancy stays correct without the relation route, that the list stays
 * flat-cost regardless of plot count, and that nothing authenticated changed.
 */
class PublicMapLightweightPayloadTest extends TestCase
{
    use RefreshDatabase;

    private function engineer(): User
    {
        return User::create([
            'id' => 'test-engineer-lightweight',
            'name' => 'Test Engineer',
            'email' => 'test-engineer-lightweight@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'engineer',
            'is_active' => true,
        ]);
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-lw-'.uniqid(),
            'plot_number' => 'LW-'.uniqid(),
            'section' => 'A',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 1,
            'status' => 'available',
            'lat' => 16.5,
            'lng' => 121.2,
        ], $overrides));
    }

    private function createContract(Plot $plot, array $overrides = []): Contract
    {
        $client = Client::create(['id' => 'client-lw-'.uniqid(), 'full_name' => 'Lightweight Test Client']);

        return Contract::create(array_merge([
            'id' => 'ctr-lw-'.uniqid(),
            'contract_number' => 'HMC-LW-'.uniqid(),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
            'total_amount' => 20000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_RELEASED,
            'amount_paid' => 20000,
            'balance_remaining' => 0,
        ], $overrides));
    }

    // --- Shape ---------------------------------------------------------

    public function test_guest_list_omits_relation_fields_but_keeps_marker_fields(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-SHAPE-1']);

        $response = $this->getJson('/api/plots?limit=100');

        $response->assertOk();
        $row = collect($response->json('data'))->firstWhere('id', $plot->id);
        $this->assertNotNull($row);

        foreach (['occupying_contracts', 'direct_deceased_records', 'held_contracts', 'has_direct_deceased', 'occupants', 'occupancy_summary', 'active_contract_count', 'direct_deceased_count'] as $key) {
            $this->assertArrayNotHasKey($key, $row, "Guest list row must not carry '{$key}' — that is the whole point of the lightweight projection.");
        }

        foreach (['id', 'plot_number', 'section', 'lat', 'lng', 'lot_type', 'capacity', 'computed_status', 'cemetery_id', 'block_id'] as $key) {
            $this->assertArrayHasKey($key, $row, "Guest list row must still carry '{$key}' — markers/navigation/filters read it.");
        }
    }

    public function test_authenticated_list_still_includes_full_relations(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-AUTH-1']);
        $contract = $this->createContract($plot);
        DeceasedRecord::create(['id' => 'dr-lw-auth-1', 'full_name' => 'Auth Visible Deceased', 'contract_id' => $contract->id]);

        $response = $this->actingAs($this->engineer())->getJson('/api/plots?limit=100');

        $response->assertOk();
        $row = collect($response->json('data'))->firstWhere('id', $plot->id);
        $this->assertNotNull($row);
        $this->assertArrayHasKey('occupying_contracts', $row);
        $this->assertCount(1, $row['occupying_contracts']);
        $this->assertSame('Auth Visible Deceased', $row['occupying_contracts'][0]['deceased']['full_name']);
    }

    // --- Occupancy correctness without the relation route --------------

    public function test_guest_list_computed_status_reflects_an_occupying_contract(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-STATUS-1', 'capacity' => 1]);
        $this->createContract($plot);

        $response = $this->getJson('/api/plots?limit=100');
        $row = collect($response->json('data'))->firstWhere('id', $plot->id);

        $this->assertSame('full', $row['computed_status']);
    }

    public function test_guest_list_computed_status_reflects_a_direct_deceased_record(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-STATUS-2', 'capacity' => 1]);
        DeceasedRecord::create(['id' => 'dr-lw-status-2', 'full_name' => 'Direct Deceased', 'plot_id' => $plot->id]);

        $response = $this->getJson('/api/plots?limit=100');
        $row = collect($response->json('data'))->firstWhere('id', $plot->id);

        $this->assertSame('full', $row['computed_status']);
    }

    public function test_guest_list_draft_contract_never_counts_toward_status(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-STATUS-3', 'capacity' => 1]);
        $this->createContract($plot, ['status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT]);

        $response = $this->getJson('/api/plots?limit=100');
        $row = collect($response->json('data'))->firstWhere('id', $plot->id);

        $this->assertSame('available', $row['computed_status']);
    }

    public function test_guest_list_partially_occupied_family_plot_is_occupied_not_full(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-STATUS-4', 'capacity' => 3, 'lot_type' => 'family', 'lot_kind' => 'family']);
        $this->createContract($plot);

        $response = $this->getJson('/api/plots?limit=100');
        $row = collect($response->json('data'))->firstWhere('id', $plot->id);

        $this->assertSame('occupied', $row['computed_status']);
    }

    // --- Flat cost (N+1 guard) ------------------------------------------

    public function test_guest_list_query_count_does_not_scale_with_plot_count(): void
    {
        $makeOccupiedPlot = function (int $i) {
            $plot = $this->createPlot(['id' => 'plot-lw-scale-'.$i, 'plot_number' => 'LW-SCALE-'.$i]);
            $this->createContract($plot);
            DeceasedRecord::create(['id' => 'dr-lw-scale-'.$i, 'full_name' => 'Scale Deceased '.$i, 'plot_id' => $plot->id]);
        };

        for ($i = 0; $i < 5; $i++) {
            $makeOccupiedPlot($i);
        }

        $countQueries = function () {
            $n = 0;
            DB::listen(function () use (&$n) { $n++; });
            $response = $this->getJson('/api/plots?limit=100');
            $response->assertOk();
            return $n;
        };

        $smallCount = $countQueries();

        for ($i = 5; $i < 15; $i++) {
            $makeOccupiedPlot($i);
        }

        $largeCount = $countQueries();

        // Tripling the plot count (5 -> 15, each with a contract AND a
        // direct deceased record) must not add a meaningful number of
        // queries — the guest path selects its two occupancy aggregates in
        // the same query as the plots themselves, so there is no per-row
        // relation query left to scale at all.
        $this->assertLessThan(
            5,
            $largeCount - $smallCount,
            "Tripling the plot count added {$largeCount} - {$smallCount} queries; ".
            'expected near 0 — the guest list must not re-query relations per row.'
        );
    }

    // --- Detail (on-demand) privacy and correctness ---------------------

    public function test_guest_detail_still_includes_sanitized_relations(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-DETAIL-1']);
        $contract = $this->createContract($plot);
        DeceasedRecord::create(['id' => 'dr-lw-detail-1', 'full_name' => 'Detail Visible Deceased', 'contract_id' => $contract->id]);

        $response = $this->getJson("/api/plots/{$plot->id}");

        $response->assertOk();
        $data = $response->json('data');
        $this->assertArrayHasKey('occupying_contracts', $data);
        $this->assertSame('Detail Visible Deceased', $data['occupying_contracts'][0]['deceased']['full_name']);
    }

    public function test_engineer_relationship_payload_omits_raw_client_and_financial_data(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract($plot);
        DeceasedRecord::create(['id' => 'dr-engineer-privacy', 'full_name' => 'Visible Memorial', 'contract_id' => $contract->id]);
        $this->actingAs($this->engineer());
        foreach (['/api/plots', '/api/plots/'.$plot->id] as $endpoint) {
            $body = $this->getJson($endpoint)->assertOk()->getContent();
            foreach (['client_id', 'total_amount', 'amount_paid', 'balance_remaining', 'contact_number'] as $field) {
                $this->assertStringNotContainsString('"'.$field.'"', $body);
            }
            $this->assertStringContainsString('Visible Memorial', $body);
        }
    }

    public function test_guest_detail_strips_held_contracts(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-DETAIL-2']);
        $this->createContract($plot, ['status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT]);

        $guestResponse = $this->getJson("/api/plots/{$plot->id}");
        $guestResponse->assertOk();
        $this->assertArrayNotHasKey('held_contracts', $guestResponse->json('data'));

        $authResponse = $this->actingAs($this->engineer())->getJson("/api/plots/{$plot->id}");
        $authResponse->assertOk();
        $this->assertArrayHasKey('held_contracts', $authResponse->json('data'));
    }

    public function test_guest_detail_shows_multiple_deceased_without_duplication(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-MULTI-1', 'capacity' => 3, 'lot_type' => 'family', 'lot_kind' => 'family']);
        $contractA = $this->createContract($plot);
        $contractB = $this->createContract($plot);
        DeceasedRecord::create(['id' => 'dr-multi-a', 'full_name' => 'Family Member A', 'contract_id' => $contractA->id]);
        DeceasedRecord::create(['id' => 'dr-multi-b', 'full_name' => 'Family Member B', 'contract_id' => $contractB->id]);
        DeceasedRecord::create(['id' => 'dr-multi-c', 'full_name' => 'Family Member C (Direct)', 'plot_id' => $plot->id]);

        $response = $this->getJson("/api/plots/{$plot->id}");
        $response->assertOk();
        $data = $response->json('data');

        $contractNames = collect($data['occupying_contracts'])->pluck('deceased.full_name')->sort()->values()->all();
        $directNames = collect($data['direct_deceased_records'])->pluck('full_name')->sort()->values()->all();

        $this->assertSame(['Family Member A', 'Family Member B'], $contractNames);
        $this->assertSame(['Family Member C (Direct)'], $directNames);
        // The direct record must never also appear inside occupying_contracts —
        // that would be the exact dual-link duplication the brief warns against.
        $this->assertNotContains('Family Member C (Direct)', $contractNames);
    }

    public function test_guest_detail_404_for_a_deleted_plot(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-DELETED-1']);
        $plotId = $plot->id;
        $plot->delete();

        $response = $this->getJson("/api/plots/{$plotId}");

        $response->assertStatus(404);
    }

    public function test_guest_list_excludes_a_deleted_plot(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-DELETED-2']);
        $plot->delete();

        $response = $this->getJson('/api/plots?limit=100');

        $ids = collect($response->json('data'))->pluck('id');
        $this->assertNotContains($plot->id, $ids);
    }

    public function test_guest_payloads_never_contain_client_or_financial_fields(): void
    {
        $plot = $this->createPlot(['plot_number' => 'LW-PRIVACY-1']);
        $contract = $this->createContract($plot);
        DeceasedRecord::create(['id' => 'dr-lw-privacy-1', 'full_name' => 'Privacy Test Deceased', 'contract_id' => $contract->id]);

        $listBody = $this->getJson('/api/plots?limit=100')->getContent();
        $detailBody = $this->getJson("/api/plots/{$plot->id}")->getContent();

        foreach (['client_id', 'total_amount', 'amount_paid', 'balance_remaining', 'client_phone', 'contact_number'] as $forbidden) {
            $this->assertStringNotContainsString($forbidden, $listBody, "Guest list response must never mention '{$forbidden}'.");
            $this->assertStringNotContainsString($forbidden, $detailBody, "Guest detail response must never mention '{$forbidden}'.");
        }
    }
}
