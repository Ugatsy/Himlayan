<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('blocks', function (Blueprint $table) {
            $table->string('border_id')->nullable()->after('cemetery_id');
            $table->index('border_id');
        });

        Schema::table('plots', function (Blueprint $table) {
            $table->string('block_id')->nullable()->after('cemetery_id');
            $table->index('block_id');
        });
    }

    public function down(): void
    {
        Schema::table('blocks', function (Blueprint $table) {
            $table->dropIndex(['border_id']);
            $table->dropColumn('border_id');
        });

        Schema::table('plots', function (Blueprint $table) {
            $table->dropIndex(['block_id']);
            $table->dropColumn('block_id');
        });
    }
};
