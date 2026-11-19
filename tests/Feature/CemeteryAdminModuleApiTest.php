<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Inquiry;
use App\Models\Plot;
use App\Models\User;
use App\Models\UserNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CemeteryAdminModuleApiTest extends TestCase
{
    use RefreshDatabase;

    private function cemeteryAdminUser(): User
    {
        return User::create([
            'id' => 'test-cemetery-admin-1',
            'name' => 'Test Cemetery Admin Clerk',
            'email' => 'test-cemetery-admin@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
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
        $user = $this->cemeteryAdminUser();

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
        $user = $this->cemeteryAdminUser();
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

        // Release advances approved -> released (Cemetery Admin only).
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

    public function test_release_requires_approved_contract_and_cemetery_admin_role(): void
    {
        $user = $this->cemeteryAdminUser();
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

        // Non-Cemetery-Admin staff cannot release contracts.
        $staff = $this->engineerUser();

        $this->actingAs($staff)
            ->postJson("/api/contracts/{$contractId}/release")
            ->assertStatus(403);
    }

    public function test_contract_generation_requires_paid_contract(): void
    {
        $user = $this->cemeteryAdminUser();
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
}
