<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$plot = App\Models\Plot::where('plot_number', 'A-118')->first();
echo "Plot ID: " . $plot->id . "\n";

echo "\n--- Contracts with location containing A-118 ---\n";
$c1 = App\Models\Contract::where('location', 'like', '%A-118%')->get(['id','contract_number','status','location','legacy_plot_location','plot_id','assignment_status']);
echo "count=" . $c1->count() . "\n";
$c1->each(function($c){ echo "  ".$c->contract_number." status=".$c->status." loc=".$c->location." legacy=".$c->legacy_plot_location." plot_id=".$c->plot_id." assign=".$c->assignment_status."\n"; });

echo "\n--- Contracts with legacy_plot_location containing A-118 ---\n";
$c2 = App\Models\Contract::where('legacy_plot_location', 'like', '%A-118%')->get(['id','contract_number','status','location','legacy_plot_location','plot_id','assignment_status']);
echo "count=" . $c2->count() . "\n";
$c2->each(function($c){ echo "  ".$c->contract_number." status=".$c->status." loc=".$c->location." legacy=".$c->legacy_plot_location." plot_id=".$c->plot_id." assign=".$c->assignment_status."\n"; });

echo "\n--- distinct assignment_status ---\n";
App\Models\Contract::select('assignment_status')->distinct()->pluck('assignment_status')->each(function($s){ echo "  ".$s."\n"; });

echo "\n--- distinct status ---\n";
App\Models\Contract::select('status')->distinct()->pluck('status')->each(function($s){ echo "  ".$s."\n"; });

echo "\n--- Plot model occupyingContracts definition? check source later ---\n";
