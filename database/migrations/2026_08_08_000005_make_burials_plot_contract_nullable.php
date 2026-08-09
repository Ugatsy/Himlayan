<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Allow ledger-only burial imports that carry no plot or contract link.
     */
    public function up(): void
    {
        Schema::table('burials', function (Blueprint $table) {
            $table->string('plot_id')->nullable()->change();
            $table->string('contract_id')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('burials', function (Blueprint $table) {
            $table->string('plot_id')->nullable(false)->change();
            $table->string('contract_id')->nullable(false)->change();
        });
    }
};
