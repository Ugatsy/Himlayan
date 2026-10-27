<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "--- Contract with non-null plot_id ---\n";
App\Models\Contract::whereNotNull('plot_id')->get()->each(function($c){
    echo "  id=".$c->id." num=".$c->contract_number." plot_id=".$c->plot_id." status=".$c->status." assign=".$c->assignment_status."\n";
    $p = App\Models\Plot::find($c->plot_id);
    echo "     plot: ".($p?$p->plot_number:'NOT FOUND')."\n";
});

echo "\n--- All plots with non-available status or occupied? ---\n";
App\Models\Plot::select('status')->distinct()->pluck('status')->each(function($s){ echo "  ".$s."\n"; });

echo "\n--- Plots count by status ---\n";
foreach (App\Models\Plot::select('status', \DB::raw('count(*) as c'))->groupBy('status')->get() as $r) {
    echo "  ".$r->status.": ".$r->c."\n";
}

echo "\n--- Does any plot have occupying contracts via accessor? sample first 3 plots ---\n";
App\Models\Plot::limit(3)->get()->each(function($p){
    echo "  ".$p->plot_number." occupying=".count($p->occupying_contracts)." held=".count($p->held_contracts)." computed=".$p->computed_status." occupant=".$p->occupant_count."\n";
});
