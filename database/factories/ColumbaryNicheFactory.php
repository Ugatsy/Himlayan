<?php

namespace Database\Factories;

use App\Models\ColumbaryNiche;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<ColumbaryNiche>
 */
class ColumbaryNicheFactory extends Factory
{
    protected $model = ColumbaryNiche::class;

    public function definition(): array
    {
        $section = $this->faker->randomElement(['A', 'B']);

        return [
            'id' => 'niche-'.Str::random(8),
            'niche_number' => $section.'-'.str_pad((string) $this->faker->unique()->numberBetween(1, 999), 3, '0', STR_PAD_LEFT),
            'section' => $section,
            'row' => $this->faker->numberBetween(1, 6),
            'tier' => $this->faker->numberBetween(1, 4),
            'status' => 'available',
            'price' => $this->faker->randomFloat(2, 20000, 50000),
        ];
    }

    public function occupied(): static
    {
        return $this->state(fn () => ['status' => 'occupied']);
    }

    public function inSection(string $section): static
    {
        return $this->state(fn () => [
            'section' => $section,
            'niche_number' => $section.'-'.str_pad((string) $this->faker->unique()->numberBetween(1, 999), 3, '0', STR_PAD_LEFT),
        ]);
    }
}
