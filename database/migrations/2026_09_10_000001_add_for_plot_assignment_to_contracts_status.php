<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use App\Support\Migrations\RebuildsEnumCheck;

return new class extends Migration
{
    use RebuildsEnumCheck;

    public function up(): void
    {
        $this->replaceEnumValues('contracts', 'status', [
            'draft',
            'permit_issued',
            'rental_computed',
            'paid',
            'pending_approval',
            'approved',
            'released',
            'active',
            'completed',
            'cancelled',
            'for_plot_assignment',
        ], 'draft');
    }

    public function down(): void
    {
        // Move any for_plot_assignment rows back to draft before shrinking the enum
        DB::table('contracts')->where('status', 'for_plot_assignment')->update(['status' => 'draft']);

        $this->replaceEnumValues('contracts', 'status', [
            'draft',
            'permit_issued',
            'rental_computed',
            'paid',
            'pending_approval',
            'approved',
            'released',
            'active',
            'completed',
            'cancelled',
        ], 'draft');
    }
};
