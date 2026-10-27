<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$plots = App\Models\Plot::orderBy('plot_number')->get();
echo "total plots: " . $plots->count() . "\n";
foreach ($plots as $p) {
    echo $p->plot_number . " id=" . $p->id . " capacity=" . $p->capacity . " status=" . $p->status . "\n";
}
echo "distinct sections: " . $plots->pluck('section')->unique()->implode(', ') . "\n";