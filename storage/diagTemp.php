<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "contracts with or_number like %118%:\n";
foreach (App\Models\Contract::where('or_number', 'like', '%118%')->get() as $c) {
    echo "  " . $c->contract_number . " or=" . $c->or_number . " legacy=" . ($c->legacy_plot_location ?? 'NULL') . " plot_id=" . ($c->plot_id ?? 'NULL') . " status=" . $c->status . "\n";
}

echo "contracts with id like %118%:\n";
foreach (App\Models\Contract::where('id', 'like', '%118%')->get() as $c) {
    echo "  " . $c->contract_number . " id=" . $c->id . " legacy=" . ($c->legacy_plot_location ?? 'NULL') . " plot_id=" . ($c->plot_id ?? 'NULL') . " status=" . $c->status . "\n";
}

echo "plot A-118:\n";
$p = App\Models\Plot::where('plot_number', 'A-118')->first();
echo "  id=" . $p->id . " status=" . $p->status . " computed=" . $p->computed_status . "\n";
echo "  occupying_contracts=" . count($p->occupying_contracts) . "\n";
echo "  held_contracts=" . count($p->held_contracts) . "\n";
echo "  occupants=" . json_encode($p->occupants) . "\n";
echo "  toArray occupying_contracts:\n";
echo json_encode($p->occupying_contracts, JSON_PRETTY_PRINT) . "\n";
