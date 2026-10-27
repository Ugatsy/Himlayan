<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
use App\Models\Contract; use App\Models\Plot;
echo "contracts total=" . Contract::count() . "\n";
echo "by status:\n";
foreach (Contract::selectRaw('status,count(*) c')->groupBy('status')->pluck('c','status') as $s=>$c) echo "  $s=$c\n";
echo "with plot_id=" . Contract::whereNotNull('plot_id')->count() . "\n";
echo "without plot_id=" . Contract::whereNull('plot_id')->count() . "\n";
echo "with legacy_plot_location non-null=" . Contract::whereNotNull('legacy_plot_location')->count() . "\n";
echo "distinct legacy_plot_location (top 20):\n";
foreach (Contract::selectRaw('legacy_plot_location,count(*) c')->whereNotNull('legacy_plot_location')->groupBy('legacy_plot_location')->orderByDesc('c')->limit(20)->pluck('c','legacy_plot_location') as $l=>$c) echo "  [$l]=$c\n";
echo "A-118 contracts=" . Contract::whereHas('plot', fn($q)=>$q->where('plot_number','A-118'))->count() . "\n";
echo "A-110 contracts=" . Contract::whereHas('plot', fn($q)=>$q->where('plot_number','A-110'))->count() . "\n";
// held_contracts? check plot
$p = Plot::where('plot_number','A-118')->first();
echo "A-118 plot id=" . $p->id . " capacity=" . $p->capacity . " occupants=" . $p->occupant_count . "\n";
echo "contracts directly plot_id=A118=" . Contract::where('plot_id',$p->id)->count() . "\n";