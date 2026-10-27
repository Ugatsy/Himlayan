<?php
require __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
echo "deceased cols: " . implode(', ', Illuminate\Support\Facades\Schema::getColumnListing('deceased_records')) . "\n";
echo "count: " . App\Models\DeceasedRecord::count() . "\n";
// Check if any deceased record links to plot A-118 via something
$plot = App\Models\Plot::where('plot_number','A-118')->first();
echo "plot id: " . $plot->id . "\n";
// burials table?
echo "burials cols: " . implode(', ', Illuminate\Support\Facades\Schema::getColumnListing('burials')) . "\n";
echo "burials count: " . App\Models\Burial::count() . "\n";
App\Models\Burial::limit(3)->get()->each(function($b){ echo json_encode($b->toArray())."\n"; });
