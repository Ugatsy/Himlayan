<?php

namespace App\Services;

use App\Models\Contract;
use App\Models\EmailLog;

/**
 * Computes the workspace state for a contract.
 *
 * This is the single authoritative computation of what stage a contract
 * is at and what the next action should be. It reads actual persisted
 * data — it does not fabricate state or reconstruct historical events.
 *
 * IMPORT IS DATA MIGRATION, NOT WORKFLOW REPLAY.
 *
 * import_batch_id is permanent import provenance (audit history).
 * It does NOT mean the current workflow cycle is historical.
 * Contract::isHistoricalImportCycle() is the single distinction:
 * imported AND workflow_reset_at IS NULL → original historical cycle;
 * otherwise → current-system workflow (normal or post-renewal).
 */
class ContractWorkspaceService
{
    /**
     * Build the complete workspace state for a contract.
     */
    public function build(Contract $contract): array
    {
        $contract->loadMissing([
            'client', 'plot', 'deceasedRecords', 'deceasedRecord', 'payments',
            'preparedBy', 'importBatch.user', 'additionalFees',
        ]);

        $stages = [
            'contract' => $this->contractStage($contract),
            'plot'     => $this->plotStage($contract),
            'payment'  => $this->paymentStage($contract),
            'print'    => $this->printStage($contract),
            'approval' => $this->approvalStage($contract),
            'release'  => $this->releaseStage($contract),
        ];

        $nextAction = $this->computeNextAction($contract, $stages);
        $isHistoricalCycle = $contract->isHistoricalImportCycle();

        // Financial model (single source of truth):
        //   Total Due = total_amount + additional_fees_total
        //   Amount Paid = sum of recorded payments (fall back to the denormalized
        //   amount_paid column when no Payment rows exist — imported/legacy rows)
        //   Balance = max(Total Due - Amount Paid, 0)
        // Imported rows can have total_amount=0 while payments exist — the
        // original price is unknown, not free. Never present unknown as ₱0.00.
        $payments = $contract->payments;
        $amountPaid = $payments->isNotEmpty()
            ? (float) $payments->sum('amount')
            : (float) $contract->amount_paid;
        $totalAmount = (float) $contract->total_amount;
        $feesTotal = (float) ($contract->additional_fees_total ?? 0);
        $totalDue = $totalAmount + $feesTotal;
        $totalDueKnown = $totalAmount > 0 || $amountPaid <= 0;

        return [
            'stages'        => $stages,
            'nextAction'    => $nextAction,
            'is_imported'   => $contract->import_batch_id !== null,
            'is_historical_cycle' => $isHistoricalCycle,
            'import_source' => $contract->importBatch?->source_file,
            'imported_on'   => $contract->importBatch?->created_at?->toIso8601String(),
            'imported_by'   => $contract->importBatch?->user?->full_name,
            'has_payments'  => $contract->payments()->exists(),
            'has_deceased_record' => $contract->deceasedRecord !== null,
            'balance'       => $totalDueKnown ? max(0, $totalDue - $amountPaid) : (float) $contract->balance_remaining,
            'total_amount'  => $totalAmount,
            'amount_paid'   => $amountPaid,
            'total_due'     => $totalDue,
            'total_due_known' => $totalDueKnown,
            'additional_fees_total' => $feesTotal,
            // Current-cycle term only (renewal sets commencement = payment_date,
            // expiration = payment_date + 10y; historical cycle keeps import dates).
            'term_begin'    => $contract->commencement_date?->toDateString(),
            'term_end'      => $contract->expiration_date?->toDateString(),
            'can_edit'      => $contract->status !== Contract::STATUS_CANCELLED,
            'can_renew'     => $this->canRenew($contract),
            // Earliest renewal date (contract_date + 10y); null = no anchor (legacy).
            'renewal_available_at' => $contract->renewalAvailableAt()?->toDateString(),
            // Latest contract-document email outcome — the workspace surfaces a
            // non-blocking warning when it failed or when no client email exists.
            'document_email' => $this->documentEmailState($contract),
        ];
    }

    /**
     * Lightweight next-action computation for list/badge views.
     * Shares the same stage rules as build() — single source of truth.
     */
    public function nextActionFor(Contract $contract): ?array
    {
        $contract->loadMissing([
            'client', 'plot', 'deceasedRecords', 'deceasedRecord', 'payments',
            'importBatch.user',
        ]);

        $stages = [
            'contract' => $this->contractStage($contract),
            'plot'     => $this->plotStage($contract),
            'payment'  => $this->paymentStage($contract),
            'print'    => $this->printStage($contract),
            'approval' => $this->approvalStage($contract),
            'release'  => $this->releaseStage($contract),
        ];

        return $this->computeNextAction($contract, $stages);
    }

