<?php

namespace Tests\Feature;

use App\Models\Block;
use App\Models\Plot;
use App\Models\User;
use App\Support\BlockAssignment;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * `plots.block_id` is derived state: a lot belongs to whichever block polygon
 * contains it. These tests pin the behaviour the Engineer workspace's Block
 * Border tool depends on — the association must not depend on whether the
 * engineer drew the block before or after the plots.
 */
class BlockAssignmentTest extends TestCase
{
    use RefreshDatabase;

    private const CEMETERY = 'cem-himlayan';

    /** A square roughly 0.02 degrees on a side, centred on 16.5 / 121.1. */
    private function square(float $lat, float $lng, float $half = 0.01): array
    {
        return [
            [$lat - $half, $lng - $half],
            [$lat - $half, $lng + $half],
            [$lat + $half, $lng + $half],
            [$lat + $half, $lng - $half],
        ];
    }

    private function makeBlock(string $id, array $vertices, ?string $cemeteryId = self::CEMETERY): Block
    {
        return Block::create([
            'id' => $id,
            'cemetery_id' => $cemeteryId,
            'label' => 'A-1',
            'section' => 'A',
            'lat' => 16.5,
            'lng' => 121.1,
            'polygon_vertices' => $vertices,
        ]);
    }

    private function makePlot(string $id, float $lat, float $lng, ?string $blockId = null, ?string $cemeteryId = self::CEMETERY): Plot
    {
        return Plot::create([
            'id' => $id,
            'plot_number' => 'A-1',
            'section' => 'A',
            'lot_type' => 'single',
            'lat' => $lat,
            'lng' => $lng,
            'cemetery_id' => $cemeteryId,
            'block_id' => $blockId,
        ]);
    }

    private function engineer(): User
    {
        return User::where('role', 'super_admin')->first()
            ?? User::factory()->create(['role' => 'super_admin']);
    }

    public function test_plot_placed_before_its_block_is_claimed_when_the_block_is_drawn(): void
    {
        $this->makePlot('plot-inside', 16.5, 121.1);
        $this->makePlot('plot-outside', 16.6, 121.2);

        $this->actingAs($this->engineer())
            ->postJson('/api/blocks', [
                'cemetery_id' => self::CEMETERY,
                'label' => 'A-1',
                'section' => 'A',
                'lat' => 16.5,
                'lng' => 121.1,
                'polygon_vertices' => $this->square(16.5, 121.1),
            ])
            ->assertOk();

        $block = Block::firstOrFail();

        // This is the regression: the plots already existed, so nothing but an
        // explicit re-derive writes their block_id.
        $this->assertSame($block->id, Plot::findOrFail('plot-inside')->block_id);
        $this->assertNull(Plot::findOrFail('plot-outside')->block_id);
    }

    public function test_block_drawn_first_is_still_claimed_by_a_plot_created_inside_it(): void
    {
        $block = $this->makeBlock('blk-a', $this->square(16.5, 121.1));

        $this->actingAs($this->engineer())
            ->postJson('/api/plots', [
                'plot_number' => '1',
                'section' => 'A-1',
                'lot_type' => 'single',
                'lat' => 16.5,
                'lng' => 121.1,
                'cemetery_id' => self::CEMETERY,
                'block_id' => $block->id,
            ])
            ->assertOk();

        // The number is prefixed with the block's label, which only works if the
        // block is looked up in `blocks` — the table blocks actually live in.
        $plot = Plot::query()->where('block_id', $block->id)->firstOrFail();
        $this->assertSame('A-1-1', $plot->plot_number);
    }

    public function test_reshaping_a_block_releases_the_plots_it_no_longer_covers(): void
    {
        $block = $this->makeBlock('blk-a', $this->square(16.5, 121.1));
        $this->makePlot('plot-a', 16.505, 121.105, $block->id);
        $this->makePlot('plot-b', 16.495, 121.095, $block->id);

        // Shrink the outline so it no longer reaches `plot-b`.
        $this->actingAs($this->engineer())
            ->putJson('/api/blocks/'.$block->id, [
                'polygon_vertices' => [
                    [16.504, 121.104],
                    [16.504, 121.106],
                    [16.506, 121.106],
                    [16.506, 121.104],
                ],
            ])
            ->assertOk();

        $this->assertSame($block->id, Plot::findOrFail('plot-a')->block_id);
        $this->assertNull(Plot::findOrFail('plot-b')->block_id);
    }

