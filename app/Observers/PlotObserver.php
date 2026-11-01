<?php

namespace App\Observers;

use App\Models\Plot;
use App\Services\PlotOccupancyService;

class PlotObserver
{
    public function saved(Plot $plot): void
    {
        if ($plot->trashed()) {
            return;
        }

        PlotOccupancyService::recomputeCachedStatus($plot);
    }
}
