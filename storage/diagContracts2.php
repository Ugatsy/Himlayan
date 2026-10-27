<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "total contracts: " . App\Models\Contract::count() . "\n";
echo "distinct legacy_plot_location (top 60):\n";
$rows = DB::table('contracts')->select('legacy_plot_location', DB::raw('count(*) as c'))->groupBy('legacy_plot_location')->orderByDesc('c')->limit(60)->get();
foreach ($rows as $r) echo "  [" . ($r->legacy_plot_location ?? 'NULL') . "] => " . $r->c . "\n";
echo "distinct status:\n";
foreach (DB::table('contracts')->select('status', DB::raw('count(*) c'))->groupBy('status')->get() as $r) echo "  " . ($r->status ?? 'NULL') . " => " . $r->c . "\n";
echo "contracts with plot_id not null: " . App\Models\Contract::whereNotNull('plot_id')->count() . "\n";
echo "sample first 5 contracts:\n";
foreach (App\Models\Contract::limit(5)->get() as $c) {
    echo "  id=" . $c->id . " number=" . $c->contract_number . " legacy=" . ($c->legacy_plot_location ?? 'NULL') . " plot_id=" . ($c->plot_id ?? 'NULL') . " status=" . $c->status . " location=" . ($c->location ?? 'NULL') . "\n";
}
?>