<?php

namespace App\Services;

use App\Models\Contract;

/**
 * Computes the workspace state for a contract.
 *
 * This is the single authoritative computation of what stage a contract
 * is at and what the next action should be. It reads actual persisted
 * data — it does not fabricate state or reconstruct historical events.
 *
 * IMPORT IS DATA MIGRATION, NOT WORKFLOW REPLAY.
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

        return [
            'stages'        => $stages,
            'nextAction'    => $nextAction,
            'is_imported'   => $contract->import_batch_id !== null,
            'import_source' => $contract->importBatch?->source_file,
            'imported_on'   => $contract->importBatch?->created_at?->toIso8601String(),
            'imported_by'   => $contract->importBatch?->user?->full_name,
            'has_payments'  => $contract->payments()->exists(),
            'has_deceased_record' => $contract->deceasedRecord !== null,
            'balance'       => (float) $contract->balance_remaining,
            'total_amount'  => (float) $contract->total_amount,
            'amount_paid'   => (float) $contract->amount_paid,
            'can_edit'      => $contract->status !== Contract::STATUS_CANCELLED,
            'can_renew'     => in_array($contract->status, ['approved', 'released'])
                || ($contract->import_batch_id !== null && $contract->plot_id !== null),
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
     * Print stage: whether the contract document was generated.
     *
     * Evidence: status is pending_approval or beyond (generate() was called).
     * For imported records: historical if the record represents an
     * existing legacy contract that was never generated through the system.
     */
    private function printStage(Contract $c): string
    {
        // System-generated: status is at or beyond pending_approval,
        // meaning generate() was called which transitions to pending_approval.
        if (in_array($c->status, ['pending_approval', 'approved', 'released'])) {
            // For imported released records with no system approvals,
            // this is a historical contract — print metadata unavailable.
            if ($c->import_batch_id !== null
                && $c->status === 'released'
                && $c->approved_by_treasurer_at === null
                && $c->approved_by_mayor_at === null
            ) {
                return 'historical';
            }

            return 'complete';
        }

        // Imported contract at an earlier stage: if the imported source
        // represents an existing legacy contract, print is historical.
        // Any imported record with an import_batch_id has a legacy contract
        // document — the system does not need to generate one.
        if ($c->import_batch_id !== null) {
            return 'historical';
        }

        return 'not_started';
    }

    /**
     * Approval stage: Treasurer + Mayor dual-signature.
     *
     * Uses actual approval timestamps as evidence.
     * Historical when:
     * - The contract is imported AND plot is assigned (legacy approval assumed complete), OR
     * - The contract is released/approved with no system approval metadata AND the record is imported.
     */
    private function approvalStage(Contract $c): string
    {
        $treasurerDone = $c->approved_by_treasurer_at !== null;
        $mayorDone = $c->approved_by_mayor_at !== null;

        // Both approvals exist — complete
        if ($treasurerDone && $mayorDone) {
            return 'complete';
        }

        // Pending approval status — needs action
        if ($c->status === 'pending_approval') {
            return 'needs_action';
        }

        // Imported record with plot assigned — approval is historical (assumed
        // completed before import). This covers imported contracts at any status
        // (paid, for_plot_assignment, etc.) once the plot is in the system.
        if ($c->import_batch_id !== null && $c->plot_id !== null) {
            return 'historical';
        }

        // Approved or released with system approvals — complete
        if (in_array($c->status, ['approved', 'released']) && ($treasurerDone || $mayorDone)) {
            return 'complete';
        }

        // Approved/released via imported data but no system approval timestamps — historical
        if ($c->import_batch_id !== null
            && in_array($c->status, ['approved', 'released'])
            && ! $treasurerDone
            && ! $mayorDone
        ) {
            return 'historical';
        }

        // Waiting for print/generation to reach pending_approval
        return 'waiting';
    }

    /**
     * Release stage: final contract release.
     *
     * Historical when an imported record is already released with no system
     * release metadata. Otherwise, needs_action when status is approved.
     */
    private function releaseStage(Contract $c): string
    {
        if ($c->status === 'released') {
            // System release: has approval metadata or was finalized through the system
            $hasSystemApproval = $c->approved_by_treasurer_at !== null
                || $c->approved_by_mayor_at !== null;

            if ($hasSystemApproval) {
                return 'complete';
            }

            // Imported record with no system approvals — historical release
            if ($c->import_batch_id !== null) {
                return 'historical';
            }

            // Released through the system but approval metadata is missing
            // (should not normally happen, but handle gracefully)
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
     * 4. Contract generation (normal contracts only)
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
                    ? "Legacy location: {$c->legacy_plot_location} \u2014 assign the correct cemetery plot."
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

        // Priority 4: Print/generation needed (normal contracts only)
        // Imported contracts with historical print do NOT need generation.
        if ($stages['print'] === 'not_started'
            && $stages['payment'] === 'complete'
            && $c->import_batch_id === null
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

        // Priority 7: Renewal (contract is fully released and eligible)
        if ($c->status === 'released' && in_array($c->term_status, ['active', 'expired', 'expiring_soon'])) {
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
