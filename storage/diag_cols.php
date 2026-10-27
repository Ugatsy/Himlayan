<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$cols = Illuminate\Support\Facades\Schema::getColumnListing('contracts');
echo implode(', ', $cols) . "\n";
echo "count contracts: " . App\Models\Contract::count() . "\n";
echo "--- sample 5 ---\n";
App\Models\Contract::limit(5)->get()->each(function($c){
    echo json_encode($c->toArray()) . "\n";
});
echo "--- contracts with plot_number-ish? search all string cols for 118 ---\n";
foreach ($cols as $col) {
    try {
        $cnt = App\Models\Contract::where($col, 'like', '%118%')->count();
        if ($cnt > 0) echo "Column $col: $cnt\n";
    } catch (\Throwable $e) {}
}