    /**
     * Renewal eligibility:
     * - current workflow cycle: approved or released
     * - historical imported cycle: plot assigned (legacy record ready to renew)
     * - in both cases: 10 years must have passed since the contract date
     *   (Contract::isRenewalUnlocked; gate re-applies after each renewal
     *   because renew() resets contract_date).
     */
    public function canRenew(Contract $c): bool
    {
        if (! $c->isRenewalUnlocked()) {
            return false;
        }

        if ($c->isHistoricalImportCycle()) {
            return $c->plot_id !== null;
        }

        return in_array($c->status, [Contract::STATUS_APPROVED, Contract::STATUS_RELEASED], true);
    }

    /**
     * Latest contract-document email attempt for this contract plus whether
     * the client even has an address to send to.
     *
     * The workspace uses this for a non-blocking notice: the contract action
     * always succeeded, but the client email may have failed (details live in
     * email_logs, never in the UI) or been skipped for lack of an address.
     *
     * @return array{has_client_email: bool, latest_type: ?string, latest_status: ?string, latest_at: ?string}
     */
    private function documentEmailState(Contract $c): array
    {
        $latest = EmailLog::query()
            ->where('related_type', Contract::class)
            ->where('related_id', $c->getKey())
            ->whereIn('email_type', ContractDocumentEmailService::DOCUMENT_EMAIL_TYPES)
            ->orderByDesc('created_at')
            ->first();

        return [
            'has_client_email' => filter_var(
                trim((string) ($c->client?->email ?? '')),
                FILTER_VALIDATE_EMAIL,
            ) !== false,
            'latest_type' => $latest?->email_type,
            'latest_status' => $latest?->status,
            'latest_at' => $latest?->created_at?->toIso8601String(),
        ];
    }

    /**
     * Contract stage: client + deceased information.
     *
     * Complete if any of: informant name, address, deceased name, or date of death has data.
     */
    private function contractStage(Contract $c): string
    {
        $hasClient = $c->client_id !== null
            && trim($c->client?->full_name ?? '') !== '';
        $hasAddress = trim($c->client?->address ?? '') !== '';
        $hasDeceased = trim($c->deceased_record?->full_name ?? $c->deceased_name_new ?? '') !== '';
        $hasDod = $c->deceased_record?->date_of_death !== null
            || $c->died_on_new !== null
            || $c->died_on_old !== null;

        if ($hasClient || $hasAddress || $hasDeceased || $hasDod) {
            return 'complete';
        }

        return 'not_started';
    }

    /**
     * Plot stage: plot assignment.
     */
    private function plotStage(Contract $c): string
    {
        if ($c->plot_id !== null && $c->plot !== null) {
            return 'complete';
        }

        return 'needs_action';
    }

    /**
     * Payment stage: uses persisted payment totals.
     *
     * Reads the authoritative values from refreshPaymentTotals():
     * - amount_paid
     * - balance_remaining
     * - total_amount
     * - additional_fees_total
     */
    private function paymentStage(Contract $c): string
    {
        $totalDue = (float) $c->total_amount + (float) ($c->additional_fees_total ?? 0);
        $paid = (float) $c->amount_paid;

        $hasOr = trim($c->or_number ?? '') !== '';
        $hasPaid = $paid > 0;
        $hasDatePaid = $c->date_paid !== null;

        if ($hasOr || $hasPaid || $hasDatePaid) {
            return 'complete';
        }

        // Plot assigned + total > 0 but nothing paid yet → needs a payment.
        if ($c->plot_id !== null && $totalDue > 0) {
            return 'needs_action';
        }

        // Plot assigned but total_amount not derived yet → still needs action
        // (prevents a dead-end where the workspace shows no buttons).
        if ($c->plot_id !== null && $totalDue <= 0) {
            return 'needs_action';
        }

        return 'not_started';
    }

    /**
     * Print/document stage: whether the current-cycle contract was generated.
     *
     * Historical imported cycle (import provenance, never renewed):
     * always historical — the legacy document already exists; the system
     * must not enter Generate → Approval for it.
     *
     * Current workflow cycle (normal or post-renewal):
     * complete once generate() has run (status pending_approval or beyond),
     * otherwise not_started.
     */
    private function printStage(Contract $c): string
    {
        if ($c->isHistoricalImportCycle()) {
            return 'historical';
        }

        if (in_array($c->status, ['pending_approval', 'approved', 'released'], true)) {
            return 'complete';
        }

        return 'not_started';
    }

    /**
     * Approval stage: Treasurer + Mayor dual-signature for the CURRENT cycle.
     *
     * Historical imported cycle with a plot: assumed historically approved
     * (legacy record) — never "waiting" and never blocking renew.
     *
     * Current cycle: uses actual approval timestamps and pending_approval status.
     */
    private function approvalStage(Contract $c): string
    {
        if ($c->isHistoricalImportCycle()) {
            return $c->plot_id !== null ? 'historical' : 'waiting';
        }

        $treasurerDone = $c->approved_by_treasurer_at !== null;
        $mayorDone = $c->approved_by_mayor_at !== null;

        if ($treasurerDone && $mayorDone) {
            return 'complete';
        }

        if ($c->status === 'pending_approval') {
            return 'needs_action';
        }

        if (in_array($c->status, ['approved', 'released'], true) && ($treasurerDone || $mayorDone)) {
            return 'complete';
        }

        // Approved/released without approval metadata on a current cycle
        // (should not normally happen) — treat as complete to avoid a dead-end.
        if (in_array($c->status, ['approved', 'released'], true)) {
            return 'complete';
        }

        return 'waiting';
    }

