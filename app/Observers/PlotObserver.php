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
        $hasActiveLease = Contract::query()
            ->where('plot_id', $plot->id)
            ->where('status', '!=', Contract::STATUS_CANCELLED)
            ->where(function ($q) {
                $q->whereIn('status', [
                    Contract::STATUS_APPROVED,
                    Contract::STATUS_RELEASED,
                ])
                ->orWhere(function ($q2) {
                    $q2->whereNotNull('commencement_date')
                        ->whereNotNull('expiration_date')
                        ->where('commencement_date', '<=', now())
                        ->where('expiration_date', '>=', now());
                });
            })
            ->exists();

        if ($hasActiveLease) {
            return 'occupied';
        }

        if ($plot->current_occupants > 0) {
            return 'occupied';
        }

        return 'available';
    }
}
