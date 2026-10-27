<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "distinct legacy_plot_location:\n";
foreach (DB::table('contracts')->select('legacy_plot_location', DB::raw('count(*) as c'))->groupBy('legacy_plot_location')->orderByDesc('c')->get() as $r) {
    echo json_encode($r->legacy_plot_location) . ' => ' . $r->c . "\n";
}

echo "\ncontracts by status:\n";
foreach (DB::table('contracts')->select('status', DB::raw('count(*) as c'))->groupBy('status')->get() as $r) {
    echo $r->status . ' => ' . $r->c . "\n";
}

echo "\nA-118 plot:\n";
$p = App\Models\Plot::where('plot_number', 'A-118')->first();
echo json_encode($p?->toArray(), JSON_PRETTY_PRINT) . "\n";
echo "contracts with plot_id=A-118: " . DB::table('contracts')->where('plot_id', $p?->id)->count() . "\n";
foreach (DB::table('contracts')->where('plot_id', $p?->id)->get() as $c) {
    echo "  " . $c->id . " number=" . $c->contract_number . " status=" . $c->status . " legacy=" . $c->legacy_plot_location . "\n";
}
?>