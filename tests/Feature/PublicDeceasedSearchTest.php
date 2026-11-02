<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\ActivityLog;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\Setting;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Pins `GET /api/plots/search-deceased` (Phase 10,
 * docs/automatic-plot-matching-implementation.md): the server-side replacement for
 * `MemorialMapPage.tsx`'s client-side `findDeceasedMatches()` scan. Every case here mirrors a
 * documented behavior of that client-side function, so adopting this endpoint cannot silently
 * change what a visitor can find.
 */
class PublicDeceasedSearchTest extends TestCase
{
    use RefreshDatabase;

    public function test_search_logs_the_name_and_returned_count_for_admin(): void
    {
        $plot = $this->createPlot();
        DeceasedRecord::create(['id' => 'dr-logged', 'full_name' => 'Maria Santos', 'plot_id' => $plot->id]);

        $this->getJson('/api/plots/search-deceased?q=Maria%20Santos')->assertOk();

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PUBLIC_SEARCH',
            'module' => 'Map',
            'user_id' => null,
            'description' => 'Searched deceased name: "Maria Santos"; returned 1 result(s).',
        ]);
    }

    public function test_search_without_matches_is_logged_but_empty_or_invalid_queries_are_not(): void
    {
        $this->getJson('/api/plots/search-deceased?q=Unknown')->assertOk()->assertJsonPath('data', []);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PUBLIC_SEARCH',
            'description' => 'Searched deceased name: "Unknown"; returned 0 result(s).',
        ]);

        $this->getJson('/api/plots/search-deceased?q=')->assertOk();
        $this->getJson('/api/plots/search-deceased?q=A')->assertOk();
        $this->getJson('/api/plots/search-deceased?q='.str_repeat('a', 201))->assertUnprocessable();
        $this->getJson('/api/plots/search-deceased?q[]=Maria')->assertUnprocessable();

        $this->assertSame(1, ActivityLog::where('action', 'PUBLIC_SEARCH')->count());
    }

    public function test_audit_search_category_only_returns_public_searches(): void
    {
        ActivityLog::record('PUBLIC_SEARCH', 'Map', 'Searched deceased name: "Maria"; returned 0 result(s).');
        ActivityLog::record('OTHER_ACTION', 'Map', 'Another operation.');

        $request = \Illuminate\Http\Request::create('/api/audit', 'GET', ['category' => 'search', 'q' => 'Maria']);
        $response = (new \App\Http\Controllers\Api\AuditController)->index($request);
        $data = $response->getData(true)['data'];

        $this->assertCount(1, $data);
        $this->assertSame('PUBLIC_SEARCH', $data[0]['action']);
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-search-'.uniqid(),
            'plot_number' => 'SRCH-'.uniqid(),
            'section' => 'A',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 1,
            'status' => 'available',
        ], $overrides));
    }

    private function createContract(Plot $plot, array $overrides = []): Contract
    {
        $client = Client::create(['id' => 'client-search-'.uniqid(), 'full_name' => 'Search Test Client']);

        return Contract::create(array_merge([
            'id' => 'ctr-search-'.uniqid(),
            'contract_number' => 'HMC-SEARCH-'.uniqid(),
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

    public function test_short_query_returns_empty_without_error(): void
    {
        $response = $this->getJson('/api/plots/search-deceased?q=a');

        $response->assertOk()->assertJson(['success' => true, 'data' => []]);
    }

    public function test_search_is_case_insensitive_for_contract_and_direct_records(): void
    {
        $plot = $this->createPlot();
        $contract = $this->createContract($plot);
        DeceasedRecord::create(['id' => 'dr-case-contract', 'full_name' => 'Maria Santos', 'contract_id' => $contract->id]);
        $directPlot = $this->createPlot();
        DeceasedRecord::create(['id' => 'dr-case-direct', 'full_name' => 'Maria Cruz', 'plot_id' => $directPlot->id]);

        $this->getJson('/api/plots/search-deceased?q=mArIa')->assertOk()->assertJsonCount(2, 'data');
    }

    public function test_search_treats_sql_wildcards_and_escape_characters_as_literal_text(): void
    {
        foreach (['Ana_One', 'Ana%Two', 'Ana!Three', 'Ana Other'] as $i => $name) {
            $plot = $this->createPlot();
            DeceasedRecord::create(['id' => 'dr-literal-'.$i, 'full_name' => $name, 'plot_id' => $plot->id]);
        }

        foreach (['Ana_', 'Ana%', 'Ana!'] as $query) {
            $this->getJson('/api/plots/search-deceased?q='.rawurlencode($query))
                ->assertOk()->assertJsonCount(1, 'data');
        }
    }

    public function test_finds_a_contract_linked_deceased_record(): void
    {
        $plot = $this->createPlot(['plot_number' => 'SEARCH-CONTRACT-1']);
        $contract = $this->createContract($plot);
        DeceasedRecord::create([
            'id' => 'dr-search-1',
            'full_name' => 'Juan Dela Cruz',
            'contract_id' => $contract->id,
        ]);

        $response = $this->getJson('/api/plots/search-deceased?q=Dela Cruz');

        $response->assertOk();
        $data = $response->json('data');
        $this->assertCount(1, $data);
        $this->assertSame('Juan Dela Cruz', $data[0]['name']);
        $this->assertSame($plot->id, $data[0]['plot_id']);
        $this->assertSame('SEARCH-CONTRACT-1', $data[0]['plot_number']);
    }

    public function test_draft_contract_deceased_name_is_never_matched(): void
    {
        // A held/draft contract is not an active occupant — the public map's
        // own occupying_contracts accessor already excludes it, and this
        // endpoint must agree.
        $plot = $this->createPlot(['plot_number' => 'SEARCH-DRAFT-1']);
        $contract = $this->createContract($plot, ['status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT]);
        DeceasedRecord::create([
            'id' => 'dr-search-draft',
            'full_name' => 'Pending Assignment Deceased',
            'contract_id' => $contract->id,
        ]);

        $response = $this->getJson('/api/plots/search-deceased?q=Pending Assignment');

        $response->assertOk()->assertJson(['success' => true, 'data' => []]);
    }

    public function test_finds_a_direct_standalone_deceased_record_even_when_unconfirmed(): void
    {
        // Unconfirmed is a capacity/occupancy-counting concern only — the
        // client-side matcher never filtered search results on it, and this
        // endpoint must not either (see PlotOccupancyService's class docblock).
        $plot = $this->createPlot(['plot_number' => 'SEARCH-DIRECT-1']);
        DeceasedRecord::create([
            'id' => 'dr-search-direct-1',
            'full_name' => 'Historical Standalone Deceased',
            'plot_id' => $plot->id,
            'contract_id' => null,
            'import_batch_id' => 'legacy-batch',
            'historical_occupancy_confirmed' => false,
        ]);

        $response = $this->getJson('/api/plots/search-deceased?q=Historical Standalone');

        $response->assertOk();
        $data = $response->json('data');
        $this->assertCount(1, $data);
        $this->assertSame($plot->id, $data[0]['plot_id']);
    }

    public function test_one_result_per_plot_even_with_multiple_matching_records(): void
    {
        $plot = $this->createPlot(['plot_number' => 'SEARCH-DEDUPE-1', 'capacity' => 3]);
        $contract = $this->createContract($plot);
        DeceasedRecord::create(['id' => 'dr-dedupe-1', 'full_name' => 'Santos Family Member One', 'contract_id' => $contract->id]);
        DeceasedRecord::create(['id' => 'dr-dedupe-2', 'full_name' => 'Santos Family Member Two', 'plot_id' => $plot->id, 'contract_id' => null]);

        $response = $this->getJson('/api/plots/search-deceased?q=Santos Family');

        $response->assertOk();
        $this->assertCount(1, $response->json('data'));
    }

    public function test_same_name_on_two_different_plots_returns_two_results(): void
    {
        $plotA = $this->createPlot(['plot_number' => 'SEARCH-DUP-A', 'cemetery_id' => 'cemetery-a']);
        $plotB = $this->createPlot(['plot_number' => 'SEARCH-DUP-B', 'cemetery_id' => 'cemetery-b']);
        $contractA = $this->createContract($plotA);
        $contractB = $this->createContract($plotB);
        DeceasedRecord::create(['id' => 'dr-dup-a', 'full_name' => 'Maria Santos Reyes', 'contract_id' => $contractA->id]);
        DeceasedRecord::create(['id' => 'dr-dup-b', 'full_name' => 'Maria Santos Reyes', 'contract_id' => $contractB->id]);

        $response = $this->getJson('/api/plots/search-deceased?q=Maria Santos Reyes');

        $response->assertOk();
        $data = $response->json('data');
        $this->assertCount(2, $data);
        $this->assertSame(
            collect([$plotA->id, $plotB->id])->sort()->values()->all(),
            collect($data)->pluck('plot_id')->sort()->values()->all(),
        );
    }

    public function test_soft_deleted_plot_is_excluded(): void
    {
        $plot = $this->createPlot(['plot_number' => 'SEARCH-DELETED-1']);
        $contract = $this->createContract($plot);
        DeceasedRecord::create(['id' => 'dr-search-deleted', 'full_name' => 'Removed Plot Deceased', 'contract_id' => $contract->id]);
        $plot->delete();

        $response = $this->getJson('/api/plots/search-deceased?q=Removed Plot');

        $response->assertOk()->assertJson(['success' => true, 'data' => []]);
    }

    public function test_404_when_map_feature_disabled(): void
    {
        Setting::set('feature.map', '0');

        $response = $this->getJson('/api/plots/search-deceased?q=anything');

        $response->assertStatus(404);
    }
}
