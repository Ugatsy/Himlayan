<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Lot selection captured by the public Inquirer Form: the requested lot
     * kind (single/family), the number of standard 2 sq m lots (1-5, family
     * only), and the ordinance price snapshot shown to the inquirer.
     */
    public function up(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->string('lot_type')->nullable()->after('cemetery_name');
            $table->unsignedInteger('lot_count')->default(1)->after('lot_type');
            $table->decimal('quoted_price', 12, 2)->nullable()->after('lot_count');
        });
    }

    public function down(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->dropColumn(['lot_type', 'lot_count', 'quoted_price']);
        });
    }
};
