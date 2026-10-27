<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
foreach (App\Models\Contract::whereNotNull('plot_id')->get() as $c) {
    echo $c->id . " number=" . $c->contract_number . " plot_id=" . $c->plot_id . " status=" . $c->status . " legacy=" . var_export($c->legacy_plot_location,true) . "\n";
}
$plot = App\Models\Plot::find(App\Models\Contract::whereNotNull('plot_id')->value('plot_id'));
echo "assigned plot: " . ($plot?->plot_number ?? 'none') . "\n";