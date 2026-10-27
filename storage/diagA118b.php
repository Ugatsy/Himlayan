<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

foreach (['A-107','A-118','A-113','A-108'] as $pn) {
    $p = App\Models\Plot::where('plot_number', $pn)->first();
    echo $pn . " id=" . ($p?->id ?? 'NONE') . " contracts_by_plot_id=" . ($p ? App\Models\Contract::where('plot_id', $p->id)->count() : 0) . "\n";
    if ($p) {
        echo "  occupying=" . count($p->occupying_contracts) . " held=" . count($p->held_contracts) . " computed=" . $p->computed_status . "\n";
    }
}
echo "contracts with legacy containing 118:\n";
foreach (App\Models\Contract::where('legacy_plot_location', 'like', '%118%')->get() as $c) {
    echo "  " . $c->contract_number . " legacy=" . $c->legacy_plot_location . " plot_id=" . ($c->plot_id ?? 'NULL') . " status=" . $c->status . "\n";
}
echo "contracts plot_id null count: " . App\Models\Contract::whereNull('plot_id')->count() . "\n";
?>