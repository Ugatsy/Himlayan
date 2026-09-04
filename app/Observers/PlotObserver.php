<?php

namespace App\Observers;

use App\Models\Contract;
use App\Models\Plot;

class PlotObserver
{
    public function saved(Plot $plot): void
    {
        if ($plot->trashed()) {
            return;
        }

        $this->syncPlotStatus($plot);
    }

    private function syncPlotStatus(Plot $plot): void
    {
        $derivedStatus = $this->deriveStatus($plot);

        if ($derivedStatus && $plot->status !== $derivedStatus) {
            Plot::withoutEvents(fn () => $plot->update(['status' => $derivedStatus]));
        }
    }

    private function deriveStatus(Plot $plot): ?string
    {
        $occupyingCount = Contract::query()
            ->where('plot_id', $plot->id)
            ->whereNotIn('status', [
                Contract::STATUS_DRAFT,
                Contract::STATUS_CANCELLED,
            ])
            ->count();

        if ($occupyingCount === 0) {
            return 'available';
        }

        if ($occupyingCount >= (int) $plot->capacity) {
            return 'full';
        }

        return 'occupied';
    }
}
