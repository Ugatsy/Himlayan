<?php

use App\Support\Migrations\RebuildsEnumCheck;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    use RebuildsEnumCheck;

    /**
     * Add the 'block' lot_type so engineers can draw block border boxes that
     * group graves/plots under a named block (e.g. "A-1").
     */
    public function up(): void
    {
        $this->replaceEnumValues(
            'plots',
            'lot_type',
            ['single', 'family', 'apartment', 'path', 'border', 'entrance', 'block'],
            'single'
        );
    }

    public function down(): void
    {
        $this->replaceEnumValues(
            'plots',
            'lot_type',
            ['single', 'family', 'apartment', 'path', 'border', 'entrance'],
            'single'
        );
    }
};