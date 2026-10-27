<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$q = App\Models\Contract::query();
$hits = $q->where(function($w){
    $w->where('legacy_plot_location','like','%118%')
      ->orWhere('location','like','%118%')
      ->orWhere('space_number','like','%118%')
      ->orWhere('contract_number','like','%118%')
      ->orWhere('deceased_name_new','like','%118%')
      ->orWhere('or_number','like','%118%');
})->get();
echo "contracts with any field containing 118: " . $hits->count() . "\n";
foreach ($hits as $c) {
    echo "  id=" . $c->id . " contract_number=" . $c->contract_number . " plot_id=" . var_export($c->plot_id,true) . " status=" . $c->status . " legacy=" . var_export($c->legacy_plot_location,true) . " location=" . var_export($c->location,true) . " space=" . var_export($c->space_number,true) . " deceased=" . $c->deceased_name_new . "\n";
}

echo "\nSample contract fields (first row):\n";
$c = App\Models\Contract::first();
foreach ($c->toArray() as $k=>$v) echo "  $k=" . var_export($v,true) . "\n";
