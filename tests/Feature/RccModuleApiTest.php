<?php

namespace Tests\Feature;

use App\Models\Burial;
use App\Models\Client;
use App\Models\Contract;
use App\Models\ColumbaryNiche;
use App\Models\Inquiry;
use App\Models\Plot;
use App\Models\PreNeedPlan;
use App\Models\User;
use App\Models\UserNotification;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RccModuleApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(UserSeeder::class);
    }

    private function rccUser(): User
    {
        return User::create([
            'id' => 'test-rcc-1',
            'name' => 'Test RCC Clerk',
            'email' => 'test-rcc@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'rcc',
            'is_active' => true,
        ]);
    }

    private function engineerUser(): User
    {
        return User::create([
            'id' => 'test-eng-1',
            'name' => 'Test Engineer',
            'email' => 'test-engineer@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'engineer',
            'is_active' => true,
        ]);
    }

    public function test_user_notifications_list_and_read(): void
    {
        $user = $this->rccUser();

        UserNotification::create([
            'id' => 'ntf-test-1',
            'user_id' => $user->id,
            'type' => 'inquiry',
            'title' => 'New Inquiry',
            'body' => 'A visitor submitted a Memorial Lots inquiry.',
            'link' => '/admin/inquiries',
        ]);
        UserNotification::create([
            'id' => 'ntf-test-2',
            'user_id' => $user->id,
            'type' => 'system',
            'title' => 'System Notice',
            'body' => 'Scheduled maintenance tonight.',
        ]);

        $this->actingAs($user)
            ->getJson('/api/user-notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 2)
            ->assertJsonCount(2, 'data');

        $this->actingAs($user)
            ->postJson('/api/user-notifications/read-all')
            ->assertOk();

        $this->assertSame(0, UserNotification::where('user_id', $user->id)->unread()->count());
    }

    public function test_contract_lifecycle_and_approval_flow(): void
    {
        $user = $this->rccUser();
        $client = Client::factory()->create();
        $plot = Plot::factory()->create();

        $contractResponse = $this->actingAs($user)
            ->postJson('/api/contracts', [
                'client_id' => $client->id,
                'plot_id' => $plot->id,
                'contract_type' => 'new',
                'total_amount' => 10000,
                'payment_type' => 'installment',
                'installments' => 4,
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'draft');

        $contract = Contract::where('client_id', $client->id)->firstOrFail();
        $this->assertSame(4, $contract->installmentSchedules()->count());

        // Payments are not allowed before rental computation.
        $this->actingAs($user)
            ->postJson('/api/payments', [
                'contract_id' => $contract->id,
                'amount' => 1000,
                'payment_method' => 'installment',
            ])
            ->assertStatus(422);

        // Compute the rental -> rental_computed.
        $this->actingAs($user)
            ->putJson("/api/contracts/{$contract->id}", [
                'lot_type' => 'individual',
                'ordinance_period' => '2013_present',
                'total_amount' => 10000,
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'rental_computed');

        // Payment of 5000 covers two 2500 installments.
        $this->actingAs($user)
            ->postJson('/api/payments', [
                'contract_id' => $contract->id,
                'amount' => 5000,
                'payment_method' => 'installment',
            ])
            ->assertOk();

        $this->assertSame(2, $contract->installmentSchedules()->where('status', 'paid')->count());
        $this->assertDatabaseHas('sent_client_notifications', ['type' => 'payment_received']);

        // Contract is not yet fully paid, so it stays rental_computed.
        $this->assertSame('rental_computed', $contract->fresh()->status);

        // Remaining payment satisfies the total -> paid.
        $this->actingAs($user)
            ->postJson('/api/payments', [
                'contract_id' => $contract->id,
                'amount' => 5000,
                'payment_method' => 'installment',
            ])
            ->assertOk();

        $this->assertSame('paid', $contract->fresh()->status);

        // Generate the printable contract from the payment -> pending_approval.
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertOk()
            ->assertJsonPath('data.status', 'pending_approval');

        // Approvals require pending_approval and are ordered Treasurer -> Mayor.
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertStatus(422);

        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertOk();
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/approve-mayor")
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $this->assertNotNull($contract->fresh()->approved_by_treasurer_at, 'treasurer timestamp null; status='.$contract->fresh()->status);
        $this->assertNotNull($contract->fresh()->approved_by_mayor_at, 'mayor timestamp null; status='.$contract->fresh()->status);
        $this->assertDatabaseHas('sent_client_notifications', ['type' => 'contract_approved']);

        // Mayor approval does NOT auto-release.
        $this->assertSame('approved', $contract->fresh()->status);

        // Release advances approved -> released (RCC only).
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/release")
            ->assertOk()
            ->assertJsonPath('data.status', 'released');

        $this->assertDatabaseHas('sent_client_notifications', ['type' => 'contract_released']);

        // Released contracts cannot receive further payments or approvals.
        $this->actingAs($user)
            ->postJson('/api/payments', [
                'contract_id' => $contract->id,
                'amount' => 100,
            ])
            ->assertStatus(422);
        $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/approve-treasurer")
            ->assertStatus(422);
    }

    public function test_release_requires_approved_contract_and_rcc_role(): void
    {
        $user = $this->rccUser();
        $client = Client::factory()->create();
        $plot = Plot::factory()->create();

        // Draft contract cannot be released.
        $contractResponse = $this->actingAs($user)
            ->postJson('/api/contracts', [
                'client_id' => $client->id,
                'plot_id' => $plot->id,
                'contract_type' => 'new',
            ])
            ->assertOk();

        $contractId = $contractResponse->json('data.id');

        $this->actingAs($user)
            ->postJson("/api/contracts/{$contractId}/release")
            ->assertStatus(422);

        // Non-RCC staff cannot release contracts.
        $staff = $this->engineerUser();

        $this->actingAs($staff)
            ->postJson("/api/contracts/{$contractId}/release")
            ->assertStatus(403);
    }

    public function test_contract_generation_requires_paid_contract(): void
    {
        $user = $this->rccUser();
        $client = Client::factory()->create();
        $plot = Plot::factory()->create();

        $contractResponse = $this->actingAs($user)
            ->postJson('/api/contracts', [
                'client_id' => $client->id,
                'plot_id' => $plot->id,
                'contract_type' => 'new',
            ])
            ->assertOk();

        $contractId = $contractResponse->json('data.id');

        $this->actingAs($user)
            ->postJson("/api/contracts/{$contractId}/generate")
            ->assertStatus(422);
    }

    public function test_public_reserve_creates_contract_and_reserves_resource(): void
    {
        $plan = PreNeedPlan::create([
            'id' => 'pln-test-1',
            'name' => 'Test Memorial Plan',
            'slug' => 'test-memorial',
            'type' => 'memorial',
            'description' => 'A test plan.',
            'features' => ['Test feature'],
            'price' => 30000,
            'is_active' => true,
        ]);

        $this->postJson('/api/reserve', [
            'type' => 'plan',
            'full_name' => 'Angela Cruz',
            'contact_number' => '+63 999 555 1234',
            'email' => 'angela.cruz@gmail.com',
            'pre_need_plan_id' => $plan->id,
        ])
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertDatabaseHas('clients', ['full_name' => 'Angela Cruz']);
        $this->assertDatabaseHas('contracts', ['client_id' => Client::where('full_name', 'Angela Cruz')->first()->id]);

        // Public reservations create Draft contracts.
        $this->assertDatabaseHas('contracts', [
            'client_id' => Client::where('full_name', 'Angela Cruz')->first()->id,
            'status' => 'draft',
        ]);

        // Lot reservation creates a draft that holds the slot without
        // flipping the derived plot status.
        $plot = Plot::factory()->create(['capacity' => 1]);

        $this->postJson('/api/reserve', [
            'type' => 'lot',
            'full_name' => 'Benjie Tan',
            'contact_number' => '+63 999 555 6789',
            'plot_id' => $plot->id,
        ])
            ->assertOk();

        $this->assertDatabaseHas('plots', ['id' => $plot->id, 'status' => 'available']);
        $this->assertDatabaseHas('contracts', ['plot_id' => $plot->id, 'status' => 'draft']);
        $this->assertSame(0, $plot->refresh()->free_slots);

        // The held slot rejects a second public reservation.
        $this->postJson('/api/reserve', [
            'type' => 'lot',
            'full_name' => 'Cara Diaz',
            'contact_number' => '+63 999 555 6790',
            'plot_id' => $plot->id,
        ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'PLOT_UNAVAILABLE');

        // Public plans / columbarium data endpoints are open.
        $this->getJson('/api/reserve/plans')->assertOk();
        $this->getJson('/api/reserve/lots')->assertOk();
    }

    public function test_columbarium_endpoint_returns_created_niches(): void
    {
        ColumbaryNiche::factory()->count(10)->create();

        $this->getJson('/api/reserve/columbarium')
            ->assertOk()
            ->assertJsonCount(10, 'data');
    }

    public function test_burial_approve_marks_completed(): void
    {
        $user = $this->rccUser();
        $client = Client::factory()->create();
        $plot = Plot::factory()->create();

        $contract = Contract::factory()->create([
            'client_id' => $client->id,
            'plot_id' => $plot->id,
        ]);

        $burial = Burial::create([
            'id' => 'bur-test-1',
            'plot_id' => $plot->id,
            'contract_id' => $contract->id,
            'deceased_name' => 'Test Deceased',
            'burial_date' => now()->addDays(5),
            'burial_status' => 'scheduled',
        ]);

        $this->actingAs($user)
            ->postJson("/api/burials/{$burial->id}/approve")
            ->assertOk()
            ->assertJsonPath('data.burial_status', 'completed');

        $this->assertNotNull($burial->fresh()->approved_at);
    }

    public function test_inquiry_supports_contacted_status(): void
    {
        $user = $this->rccUser();

        $client = Client::factory()->create();
        $inquiry = Inquiry::create([
            'id' => 'inq-test-1',
            'client_id' => $client->id,
            'full_name' => 'Test Inquiry',
            'contact_number' => '+63 911 111 1111',
            'inquiry_date' => now()->toDateString(),
            'status' => 'pending',
        ]);

        $this->actingAs($user)
            ->patchJson("/api/inquiries/{$inquiry->id}", ['status' => 'contacted'])
            ->assertOk()
            ->assertJsonPath('data.status', 'contacted');
    }
}
