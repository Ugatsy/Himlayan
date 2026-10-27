<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$c = App\Models\Contract::first();
echo implode(',', array_keys($c->getAttributes())) . "\n";
echo "count=" . App\Models\Contract::count() . "\n";
foreach (App\Models\Contract::limit(5)->get() as $c) {
    echo $c->id . " | number=" . $c->contract_number . " | plot_id=" . ($c->plot_id ?? 'NULL') . " | legacy=" . ($c->legacy_plot_location ?? 'NULL') . " | location=" . ($c->location ?? 'NULL') . "\n";
}
