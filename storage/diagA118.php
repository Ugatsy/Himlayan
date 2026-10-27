<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$plot = App\Models\Plot::where('plot_number', 'A-118')->first();
echo "plot id: " . $plot->id . "\n";
echo "contracts by plot_id count: " . App\Models\Contract::where('plot_id', $plot->id)->count() . "\n";
foreach (App\Models\Contract::where('plot_id', $plot->id)->get() as $c) {
    echo "  contract " . $c->id . " number=" . $c->contract_number . " status=" . $c->status . " legacy=" . $c->legacy_plot_location . "\n";
}
echo "contracts by legacy_plot_location A-118 count: " . App\Models\Contract::where('legacy_plot_location', 'A-118')->count() . "\n";
foreach (App\Models\Contract::where('legacy_plot_location', 'A-118')->get() as $c) {
    echo "  contract " . $c->id . " number=" . $c->contract_number . " status=" . $c->status . " plot_id=" . $c->plot_id . "\n";
}
echo "all distinct legacy_plot_location containing 118:\n";
foreach (App\Models\Contract::where('legacy_plot_location', 'like', '%118%')->get() as $c) {
    echo "  " . $c->legacy_plot_location . " contract=" . $c->id . " status=" . $c->status . " plot_id=" . $c->plot_id . "\n";
}
echo "total contracts: " . App\Models\Contract::count() . "\n";
echo "contracts with null plot_id: " . App\Models\Contract::whereNull('plot_id')->count() . "\n";
