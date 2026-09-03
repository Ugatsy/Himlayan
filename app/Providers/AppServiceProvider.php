<?php

namespace App\Providers;

use App\Models\Contract;
use App\Models\Plot;
use App\Observers\ContractObserver;
use App\Observers\PlotObserver;
use Illuminate\Support\Facades\Vite;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Vite::prefetch(concurrency: 3);

        Plot::observe(PlotObserver::class);
        Contract::observe(ContractObserver::class);
    }
}
