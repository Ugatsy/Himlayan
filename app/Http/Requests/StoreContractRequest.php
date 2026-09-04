<?php

namespace App\Http\Requests;

use App\Models\Contract;
use Illuminate\Foundation\Http\FormRequest;

class StoreContractRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'client_id' => ['required', 'string', 'exists:clients,id'],
            'plot_id' => ['nullable', 'string', 'exists:plots,id'],
            'inquiry_id' => ['nullable', 'string', 'exists:inquiries,id'],
            'space_number' => ['nullable', 'string'],
            'contract_date' => ['nullable', 'date'],
            'contract_type' => ['required', 'string', 'in:new,renewal'],
            'ordinance_period' => ['nullable', 'string', 'in:pre_2002,2002_2013,2013_present'],
            'lot_type' => ['nullable', 'string', 'in:individual,family'],
            'lot_view' => ['nullable', 'string', 'in:single,apartment,ground'],
            'lot_area' => ['nullable', 'numeric', 'min:0'],
            'dimension' => ['nullable', 'string'],
            'lot_count' => ['nullable', 'integer', 'min:1', 'max:5'],
            'location' => ['nullable', 'string'],
            'deceased_name_new' => ['nullable', 'string'],
            'deceased_first_name' => ['nullable', 'string', 'max:255'],
            'deceased_last_name' => ['nullable', 'string', 'max:255'],
            'deceased_middle_initial' => ['nullable', 'string', 'max:10'],
            'deceased_gender' => ['nullable', 'string', 'in:male,female'],
            'deceased_name_old' => ['nullable', 'string'],
            'died_on_new' => ['nullable', 'date'],
            'died_on_old' => ['nullable', 'date'],
            'born_on_new' => ['nullable', 'date'],
            'commencement_date' => ['nullable', 'date'],
            'expiration_date' => ['nullable', 'date'],
            'total_amount' => ['nullable', 'numeric', 'min:0'],
            'payment_type' => ['nullable', 'string', 'in:cash,installment'],
            'installments' => ['nullable', 'integer', 'min:2', 'max:60'],
            'death_certificate_number' => ['nullable', 'string'],
            'af_51_number' => ['nullable', 'string'],
            'af_51_date' => ['nullable', 'date'],
            'or_number' => ['nullable', 'string'],
            'date_paid' => ['nullable', 'date'],
            'collected_by' => ['nullable', 'string'],
            'contact_number' => ['nullable', 'string', 'max:20'],
            'amount_paid' => ['nullable', 'numeric', 'min:0'],
            'prepared_by' => ['nullable', 'string'],
            'prepared_by_name' => ['nullable', 'string'],
            'prepared_by_title' => ['nullable', 'string', 'max:255'],
        ];
    }

    public function withValidator($validator): void
    {
        $validator->after(function ($validator) {
            if ($this->inquiry_id) {
                $exists = Contract::where('inquiry_id', $this->inquiry_id)->exists();
                if ($exists) {
                    $validator->errors()->add(
                        'inquiry_id',
                        'This inquiry already has an associated contract.'
                    );
                }
            }
        });
    }
}
