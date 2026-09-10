<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('clients', function (Blueprint $table) {
            $table->string('import_batch_id', 50)->nullable()->after('id');
            $table->index('import_batch_id');
        });

        Schema::table('contracts', function (Blueprint $table) {
            $table->string('import_batch_id', 50)->nullable()->after('id');
            $table->index('import_batch_id');
        });

        Schema::table('deceased_records', function (Blueprint $table) {
            $table->string('import_batch_id', 50)->nullable()->after('id');
            $table->index('import_batch_id');
        });

        Schema::table('payments', function (Blueprint $table) {
            $table->string('import_batch_id', 50)->nullable()->after('id');
            $table->index('import_batch_id');
        });
    }

    public function down(): void
    {
        Schema::table('payments', function (Blueprint $table) {
            $table->dropIndex(['import_batch_id']);
            $table->dropColumn('import_batch_id');
        });

        Schema::table('deceased_records', function (Blueprint $table) {
            $table->dropIndex(['import_batch_id']);
            $table->dropColumn('import_batch_id');
        });

        Schema::table('contracts', function (Blueprint $table) {
            $table->dropIndex(['import_batch_id']);
            $table->dropColumn('import_batch_id');
        });

        Schema::table('clients', function (Blueprint $table) {
            $table->dropIndex(['import_batch_id']);
            $table->dropColumn('import_batch_id');
        });
    }
};
