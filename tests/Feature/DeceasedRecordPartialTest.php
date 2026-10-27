<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class DeceasedRecordPartialTest extends TestCase
{
    use RefreshDatabase;

    private function user(): User
    {
        return User::factory()->create([
            'role' => 'super_admin',
            'email_verified_at' => now(),
            'password' => Hash::make('password'),
        ]);
    }

    private function client(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-partial-'.Str::random(6),
            'full_name' => 'Partial Test Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ], $overrides));
    }

    private function plot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-partial-'.Str::random(6),
            'plot_number' => 'PARTIAL-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 2,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function contract(Plot $plot, array $overrides = []): Contract
    {
        $client = $this->client();
        return Contract::create(array_merge([
            'id' => 'ctr-partial-'.Str::random(6),
            'contract_number' => 'HMC-PARTIAL-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => 'draft',
            'amount_paid' => 0,
            'balance_remaining' => 15000,
        ], $overrides));
    }

    public function test_partial_deceased_record_can_be_created_and_completed_later(): void
    {
        $user = $this->user();

        $create = $this->actingAs($user)->postJson('/api/deceased-records', [
            'first_name' => 'Juan',
            'notes' => 'Placeholder record',
        ])->assertOk();

        $id = $create->json('data.id');
        $this->assertNotNull($id);
        $this->assertSame('missing', $create->json('data.data_status'));
        $this->assertFalse((bool) $create->json('data.is_verified'));

        $this->actingAs($user)->putJson("/api/deceased-records/{$id}", [
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'date_of_birth' => '1980-01-01',
            'date_of_death' => '2026-01-01',
            'data_status' => 'complete',
            'is_verified' => true,
            'notes' => 'Completed',
        ])->assertOk()
            ->assertJsonPath('data.first_name', 'Juan')
            ->assertJsonPath('data.data_status', 'complete')
            ->assertJsonPath('data.is_verified', true);

        $this->actingAs($user)->getJson("/api/deceased-records/{$id}")
            ->assertOk()
            ->assertJsonPath('data.notes', 'Completed');
    }

    public function test_a_create_with_no_name_or_dates_is_missing_unverified(): void
    {
        $user = $this->user();

        $res = $this->actingAs($user)->postJson('/api/deceased-records', [
            'first_name' => 'Juan',
            'notes' => 'empty',
        ])->assertOk();

        $this->assertSame('missing', $res->json('data.data_status'));
        $this->assertFalse((bool) $res->json('data.is_verified'));
    }

    public function test_b_create_with_only_first_name_is_missing_unverified(): void
    {
        $user = $this->user();

        $res = $this->actingAs($user)->postJson('/api/deceased-records', [
            'first_name' => 'Juan',
        ])->assertOk();

        $this->assertSame('missing', $res->json('data.data_status'));
        $this->assertFalse((bool) $res->json('data.is_verified'));
    }

    public function test_c_create_with_full_name_dob_dod_is_complete_verified(): void
    {
        $user = $this->user();

        $res = $this->actingAs($user)->postJson('/api/deceased-records', [
            'full_name' => 'Juan Dela Cruz',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'date_of_birth' => '1980-01-01',
            'date_of_death' => '2026-01-01',
        ])->assertOk();

        $this->assertSame('complete', $res->json('data.data_status'));
        $this->assertTrue((bool) $res->json('data.is_verified'));
        $this->assertNotNull($res->json('data.verified_at'));
    }

    public function test_d_put_update_filling_all_fields_becomes_complete(): void
    {
        $user = $this->user();

        $create = $this->actingAs($user)->postJson('/api/deceased-records', [
            'first_name' => 'Juan',
        ])->assertOk();
        $id = $create->json('data.id');

        $res = $this->actingAs($user)->putJson("/api/deceased-records/{$id}", [
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'date_of_birth' => '1980-01-01',
            'date_of_death' => '2026-01-01',
        ])->assertOk();

        $this->assertSame('complete', $res->json('data.data_status'));
        $this->assertTrue((bool) $res->json('data.is_verified'));
        $this->assertNotNull($res->json('data.verified_at'));
    }

    public function test_e_put_with_data_status_complete_but_only_name_stays_missing(): void
    {
        $user = $this->user();

        $create = $this->actingAs($user)->postJson('/api/deceased-records', [
            'first_name' => 'Juan',
        ])->assertOk();
        $id = $create->json('data.id');

        $res = $this->actingAs($user)->putJson("/api/deceased-records/{$id}", [
            'first_name' => 'Juan',
            'data_status' => 'complete',
            'is_verified' => true,
        ])->assertOk();

        $this->assertSame('missing', $res->json('data.data_status'));
        $this->assertFalse((bool) $res->json('data.is_verified'));
    }

    public function test_e_prime_import_row_name_and_died_no_born_is_partial(): void
    {
        $record = \App\Models\DeceasedRecord::create([
            'id' => 'dr-'.\Illuminate\Support\Str::uuid(),
            'full_name' => 'Juan Dela Cruz',
            'date_of_death' => '2026-01-01',
        ]);

        $this->assertSame('partial', $record->data_status);
        $this->assertFalse((bool) $record->is_verified);
    }

    public function test_f_put_with_data_status_missing_but_all_fields_stays_complete(): void
    {
        $user = $this->user();

        $create = $this->actingAs($user)->postJson('/api/deceased-records', [
            'full_name' => 'Juan Dela Cruz',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'date_of_birth' => '1980-01-01',
            'date_of_death' => '2026-01-01',
        ])->assertOk();
        $id = $create->json('data.id');

        $res = $this->actingAs($user)->putJson("/api/deceased-records/{$id}", [
            'full_name' => 'Juan Dela Cruz',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'date_of_birth' => '1980-01-01',
            'date_of_death' => '2026-01-01',
            'data_status' => 'missing',
            'is_verified' => false,
        ])->assertOk();

        $this->assertSame('complete', $res->json('data.data_status'));
        $this->assertTrue((bool) $res->json('data.is_verified'));
    }

    public function test_store_rejects_when_all_name_fields_are_blank(): void
    {
        $user = $this->user();

        $this->actingAs($user)->postJson('/api/deceased-records', [
            'date_of_birth' => '1980-01-01',
            'notes' => 'No name supplied',
        ])->assertStatus(422)
          ->assertJsonPath('errors.full_name.0', 'A deceased name is required.');
    }

    public function test_store_accepts_a_single_name_field(): void
    {
        $user = $this->user();

        $res = $this->actingAs($user)->postJson('/api/deceased-records', [
            'first_name' => 'Juan',
        ])->assertOk();

        $this->assertSame('missing', $res->json('data.data_status'));
        $this->assertFalse((bool) $res->json('data.is_verified'));
    }

    public function test_placeholder_record_with_name_only_is_missing_occupies_active_plot(): void
    {
        $user = $this->user();
        $plot = $this->plot(['capacity' => 2]);
        $contract = $this->contract($plot, ['status' => 'active']);

        $res = $this->actingAs($user)->postJson('/api/deceased-records', [
            'full_name' => 'Unknown male, body #47',
            'contract_id' => $contract->id,
        ])->assertOk();

        $this->assertSame('missing', $res->json('data.data_status'));
        $this->assertFalse((bool) $res->json('data.is_verified'));
        $this->assertSame($contract->id, $res->json('data.contract_id'));

        // Active contract + deceased record -> plot is occupied.
        $plot->refresh();
        $this->assertGreaterThan(0, $plot->occupant_count ?? 0);
    }
}
