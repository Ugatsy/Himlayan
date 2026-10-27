<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "--- inquiries count ---\n";
echo App\Models\Inquiry::count()."\n";
$i = App\Models\Inquiry::first();
if ($i) {
    echo "inquiry fields:\n";
    foreach ($i->getAttributes() as $k=>$v) { echo "  $k = ".(is_scalar($v)?$v:'<obj>')."\n"; }
}
echo "--- inquiries with plot-related ---\n";
App\Models\Inquiry::all()->take(5)->each(function($i){
    echo "  id=".$i->id." plot_id=".($i->plot_id ?? 'NULL')." plot_number? \n";
});
echo "--- contracts with inquiry_id not null ---\n";
echo App\Models\Contract::whereNotNull('inquiry_id')->count()."\n";
echo "--- burials count / plot_id ---\n";
echo "burials total: ".App\Models\Burial::count()."\n";
App\Models\Burial::where('plot_id','plot-949f10c1-e7a2-4ffd-9996-530bd8b80683')->get()->each(function($b){ echo "  burial id=".$b->id." plot_id=".$b->plot_id." deceased=".$b->deceased_name."\n"; });
echo "--- deceased_records count ---\n";
echo App\Models\DeceasedRecord::count()."\n";
echo "--- deceased_records for plot A-118? (via contract) ---\n";
echo "none direct\n";
echo "--- plots with capacity 5 and single ---\n";
App\Models\Plot::where('lot_type','single')->where('capacity',5)->get()->each(function($p){ echo "  ".$p->plot_number." id=".$p->id."\n"; });
