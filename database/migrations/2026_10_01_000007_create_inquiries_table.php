<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('inquiries', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('client_id')->nullable();
            $table->string('plot_id')->nullable();
            $table->string('full_name')->nullable();
            $table->string('inquirer_first_name')->nullable();
            $table->string('inquirer_last_name')->nullable();
            $table->string('inquirer_middle_initial')->nullable();
            $table->string('inquirer_gender')->nullable();
            $table->string('contact_number')->nullable();
            $table->json('additional_contact_numbers')->nullable();
            $table->string('email')->nullable();
            $table->json('additional_emails')->nullable();
            $table->date('inquiry_date');
            $table->dateTime('requested_burial_date')->nullable();
            $table->string('deceased_name')->nullable();
            $table->string('deceased_first_name')->nullable();
            $table->string('deceased_last_name')->nullable();
            $table->string('deceased_middle_initial')->nullable();
            $table->string('deceased_gender')->nullable();
            $table->date('deceased_date_of_birth')->nullable();
            $table->date('deceased_date_of_death')->nullable();
            $table->text('message')->nullable();
            $table->enum('status', ['pending', 'contacted', 'approved', 'rejected', 'completed', 'closed'])->default('pending');
            $table->string('processed_by')->nullable();
            $table->dateTime('processed_at')->nullable();
            $table->string('cemetery_id')->nullable();
            $table->string('cemetery_name')->nullable();
            $table->string('certificate_of_death')->nullable();
            $table->string('lot_type')->nullable();
            $table->unsignedInteger('lot_count')->default(1);
            $table->decimal('quoted_price', 12, 2)->nullable();
            $table->string('informant_address_no')->nullable();
            $table->string('informant_address_street')->nullable();
            $table->string('informant_address_brgy')->nullable();
            $table->string('informant_address_town')->nullable();
            $table->timestamps();

            $table->foreign('client_id')->references('id')->on('clients')->nullOnDelete();
            $table->foreign('plot_id')->references('id')->on('plots')->nullOnDelete();
            $table->foreign('processed_by')->references('id')->on('users')->nullOnDelete();
            $table->index('status');
            $table->index('created_at');
            $table->index('client_id');
            $table->index('plot_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('inquiries');
    }
};
