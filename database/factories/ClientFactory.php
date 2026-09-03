<?php

namespace Database\Factories;

use App\Models\Client;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Client>
 */
class ClientFactory extends Factory
{
    protected $model = Client::class;

    public function definition(): array
    {
        return [
            'full_name' => $this->faker->name(),
            'contact_number' => $this->faker->numerify('+63 9## ### ####'),
        ];
    }
}
