<?php

namespace App\Observers;

use App\Models\DeceasedRecord;
use App\Models\Contract;
use App\Models\Plot;
use App\Services\PlotOccupancyService;

/**
 * Keeps the cached plots.status column aware of direct (contract-less)
 * deceased records. Before this observer, only Contract writes recomputed
 * occupancy — linking, unlinking, or moving a direct deceased record never
 * touched the cache, even though it changes computed_status (see
 * PlotOccupancyService).
 */
class DeceasedRecordObserver
{
    /**
     * Eloquent's performInsert() never calls syncChanges(), so wasChanged()
     * is always false for a brand-new record inside the 'saved' event that
     * follows 'created' — handle creation explicitly instead of relying on
     * saved()'s wasChanged() guard, which only works for updates.
     */
    public function created(DeceasedRecord $record): void
    {
        $this->recomputeAffectedPlots($record);
    }

    public function saved(DeceasedRecord $record): void
    {
        // On create, wasChanged() is false here (syncChanges() is never
        // called by performInsert()), so this correctly no-ops and lets
        // created() above handle it — do not gate on wasRecentlyCreated,
        // which stays true on this in-memory instance even across a later,
        // genuine update() call in the same request.
        if (! $record->wasChanged([
            'plot_id', 'contract_id', 'import_batch_id', 'historical_occupancy_confirmed',
            'date_of_death', 'sort_order',
        ])) {
            return;
        }

        $this->recomputeAffectedPlots($record);
    }

    public function deleted(DeceasedRecord $record): void
    {
        $this->recomputeAffectedPlots($record);
    }

    private function recomputeAffectedPlots(DeceasedRecord $record): void
    {
        $contractIds = array_filter([$record->contract_id, $record->getOriginal('contract_id')]);
        $plotIds = [$record->plot_id, $record->getOriginal('plot_id')];

        if ($contractIds !== []) {
            $plotIds = array_merge($plotIds, Contract::whereIn('id', $contractIds)->pluck('plot_id')->all());
        }

        foreach (array_unique(array_filter($plotIds)) as $plotId) {
            $this->recomputeFor($plotId);
        }
    }

    private function recomputeFor(?string $plotId): void
    {
        if (! $plotId) {
            return;
        }

        $plot = Plot::find($plotId);

        if ($plot) {
            PlotOccupancyService::recomputeCachedStatus($plot);
        }
    }
}
