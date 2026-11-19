<?php

namespace Tests\Feature;

use App\Mail\ContractDocumentMail;
use App\Models\Client;
use App\Models\Contract;
use App\Models\EmailLog;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\User;
use App\Services\ContractDocumentEmailService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Client contract-document emails: generate / release / renewal all email
 * the contract client a PDF copy of the official print document.
 *
 * Guards the two hard rules:
 * - the recipient is the contract client (never the sender/admin/staff),
 * - an email failure can never fail or roll back the contract operation.
 */
class ContractDocumentEmailTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Support\RenewsContracts;

    private User $cemeteryAdminUser;

    protected function setUp(): void
    {
        parent::setUp();

        $this->cemeteryAdminUser = User::create([
            'id' => 'test-cemetery-admin-docmail',
            'name' => 'Test Cemetery Admin DocMail',
            'email' => 'cemetery-admin-docmail@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    private function makeClient(?string $email = 'client.docmail@example.com'): Client
    {
        return Client::create([
            'id' => 'cli-docmail-'.Str::random(6),
            'full_name' => 'Document Mail Client',
            'contact_number' => '09170001234',
            'address' => 'Barangay Centro, Solano, Nueva Vizcaya',
            'email' => $email,
        ]);
    }

    private function makePlot(): Plot
    {
        return Plot::create([
            'id' => 'plot-docmail-'.Str::random(4),
            'plot_number' => 'DM-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 1,
            'status' => 'available',
            'ordinance_price' => 2000,
        ]);
    }

    private function makeContract(Client $client, array $overrides = []): Contract
    {
        return Contract::create(array_merge([
            'id' => 'ctr-docmail-'.Str::random(6),
            'contract_number' => 'HMC-EM-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => $this->makePlot()->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_PAID,
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'deceased_name_new' => 'Maria Dela Cruz',
            'died_on_new' => now()->subYears(2)->toDateString(),
        ], $overrides));
    }

    /** A paid contract with the payment record generate() requires. */
    private function makePaidContract(Client $client): Contract
    {
        $contract = $this->makeContract($client);

        Payment::create([
            'id' => 'pay-docmail-'.Str::random(6),
            'contract_id' => $contract->id,
            'amount' => 15000,
            'payment_date' => now()->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-EM-'.random_int(1000, 9999),
        ]);

        return $contract;
    }

    private function makeApprovedContract(Client $client, array $overrides = []): Contract
    {
        return $this->makeContract($client, array_merge([
            'status' => Contract::STATUS_APPROVED,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => now(),
        ], $overrides));
    }

    public function test_generate_emails_client_a_pdf_copy(): void
    {
        Mail::fake();
        $client = $this->makeClient();
        $contract = $this->makePaidContract($client);

        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$contract->id}/generate")
            ->assertOk()
            ->assertJsonPath('document_email.status', 'sent')
            ->assertJsonPath('document_email.email_type', 'CONTRACT_DOCUMENT_CREATED');

        Mail::assertSent(ContractDocumentMail::class, function (ContractDocumentMail $mail) use ($contract): bool {
            $pdf = (new \ReflectionProperty(ContractDocumentMail::class, 'pdfBinary'))->getValue($mail);

            return $mail->hasTo('client.docmail@example.com')
                && $mail->emailType === 'CONTRACT_DOCUMENT_CREATED'
                && $mail->contract->is($contract)
                && str_contains($mail->subjectLine, $contract->contract_number)
                && $mail->attachmentName === "Himlayan-Contract-{$contract->contract_number}.pdf"
                && count($mail->attachments()) === 1
                && str_starts_with($pdf, '%PDF');
        });

        $this->assertDatabaseHas('email_logs', [
            'recipient' => 'client.docmail@example.com',
            'email_type' => 'CONTRACT_DOCUMENT_CREATED',
            'status' => 'sent',
            'related_type' => Contract::class,
            'related_id' => $contract->id,
        ]);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'CONTRACT_DOCUMENT_EMAIL_SENT',
            'module' => 'Contracts',
        ]);
        $this->assertSame(Contract::STATUS_PENDING_APPROVAL, $contract->fresh()->status);
    }

    public function test_release_emails_the_final_released_contract(): void
    {
        Mail::fake();
        $client = $this->makeClient();
        $contract = $this->makeApprovedContract($client);

        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$contract->id}/release")
            ->assertOk()
            ->assertJsonPath('data.status', Contract::STATUS_RELEASED)
            ->assertJsonPath('document_email.status', 'sent')
            ->assertJsonPath('document_email.email_type', 'CONTRACT_DOCUMENT_RELEASED');

        Mail::assertSent(ContractDocumentMail::class, function (ContractDocumentMail $mail) use ($contract): bool {
            return $mail->hasTo('client.docmail@example.com')
                && $mail->emailType === 'CONTRACT_DOCUMENT_RELEASED'
                && str_starts_with($mail->subjectLine, 'Your Released Himlayan Cemetery Contract');
        });

        $this->assertDatabaseHas('email_logs', [
            'email_type' => 'CONTRACT_DOCUMENT_RELEASED',
            'status' => 'sent',
            'related_id' => $contract->id,
        ]);
        $this->assertSame(Contract::STATUS_RELEASED, $contract->fresh()->status);
    }

    public function test_renewal_emails_the_renewed_contract_copy(): void
    {
        Mail::fake();
        $client = $this->makeClient();
        $contract = $this->makeApprovedContract($client, [
            'status' => Contract::STATUS_RELEASED,
            'contract_date' => now()->subYears(10)->toDateString(),
            'commencement_date' => now()->subYears(10)->toDateString(),
            'expiration_date' => now()->toDateString(),
        ]);

        $response = $this->postRenewal($this->cemeteryAdminUser, $contract)
            ->assertOk()
            ->assertJsonPath('document_email.status', 'sent')
            ->assertJsonPath('document_email.email_type', 'CONTRACT_DOCUMENT_RENEWED');

        // The renewal is its own contract: that cycle's document is what gets emailed.
        $renewal = Contract::findOrFail($response->json('data.id'));

        Mail::assertSent(ContractDocumentMail::class, function (ContractDocumentMail $mail) use ($renewal): bool {
            return $mail->hasTo('client.docmail@example.com')
                && $mail->emailType === 'CONTRACT_DOCUMENT_RENEWED'
                && str_starts_with($mail->subjectLine, 'Your Renewed Himlayan Cemetery Contract')
                && $mail->contract->is($renewal);
        });

        $this->assertDatabaseHas('email_logs', [
            'email_type' => 'CONTRACT_DOCUMENT_RENEWED',
            'status' => 'sent',
            'related_id' => $renewal->id,
        ]);
        $this->assertSame(Contract::STATUS_PAID, $renewal->status);
        $this->assertSame(Contract::STATUS_RELEASED, $contract->fresh()->status);
    }

    public function test_email_failure_does_not_roll_back_the_release(): void
    {
        $client = $this->makeClient();
        $contract = $this->makeApprovedContract($client);

        // Unreachable SMTP transport -> delivery fails inside EmailDelivery.
        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => '127.0.0.1',
            'mail.mailers.smtp.port' => 1,
            'mail.mailers.smtp.timeout' => 1,
        ]);

        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$contract->id}/finalize")
            ->assertOk()
            ->assertJsonPath('data.contract.status', Contract::STATUS_RELEASED)
            ->assertJsonPath('document_email.status', 'failed')
            ->assertJsonPath('document_email.email_type', 'CONTRACT_DOCUMENT_RELEASED');

        // Contract stays released; only the email is recorded as failed.
        $this->assertSame(Contract::STATUS_RELEASED, $contract->fresh()->status);
        $this->assertDatabaseHas('email_logs', [
            'recipient' => 'client.docmail@example.com',
            'email_type' => 'CONTRACT_DOCUMENT_RELEASED',
            'status' => 'failed',
            'related_id' => $contract->id,
        ]);
        $this->assertDatabaseHas('activity_logs', ['action' => 'CONTRACT_DOCUMENT_EMAIL_FAILED']);
        $this->assertNotNull(EmailLog::where('related_id', $contract->id)
            ->where('status', 'failed')->value('error_code'));
    }

    public function test_client_without_email_skips_delivery_without_failing(): void
    {
        Mail::fake();
        $client = $this->makeClient(null);
        $contract = $this->makeApprovedContract($client);

        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$contract->id}/finalize")
            ->assertOk()
            ->assertJsonPath('data.contract.status', Contract::STATUS_RELEASED)
            ->assertJsonPath('document_email.status', 'no_email');

        $this->assertSame(Contract::STATUS_RELEASED, $contract->fresh()->status);
        Mail::assertNothingSent();
        $this->assertDatabaseMissing('email_logs', ['related_id' => $contract->id]);
        $this->assertDatabaseHas('activity_logs', ['action' => 'CONTRACT_DOCUMENT_EMAIL_NO_EMAIL']);
    }

    public function test_repeated_send_is_idempotent_but_a_failed_attempt_stays_retryable(): void
    {
        $client = $this->makeClient();
        $contract = $this->makeApprovedContract($client);
        $service = app(ContractDocumentEmailService::class);

        // Unreachable SMTP transport → first delivery attempt fails.
        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => '127.0.0.1',
            'mail.mailers.smtp.port' => 1,
            'mail.mailers.smtp.timeout' => 1,
        ]);

        $failed = $service->send($contract, EmailLog::TYPE_CONTRACT_DOCUMENT_RELEASED);
        $this->assertSame('failed', $failed['status']);
        $this->assertNotNull(EmailLog::where('status', 'failed')->value('error_code'));

        // Transport recovers → the same lifecycle email may be retried.
        config(['mail.default' => 'array']);

        $retry = $service->send($contract, EmailLog::TYPE_CONTRACT_DOCUMENT_RELEASED);
        $this->assertSame('sent', $retry['status']);

        // A second attempt for an already-delivered email must not duplicate.
        $again = $service->send($contract, EmailLog::TYPE_CONTRACT_DOCUMENT_RELEASED);
        $this->assertSame('skipped', $again['status']);

        $this->assertSame(1, EmailLog::where('email_type', EmailLog::TYPE_CONTRACT_DOCUMENT_RELEASED)
            ->where('status', 'sent')->count());
        $this->assertSame(1, EmailLog::where('email_type', EmailLog::TYPE_CONTRACT_DOCUMENT_RELEASED)
            ->where('status', 'failed')->count());
    }

    public function test_workspace_exposes_document_email_state(): void
    {
        Mail::fake();
        $client = $this->makeClient();
        $contract = $this->makeApprovedContract($client);

        $this->actingAs($this->cemeteryAdminUser)
            ->postJson("/api/contracts/{$contract->id}/release")
            ->assertOk();

        $this->actingAs($this->cemeteryAdminUser)
            ->getJson("/api/contracts/{$contract->id}/workspace")
            ->assertOk()
            ->assertJsonPath('data.document_email.has_client_email', true)
            ->assertJsonPath('data.document_email.latest_type', 'CONTRACT_DOCUMENT_RELEASED')
            ->assertJsonPath('data.document_email.latest_status', 'sent');
    }
}
