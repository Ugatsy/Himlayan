<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$c = App\Models\Contract::where('status','released')->first();
echo "released contract: ".$c->id." ".$c->contract_number." plot_id=".$c->plot_id."\n";
echo "deceasedRecord: ".($c->deceasedRecord ? $c->deceasedRecord->id.' '.$c->deceasedRecord->full_name : 'NULL')."\n";
echo "deceasedRecords count: ".$c->deceasedRecords()->count()."\n";
$p = App\Models\Plot::find($c->plot_id);
echo "plot ".$p->plot_number." occupying_contracts count ".count($p->occupying_contracts)."\n";
foreach ($p->occupying_contracts as $oc) {
    echo "  occ contract ".$oc['id']." deceased=".json_encode($oc['deceased'])."\n";
}
echo "\n--- all deceased_records sample ---\n";
App\Models\DeceasedRecord::limit(3)->get()->each(function($d){
    echo "  id=".$d->id." name=".$d->full_name." contract_id=".($d->contract_id ?? 'NULL')." sort=".$d->sort_order."\n";
});
echo "deceased with contract_id null: ".App\Models\DeceasedRecord::whereNull('contract_id')->count()."\n";
echo "distinct contract_id count: ".App\Models\DeceasedRecord::distinct('contract_id')->count('contract_id')."\n";
