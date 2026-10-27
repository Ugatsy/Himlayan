<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "status distribution:\n";
foreach (App\Models\Contract::selectRaw('status, count(*) as c')->groupBy('status')->get() as $r) {
    echo "  " . $r->status . " = " . $r->c . "\n";
}
echo "null plot_id = " . App\Models\Contract::whereNull('plot_id')->count() . " of " . App\Models\Contract::count() . "\n";
echo "non-null plot_id = " . App\Models\Contract::whereNotNull('plot_id')->count() . "\n";
echo "legacy not null = " . App\Models\Contract::whereNotNull('legacy_plot_location')->count() . "\n";
echo "both null = " . App\Models\Contract::whereNull('plot_id')->whereNull('legacy_plot_location')->count() . "\n";
echo "distinct legacy count = " . App\Models\Contract::select('legacy_plot_location')->distinct()->count() . "\n";
echo "distinct legacy samples:\n";
foreach (App\Models\Contract::select('legacy_plot_location')->distinct()->limit(40)->pluck('legacy_plot_location') as $v) {
    echo "  " . var_export($v, true) . "\n";
}
