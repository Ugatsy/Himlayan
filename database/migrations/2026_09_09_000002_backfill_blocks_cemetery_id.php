<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        // All blocks created before the activeCemeteryIdRef sync fix were saved
        // with cemetery_id = 'default-himlayan' regardless of the active cemetery.
        // Move them to the cemetery that actually owns the border_nodes (which were
        // created correctly). If no real cemetery exists, leave them untouched.
        $realCemetery = DB::table('border_nodes')
            ->whereNotNull('cemetery_id')
            ->where('cemetery_id', '!=', 'default-himlayan')
            ->value('cemetery_id');

        if (! $realCemetery) {
            return;
        }

        DB::table('blocks')
            ->where('cemetery_id', 'default-himlayan')
            ->update(['cemetery_id' => $realCemetery]);
    }

    public function down(): void
    {
        // Reverting would re-introduce the bug; intentionally a no-op.
    }
};
