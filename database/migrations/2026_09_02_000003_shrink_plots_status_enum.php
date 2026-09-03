<?php

use App\Support\Migrations\RebuildsEnumCheck;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    use RebuildsEnumCheck;

    public function up(): void
    {
        DB::table('plots')->where('status', 'reserved')->update(['status' => 'occupied']);
        DB::table('plots')->where('status', 'full')->update(['status' => 'occupied']);

        $this->replaceEnumValues('plots', 'status', ['available', 'occupied'], 'available');
    }

    public function down(): void
    {
        $this->replaceEnumValues('plots', 'status', ['available', 'reserved', 'occupied', 'full'], 'available');
    }
};