    public function test_deleting_a_block_clears_the_dangling_reference(): void
    {
        $block = $this->makeBlock('blk-a', $this->square(16.5, 121.1));
        $this->makePlot('plot-a', 16.5, 121.1, $block->id);

        $this->actingAs($this->engineer())
            ->deleteJson('/api/blocks/'.$block->id)
            ->assertOk();

        $this->assertNull(Plot::findOrFail('plot-a')->block_id);
    }

    public function test_moving_a_plot_into_a_block_claims_it_and_out_releases_it(): void
    {
        $block = $this->makeBlock('blk-a', $this->square(16.5, 121.1));
        $plot = $this->makePlot('plot-a', 16.7, 121.3);

        $this->actingAs($this->engineer())
            ->putJson('/api/plots/'.$plot->id, ['lat' => 16.5, 'lng' => 121.1])
            ->assertOk();

        $this->assertSame($block->id, Plot::findOrFail('plot-a')->block_id);

        $this->actingAs($this->engineer())
            ->putJson('/api/plots/'.$plot->id, ['lat' => 16.7, 'lng' => 121.3])
            ->assertOk();

        $this->assertNull(Plot::findOrFail('plot-a')->block_id);
    }

    public function test_a_block_in_another_cemetery_cannot_claim_a_plot(): void
    {
        $this->makeBlock('blk-other', $this->square(16.5, 121.1), 'cem-somewhere-else');
        $this->makePlot('plot-a', 16.5, 121.1);

        BlockAssignment::syncAll();

        $this->assertNull(Plot::findOrFail('plot-a')->block_id);
    }

    public function test_a_block_without_a_polygon_does_not_swallow_the_cemetery(): void
    {
        $this->makeBlock('blk-empty', []);
        $this->makePlot('plot-a', 16.5, 121.1);

        BlockAssignment::syncAll();

        $this->assertNull(Plot::findOrFail('plot-a')->block_id);
    }

    public function test_the_backfill_is_idempotent(): void
    {
        $block = $this->makeBlock('blk-a', $this->square(16.5, 121.1));
        $this->makePlot('plot-a', 16.5, 121.1);

        $this->assertSame(1, BlockAssignment::syncAll());
        $this->assertSame(0, BlockAssignment::syncAll(), 'A second pass must not rewrite anything.');
        $this->assertSame($block->id, Plot::findOrFail('plot-a')->block_id);
    }

    /**
     * The Public Memorial Map and Loved One Search are supposed to be
     * strictly view-only: a guest must never be able to reach a block-mutating
     * endpoint, no matter what it sends. These pin that boundary at the HTTP
     * layer, not just in route-file reading.
     */
    public function test_guest_cannot_create_a_block(): void
    {
        $this->postJson('/api/blocks', [
            'lat' => 16.5,
            'lng' => 121.1,
            'polygon_vertices' => $this->square(16.5, 121.1),
        ])->assertStatus(401);

        $this->assertSame(0, Block::count());
    }

    public function test_guest_cannot_update_a_block(): void
    {
        $block = $this->makeBlock('blk-guarded', $this->square(16.5, 121.1));

        $this->putJson('/api/blocks/'.$block->id, ['lat' => 0, 'lng' => 0])
            ->assertStatus(401);

        $this->assertEquals(16.5, Block::findOrFail('blk-guarded')->lat);
    }

    public function test_guest_cannot_delete_a_block(): void
    {
        $block = $this->makeBlock('blk-guarded-2', $this->square(16.5, 121.1));

        $this->deleteJson('/api/blocks/'.$block->id)->assertStatus(401);

        $this->assertNotNull(Block::find('blk-guarded-2'));
    }
}
