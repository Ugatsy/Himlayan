<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo 'contracts total: ' . App\Models\Contract::count() . PHP_EOL;

$p = App\Models\Plot::where('plot_number', 'A-118')->first();
if (! $p) { echo "PLOT NOT FOUND\n"; return; }
echo 'plot id=' . $p->id . PHP_EOL;
echo 'contracts where plot_id=' . $p->id . ': ' . App\Models\Contract::where('plot_id', $p->id)->count() . PHP_EOL;
App\Models\Contract::where('plot_id', $p->id)->get()->each(function ($c) {
    echo '  id=' . $c->id . ' num=' . $c->contract_number . ' status=' . $c->status . ' assign=' . $c->assignment_status . ' plot_id=' . $c->plot_id . PHP_EOL;
});

echo "--- all contracts with plot_id non-null count ---\n";
echo App\Models\Contract::whereNotNull('plot_id')->count() . PHP_EOL;
echo "--- sample contracts ---\n";
App\Models\Contract::limit(10)->get()->each(function ($c) {
    echo '  id=' . $c->id . ' num=' . $c->contract_number . ' status=' . $c->status . ' assign=' . $c->assignment_status . ' plot_id=' . ($c->plot_id ?? 'NULL') . PHP_EOL;
});

echo "--- contracts statuses ---\n";
App\Models\Contract::select('status', \DB::raw('count(*) as c'))->groupBy('status')->get()->each(function ($r) {
    echo '  ' . $r->status . ': ' . $r->c . PHP_EOL;
});
