<?php

use App\Support\Migrations\RebuildsEnumCheck;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    use RebuildsEnumCheck;

    /**
     * Add 'inquiry' and 'occupation' types for role-wide notifications
     * (public inquiries to RCC, occupation/completion events to Engineers).
     */
    public function up(): void
    {
        $this->replaceEnumValues(
            'notifications',
            'type',
            ['burial_reminder', 'installment_due', 'overdue', 'system', 'inquiry', 'occupation'],
            'system'
        );
    }

    public function down(): void
    {
        $this->replaceEnumValues(
            'notifications',
            'type',
            ['burial_reminder', 'installment_due', 'overdue', 'system'],
            'system'
        );
    }
};