<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$p = App\Models\Plot::find('plot-73f4a88b-cedd-4f2e-a01c-5a4d8fdafd52');
echo "plot number: ".$p->plot_number."\n";
echo "status: ".$p->status."\n";
echo "computed: ".$p->computed_status."\n";
echo "occupying contracts: ".count($p->occupying_contracts)."\n";
