<?php

namespace Tests\Feature;

use App\Models\SocialAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DevTeamAvatarsTest extends TestCase
{
    use RefreshDatabase;

    public function test_home_only_publishes_saved_google_photos_for_the_dev_team(): void
    {
        $developer = User::factory()->create(['email' => 'jamesongaluteravalera@gmail.com']);
        $withoutGoogle = User::factory()->create(['email' => 'uyjosevictor13@gmail.com']);
        $other = User::factory()->create();

        foreach ([$developer, $other] as $user) {
            SocialAccount::create([
                'user_id' => $user->id,
                'provider' => SocialAccount::PROVIDER_GOOGLE,
                'provider_id' => 'google-'.$user->id,
                'avatar_url' => 'https://lh3.googleusercontent.com/'.$user->id,
            ]);
        }

        $avatars = $this->get('/', ['X-Inertia' => 'true'])
            ->assertOk()
            ->json('props.devTeamAvatars');

        $this->assertEquals([
            $developer->email => 'https://lh3.googleusercontent.com/'.$developer->id,
            $withoutGoogle->email => null,
        ], $avatars);
    }

    public function test_home_works_without_dev_team_accounts(): void
    {
        $this->get('/', ['X-Inertia' => 'true'])
            ->assertOk()
            ->assertJsonPath('props.devTeamAvatars', []);
    }
}
