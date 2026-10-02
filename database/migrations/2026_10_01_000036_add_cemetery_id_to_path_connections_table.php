<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('path_connections', function (Blueprint $table) {
            if (! Schema::hasColumn('path_connections', 'cemetery_id')) {
                $table->string('cemetery_id')->nullable()->after('id');
                $table->index('cemetery_id');
            }
        });

        // Backfill: an edge belongs to the cemetery shared by both of its
        // endpoints. Edges whose endpoints disagree (or that reference a node
        // with no cemetery) stay NULL — the routing graph always re-derives
        // membership from the endpoints, so a NULL row is never routable
        // across cemeteries.
        DB::table('path_connections')
            ->whereNull('cemetery_id')
            ->orderBy('id')
            ->chunk(500, function ($edges) {
                foreach ($edges as $edge) {
                    $cemeteries = DB::table('path_nodes')
                        ->whereIn('id', [$edge->from_node_id, $edge->to_node_id])
                        ->distinct()
                        ->pluck('cemetery_id')
                        ->filter(fn ($id) => $id !== null && $id !== '')
                        ->unique()
                        ->values();

                    if ($cemeteries->count() !== 1) {
                        continue;
                    }

                    DB::table('path_connections')
                        ->where('id', $edge->id)
                        ->update(['cemetery_id' => $cemeteries->first()]);
                }
            });
    }

    public function down(): void
    {
        Schema::table('path_connections', function (Blueprint $table) {
            if (Schema::hasColumn('path_connections', 'cemetery_id')) {
                $table->dropIndex(['cemetery_id']);
                $table->dropColumn('cemetery_id');
            }
        });
    }
};
