<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('contracts', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('import_batch_id', 50)->nullable();
            $table->string('contract_number')->nullable();
            $table->string('client_id');
            $table->string('plot_id')->nullable();
            $table->string('space_number')->nullable();
            $table->string('inquiry_id')->nullable();
            $table->string('pre_need_plan_id')->nullable();
            $table->string('columbary_niche_id')->nullable();
            $table->date('contract_date')->nullable();
            $table->enum('contract_type', ['new', 'renewal'])->default('new');
            $table->date('commencement_date')->nullable();
            $table->date('original_commencement_date')->nullable();
            $table->date('original_expiration_date')->nullable();
            $table->date('expiration_date')->nullable();
            $table->decimal('total_amount', 12, 2);
            $table->enum('payment_type', ['cash', 'installment'])->default('cash');
            $table->enum('ordinance_period', ['pre_2002', '2002_2013', '2013_present'])->nullable();
            $table->enum('lot_type', ['individual', 'family'])->nullable();
            $table->string('lot_view')->nullable();
            $table->decimal('lot_area', 10, 2)->nullable();
            $table->string('dimension')->nullable();
            $table->enum('status', ['draft', 'permit_issued', 'rental_computed', 'paid', 'pending_approval', 'approved', 'released', 'active', 'completed', 'cancelled', 'for_plot_assignment'])->default('draft');
            $table->string('term_status')->nullable();
            $table->integer('renewal_count')->default(0);
            $table->timestamp('workflow_reset_at')->nullable();
            $table->string('prepared_by')->nullable();
            $table->string('prepared_by_name')->nullable();
            $table->string('prepared_by_title')->nullable();
            $table->dateTime('approved_by_superadmin_at')->nullable();
            $table->dateTime('approved_by_treasurer_at')->nullable();
            $table->dateTime('approved_by_mayor_at')->nullable();
            $table->dateTime('reapproved_by_treasurer_at')->nullable();
            $table->dateTime('reapproved_by_mayor_at')->nullable();
            $table->string('death_certificate_number')->nullable();
            $table->string('af_51_number')->nullable();
            $table->date('af_51_date')->nullable();
            $table->decimal('amount_paid', 12, 2)->default(0);
            $table->decimal('balance_remaining', 12, 2)->default(0);
            $table->decimal('additional_fees_total', 12, 2)->default(0);
            $table->unsignedInteger('lot_count')->default(1);
            $table->string('location')->nullable();
            $table->string('legacy_plot_location')->nullable();
            $table->string('assignment_status', 20)->nullable();
            $table->dateTime('assigned_at')->nullable();
            $table->string('assigned_by')->nullable();
            $table->dateTime('verified_at')->nullable();
            $table->string('verified_by')->nullable();
            $table->string('deceased_name_new')->nullable();
            $table->string('deceased_name_old')->nullable();
            $table->date('died_on_new')->nullable();
            $table->date('died_on_old')->nullable();
            $table->date('born_on_new')->nullable();
            $table->string('or_number')->nullable();
            $table->date('date_paid')->nullable();
            $table->string('collected_by')->nullable();
            $table->timestamps();

            $table->foreign('client_id')->references('id')->on('clients')->cascadeOnDelete();
            $table->foreign('plot_id')->references('id')->on('plots')->nullOnDelete();
            $table->foreign('prepared_by')->references('id')->on('users')->nullOnDelete();
            $table->foreign('pre_need_plan_id')->references('id')->on('pre_need_plans')->nullOnDelete();
            $table->foreign('columbary_niche_id')->references('id')->on('columbary_niches')->nullOnDelete();
            $table->foreign('inquiry_id')->references('id')->on('inquiries')->nullOnDelete();
            $table->index('contract_number');
            $table->index('created_at');
            $table->index('client_id');
            $table->index('plot_id');
            $table->index('import_batch_id');
            $table->index('assignment_status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('contracts');
    }
};
