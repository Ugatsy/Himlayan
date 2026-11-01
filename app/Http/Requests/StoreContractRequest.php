<?php

namespace App\Http\Requests;

use App\Models\Contract;
use App\Models\DeceasedRecord;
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
            'deceased_record_id' => ['nullable', 'string', 'exists:deceased_records,id'],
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
            'deceased_middle_initial' => ['nullable', 'string', 'max:100'],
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

            if ($this->deceased_record_id) {
                $record = DeceasedRecord::find($this->deceased_record_id);
                if ($record && $record->contract_id !== null) {
                    $validator->errors()->add(
                        'deceased_record_id',
                        'This deceased record is already linked to a contract.'
                    );
                }
            }
        });
    }
}
