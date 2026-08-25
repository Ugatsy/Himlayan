<?php

use App\Models\Ordinance;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Authoritative ordinance pricing table. Replaces the JSON-in-settings rate
 * store as the single source of truth; seeded with the municipal schedule.
 * Plots link back to the exact row that priced them via ordinance_id.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ordinances', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->unsignedInteger('start_year')->nullable();
            $table->unsignedInteger('end_year')->nullable(); // null = open-ended / in force
            $table->decimal('new_lot_fee', 12, 2)->nullable();
            $table->decimal('individual_rate_per_year', 10, 2);
            $table->decimal('individual_decade_rate', 10, 2)->nullable();
            $table->decimal('family_rate_per_sqm', 10, 2);
            $table->boolean('is_active')->default(false);
            $table->timestamps();

            $table->index('end_year');
        });

        if (Ordinance::count() === 0) {
            Ordinance::insert([
                [
                    'name' => 'Before 2002',
                    'start_year' => 1900,
                    'end_year' => 2001,
                    'new_lot_fee' => null,
                    'individual_rate_per_year' => 20,
                    'individual_decade_rate' => 200,
                    'family_rate_per_sqm' => 8,
                    'is_active' => false,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
                [
                    'name' => '2002 - 2013',
                    'start_year' => 2002,
                    'end_year' => 2013,
                    'new_lot_fee' => null,
                    'individual_rate_per_year' => 70,
                    'individual_decade_rate' => 700,
                    'family_rate_per_sqm' => 28,
                    'is_active' => false,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
                [
                    'name' => '2013 - Present',
                    'start_year' => 2013,
                    'end_year' => null,
                    'new_lot_fee' => 2000,
                    'individual_rate_per_year' => 200,
                    'individual_decade_rate' => 2000,
                    'family_rate_per_sqm' => 80,
                    'is_active' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
            ]);
        }

        // Traceability: which ordinance priced this lot.
        Schema::table('plots', function (Blueprint $table) {
            $table->foreignId('ordinance_id')->nullable()->after('ordinance_reference')
                ->constrained('ordinances')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('plots', function (Blueprint $table) {
            $table->dropConstrainedForeignId('ordinance_id');
        });

        Schema::dropIfExists('ordinances');
    }
};
