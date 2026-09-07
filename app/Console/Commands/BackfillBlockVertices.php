<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class BackfillBlockVertices extends Command
{
    protected $signature = 'blocks:backfill-vertices {--dry-run : Show what would change without writing}';

    protected $description = 'Generate default 20m x 20m square polygon_vertices for blocks that have NULL or empty vertices.';

    public function handle(): int
    {
        $dryRun = $this->option('dry-run');

        $blocks = DB::table('blocks')
            ->where(function ($q) {
                $q->whereNull('polygon_vertices')
                    ->orWhere('polygon_vertices', '')
                    ->orWhere('polygon_vertices', '[]');
            })
            ->get();

        if ($blocks->isEmpty()) {
            $this->info('No blocks with missing polygon_vertices. Nothing to do.');
            return self::SUCCESS;
        }

        $this->info(($dryRun ? '[DRY RUN] ' : '') . 'Found ' . $blocks->count() . ' block(s) with missing polygon_vertices:');
        $this->newLine();

        $tableRows = [];
        $updates = 0;

        foreach ($blocks as $block) {
            $lat = (float) $block->lat;
            $lng = (float) $block->lng;

            // 20m x 20m square centered on (lat, lng).
            // At ~16.5°N: 1° lat ≈ 111 320 m, 1° lng ≈ 111 320 * cos(16.5°) ≈ 106 740 m.
            $metersPerDegLat = 111320.0;
            $metersPerDegLng = 111320.0 * cos(deg2rad($lat));

            $halfLat = 10.0 / $metersPerDegLat;   // 10 m
            $halfLng = 10.0 / $metersPerDegLng;   // 10 m

            // CW square: top-left, top-right, bottom-right, bottom-left
            $vertices = [
                [$lat + $halfLat, $lng - $halfLng],
                [$lat + $halfLat, $lng + $halfLng],
                [$lat - $halfLat, $lng + $halfLng],
                [$lat - $halfLat, $lng - $halfLng],
            ];

            $tableRows[] = [
                'label'     => $block->label ?? $block->id,
                'lat'       => $lat,
                'lng'       => $lng,
                'vertices'  => json_encode($vertices),
            ];

            if (! $dryRun) {
                DB::table('blocks')
                    ->where('id', $block->id)
                    ->update(['polygon_vertices' => json_encode($vertices)]);
            }

            $updates++;
        }

        $this->table(['label', 'lat', 'lng', 'generated_vertices'], $tableRows);
        $this->newLine();

        if ($dryRun) {
            $this->warn("Dry run complete. {$updates} block(s) would be updated. Re-run without --dry-run to apply.");
        } else {
            $this->info("Done. {$updates} block(s) updated with default 20m x 20m polygon_vertices.");
        }

        return self::SUCCESS;
    }
}
