<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$p = App\Models\Plot::where('plot_number', 'A-118')->first();
echo "plot id: " . $p->id . "\n";
echo "burials for plot: " . App\Models\Burial::where('plot_id', $p->id)->count() . "\n";
foreach (App\Models\Burial::where('plot_id', $p->id)->get() as $b) {
    echo "  burial " . $b->id . " deceased=" . $b->deceased_name . " status=" . $b->burial_status . "\n";
}
echo "deceased_records for plot? \n";
try {
    $dr = App\Models\DeceasedRecord::where('plot_id', $p->id)->get();
    echo "  count=" . $dr->count() . "\n";
    foreach ($dr as $r) echo "  " . $r->id . " name=" . $r->full_name . "\n";
} catch (\Throwable $e) { echo "  err: " . $e->getMessage() . "\n"; }
echo "contracts table columns: \n";
echo implode(", ", Schema::getColumnListing('contracts')) . "\n";
