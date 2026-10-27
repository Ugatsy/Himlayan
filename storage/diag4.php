<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$c = App\Models\Contract::whereNotNull('plot_id')->first();
echo "contract id=".$c->id." num=".$c->contract_number." status=".$c->status." plot_id=".$c->plot_id." assignment_status=".$c->assignment_status.PHP_EOL;
$p = App\Models\Plot::find($c->plot_id);
echo "plot=".$p->plot_number." id=".$p->id.PHP_EOL;

echo "--- all plots with occupying contracts? ---\n";
$cnt=0;
foreach (App\Models\Plot::all() as $pp) {
    if (count($pp->occupying_contracts) > 0) { $cnt++; echo $pp->plot_number." occ=".count($pp->occupying_contracts).PHP_EOL; }
}
echo "plots with occupying contracts: $cnt\n";
