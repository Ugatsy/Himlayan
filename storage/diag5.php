<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "--- legacy_plot_location distinct sample ---\n";
App\Models\Contract::select('legacy_plot_location')->distinct()->limit(20)->pluck('legacy_plot_location')->each(function($v){
    echo "  ".($v ?? 'NULL')."\n";
});
echo "count legacy_plot_location not null: ".App\Models\Contract::whereNotNull('legacy_plot_location')->count()."\n";
echo "--- contracts legacy A-118 ---\n";
App\Models\Contract::where('legacy_plot_location','A-118')
    ->orWhere('legacy_plot_location','like','%A-118%')
    ->get()->each(function($c){
        echo "  id=".$c->id." num=".$c->contract_number." status=".$c->status." plot_id=".($c->plot_id ?? 'NULL')." legacy=".$c->legacy_plot_location."\n";
    });

echo "--- contract statuses/counts ---\n";
foreach (App\Models\Contract::select('status', \DB::raw('count(*) as c'))->groupBy('status')->get() as $r) {
    echo "  ".$r->status.": ".$r->c."\n";
}
echo "--- assignment_status counts ---\n";
foreach (App\Models\Contract::select('assignment_status', \DB::raw('count(*) as c'))->groupBy('assignment_status')->get() as $r) {
    echo "  ".($r->assignment_status ?? 'NULL').": ".$r->c."\n";
}
echo "--- plot A-118 row ---\n";
$p = App\Models\Plot::where('plot_number','A-118')->first();
if ($p) {
    echo "  id=".$p->id." section=".$p->section." capacity=".$p->capacity." lot_type=".$p->lot_type." block_id=".($p->block_id ?? 'NULL')."\n";
}
echo "--- contracts where plot_id null but location contains 118? ---\n";
App\Models\Contract::whereNull('plot_id')->where(function($q){
    $q->where('location','like','%118%')->orWhere('legacy_plot_location','like','%118%');
})->get()->each(function($c){
    echo "  id=".$c->id." num=".$c->contract_number." status=".$c->status." location=".$c->location." legacy=".$c->legacy_plot_location."\n";
});
