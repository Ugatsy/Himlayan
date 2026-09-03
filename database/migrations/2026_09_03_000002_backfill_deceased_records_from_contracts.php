<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        $contracts = DB::table('contracts')
            ->whereNotNull('deceased_name_new')
            ->where('deceased_name_new', '!=', '')
            ->whereNotIn('id', function ($q) {
                $q->select('contract_id')->from('deceased_records')->whereNotNull('contract_id');
            })
            ->get();

        foreach ($contracts as $contract) {
            DB::table('deceased_records')->insert([
                'id' => 'dr-'.Str::uuid(),
                'full_name' => $contract->deceased_name_new,
                'date_of_birth' => $contract->born_on_new,
                'date_of_death' => $contract->died_on_new,
                'contract_id' => $contract->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        DB::table('deceased_records')->whereNull('inquiry_id')->delete();
    }
};
