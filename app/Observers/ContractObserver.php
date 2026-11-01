<?php

namespace App\Observers;

use App\Models\Contract;
use App\Models\Plot;
use App\Services\PlotMatchingService;
use App\Services\PlotOccupancyService;
use Illuminate\Support\Facades\DB;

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
        // Only recompute if the fields that affect occupancy changed.
        $wasChanged = $contract->wasChanged([
            'plot_id', 'status', 'import_batch_id', 'historical_occupancy_confirmed',
            'died_on_new', 'died_on_old',
        ]);

        if (! $wasChanged) {
            return;
        }

        if ($contract->plot_id) {
            $this->recomputePlotStatus($contract->plot_id);
        }

        // If plot_id changed, also recompute the old plot's status.
        if ($contract->wasChanged('plot_id') && $contract->getOriginal('plot_id')) {
            $this->recomputePlotStatus($contract->getOriginal('plot_id'));
        }
    }

    /**
     * Derive and persist the correct status for a plot based on its active
     * contracts, direct deceased records, and capacity. Delegates to
     * PlotOccupancyService, the single source of truth shared with
     * PlotObserver and DeceasedRecordObserver.
     */
    private function recomputePlotStatus(string $plotId): void
    {
        $plot = Plot::find($plotId);
        if (! $plot) {
            return;
        }

        PlotOccupancyService::recomputeCachedStatus($plot);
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

        $candidates = PlotMatchingService::activePlotsSharingNumber(PlotMatchingService::normalizePlotNumber($contract->space_number));
        if ($candidates->count() > 1) {
            return;
        }
        $plot = $candidates->first() ?? Plot::withTrashed()
            ->where('plot_number', $plotNumber)->first();

        if (! $plot || $plot->trashed()) {
            return;
        }

        // Refuse to guess when this number is not unique among active plots
        // system-wide — the same ambiguity policy LegacyPlotMatcher and
        // PlotMatchingService enforce (see
        // docs/automatic-plot-matching-implementation.md §1.A). This path
        // previously had no such check at all.
        $normalized = PlotMatchingService::normalizePlotNumber($plot->plot_number);
        if ($normalized !== null && PlotMatchingService::activePlotsSharingNumber($normalized)->count() > 1) {
            return;
        }

        // Lock the plot row and re-count under PlotMatchingService's one
        // shared capacity rule (contracts + direct deceased) before writing
        // — Task 3, second follow-up session: every assignment path uses
        // the same rule and the same plot-row lock, so two concurrent
        // writers targeting this plot cannot both pass the check. This path
        // previously had no capacity guard or lock at all.
        DB::transaction(function () use ($contract, $plot): void {
            $lockedPlot = Plot::query()->lockForUpdate()->find($plot->id);

            if (! $lockedPlot) {
                return;
            }

            $occupyingCount = PlotMatchingService::seedOccupyingCounts([$lockedPlot->id])[$lockedPlot->id] ?? 0;

            if ($occupyingCount >= (int) $lockedPlot->capacity || ! PlotMatchingService::hasStackCapacity($lockedPlot, $contract->space_number)) {
                return;
            }

            $contract->update(['plot_id' => $plot->id]);
        });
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
