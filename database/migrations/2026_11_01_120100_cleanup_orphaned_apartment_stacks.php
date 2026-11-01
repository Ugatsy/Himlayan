<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Soft-deleting (or un-apartmenting) a plot never removed its stacks, and
     * their space_number is globally unique — so dead stacks permanently
     * blocked any future apartment from reusing those numbers. One-time pass
     * to delete stacks whose plot is gone, trashed, or no longer an apartment.
     */
    public function up(): void
    {
        $activeApartmentPlotIds = DB::table('plots')
            ->whereNull('deleted_at')
            ->where('lot_type', 'apartment')
            ->pluck('id');

        DB::table('apartment_stacks')
            ->where(function ($query) use ($activeApartmentPlotIds) {
                $query->whereNull('plot_id')->orWhereNotIn('plot_id', $activeApartmentPlotIds);
            })
            ->delete();
    }

    public function down(): void
    {
        // Deleted rows are not recoverable.
    }
};
