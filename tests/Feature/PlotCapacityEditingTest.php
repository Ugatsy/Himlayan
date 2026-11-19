<?php

namespace Tests\Feature;

use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PlotCapacityEditingTest extends TestCase
{
    private User $engineer;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertTrue(app()->environment('testing'));
        if (config('database.default') !== 'sqlite') {
            $this->markTestSkipped("Guards a real sqlite :memory: connection before any fixture write; CI's dedicated MySQL job is covered elsewhere.");
        }
        $this->assertSame(':memory:', config('database.connections.sqlite.database'));
        $this->assertEmpty(config('database.connections.sqlite.url'));
        $this->assertSame('', DB::selectOne('PRAGMA database_list')->file);
        $this->artisan('migrate', ['--force' => true])->assertExitCode(0);
        $this->engineer = User::factory()->create(['role' => 'engineer']);
        $this->actingAs($this->engineer);
    }

    private function payload(string $number, string $view = 'ground'): array
    {
        return ['plot_number' => $number, 'section' => 'TEST', 'lot_type' => 'family', 'lot_view' => $view];
    }

    public function test_new_single_and_ground_plots_default_to_ten_in_both_creation_paths(): void
    {
        foreach (['single', 'ground'] as $view) {
            $this->postJson('/api/plots', $this->payload('DEFAULT-'.$view, $view))
                ->assertOk()->assertJsonPath('data.capacity', 10);
            $this->postJson('/api/plots/bulk', ['plots' => [$this->payload('BULK-'.$view, $view)]])
                ->assertOk()->assertJsonPath('data.0.capacity', 10);
        }
    }

    public function test_regular_capacity_twenty_is_allowed_and_twenty_one_rejected_on_all_writes(): void
    {
        $plotId = $this->postJson('/api/plots', $this->payload('MAX-20') + ['capacity' => 20])
            ->assertOk()->assertJsonPath('data.capacity', 20)->json('data.id');
        $this->postJson('/api/plots', $this->payload('INVALID') + ['capacity' => 21])->assertUnprocessable();
        $this->postJson('/api/plots/bulk', ['plots' => [$this->payload('BULK-INVALID') + ['capacity' => 21]]])
            ->assertUnprocessable();
        $this->putJson('/api/plots/'.$plotId, ['capacity' => 21])->assertUnprocessable();
        $this->putJson('/api/plots/bulk', ['plots' => [['id' => $plotId, 'capacity' => 21]]])->assertUnprocessable();
        $this->assertSame(20, Plot::findOrFail($plotId)->capacity);
        $this->assertSame(1, Plot::count());
        $this->putJson('/api/plots/'.$plotId, ['capacity' => 0])->assertUnprocessable();
        $this->putJson('/api/plots/'.$plotId, ['capacity' => 2.5])->assertUnprocessable();
    }

    public static function editPaths(): array
    {
        return ['single save' => [false], 'bulk save' => [true]];
    }

    #[DataProvider('editPaths')]
    public function test_increasing_capacity_from_five_to_ten_links_the_two_blocked_records(bool $bulk): void
    {
        $plotId = $this->postJson('/api/plots', $this->payload('CAP-RETRY') + ['capacity' => 5])
            ->assertOk()->json('data.id');
        $cemeteryAdmin = User::factory()->create(['role' => 'cemetery_admin']);
        $rows = [];
        for ($i = 1; $i <= 7; $i++) {
            $rows[] = ['record_type' => 'deceased_only', 'deceased_name' => 'TEST CAPACITY PERSON '.$i, 'tomb' => 'CAP-RETRY'];
        }
        $this->actingAs($cemeteryAdmin)->postJson('/api/import/contracts', [
            'rows' => $rows, 'historical_occupancy_register' => true,
        ])->assertOk()->assertJsonPath('created', 7)->assertJsonPath('matched_deceased', 5);
        $this->assertSame(2, DeceasedRecord::whereNull('plot_id')->count());
        $this->assertSame('full', Plot::findOrFail($plotId)->computed_status);
        $this->actingAs($this->engineer);
        $result = $bulk
            ? $this->putJson('/api/plots/bulk', ['plots' => [['id' => $plotId, 'capacity' => 10]]])
            : $this->putJson('/api/plots/'.$plotId, ['capacity' => 10]);
        $result->assertOk()->assertJsonCount(2, 'auto_matched');
        $this->assertSame(2, collect($result->json('auto_matched'))->where('assigned', true)->count());
        $this->assertSame(7, DeceasedRecord::where('plot_id', $plotId)->count());
        $this->assertSame(0, DeceasedRecord::whereNull('plot_id')->count());
        $plot = Plot::findOrFail($plotId);
        $this->assertSame(10, $plot->capacity);
        $this->assertSame(7, $plot->occupant_count);
        $this->assertSame(3, $plot->remaining_capacity);
        $this->assertSame('occupied', $plot->computed_status);
        $this->assertSame('occupied', $plot->status);
    }

    public function test_apartment_aggregate_capacity_above_twenty_remains_supported(): void
    {
        $payload = $this->payload('APT-CAPACITY', 'apartment');
        $payload['lot_type'] = 'apartment';
        $plotId = $this->postJson('/api/plots', $payload + ['capacity' => 8])->assertOk()->json('data.id');
        $this->putJson('/api/plots/'.$plotId, ['capacity' => 64])->assertOk()->assertJsonPath('data.capacity', 64);
    }
}
