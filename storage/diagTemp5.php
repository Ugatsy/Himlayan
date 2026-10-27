<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "total contracts: " . App\Models\Contract::count() . "\n";
echo "contracts with plot_id: " . App\Models\Contract::whereNotNull('plot_id')->count() . "\n";
echo "contracts status counts:\n";
foreach (App\Models\Contract::selectRaw('status, count(*) c')->groupBy('status')->get() as $r) echo "  " . $r->status . " = " . $r->c . "\n";

echo "\nplots with occupying contracts (via plot_id):\n";
$plots = App\Models\Plot::all();
$with = $plots->filter(fn($p) => App\Models\Contract::where('plot_id', $p->id)->whereNotIn('status', [App\Models\Contract::STATUS_DRAFT, App\Models\Contract::STATUS_CANCELLED, App\Models\Contract::STATUS_FOR_PLOT_ASSIGNMENT])->count() > 0);
echo "  plots total=" . $plots->count() . " with occupying=" . $with->count() . "\n";
foreach ($with->take(10) as $p) echo "  " . $p->plot_number . " contracts=" . App\Models\Contract::where('plot_id', $p->id)->count() . "\n";

echo "\ncontracts plot_id sample:\n";
foreach (App\Models\Contract::whereNotNull('plot_id')->take(5)->get() as $c) {
    echo "  " . $c->contract_number . " plot_id=" . $c->plot_id . " status=" . $c->status . "\n";
}
echo "\nLegacyPlotMatcher exists? ";
echo class_exists('App\\Services\\LegacyPlotMatcher') ? "yes\n" : "no\n";
