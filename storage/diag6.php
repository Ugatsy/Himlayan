<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$c = App\Models\Contract::first();
echo "FIELDS:\n";
foreach ($c->getAttributes() as $k=>$v) { echo "  $k = ".(is_scalar($v)?$v:'<obj>')."\n"; }
echo "\n--- sample 3 contracts attributes ---\n";
App\Models\Contract::limit(3)->get()->each(function($c){
    echo "id=".$c->id."\n";
    echo "  contract_number=".$c->contract_number."\n";
    echo "  plot_id=".($c->plot_id ?? 'NULL')."\n";
    echo "  location=".($c->location ?? 'NULL')."\n";
    echo "  legacy_plot_location=".($c->legacy_plot_location ?? 'NULL')."\n";
    echo "  deceased_name_new=".($c->deceased_name_new ?? 'NULL')."\n";
    echo "  status=".$c->status."\n";
    echo "  assignment_status=".($c->assignment_status ?? 'NULL')."\n";
});
echo "\n--- distinct location sample ---\n";
App\Models\Contract::select('location')->distinct()->limit(20)->pluck('location')->each(function($v){ echo "  ".($v ?? 'NULL')."\n"; });
echo "location not null count: ".App\Models\Contract::whereNotNull('location')->count()."\n";
echo "\n--- plots count ---\n";
echo App\Models\Plot::count()."\n";
echo "--- A-118 plot ---\n";
$p = App\Models\Plot::where('plot_number','A-118')->first();
if ($p) { echo json_encode($p->toArray(), JSON_PRETTY_PRINT)."\n"; }
