<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$plot = App\Models\Plot::where('plot_number', 'A-118')->first();
if (! $plot) { echo "PLOT NOT FOUND\n"; return; }
echo "Plot ID: " . $plot->id . "\n";
echo "Plot status (raw): " . $plot->status . "\n";
echo "Plot capacity: " . $plot->capacity . "\n";
echo "Contracts where plot_id=".$plot->id.": " . App\Models\Contract::where('plot_id', $plot->id)->count() . "\n";
App\Models\Contract::where('plot_id', $plot->id)->get()->each(function ($c) {
    echo "  - id=".$c->id." contract_number=".$c->contract_number." status=".$c->status." plot_id=".$c->plot_id."\n";
});

echo "\n--- Contract table columns ---\n";
$ccols = Illuminate\Support\Facades\Schema::getColumnListing('contracts');
echo implode(', ', $ccols) . "\n";

echo "\n--- DeceasedRecord table columns ---\n";
try {
    $dcols = Illuminate\Support\Facades\Schema::getColumnListing('deceased_records');
    echo implode(', ', $dcols) . "\n";
} catch (\Throwable $e) { echo "ERR: ".$e->getMessage()."\n"; }

echo "\n--- Contracts referencing 'A-118' via any column ---\n";
foreach ($ccols as $col) {
    if (in_array($col, ['id','created_at','updated_at'])) continue;
    try {
        $q = App\Models\Contract::where($col, 'A-118');
        if ($q->count() > 0) echo "Column $col has " . $q->count() . " rows with value A-118\n";
    } catch (\Throwable $e) {}
}
echo "\n--- Total contracts ---\n";
echo App\Models\Contract::count() . "\n";
echo "\n--- Sample contract plot_id values ---\n";
App\Models\Contract::limit(5)->get(['id','contract_number','plot_id','status'])->each(function($c){
    echo "  ".$c->contract_number." plot_id=".$c->plot_id." status=".$c->status."\n";
});

echo "\n--- Plots with plot_number A-118 ---\n";
echo App\Models\Plot::where('plot_number','A-118')->count() . "\n";

echo "\n--- Pivot tables ---\n";
foreach (['contract_plot','plot_contract','contract_plots'] as $t) {
    try { echo "$t exists: " . (Illuminate\Support\Facades\Schema::hasTable($t)?'YES':'no') . "\n"; } catch(\Throwable $e){}
}
