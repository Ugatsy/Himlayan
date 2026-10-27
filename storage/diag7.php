<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "--- distinct space_number sample ---\n";
App\Models\Contract::select('space_number')->distinct()->limit(30)->pluck('space_number')->each(function($v){ echo "  ".($v ?? 'NULL')."\n"; });
echo "space_number not null count: ".App\Models\Contract::whereNotNull('space_number')->count()."\n";

echo "--- search all contract text for A-118 ---\n";
$hits=0;
App\Models\Contract::all()->each(function($c) use (&$hits){
    foreach ($c->getAttributes() as $k=>$v) {
        if (is_string($v) && str_contains($v, 'A-118')) { echo "  ".$c->id." ".$k."=".$v."\n"; $hits++; }
    }
});
echo "hits=$hits\n";

echo "--- search plots notes for A-118 ---\n";
App\Models\Plot::where('notes','like','%A-118%')->get()->each(function($p){ echo "  ".$p->plot_number." notes=".$p->notes."\n"; });

echo "--- plots with notes ---\n";
App\Models\Plot::whereNotNull('notes')->get()->each(function($p){ echo "  ".$p->plot_number." :: ".$p->notes."\n"; });

echo "--- contract import batch ---\n";
$b = App\Models\ImportBatch::first();
if ($b) { echo json_encode($b->toArray(), JSON_PRETTY_PRINT)."\n"; }
