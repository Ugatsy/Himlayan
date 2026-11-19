<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Inquiry;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class InquiryTicketLifecycleTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(DatabaseSeeder::class);
        \App\Models\User::query()->firstOrCreate(
            ['email' => 'cemetery-admin-ticket@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-ticket',
                'name' => 'Test Cemetery Admin Clerk',
                'password' => 'Admin@123',
                'role' => 'cemetery_admin',
                'is_active' => true,
            ],
        );
        $this->actingAs(\App\Models\User::where('email', 'cemetery-admin-ticket@himlayan.gov.ph')->firstOrFail());
    }

    private function createInquiry(): Inquiry
    {
        $client = Client::create([
            'id' => 'cli-'.Str::random(8),
            'full_name' => 'Ticket Tester',
            'contact_number' => '0918'.random_int(1000000, 9999999),
        ]);

        return Inquiry::create([
            'id' => 'inq-'.Str::uuid(),
            'client_id' => $client->id,
            'full_name' => 'Ticket Tester',
            'contact_number' => $client->contact_number,
            'inquiry_date' => now()->toDateString(),
            'deceased_name' => 'Old Deceased',
            'status' => 'pending',
        ]);
    }

    public function test_pending_inquiry_appears_in_queue(): void
    {
        $inquiry = $this->createInquiry();

        $this->getJson('/api/inquiries')
            ->assertOk()
            ->assertJsonFragment(['id' => $inquiry->id]);
    }

    public function test_inquiry_disappears_once_a_contract_is_made(): void
    {
        $inquiry = $this->createInquiry();

        // The Contracts module converts an inquiry by creating the contract
        // with inquiry_id set.
        $this->postJson('/api/contracts', [
            'client_id' => $inquiry->client_id,
            'inquiry_id' => $inquiry->id,
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
        ])
            ->assertOk()
            ->assertJsonPath('success', true);

        // Ticket closed: gone from the queue, contract linked.
        $this->getJson('/api/inquiries')
            ->assertOk()
            ->assertJsonMissing(['id' => $inquiry->id]);

        $inquiry->refresh();
        $this->assertTrue($inquiry->contract()->exists());
        $this->assertSame($inquiry->id, \App\Models\Contract::where('inquiry_id', $inquiry->id)->firstOrFail()->inquiry_id);
    }
}
