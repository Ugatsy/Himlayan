<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$p = App\Models\Plot::where('plot_number','A-118')->first();
echo json_encode($p->toArray(), JSON_PRETTY_PRINT)."\n";
echo "burials for plot: ".App\Models\Burial::where('plot_id',$p->id)->count()."\n";
echo "deceased records for plot? (via contracts) \n";
foreach (App\Models\DeceasedRecord::all() as $d) {
    // print if contract plot?
}
echo "deceased_records count: ".App\Models\DeceasedRecord::count()."\n";
echo "deceased_records with contract plot A-118? \n";
foreach (App\Models\DeceasedRecord::with('contract')->get() as $d) {
    if ($d->contract && $d->contract->plot_id === $p->id) {
        echo "  deceased ".$d->id." contract ".$d->contract->id."\n";
    }
}
