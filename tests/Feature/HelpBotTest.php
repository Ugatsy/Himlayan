<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\UserGuide;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class HelpBotTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // A configured key is the normal case for these tests; the
        // not_configured test clears both explicitly.
        config([
            'helpbot.provider' => 'auto',
            'helpbot.openai.key' => 'sk-test-key',
            'helpbot.openrouter.key' => null,
        ]);
    }

    private function userWithRole(string $role): User
    {
        return User::forceCreate([
            'id' => 'help-bot-'.$role,
            'name' => 'Help Bot Test '.ucfirst($role),
            'email' => 'help-bot-'.$role.'@himlayan.gov.ph',
            'password' => 'irrelevant',
            'role' => $role,
            'is_active' => true,
            'email_verified_at' => now(),
        ]);
    }

    /** @return array<string, mixed> */
    private static function completion(string $reply): array
    {
        return [
            'choices' => [
                ['message' => ['role' => 'assistant', 'content' => $reply]],
            ],
        ];
    }

    public function test_guests_cannot_ask_the_help_bot(): void
    {
        $this->postJson('/api/help-bot', ['message' => 'How do I create a contract?'])
            ->assertUnauthorized();
    }

    public function test_every_staff_role_can_ask_the_help_bot(): void
    {
        // Registered once: Laravel's fakes stack inside a single test and the
        // first match wins, so a per-iteration fake would keep answering with
        // the first role's reply.
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        foreach (['rcc', 'engineer', 'super_admin'] as $role) {
            $this->actingAs($this->userWithRole($role))
                ->postJson('/api/help-bot', ['message' => 'How do I create a contract?'])
                ->assertOk()
                ->assertJsonPath('success', true)
                ->assertJsonPath('data.reply', 'ok');

            // The role reaches the model in the system prompt, and the guide
            // corpus is what the model is told to answer from.
            Http::assertSent(function ($request) use ($role): bool {
                $messages = $request->data()['messages'] ?? [];
                $system = (string) ($messages[0]['content'] ?? '');

                return str_contains($system, "The user's role is {$role}")
                    && str_contains($system, 'USER GUIDE:')
                    && str_contains($system, 'Himlayan Memorial Park')
                    && str_contains($system, 'Memorial Map');
            });
        }
    }

    public function test_the_role_comes_from_the_session_not_the_request_body(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        $this->actingAs($this->userWithRole('rcc'))
            ->postJson('/api/help-bot', [
                'message' => 'What can I do?',
                // Client-writable and ignored: the session is the only role source.
                'role' => 'super_admin',
            ])
            ->assertOk();

        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return str_contains($system, "The user's role is rcc");
        });
    }

    public function test_the_help_bot_requires_a_message(): void
    {
        $this->actingAs($this->userWithRole('rcc'))
            ->postJson('/api/help-bot', [])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['message']);
    }

    public function test_history_is_capped_before_it_reaches_the_provider(): void
    {
        $sent = [];
        Http::fake(function ($request) use (&$sent) {
            $sent = $request->data();

            return Http::response(self::completion('answer'));
        });

        $history = [];
        for ($i = 1; $i <= 30; $i++) {
            $history[] = ['role' => $i % 2 === 0 ? 'user' : 'assistant', 'content' => "turn {$i}"];
        }

        $this->actingAs($this->userWithRole('engineer'))
            ->postJson('/api/help-bot', ['message' => 'And then?', 'history' => $history])
            ->assertOk();

        $messages = $sent['messages'] ?? [];
        $contents = array_column($messages, 'content');

        // system + the last 10 replayed turns + the current question.
        $this->assertCount(12, $messages);
        $this->assertContains('turn 21', $contents, 'The oldest replayed turn should be turn 21.');
        $this->assertNotContains('turn 20', $contents, 'Turns past the cap must not be replayed.');
        $this->assertSame('And then?', end($contents));
    }

    public function test_a_missing_provider_key_reports_not_configured(): void
    {
        config(['helpbot.openai.key' => null, 'helpbot.openrouter.key' => null]);

        $this->actingAs($this->userWithRole('rcc'))
            ->postJson('/api/help-bot', ['message' => 'How do I print a permit?'])
            ->assertStatus(503)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error', 'not_configured');
    }

    public function test_provider_failure_returns_a_safe_502(): void
    {
        Http::fake(['api.openai.com/*' => Http::response('upstream exploded', 500)]);

        $this->actingAs($this->userWithRole('rcc'))
            ->postJson('/api/help-bot', ['message' => 'How do I print a permit?'])
            ->assertStatus(502)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error', 'unavailable')
            // The provider's body must not leak to the client.
            ->assertJsonMissing(['message' => 'upstream exploded']);
    }

    public function test_markdown_in_a_completion_is_normalised_to_plain_text(): void
    {
        // Live models drift toward Markdown even when the prompt forbids it,
        // so the conversion is deterministic server-side. Italics (`*x*`) are
        // left alone — they read fine as asterisks and are rare in answers.
        Http::fake(['api.openai.com/*' => Http::response(self::completion(
            "### Steps\n1. Open the **Contracts** page.\n2. Click `Create Contract`.\n> Note: see [the guide](/guide) first."
        ))]);

        $this->actingAs($this->userWithRole('rcc'))
            ->postJson('/api/help-bot', ['message' => 'How do I assign a plot?'])
            ->assertOk()
            ->assertJsonPath(
                'data.reply',
                "Steps\n1. Open the Contracts page.\n2. Click Create Contract.\nNote: see the guide first."
            );
    }

    public function test_the_guide_corpus_strips_screenshot_paths_but_keeps_prose(): void
    {
        $corpus = UserGuide::forModel(60000);

        $this->assertNotSame('', $corpus);
        $this->assertStringContainsString('Himlayan Memorial Park', $corpus);
        $this->assertStringNotContainsString('](', $corpus, 'Link and image targets should be stripped.');
        // Every .png mention in the guide is inside image syntax, so the
        // filenames leave with it; their alt text stays as a caption.
        $this->assertStringNotContainsString('.png', $corpus, 'Screenshot paths should be stripped.');
    }
}
