<?php

namespace App\Services;

use App\Mail\ContractDocumentMail;
use App\Models\ActivityLog;
use App\Models\Contract;
use App\Models\EmailLog;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Mail;

/**
 * Delivers the official contract PDF to the contract client at each
 * completed lifecycle event (document generated, released, renewed).
 *
 * Design rules:
 * - The recipient is ALWAYS the contract's own client email — never
 *   MAIL_USERNAME, MAIL_FROM_ADDRESS, a hardcoded address, a staff input,
 *   or the logged-in user. No client email on file → no send attempt,
 *   no exception, no blocked contract operation (just an audit note).
 * - Delivery goes through EmailDelivery (the existing failure-safe
 *   architecture): SMTP/PDF errors are caught, reported, classified and
 *   written to email_logs — they can never roll back or fail the contract
 *   generate/release/renew call that triggered them.
 * - Sent synchronously rather than queued: no queue worker runs in this
 *   deployment (see docs/EMAIL_SMTP.md and deploy/supervisord.conf), so a
 *   queued document email would strand silently with no email_logs row.
 * - Idempotent per lifecycle event: a successfully sent email for the same
 *   type + contract + workflow cycle is never re-sent, while a previous
 *   FAILED attempt stays retryable.
 */
class ContractDocumentEmailService
{
    public const STATUS_SENT = 'sent';

    public const STATUS_FAILED = 'failed';

    public const STATUS_NO_EMAIL = 'no_email';

    public const STATUS_SKIPPED = 'skipped';

    /** Every contract-document email type this service can send. */
    public const DOCUMENT_EMAIL_TYPES = [
        EmailLog::TYPE_CONTRACT_DOCUMENT_CREATED,
        EmailLog::TYPE_CONTRACT_DOCUMENT_RELEASED,
        EmailLog::TYPE_CONTRACT_DOCUMENT_RENEWED,
    ];

    public function __construct(private readonly ContractDocumentService $documents) {}

    /**
     * Email the client a PDF copy of the contract for a lifecycle event.
     *
     * Never throws: any failure is reported and recorded (email_logs +
     * activity_logs) so the calling contract operation always succeeds.
     *
     * @return array{status: string, email_type: string} outcome for the UI/logs
     */
    public function send(Contract $contract, string $emailType, ?Request $request = null): array
    {
        try {
            if (! in_array($emailType, self::DOCUMENT_EMAIL_TYPES, true)) {
                throw new \InvalidArgumentException("Unsupported contract document email type [{$emailType}].");
            }

            return $this->attempt($contract, $emailType, $request);
        } catch (\Throwable $e) {
            report($e);
            $this->recordActivity(
                'CONTRACT_DOCUMENT_EMAIL_FAILED',
                'Contracts',
                sprintf(
                    'Contract document email %s for contract %s could not be delivered [%s]',
                    $emailType,
                    $this->contractRef($contract),
                    EmailLog::classify($e),
                ),
                $request,
                'high',
            );

            return ['status' => self::STATUS_FAILED, 'email_type' => $emailType];
        }
    }

    private function attempt(Contract $contract, string $emailType, ?Request $request): array
    {
        $contract->loadMissing(['client', 'plot']);

        // ── Recipient: the contract's client, and nothing else. ──
        $recipient = trim((string) ($contract->client?->email ?? ''));

        if ($recipient === '' || filter_var($recipient, FILTER_VALIDATE_EMAIL) === false) {
            $this->recordActivity(
                'CONTRACT_DOCUMENT_EMAIL_NO_EMAIL',
                'Contracts',
                sprintf(
                    'No client email on file — %s not emailed for contract %s',
                    $emailType,
                    $this->contractRef($contract),
                ),
                $request,
                'medium',
            );

            return ['status' => self::STATUS_NO_EMAIL, 'email_type' => $emailType];
        }

        // ── Idempotency: never send the same document email twice for one
        //    lifecycle cycle, but keep a failed attempt retryable. ──
        if ($this->alreadyDelivered($contract, $emailType)) {
            return ['status' => self::STATUS_SKIPPED, 'email_type' => $emailType];
        }

        $subject = $this->subjectFor($contract, $emailType);

        $log = EmailDelivery::send(
            $emailType,
            $recipient,
            $subject,
            function () use ($contract, $recipient, $emailType, $subject): void {
                // PDF generation runs inside the delivery attempt so a render
                // failure lands in email_logs as a failed send — never as a
                // failed contract operation.
                $pdf = $this->documents->pdfBinary($contract);

                Mail::to($recipient)->send(new ContractDocumentMail(
                    $contract,
                    $emailType,
                    $subject,
                    $pdf,
                    $this->documents->attachmentName($contract),
                ));
            },
            $contract,
        );

        if ($log->hasFailed()) {
            $this->recordActivity(
                'CONTRACT_DOCUMENT_EMAIL_FAILED',
                'Contracts',
                sprintf(
                    'Contract document email %s for contract %s could not be delivered to %s [%s]',
                    $emailType,
                    $this->contractRef($contract),
                    $recipient,
                    $log->error_code ?? 'mail_transport_error',
                ),
                $request,
                'high',
            );

            return ['status' => self::STATUS_FAILED, 'email_type' => $emailType];
        }

        $this->recordActivity(
            'CONTRACT_DOCUMENT_EMAIL_SENT',
            'Contracts',
            sprintf(
                'Sent %s with the contract PDF to %s for contract %s',
                $emailType,
                $recipient,
                $this->contractRef($contract),
            ),
            $request,
            'medium',
        );

        return ['status' => self::STATUS_SENT, 'email_type' => $emailType];
    }

    /**
     * True when this email type already went out for the contract in the
     * current workflow cycle (renewal resets the cycle via workflow_reset_at,
     * so a renewed contract may legitimately earn a fresh document email).
     */
    private function alreadyDelivered(Contract $contract, string $emailType): bool
    {
        $cycleStart = $contract->workflow_reset_at ?? $contract->created_at;

        return EmailLog::query()
            ->where('email_type', $emailType)
            ->where('related_type', Contract::class)
            ->where('related_id', $contract->getKey())
            ->where('status', EmailLog::STATUS_SENT)
            ->where('created_at', '>=', $cycleStart)
            ->exists();
    }

    private function subjectFor(Contract $contract, string $emailType): string
    {
        $number = $contract->contract_number ?: $contract->getKey();

        return match ($emailType) {
            EmailLog::TYPE_CONTRACT_DOCUMENT_RELEASED => "Your Released Himlayan Cemetery Contract – {$number}",
            EmailLog::TYPE_CONTRACT_DOCUMENT_RENEWED => "Your Renewed Himlayan Cemetery Contract – {$number}",
            default => "Your Himlayan Cemetery Contract – {$number}",
        };
    }

    private function contractRef(Contract $contract): string
    {
        return (string) ($contract->contract_number ?: $contract->getKey());
    }

    /**
     * Activity-log write that can never break the calling contract operation.
     */
    private function recordActivity(
        string $action,
        string $module,
        string $description,
        ?Request $request,
        ?string $riskLevel,
    ): void {
        try {
            ActivityLog::record($action, $module, $description, $request, $riskLevel);
        } catch (\Throwable $e) {
            report($e);
        }
    }
}
