<?php

namespace Database\Factories;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<Contract>
 */
class ContractFactory extends Factory
{
    protected $model = Contract::class;

    public function definition(): array
    {
        $totalAmount = $this->faker->randomFloat(2, 15000, 60000);

        return [
            'id' => 'ctr-'.Str::uuid(),
            'contract_number' => 'HMC-'.$this->faker->unique()->numerify('####'),
            'client_id' => Client::factory(),
            'plot_id' => Plot::factory(),
            'contract_date' => $this->faker->date(),
            'contract_type' => 'new',
            'total_amount' => $totalAmount,
            'payment_type' => $this->faker->randomElement(['cash', 'installment']),
            'status' => 'draft',
            'amount_paid' => 0,
            'balance_remaining' => $totalAmount,
        ];
    }
}
