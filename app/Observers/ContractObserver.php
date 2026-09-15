<?php

namespace App\Observers;

use App\Models\Contract;
use App\Models\Plot;

class ContractObserver
{
    public function created(Contract $contract): void
    {
        if ($contract->plot_id) {
            $this->recomputePlotStatus($contract->plot_id);
        }
    }

    public function saved(Contract $contract): void
    {
        $this->restoreSoftDeletedPlotIfActiveLease($contract);
        $this->relinkByPlotNumber($contract);
        $this->recomputePlotStatusAfterChange($contract);
    }

    public function deleted(Contract $contract): void
    {
        if ($contract->plot_id) {
            $this->recomputePlotStatus($contract->plot_id);
        }
    }

    // ── Plot status recomputation ──────────────────────────────────────

    /**
     * Recompute and persist the status of a plot whenever a related
     * contract is created, updated, or deleted.
     */
    private function recomputePlotStatusAfterChange(Contract $contract): void
    {
        if (! $contract->plot_id) {
            return;
        }

        // Only recompute if the fields that affect occupancy changed.
        $wasChanged = $contract->wasChanged(['plot_id', 'status']);

        if (! $wasChanged) {
            return;
        }

        $this->recomputePlotStatus($contract->plot_id);

        // If plot_id changed, also recompute the old plot's status.
        if ($contract->wasChanged('plot_id') && $contract->getOriginal('plot_id')) {
            $this->recomputePlotStatus($contract->getOriginal('plot_id'));
        }
    }

    /**
     * Derive and persist the correct status for a plot based on its
     * active contracts and capacity.
     */
    private function recomputePlotStatus(string $plotId): void
    {
        $plot = Plot::find($plotId);
        if (! $plot) {
            return;
        }

        $occupyingCount = Contract::query()
            ->where('plot_id', $plot->id)
            ->whereNotIn('status', [
                Contract::STATUS_DRAFT,
                Contract::STATUS_CANCELLED,
                Contract::STATUS_FOR_PLOT_ASSIGNMENT,
            ])
            ->count();

        if ($occupyingCount === 0) {
            $status = 'available';
        } elseif ($occupyingCount >= (int) $plot->capacity) {
            $status = 'full';
        } else {
            $status = 'occupied';
        }

        if ($plot->status !== $status) {
            Plot::withoutEvents(fn () => $plot->update(['status' => $status]));
        }
    }

    // ── Existing logic ─────────────────────────────────────────────────

    private function restoreSoftDeletedPlotIfActiveLease(Contract $contract): void
    {
        if (! $contract->plot_id) {
            return;
        }

        $plot = Plot::withTrashed()->find($contract->plot_id);

        if (! $plot || ! $plot->trashed()) {
            return;
        }

        if ($this->isActiveLease($contract)) {
            $plot->restore();
        }
    }

    private function relinkByPlotNumber(Contract $contract): void
    {
        if ($contract->plot_id || ! $contract->space_number) {
            return;
        }

        if (! $this->isActiveLease($contract)) {
            return;
        }

        $plotNumber = $this->extractPlotNumber($contract->space_number);

        if (! $plotNumber) {
            return;
        }

        $plot = Plot::withTrashed()
            ->where('plot_number', $plotNumber)
            ->first();

        if ($plot && ! $plot->trashed()) {
            $contract->update(['plot_id' => $plot->id]);
        }
    }

    private function isActiveLease(Contract $contract): bool
    {
        if (in_array($contract->status, [
            Contract::STATUS_APPROVED,
            Contract::STATUS_RELEASED,
        ], true)) {
            return true;
        }

        if ($contract->status === Contract::STATUS_CANCELLED) {
            return false;
        }

        if ($contract->commencement_date && $contract->expiration_date) {
            $now = now();
            if ($contract->commencement_date->lte($now) && $contract->expiration_date->gte($now)) {
                return true;
            }
        }

        return false;
    }

    private function extractPlotNumber(string $spaceNumber): ?string
    {
        if (preg_match('/^(.+)-\d{2}$/', $spaceNumber, $matches)) {
            return $matches[1];
        }

        return $spaceNumber;
    }
}
