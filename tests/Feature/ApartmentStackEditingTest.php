<?php

namespace Tests\Feature;

use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use App\Services\PlotMatchingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ApartmentStackEditingTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create(['role' => 'engineer']));
    }

    private function payload(string $number = 'NMC-NICHES-1A'): array
    {
        return ['plot_number' => $number, 'section' => 'A', 'lot_type' => 'apartment'];
    }

    private function configuration(array $sections = ['A', 'B', 'C', 'D'], int $capacity = 2): array
    {
        return ['count' => count($sections), 'stacks' => array_map(fn (string $section): array => ['section' => $section, 'capacity' => $capacity], $sections)];
    }

    public function test_single_and_bulk_creation_default_to_four_lettered_stacks(): void
    {
        $id = $this->postJson('/api/plots', $this->payload())->assertOk()
            ->assertJsonPath('data.lot_view', 'apartment')->assertJsonPath('data.stacks_count', 4)->json('data.id');
        $this->assertSame(['NMC-NICHES-1A', 'NMC-NICHES-1B', 'NMC-NICHES-1C', 'NMC-NICHES-1D'], Plot::findOrFail($id)->stacks()->pluck('space_number')->all());
        $this->postJson('/api/plots/bulk', ['plots' => [$this->payload('NMC-NICHES-2A')]])
            ->assertOk()->assertJsonPath('data.0.stacks_count', 4);
        $this->assertDatabaseHas('apartment_stacks', ['space_number' => 'NMC-NICHES-2D', 'section' => 'D']);
    }

    public function test_layout_can_be_resized_and_sections_and_capacities_are_saved_together(): void
    {
        $id = $this->postJson('/api/plots', $this->payload())->assertOk()->json('data.id');
        $this->putJson('/api/plots/'.$id, ['stack_configuration' => $this->configuration(['LOWER', 'UPPER'], 3)])
            ->assertOk()->assertJsonPath('data.capacity', 6)->assertJsonPath('data.stacks_count', 2)
            ->assertJsonPath('data.section', 'LOWER')->assertJsonPath('data.plot_number', 'NMC-NICHES-1LOWER');
        $this->assertSame(['NMC-NICHES-1LOWER', 'NMC-NICHES-1UPPER'], Plot::findOrFail($id)->stacks()->pluck('space_number')->all());
    }

    public function test_duplicate_configuration_uses_next_structure_number_and_has_no_occupants(): void
    {
        $configuration = $this->configuration();
        $id = $this->postJson('/api/plots', $this->payload() + ['stack_configuration' => $configuration])->assertOk()->json('data.id');
        Plot::findOrFail($id)->stacks()->firstOrFail()->update(['deceased_names' => ['Existing person'], 'status' => 'occupied']);
        $copyId = $this->postJson('/api/plots', $this->payload('NMC-NICHES-2A') + ['stack_configuration' => $configuration])
            ->assertOk()->assertJsonPath('data.capacity', 8)->json('data.id');
        $copy = Plot::findOrFail($copyId);
        $this->assertSame(['NMC-NICHES-2A', 'NMC-NICHES-2B', 'NMC-NICHES-2C', 'NMC-NICHES-2D'], $copy->stacks()->pluck('space_number')->all());
        $this->assertSame(0, $copy->stacks()->where('status', 'occupied')->count());
    }

    public function test_duplicate_number_must_skip_structures_with_a_different_first_section(): void
    {
        $configuration = $this->configuration(['A', 'B']);
        $this->postJson('/api/plots', $this->payload() + ['stack_configuration' => $configuration])->assertOk();
        $this->postJson('/api/plots', array_replace($this->payload('NMC-NICHES-2B'), [
            'section' => 'B', 'stack_configuration' => $this->configuration(['B', 'A']),
        ]))->assertOk()->assertJsonPath('data.plot_number', 'NMC-NICHES-2B');

        $this->postJson('/api/plots', $this->payload('NMC-NICHES-2A') + ['stack_configuration' => $configuration])
            ->assertUnprocessable()->assertJsonValidationErrors('stack_configuration');
        $this->assertSame(2, Plot::count());

        $this->postJson('/api/plots', $this->payload('NMC-NICHES-3A') + ['stack_configuration' => $configuration])
            ->assertOk()->assertJsonPath('data.plot_number', 'NMC-NICHES-3A');
    }

    public function test_imported_contracts_and_deceased_match_every_stack_before_and_after_creation(): void
    {
        $contract = Contract::factory()->create(['plot_id' => null, 'status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT, 'legacy_plot_location' => 'NMC-NICHES-1B']);
        $record = DeceasedRecord::create(['id' => 'apt-before', 'full_name' => 'Before', 'legacy_plot_location' => 'NMC-NICHES-1D']);
        $id = $this->postJson('/api/plots', $this->payload())->assertOk()->json('data.id');
        $this->assertSame($id, $contract->fresh()->plot_id);
        $this->assertSame($id, $record->fresh()->plot_id);
        $later = DeceasedRecord::create(['id' => 'apt-after', 'full_name' => 'After', 'legacy_plot_location' => 'nmc-niches-1c']);
        PlotMatchingService::matchStandaloneDeceasedRecordsBatch(collect([$later]));
        $this->assertSame($id, $later->fresh()->plot_id);
    }

    public function test_matching_respects_individual_stack_capacity_and_preview_matches_confirmation(): void
    {
        $id = $this->postJson('/api/plots', $this->payload() + ['stack_configuration' => $this->configuration(['A', 'B'], 1)])->assertOk()->json('data.id');
        $first = DeceasedRecord::create(['id' => 'apt-first', 'full_name' => 'First', 'legacy_plot_location' => 'NMC-NICHES-1B']);
        $second = DeceasedRecord::create(['id' => 'apt-second', 'full_name' => 'Second', 'legacy_plot_location' => 'NMC-NICHES-1B']);
        $preview = PlotMatchingService::matchStandaloneDeceasedRecordsBatch(collect([$first, $second]), true);
        $this->assertSame(['MATCHED', 'CAPACITY_EXCEEDED'], array_column($preview, 'result'));
        $actual = PlotMatchingService::matchStandaloneDeceasedRecordsBatch(collect([$first, $second]));
        $this->assertSame(['MATCHED', 'CAPACITY_EXCEEDED'], array_column($actual, 'result'));
        $this->assertSame($id, $first->fresh()->plot_id);
        $this->assertNull($second->fresh()->plot_id);
    }

    public function test_occupied_stack_cannot_be_removed_and_failed_edit_rolls_back_other_fields(): void
    {
        $id = $this->postJson('/api/plots', $this->payload())->assertOk()->json('data.id');
        DeceasedRecord::create(['id' => 'apt-occupied', 'full_name' => 'Occupied', 'plot_id' => $id, 'legacy_plot_location' => 'NMC-NICHES-1D']);
        $this->putJson('/api/plots/'.$id, ['plot_number' => 'NMC-NICHES-9A', 'stack_configuration' => $this->configuration(['A', 'B'])])->assertUnprocessable();
        $this->assertSame('NMC-NICHES-1A', Plot::findOrFail($id)->plot_number);
        $this->assertSame(4, Plot::findOrFail($id)->stacks()->count());
    }

    public function test_invalid_or_duplicate_sections_are_rejected_without_creating_a_plot(): void
    {
        $this->postJson('/api/plots', $this->payload() + ['stack_configuration' => $this->configuration(['A', 'a'])])->assertUnprocessable();
        $this->assertSame(0, Plot::count());
        $this->postJson('/api/plots', $this->payload() + ['stack_configuration' => $this->configuration(['A', ''])])->assertUnprocessable();
    }

    public function test_renaming_an_occupied_section_preserves_its_records_and_capacity(): void
    {
        $id = $this->postJson('/api/plots', $this->payload())->assertOk()->json('data.id');
        $record = DeceasedRecord::create(['id' => 'apt-rename', 'full_name' => 'Keep this person', 'plot_id' => $id, 'legacy_plot_location' => 'NMC-NICHES-1B']);
        $this->putJson('/api/plots/'.$id, ['stack_configuration' => $this->configuration(['A', 'UPPER'], 1)])->assertOk();
        $this->assertSame($id, $record->fresh()->plot_id);
        $this->assertSame('NMC-NICHES-1UPPER', $record->fresh()->legacy_plot_location);
        $this->assertFalse(PlotMatchingService::hasStackCapacity(Plot::findOrFail($id), 'NMC-NICHES-1UPPER'));
        $this->getJson('/api/plots/'.$id.'/stack-layout')->assertOk()->assertJsonPath('data.1.deceased_names.0', 'Keep this person');
    }

    public function test_bulk_layout_save_and_rejection_use_the_same_rules_as_single_save(): void
    {
        $id = $this->postJson('/api/plots', $this->payload())->assertOk()->json('data.id');
        $this->putJson('/api/plots/bulk', ['plots' => [['id' => $id, 'stack_configuration' => $this->configuration(['A', 'TOP'], 3)]]])
            ->assertOk()->assertJsonPath('data.plots.0.capacity', 6);
        $this->postJson('/api/plots/bulk', ['plots' => [$this->payload('NMC-NICHES-2A') + ['stack_configuration' => $this->configuration(['A', 'a'])]]])->assertUnprocessable();
        $this->assertSame(1, Plot::count());
    }

    public function test_active_walk_in_contracts_resolve_their_stack_reference(): void
    {
        $id = $this->postJson('/api/plots', $this->payload())->assertOk()->json('data.id');
        $contract = Contract::factory()->create(['plot_id' => null, 'status' => Contract::STATUS_APPROVED, 'space_number' => 'NMC-NICHES-1C']);
        $this->assertSame($id, $contract->fresh()->plot_id);
    }

    public function test_block_numbering_keeps_the_section_after_the_number_and_moving_preserves_it(): void
    {
        $block = \App\Models\Block::create(['id' => 'niches-block', 'label' => 'NMC-NICHES', 'section' => 'NICHES', 'lat' => 16.5, 'lng' => 121.1,
            'polygon_vertices' => [[16.4, 121.0], [16.4, 121.2], [16.6, 121.2], [16.6, 121.0]]]);
        $payload = ['plot_number' => '1', 'section' => 'A', 'lot_type' => 'apartment', 'block_id' => $block->id, 'lat' => 16.5, 'lng' => 121.1];
        $id = $this->postJson('/api/plots', $payload)->assertOk()->assertJsonPath('data.plot_number', 'NMC-NICHES-1A')->json('data.id');
        $this->postJson('/api/plots', $payload)->assertOk()->assertJsonPath('data.plot_number', 'NMC-NICHES-2A');
        $this->putJson('/api/plots/'.$id, ['lat' => 16.7, 'lng' => 121.3])->assertOk()->assertJsonPath('data.section', 'A')->assertJsonPath('data.block_id', null);
    }

    public function test_ambiguous_stack_references_are_left_unassigned(): void
    {
        $id = $this->postJson('/api/plots', $this->payload())->assertOk()->json('data.id');
        Plot::factory()->create(['plot_number' => 'NMC-NICHES-1B', 'lot_type' => 'single', 'lot_view' => 'single']);
        $record = DeceasedRecord::create(['id' => 'apt-ambiguous', 'full_name' => 'Ambiguous', 'legacy_plot_location' => 'NMC-NICHES-1B']);
        $result = PlotMatchingService::matchStandaloneDeceasedForPlot(Plot::findOrFail($id));
        $this->assertSame('ambiguous_plot_number', $result[0]['reason']);
        $this->assertNull($record->fresh()->plot_id);
    }

    /**
     * The public map's "other names in this lot" list must be narrowable to
     * one apartment stack: an occupant's `section` on `occupying_contracts`
     * and `direct_deceased_records` has to name the stack it actually
     * belongs to, not the whole structure, so the frontend can show a
     * searched name's niche-mates without pulling in every other niche.
     */
    public function test_public_detail_tags_each_occupant_with_its_own_stack_section(): void
    {
        $id = $this->postJson('/api/plots', $this->payload())->assertOk()->json('data.id');
        $contract = Contract::factory()->create(['plot_id' => null, 'status' => Contract::STATUS_APPROVED, 'space_number' => 'NMC-NICHES-1A']);
        DeceasedRecord::create(['id' => 'apt-section-contract', 'full_name' => 'Niche A Contract Person', 'contract_id' => $contract->id]);
        DeceasedRecord::create(['id' => 'apt-section-direct', 'full_name' => 'Niche B Direct Person', 'plot_id' => $id, 'legacy_plot_location' => 'NMC-NICHES-1B']);

        $response = $this->getJson('/api/plots/'.$id)->assertOk();

        $occupying = collect($response->json('data.occupying_contracts'))->firstWhere('deceased.full_name', 'Niche A Contract Person');
        $this->assertSame('A', $occupying['section']);

        $direct = collect($response->json('data.direct_deceased_records'))->firstWhere('full_name', 'Niche B Direct Person');
        $this->assertSame('B', $direct['section']);
    }

    public function test_section_is_null_for_a_non_apartment_lot(): void
    {
        $plot = Plot::factory()->create(['plot_number' => 'NMC-ORDINARY-1', 'lot_type' => 'single', 'lot_view' => 'single']);
        $contract = Contract::factory()->create(['plot_id' => $plot->id, 'status' => Contract::STATUS_APPROVED]);
        DeceasedRecord::create(['id' => 'ordinary-occupant', 'full_name' => 'Ordinary Occupant', 'contract_id' => $contract->id]);

        $response = $this->getJson('/api/plots/'.$plot->id)->assertOk();

        $occupying = collect($response->json('data.occupying_contracts'))->firstWhere('deceased.full_name', 'Ordinary Occupant');
        $this->assertNull($occupying['section']);
    }
}
