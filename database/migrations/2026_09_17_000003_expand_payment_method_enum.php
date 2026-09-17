<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Schema;
use App\Support\Migrations\RebuildsEnumCheck;

return new class extends Migration
{
    use RebuildsEnumCheck;

    public function up(): void
    {
        $this->replaceEnumValues(
            'payments',
            'payment_method',
            ['cash', 'check', 'bank_transfer', 'gcash', 'installment', 'other'],
            'cash'
        );
    }

    public function down(): void
    {
        $this->replaceEnumValues('payments', 'payment_method', ['cash', 'installment'], 'cash');
    }
};
