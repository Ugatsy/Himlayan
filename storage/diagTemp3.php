<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$c = App\Models\Contract::where('or_number', 'like', '%118%')->first();
echo "or_number: " . $c->or_number . "\n";
echo "location: " . var_export($c->location, true) . "\n";
echo "space_number: " . var_export($c->space_number, true) . "\n";
echo "legacy_plot_location: " . var_export($c->legacy_plot_location, true) . "\n";
echo "deceased_name_new: " . var_export($c->deceased_name_new, true) . "\n";
echo "deceased_name_old: " . var_export($c->deceased_name_old, true) . "\n";
echo "plot_id: " . var_export($c->plot_id, true) . "\n";
echo "status: " . $c->status . "\n";
echo "import_batch_id: " . var_export($c->import_batch_id, true) . "\n";

echo "\n--- distinct locations (non-null) ---\n";
$locs = App\Models\Contract::whereNotNull('location')->distinct()->pluck('location');
echo "count distinct locations: " . $locs->count() . "\n";
echo $locs->take(20)->implode("\n") . "\n";

echo "\n--- distinct space_number (non-null) ---\n";
$spaces = App\Models\Contract::whereNotNull('space_number')->distinct()->pluck('space_number');
echo "count distinct spaces: " . $spaces->count() . "\n";
echo $spaces->take(20)->implode("\n") . "\n";

echo "\n--- contracts with deceased_name_new containing 118? ---\n";
echo App\Models\Contract::where('deceased_name_new', 'like', '%118%')->count() . "\n";