    /**
     * Release stage for the CURRENT cycle.
     *
     * Historical imported cycle with a plot: assumed historically released —
     * next action is Renew, not Finalize.
     */
    private function releaseStage(Contract $c): string
    {
        if ($c->isHistoricalImportCycle()) {
            return $c->plot_id !== null ? 'historical' : 'waiting';
        }

        if ($c->status === 'released') {
            return 'complete';
        }

        if ($c->status === 'approved') {
            return 'needs_action';
        }

        return 'waiting';
    }

    /**
     * Determine the single next action based on workspace state.
     *
     * Priority order:
     * 1. Missing contract/deceased data
     * 2. Missing plot
     * 3. Incomplete payment
     * 4. Contract generation — current workflow cycle only
     *    (blocked for the original historical imported cycle)
     * 5. Treasurer approval
     * 6. Mayor approval
     * 7. Release
     * 8. Renewal
     */
    private function computeNextAction(Contract $c, array $stages): ?array
    {
        // Priority 1: Contract info incomplete
        if ($stages['contract'] === 'needs_action' || $stages['contract'] === 'not_started') {
            return [
                'key'         => 'edit_contract',
                'label'       => 'Complete Contract',
                'description' => 'Fill in client and deceased information.',
                'icon'        => 'FileText',
                'color'       => 'amber',
            ];
        }

        // Priority 2: Plot missing
        if ($stages['plot'] === 'needs_action') {
            return [
                'key'         => 'assign_plot',
                'label'       => 'Assign Plot',
                'description' => $c->legacy_plot_location
                    ? "Legacy location: {$c->legacy_plot_location} — assign the correct cemetery plot."
                    : 'Assign a cemetery plot to this contract.',
                'icon'        => 'MapPin',
                'color'       => 'amber',
            ];
        }

        // Priority 3: Payment incomplete
        if ($stages['payment'] === 'needs_action') {
            return [
                'key'         => 'record_payment',
                'label'       => 'Record Payment',
                'description' => 'Record payment to proceed.',
                'icon'        => 'CreditCard',
                'color'       => 'sky',
            ];
        }

        // Priority 4: Generate for the current workflow cycle only.
        // Historical imported cycles have print=historical and must never
        // surface Generate; renewed imports have print=not_started and do.
        if ($stages['print'] === 'not_started'
            && $stages['payment'] === 'complete'
            && ! $c->isHistoricalImportCycle()
        ) {
            return [
                'key'         => 'generate_contract',
                'label'       => 'Generate Contract',
                'description' => 'Generate the printable contract and submit for approval.',
                'icon'        => 'FileText',
                'color'       => 'violet',
            ];
        }

        // Priority 5: Approval needed
        if ($stages['approval'] === 'needs_action') {
            $treasurerDone = $c->approved_by_treasurer_at !== null;
            if (! $treasurerDone) {
                return [
                    'key'         => 'approve_treasurer',
                    'label'       => 'Treasurer Approval',
                    'description' => 'Treasurer must sign before Mayor.',
                    'icon'        => 'BadgeCheck',
                    'color'       => 'amber',
                ];
            }

            return [
                'key'         => 'approve_mayor',
                'label'       => 'Mayor Approval',
                'description' => 'Mayor must sign to complete approval.',
                'icon'        => 'BadgeCheck',
                'color'       => 'amber',
            ];
        }

        // Priority 6: Release needed
        if ($stages['release'] === 'needs_action') {
            return [
                'key'         => 'finalize_release',
                'label'       => 'Release Contract',
                'description' => 'Create burial record and release to client.',
                'icon'        => 'CheckCircle2',
                'color'       => 'emerald',
            ];
        }

        // Priority 7: Renewal
        // - historical imported cycle with plot → renew (legacy complete)
        // - current cycle fully released with an active/expiring/expired term → renew
        if ($c->isHistoricalImportCycle()) {
            if ($c->plot_id !== null && $c->isRenewalUnlocked()) {
                return [
                    'key'         => 'renew',
                    'label'       => 'Renew Contract',
                    'description' => 'Start a new current-system renewal cycle.',
                    'icon'        => 'RefreshCw',
                    'color'       => 'slate',
                ];
            }

            return null;
        }

        if ($c->status === 'released'
            && in_array($c->term_status, ['active', 'expired', 'expiring_soon'], true)
            && $c->isRenewalUnlocked()) {
            return [
                'key'         => 'renew',
                'label'       => 'Renew Contract',
                'description' => 'Extend the contract term.',
                'icon'        => 'RefreshCw',
                'color'       => 'slate',
            ];
        }

        return null;
    }
}
