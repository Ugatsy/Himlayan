<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ContractPlotAssignmentTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(DatabaseSeeder::class);
        $this->cemeteryAdminUser();
    }

    private function cemeteryAdminUser()
    {
        return \App\Models\User::query()->firstOrCreate(
            ['email' => 'cemetery-admin-picker@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-picker',
                'name' => 'Test Cemetery Admin Clerk',
                'password' => 'Admin@123',
                'role' => 'cemetery_admin',
                'is_active' => true,
            ],
        );
    }

    private function createClient(): Client
    {
        return Client::create([
            'id' => 'cli-test-'.Str::random(8),
            'full_name' => 'Juan Dela Cruz',
            'contact_number' => '0917'.random_int(1000000, 9999999),
        ]);
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-'.Str::random(6),
            'plot_number' => 'L-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'lat' => 16.5,
            'lng' => 121.17,
            'status' => 'available',
            'capacity' => 2,
            'ordinance_price' => 2000,
        ], $overrides));
    }

    public function test_store_reserves_available_plot_on_save(): void
    {
        $this->actingAs($this->cemeteryAdminUser());
        $plot = $this->createPlot();
        $client = $this->createClient();

        $res = $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
        ])->assertOk()->json('data');

        $this->assertSame('draft', $res['status']);
        $this->assertSame($plot->id, $res['plot_id']);
        // Drafts hold their slot without flipping the derived plot status.
        $this->assertSame('available', $plot->refresh()->status);
        $this->assertSame(1, $plot->heldContracts()->count());
    }

    public function test_store_rejects_full_plot(): void
    {
        $this->actingAs($this->cemeteryAdminUser());
        // The plot is at full capacity (capacity=1, one active contract already).
        $plot = $this->createPlot(['capacity' => 1]);
        $client = $this->createClient();
        $client2 = Client::create([
            'id' => 'cli-test-2',
            'full_name' => 'Maria Santos',
            'contact_number' => '09170000002',
        ]);

        // First contract occupies the single slot.
        $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
        ])->assertOk();

        // Second contract should be rejected — plot is full.
        $res = $this->postJson('/api/contracts', [
            'client_id' => $client2->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
        ]);

        $res->assertStatus(422)->assertJsonPath('code', 'PLOT_UNAVAILABLE');
        $this->assertSame(1, \App\Models\Contract::where('plot_id', $plot->id)->count());
    }

    public function test_update_swap_releases_previous_and_reserves_replacement(): void
    {
        $this->actingAs($this->cemeteryAdminUser());
        $client = $this->createClient();

        $old = $this->createPlot(['plot_number' => 'OLD-1']);
        $replacement = $this->createPlot(['plot_number' => 'NEW-1']);

        $contract = $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'plot_id' => $old->id,
            'contract_type' => 'new',
        ])->assertOk()->json('data');

        // The draft holds the slot on the old plot without flipping its
        // derived status away from available.
        $this->assertSame('available', $old->refresh()->status);

        $updated = $this->putJson("/api/contracts/{$contract['id']}", [
            'plot_id' => $replacement->id,
        ])->assertOk()->json('data');

        $this->assertSame($replacement->id, $updated['plot_id']);
        $this->assertSame('occupied', $replacement->refresh()->status);
        $this->assertSame('available', $old->refresh()->status);
    }

    public function test_update_rejects_unavailable_replacement_plot(): void
    {
        $this->actingAs($this->cemeteryAdminUser());
        $client = $this->createClient();

        $old = $this->createPlot();
        // The replacement is at full capacity (capacity=1 with an active contract).
        $taken = $this->createPlot(['plot_number' => 'FULL-1', 'capacity' => 1]);

        // Occupy the taken plot with a contract.
        $this->postJson('/api/contracts', [
            'client_id' => $this->createClient()->id,
            'plot_id' => $taken->id,
            'contract_type' => 'new',
        ])->assertOk();

        $contract = $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'plot_id' => $old->id,
            'contract_type' => 'new',
        ])->assertOk()->json('data');

        $this->putJson("/api/contracts/{$contract['id']}", [
            'plot_id' => $taken->id,
        ])->assertStatus(422)->assertJsonPath('code', 'PLOT_UNAVAILABLE');

        // Nothing changed: the old assignment stays intact.
        $this->assertSame($old->id, \App\Models\Contract::find($contract['id'])->plot_id);
    }

    public function test_update_amount_paid_recomputes_balance(): void
    {
        $this->actingAs($this->cemeteryAdminUser());
        $client = $this->createClient();

        $contract = $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'contract_type' => 'new',
            'total_amount' => 5000,
        ])->assertOk()->json('data');

        $updated = $this->putJson("/api/contracts/{$contract['id']}", [
            'amount_paid' => 2000,
        ])->assertOk()->json('data');

        $this->assertEqualsWithDelta(2000.0, (float) $updated['amount_paid'], 0.001);
        $this->assertEqualsWithDelta(3000.0, (float) $updated['balance_remaining'], 0.001);
    }

    public function test_update_accepts_preparer_and_date_paid(): void
    {
        $this->actingAs($this->cemeteryAdminUser());
        $client = $this->createClient();

        $contract = $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'contract_type' => 'new',
        ])->assertOk()->json('data');

        // Manual preparer name (no linked user account).
        $updated = $this->putJson("/api/contracts/{$contract['id']}", [
            'prepared_by_name' => 'Maria Cashier',
            'date_paid' => '2026-08-26',
        ])->assertOk()->json('data');

        $this->assertSame('Maria Cashier', $updated['prepared_by_name']);
        $this->assertStringStartsWith('2026-08-26', (string) $updated['date_paid']);

        // Selecting a staff account supersedes the manual name. The response
        // may serialize prepared_by as either the raw id or the loaded
        // preparedBy relation (Laravel snake_cases relation keys).
        $cemeteryAdmin = $this->cemeteryAdminUser();
        $updated2 = $this->putJson("/api/contracts/{$contract['id']}", [
            'prepared_by' => $cemeteryAdmin->id,
        ])->assertOk()->json('data');

        $preparedBy = $updated2['prepared_by'];
        $resolvedId = is_array($preparedBy) ? ($preparedBy['id'] ?? null) : $preparedBy;
        $this->assertSame($cemeteryAdmin->id, $resolvedId);
        $this->assertNull($updated2['prepared_by_name']);

        $staff = $this->getJson('/api/users/cemetery-admin-staff')->assertOk()->json('data');
        $this->assertNotEmpty($staff);
        $this->assertArrayHasKey('name', $staff[0]);
    }

    public function test_store_with_deceased_record_id_links_existing_record_without_duplicate(): void
    {
        $this->actingAs($this->cemeteryAdminUser());
        // Capacity 1, already "full" via this very deceased record sitting
        // directly on the plot (no contract). Backfilling a contract for
        // that same person must not be rejected as PLOT_UNAVAILABLE.
        $plot = $this->createPlot(['capacity' => 1]);
        $client = $this->createClient();
        $deceased = DeceasedRecord::create([
            'id' => 'dr-test-'.Str::random(8),
            'full_name' => 'Legacy Juan',
            'plot_id' => $plot->id,
            'contract_id' => null,
        ]);

        $res = $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
            'deceased_record_id' => $deceased->id,
            'deceased_first_name' => 'Juan',
            'deceased_last_name' => 'Legacy',
        ])->assertOk()->json('data');

        $this->assertSame($plot->id, $res['plot_id']);
        $this->assertSame(1, DeceasedRecord::where('plot_id', $plot->id)->count());
        $deceased->refresh();
        $this->assertSame($res['id'], $deceased->contract_id);
        $this->assertSame('Juan', $deceased->first_name);
    }

    public function test_store_rejects_already_linked_deceased_record_id(): void
    {
        $this->actingAs($this->cemeteryAdminUser());
        $plot = $this->createPlot();
        $client = $this->createClient();

        $existingContract = $this->postJson('/api/contracts', [
            'client_id' => $client->id,
            'contract_type' => 'new',
        ])->assertOk()->json('data');

        $deceased = DeceasedRecord::create([
            'id' => 'dr-test-'.Str::random(8),
            'full_name' => 'Already Linked',
            'contract_id' => $existingContract['id'],
        ]);

        $this->postJson('/api/contracts', [
            'client_id' => $this->createClient()->id,
            'contract_type' => 'new',
            'deceased_record_id' => $deceased->id,
        ])->assertStatus(422)->assertJsonValidationErrors('deceased_record_id');

        $this->assertSame($existingContract['id'], $deceased->refresh()->contract_id);
    }
}
