<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

echo "--- distinct location (top 40) ---\n";
App\Models\Contract::select('location')->distinct()->limit(40)->pluck('location')->each(function($s){ echo "  ".var_export($s,true)."\n"; });

echo "\n--- distinct legacy_plot_location (top 40) ---\n";
App\Models\Contract::select('legacy_plot_location')->distinct()->limit(40)->pluck('legacy_plot_location')->each(function($s){ echo "  ".var_export($s,true)."\n"; });

echo "\n--- occupied plot ---\n";
App\Models\Plot::where('status','occupied')->get()->each(function($p){ echo "  ".$p->plot_number." id=".$p->id."\n"; });

echo "\n--- A-118 related? check if plot_number maybe 'A-118 ' with space ---\n";
App\Models\Plot::where('plot_number','like','%118%')->get(['plot_number','id'])->each(function($p){ echo "  ".var_export($p->plot_number,true)." id=".$p->id."\n"; });
