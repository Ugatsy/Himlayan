<?php

namespace Tests\Feature;

use App\Models\CemeteryMap;
use App\Models\Inquiry;
use App\Models\Ordinance;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class InquirerLotQuoteTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Ordinance::create([
            'name' => 'Municipal Ordinance 2013',
            'start_year' => 2013,
            'end_year' => null,
            'new_lot_fee' => 15000,
            'individual_rate_per_year' => 500,
            'individual_decade_rate' => 5000,
            'family_rate_per_sqm' => 2500,
            'is_active' => true,
        ]);

        CemeteryMap::create([
            'id' => 'map-test-1',
            'name' => 'Himlayan Memorial Park Master Boundary',
            'boundary_data' => [
                'type' => 'FeatureCollection',
                'features' => [],
            ],
        ]);
    }

    public function test_lot_quote_individual_is_fixed_new_lot_fee_on_standard_size(): void
    {
        $active = Ordinance::query()->where('is_active', true)->firstOrFail();

        $res = $this->getJson('/api/inquirer/lot-quote?lot_type=single')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->json('data');

        $this->assertSame('single', $res['lot_type']);
        $this->assertSame(1, $res['lot_count']);
        $this->assertEqualsWithDelta(2.0, $res['area_sqm'], 0.001);
        $this->assertEqualsWithDelta((float) $active->individual_decade_rate, $res['price'], 0.001);
        $this->assertNull($res['rate_per_sqm_year']);
    }

    public function test_lot_quote_family_computes_from_ordinance_schedule(): void
    {
        $active = Ordinance::query()->where('is_active', true)->firstOrFail();
        $rate = (float) $active->family_rate_per_sqm;
        $years = 10;

        foreach ([1 => 2.0, 3 => 6.0, 5 => 10.0] as $count => $area) {
            $res = $this->getJson("/api/inquirer/lot-quote?lot_type=family&lot_count={$count}")
                ->assertOk()
                ->json('data');

            $this->assertSame('family', $res['lot_type']);
            $this->assertSame($count, $res['lot_count']);
            $this->assertEqualsWithDelta($area, $res['area_sqm'], 0.001);
            $this->assertEqualsWithDelta($area * $years * $rate, $res['price'], 0.001);
            $this->assertEqualsWithDelta($rate, $res['rate_per_sqm_year'], 0.001);
            $this->assertSame($years, $res['contract_years']);
        }
    }

    public function test_lot_quote_rejects_invalid_input(): void
    {
        $this->getJson('/api/inquirer/lot-quote?lot_type=duplex')->assertStatus(422);
        $this->getJson('/api/inquirer/lot-quote?lot_type=family&lot_count=6')->assertStatus(422);
    }

    public function test_family_lot_is_rejected_when_the_control_panel_disables_it(): void
    {
        \App\Models\Setting::set('feature.inquirer_family_lot', '0');
        \App\Services\FeatureService::forget();

        $this->getJson('/api/inquirer/lot-quote?lot_type=family&lot_count=2')->assertStatus(422);
        $this->getJson('/api/inquirer/lot-quote?lot_type=single')->assertOk();

        $this->postJson('/api/inquirer-inquiries', [
            'inquirer_first_name' => 'Juanita',
            'inquirer_last_name' => 'Reyes',
            'inquirer_gender' => 'female',
            'contact_number' => '09171234567',
            'lot_type' => 'family',
            'lot_count' => 2,
            'deceased_first_name' => 'Maria',
            'deceased_last_name' => 'Dela Cruz',
            'deceased_gender' => 'female',
        ])->assertStatus(422)->assertJsonValidationErrors('lot_type');

        $this->assertSame(0, Inquiry::count());
    }

    public function test_store_inquirer_persists_lot_selection_and_quoted_price(): void
    {
        // No cemetery is sent: the Cemetery Admin assigns it with the lot.
        $payload = [
            'inquirer_first_name' => 'Juanita',
            'inquirer_last_name' => 'Reyes',
            'inquirer_gender' => 'female',
            'contact_number' => '09171234567',
            'lot_type' => 'family',
            'lot_count' => 3,
            'deceased_first_name' => 'Maria',
            'deceased_last_name' => 'Dela Cruz',
            'deceased_gender' => 'female',
        ];

        $expectedPrice = $this->getJson('/api/inquirer/lot-quote?lot_type=family&lot_count=3')->json('data.price');

        $this->postJson('/api/inquirer-inquiries', $payload)
            ->assertOk()
            ->assertJsonPath('success', true);

        $inquiry = Inquiry::query()->where('inquirer_last_name', 'Reyes')->firstOrFail();
        $this->assertSame('family', $inquiry->lot_type);
        $this->assertSame(3, $inquiry->lot_count);
        $this->assertNull($inquiry->cemetery_id);
        $this->assertEqualsWithDelta($expectedPrice, (float) $inquiry->quoted_price, 0.001);

        // Single lots are always pinned to exactly one slot.
        $singlePayload = $payload;
        $singlePayload['contact_number'] = '09171234568';
        $singlePayload['lot_type'] = 'single';
        $singlePayload['lot_count'] = 5;

        $this->postJson('/api/inquirer-inquiries', $singlePayload)->assertOk();

        $single = Inquiry::query()->where('contact_number', '09171234568')->firstOrFail();
        $this->assertSame('single', $single->lot_type);
        $this->assertSame(1, $single->lot_count);
    }
}
