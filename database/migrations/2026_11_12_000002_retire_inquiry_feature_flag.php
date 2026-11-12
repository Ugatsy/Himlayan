<?php

use App\Services\FeatureService;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Retires the `feature.inquiry` flag.
 *
 * The public `/inquiry` contact form and `POST /api/inquiries` were removed;
 * the Inquirer Form (`/inquirer-form`) is the one way the public writes to
 * the `inquiries` table. Only the orphaned settings row is removed here —
 * the table and its existing rows stay.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('settings')) {
            DB::table('settings')->where('key', 'feature.inquiry')->delete();
        }

        // The resolved flag map is cached for an hour.
        FeatureService::forget();
    }

    public function down(): void
    {
        if (Schema::hasTable('settings')) {
            DB::table('settings')->updateOrInsert(['key' => 'feature.inquiry'], ['value' => '1']);
        }
    }
};
