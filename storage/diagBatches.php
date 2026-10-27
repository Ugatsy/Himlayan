<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

foreach (App\Models\ImportBatch::all() as $b) {
    echo $b->id . " | file=" . $b->source_file . " | rows=" . $b->rows_total . " | imported=" . $b->rows_imported . " | status=" . $b->status . "\n";
}
echo "legacy not null: " . App\Models\Contract::whereNotNull('legacy_plot_location')->count() . "\n";
echo "location not null: " . App\Models\Contract::whereNotNull('location')->count() . "\n";
echo "distinct legacy: " . App\Models\Contract::whereNotNull('legacy_plot_location')->distinct()->count('legacy_plot_location') . "\n";
