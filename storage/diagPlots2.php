<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
use App\Models\Plot;
echo "total plots " . Plot::count() . "\n";
$nums = Plot::pluck('plot_number')->toArray();
sort($nums);
echo "sample plot numbers: " . implode(', ', array_slice($nums,0,40)) . "\n";
echo "last: " . implode(', ', array_slice($nums,-20)) . "\n";
// distinct prefixes
$pref = [];
foreach ($nums as $n) { $p = preg_replace('/-\d+.*/','',$n); $pref[$p]=($pref[$p]??0)+1; }
print_r($pref);
// A-118 exists?
echo "A-118: " . (Plot::where('plot_number','A-118')->exists()?'yes':'no') . "\n";