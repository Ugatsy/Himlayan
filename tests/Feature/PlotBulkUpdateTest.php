<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Block;
use App\Models\Plot;
use App\Models\User;
use App\Events\PlotWorkspaceChanged;
use Illuminate\Support\Facades\Event;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * `PUT /api/plots/bulk` backs the Engineer workspace's multi-select drag: one
 * request moves every selected lot instead of one PUT per marker. At twenty
 * markers per drag the per-marker version spent the whole per-minute write
 * budget in a handful of gestures.
 */
class PlotBulkUpdateTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY = 'cem-bulk-update';

    private function engineer(): User
    {
        return User::factory()->create(['role' => 'super_admin']);
    }

    private function makePlot(string $id, float $lat, float $lng, ?string $blockId = null): Plot
    {
        return Plot::create([
            'id' => $id,
            'plot_number' => 'A-'.substr($id, -1),
            'section' => 'A',
            'lot_type' => 'single',
            'lat' => $lat,
            'lng' => $lng,
            'cemetery_id' => self::CEMETERY,
            'block_id' => $blockId,
        ]);
    }

    /** A square roughly 0.01 degrees on a side, centred on the given point. */
    private function square(float $lat, float $lng, float $half = 0.005): array
    {
        return [
            [$lat - $half, $lng - $half],
            [$lat - $half, $lng + $half],
            [$lat + $half, $lng + $half],
            [$lat + $half, $lng - $half],
        ];
    }

    public function test_one_request_moves_every_selected_plot(): void
    {
        $this->makePlot('plot-a', 16.5, 121.1);
        $this->makePlot('plot-b', 16.51, 121.11);
        $this->makePlot('plot-c', 16.52, 121.12);

        $this->actingAs($this->engineer())
            ->putJson('/api/plots/bulk', [
                'plots' => [
                    ['id' => 'plot-a', 'lat' => 16.6, 'lng' => 121.2],
                    ['id' => 'plot-b', 'lat' => 16.61, 'lng' => 121.21],
                    ['id' => 'plot-c', 'lat' => 16.62, 'lng' => 121.22],
                ],
            ])
            ->assertOk()
            ->assertJsonPath('data.updated', 3);

        $this->assertSame(16.6, (float) Plot::findOrFail('plot-a')->lat);
        $this->assertSame(16.61, (float) Plot::findOrFail('plot-b')->lat);
        $this->assertSame(16.62, (float) Plot::findOrFail('plot-c')->lat);
    }

    public function test_bulk_save_excludes_only_the_saving_socket_from_change_broadcasts(): void
    {
        Event::fake([PlotWorkspaceChanged::class]);
        $this->makePlot('plot-a', 16.5, 121.1);

        $this->actingAs($this->engineer())
            ->withHeader('X-Socket-ID', '123.456')
            ->putJson('/api/plots/bulk', [
                'plots' => [['id' => 'plot-a', 'lat' => 16.6, 'lng' => 121.2]],
            ])->assertOk();

        Event::assertDispatched(PlotWorkspaceChanged::class, function (PlotWorkspaceChanged $event): bool {
            return $event->plotId === 'plot-a'
                && $event->socket === '123.456'
                && $event->broadcastOn()[0]->name === 'presence-engineer.cemetery.'.self::CEMETERY;
        });
    }

    public function test_the_bulk_write_is_audited_per_plot(): void
    {
        $this->makePlot('plot-a', 16.5, 121.1);
        $this->makePlot('plot-b', 16.51, 121.11);

        $this->actingAs($this->engineer())
            ->putJson('/api/plots/bulk', [
                'plots' => [
                    ['id' => 'plot-a', 'lat' => 16.6, 'lng' => 121.2],
                    ['id' => 'plot-b', 'lat' => 16.61, 'lng' => 121.21],
                ],
            ])
            ->assertOk();

        $this->assertSame(2, ActivityLog::query()
            ->where('action', 'UPDATE_PLOT')
            ->where('module', 'Map')
            ->count());
    }

    public function test_moving_a_plot_into_a_block_reassigns_it(): void
    {
        $block = Block::create([
            'id' => 'blk-bulk',
            'cemetery_id' => self::CEMETERY,
            'label' => 'A-1',
            'section' => 'A',
            'lat' => 16.6,
            'lng' => 121.2,
            'polygon_vertices' => $this->square(16.6, 121.2),
        ]);

        $this->makePlot('plot-outside', 16.5, 121.1);

        $this->actingAs($this->engineer())
            ->putJson('/api/plots/bulk', [
                'plots' => [
                    ['id' => 'plot-outside', 'lat' => 16.6, 'lng' => 121.2],
                ],
            ])
            ->assertOk();

        $this->assertSame($block->id, Plot::findOrFail('plot-outside')->block_id);
    }

    public function test_a_payload_without_ids_is_rejected(): void
    {
        $this->actingAs($this->engineer())
            ->putJson('/api/plots/bulk', ['plots' => [['lat' => 16.6, 'lng' => 121.2]]])
            ->assertStatus(422);
    }

    public function test_unknown_plot_ids_are_skipped_instead_of_aborting_the_batch(): void
    {
        $this->makePlot('plot-a', 16.5, 121.1);

        $this->actingAs($this->engineer())
            ->putJson('/api/plots/bulk', [
                'plots' => [
                    ['id' => 'plot-a', 'lat' => 16.6, 'lng' => 121.2],
                    ['id' => 'does-not-exist', 'lat' => 16.61, 'lng' => 121.21],
                ],
            ])
            ->assertOk()
            ->assertJsonPath('data.updated', 1);

        $this->assertSame(16.6, (float) Plot::findOrFail('plot-a')->lat);
    }
}
