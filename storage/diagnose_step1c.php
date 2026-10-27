<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "Contracts with non-null plot_id: " . App\Models\Contract::whereNotNull('plot_id')->count() . "\n";
echo "Contracts with assignment_status='assigned': " . App\Models\Contract::where('assignment_status','assigned')->count() . "\n";
echo "Contracts with assignment_status null/empty: " . App\Models\Contract::whereNull('assignment_status')->count() . " / empty: " . App\Models\Contract::where('assignment_status','')->count() . "\n";

echo "\n--- space_number sample distinct ---\n";
App\Models\Contract::select('space_number')->distinct()->limit(20)->pluck('space_number')->each(function($s){ echo "  ".var_export($s,true)."\n"; });

echo "\n--- Search all contract string columns for 'A-118' substring ---\n";
$ccols = Illuminate\Support\Facades\Schema::getColumnListing('contracts');
foreach ($ccols as $col) {
    // skip numeric-ish
    try {
        $cnt = App\Models\Contract::where($col, 'like', '%A-118%')->count();
        if ($cnt > 0) echo "Column $col: $cnt\n";
    } catch (\Throwable $e) {}
}

echo "\n--- Plot A-118 block_id / section ---\n";
$p = App\Models\Plot::where('plot_number','A-118')->first();
echo "section=".$p->section." block_id=".$p->block_id." lot_type=".$p->lot_type." status=".$p->status."\n";

echo "\n--- DeceasedRecord count total ---\n";
echo App\Models\DeceasedRecord::count()."\n";
echo "\n--- DeceasedRecord contract_id sample ---\n";
App\Models\DeceasedRecord::limit(5)->get(['id','contract_id','full_name'])->each(function($d){ echo "  ".$d->id." contract_id=".$d->contract_id." name=".$d->full_name."\n"; });
