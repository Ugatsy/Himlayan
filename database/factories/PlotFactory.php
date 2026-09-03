<?php

namespace Database\Factories;

use App\Models\Plot;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<Plot>
 */
class PlotFactory extends Factory
{
    protected $model = Plot::class;

    public function definition(): array
    {
        $lotType = $this->faker->randomElement(['single', 'family', 'apartment']);

        return [
            'id' => 'plot-'.Str::uuid(),
            'plot_number' => $this->faker->unique()->bothify('PLT-####'),
            'section' => $this->faker->randomElement(['A', 'B', 'C', 'D']),
            'lot_type' => $lotType,
            'lot_kind' => $this->faker->randomElement(['individual', 'family']),
            'lot_view' => $this->faker->randomElement(['single', 'ground', 'apartment']),
            'lat' => $this->faker->latitude(16.4, 16.6),
            'lng' => $this->faker->longitude(121.0, 121.3),
            'capacity' => $lotType === 'single' ? 1 : ($lotType === 'family' ? 4 : 8),
            'current_occupants' => 0,
            'status' => 'available',
            'price' => $this->faker->randomFloat(2, 10000, 60000),
            'ordinance_price' => $this->faker->randomFloat(2, 5000, 50000),
            'width' => $this->faker->randomFloat(2, 3, 6),
            'height' => $this->faker->randomFloat(2, 3, 6),
        ];
    }

    public function occupied(): static
    {
        return $this->state(fn () => [
            'status' => 'occupied',
            'current_occupants' => 1,
        ]);
    }

    public function inSection(string $section): static
    {
        return $this->state(fn () => [
            'section' => $section,
        ]);
    }
}
