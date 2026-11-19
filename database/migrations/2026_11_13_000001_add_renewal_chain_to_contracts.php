<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Renewals become their own linked contract instead of rewriting the
 * predecessor in place. Additive only: existing rows keep every value, and
 * a contract with no `renewed_from_contract_id` is the root of its chain.
 *
 *  - contracts.*            the link, what was bought, and the prepaid
 *                           credit (source + amount) so it cannot be reused
 *  - deceased_records       actual interment date, separate from date of death
 *  - contract_verified_facts  Cemetery Admin-verified evidence for legacy imports whose
 *                           raw import values cannot be trusted for money or
 *                           the 10-year reopening rule. The import itself is
 *                           never edited.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->string('renewed_from_contract_id')->nullable()->after('contract_type');
            $table->string('renewal_kind', 30)->nullable()->after('renewed_from_contract_id');
            $table->unsignedSmallInteger('term_years')->nullable()->after('renewal_kind');
            $table->decimal('rental_annual_rate', 12, 2)->nullable()->after('term_years');
            $table->decimal('gross_rental', 12, 2)->nullable()->after('rental_annual_rate');
            $table->unsignedSmallInteger('prepaid_credit_years')->default(0)->after('gross_rental');
            $table->decimal('prepaid_credit_amount', 12, 2)->default(0)->after('prepaid_credit_years');
            $table->json('prepaid_credit_sources')->nullable()->after('prepaid_credit_amount');
            $table->json('coverage_periods')->nullable()->after('prepaid_credit_sources');
            // One confirmation = one renewal, however many times it is retried.
            $table->string('renewal_request_key', 64)->nullable()->unique()->after('coverage_periods');

            $table->index('renewed_from_contract_id');
        });

        Schema::table('deceased_records', function (Blueprint $table) {
            $table->date('interment_date')->nullable()->after('date_of_death');
        });

        Schema::create('contract_verified_facts', function (Blueprint $table) {
            $table->string('id', 50)->primary();
            $table->string('contract_id');
            $table->string('fact', 40);
            $table->string('value');
            $table->text('evidence');
            $table->string('verified_by')->nullable();
            $table->timestamp('verified_at');
            $table->timestamps();

            $table->unique(['contract_id', 'fact']);
            $table->foreign('contract_id')->references('id')->on('contracts')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('contract_verified_facts');

        Schema::table('deceased_records', function (Blueprint $table) {
            $table->dropColumn('interment_date');
        });

        Schema::table('contracts', function (Blueprint $table) {
            $table->dropIndex(['renewed_from_contract_id']);
            $table->dropUnique(['renewal_request_key']);
            $table->dropColumn([
                'renewed_from_contract_id', 'renewal_kind', 'term_years', 'rental_annual_rate',
                'gross_rental', 'prepaid_credit_years', 'prepaid_credit_amount',
                'prepaid_credit_sources', 'coverage_periods', 'renewal_request_key',
            ]);
        });
    }
};
