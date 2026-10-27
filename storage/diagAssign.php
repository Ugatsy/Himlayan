<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "assignment_status distribution:\n";
foreach (App\Models\Contract::selectRaw('assignment_status, count(*) as c')->groupBy('assignment_status')->get() as $r) {
    echo "  ".json_encode($r->assignment_status)." = ".$r->c."\n";
}
echo "location sample distinct:\n";
foreach (App\Models\Contract::select('location')->distinct()->limit(20)->get() as $r) {
    echo "  ".json_encode($r->location)."\n";
}
echo "space_number sample distinct (first 20):\n";
foreach (App\Models\Contract::select('space_number')->distinct()->limit(20)->get() as $r) {
    echo "  ".json_encode($r->space_number)."\n";
}
echo "contracts with plot_id not null:\n";
foreach (App\Models\Contract::whereNotNull('plot_id')->get() as $c) {
    echo "  id=".$c->id." number=".$c->contract_number." status=".$c->status." plot_id=".$c->plot_id." assignment_status=".$c->assignment_status."\n";
}
echo "plots count: ".App\Models\Plot::count()."\n";
echo "plots with plot_number A-118? ".App\Models\Plot::where('plot_number','A-118')->count()."\n";
