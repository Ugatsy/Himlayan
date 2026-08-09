<?php

use App\Support\Migrations\RebuildsEnumCheck;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    use RebuildsEnumCheck;

    /**
     * Add the 'entrance' lot_type so engineer entrance nodes can be persisted.
     */
    public function up(): void
    {
        $this->replaceEnumValues(
            'plots',
            'lot_type',
            ['single', 'family', 'apartment', 'path', 'border', 'entrance'],
            'single'
        );
    }

    public function down(): void
    {
        $this->replaceEnumValues(
            'plots',
            'lot_type',
            ['single', 'family', 'apartment', 'path', 'border'],
            'single'
        );
    }
};
