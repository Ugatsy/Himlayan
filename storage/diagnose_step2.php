<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$plot = App\Models\Plot::where('plot_number', 'A-118')->first();
if (! $plot) { echo "PLOT NOT FOUND\n"; return; }
echo "occupying_contracts count: " . count($plot->occupying_contracts) . "\n";
echo json_encode($plot->occupying_contracts, JSON_PRETTY_PRINT) . "\n";
echo "held_contracts count: " . count($plot->held_contracts) . "\n";
echo json_encode($plot->held_contracts, JSON_PRETTY_PRINT) . "\n";
echo "computed_status: " . $plot->computed_status . "\n";
echo "occupant_count: " . $plot->occupant_count . "\n";
