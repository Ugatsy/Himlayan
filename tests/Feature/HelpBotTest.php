<?php

namespace Tests\Feature;

use App\Models\Contract;
use App\Models\Plot;
use App\Models\Setting;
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

    public function test_plain_text_preserves_internal_links_but_strips_external(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('See [Contracts](/cemetery-admin/contracts) and [Google](https://google.com)'))]);

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'How do I create a contract?'])
            ->assertOk()
            ->assertJsonPath('data.reply', 'See [Contracts](/cemetery-admin/contracts) and Google');
    }

    public function test_system_prompt_includes_route_list(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'How do I create a contract?'])
            ->assertOk();

        Http::assertSent(function ($request): bool {
            $messages = $request->data()['messages'] ?? [];
            $system = (string) ($messages[0]['content'] ?? '');

            return str_contains($system, 'Valid internal routes:')
                && str_contains($system, '/cemetery-admin/contracts')
                && str_contains($system, '/admin/users');
        });
    }

    public function test_every_staff_role_can_ask_the_help_bot(): void
    {
        // Registered once: Laravel's fakes stack inside a single test and the
        // first match wins, so a per-iteration fake would keep answering with
        // the first role's reply.
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        foreach (['cemetery_admin', 'engineer', 'super_admin'] as $role) {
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

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', [
                'message' => 'What can I do?',
                // Client-writable and ignored: the session is the only role source.
                'role' => 'super_admin',
            ])
            ->assertOk();

        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return str_contains($system, "The user's role is cemetery_admin");
        });
    }

    public function test_the_help_bot_requires_a_message(): void
    {
        $this->actingAs($this->userWithRole('cemetery_admin'))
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

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'How do I print a permit?'])
            ->assertStatus(503)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error', 'not_configured');
    }

    public function test_provider_failure_uses_local_fallback_if_guide_matches(): void
    {
        Http::fake(['api.openai.com/*' => Http::response('upstream exploded', 500)]);

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'How do I print a permit?'])
            ->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.fallback', true)
            // The provider's body must not leak to the client.
            ->assertJsonMissing(['message' => 'upstream exploded']);
    }

    public function test_provider_failure_returns_a_safe_502_when_guide_cannot_answer(): void
    {
        Http::fake(['api.openai.com/*' => Http::response('upstream exploded', 500)]);

        // Ask something completely unrelated to the guide to force the 502.
        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'xyzzy gibberish nonsense'])
            ->assertStatus(502)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error', 'unavailable')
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

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'How do I assign a plot?'])
            ->assertOk()
            ->assertJsonPath(
                'data.reply',
                "Steps\n1. Open the Contracts page.\n2. Click Create Contract.\nNote: see [the guide](/guide) first."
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

    // ── Live database results + RBAC ───────────────────────────────────

    public function test_cemetery_admin_gets_live_contract_balance_data_in_the_prompt(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('The balance on that contract is PHP 15,250.00.'))]);

        $contract = Contract::factory()->create([
            'contract_number' => 'HMC-2026-4242',
            'status' => Contract::STATUS_APPROVED,
            'total_amount' => 25000,
            'amount_paid' => 9750,
            'balance_remaining' => 15250,
        ]);

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'What is the balance on contract HMC-2026-4242?'])
            ->assertOk()
            ->assertJsonPath('data.reply', "The balance on that contract is PHP 15,250.00.\n\n[View contract](/cemetery-admin/contracts)");

        // The reply is canned — what matters is that the real record, with
        // its real amounts, reached the model under the agreed heading.
        Http::assertSent(function ($request) use ($contract): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return str_contains($system, 'LIVE DATABASE RESULTS:')
                && str_contains($system, 'You have access to the USER GUIDE and LIVE DATABASE RESULTS.')
                // The verdict line is what keeps small models from
                // pattern-matching the denial rule and refusing real data.
                && str_contains($system, "Permission: the user's role is allowed to see these records.")
                && str_contains($system, 'Contract HMC-2026-4242:')
                && str_contains($system, '- Total: PHP 25,000.00; Paid: PHP 9,750.00; Balance: PHP 15,250.00')
                && str_contains($system, '- Client: '.$contract->client->full_name)
                && str_contains($system, '- Status: '.Contract::STATUS_APPROVED)
                // The prompt rules teach the denial sentence, so the check
                // is for the wall itself, not its two words.
                && ! str_contains($system, 'Access Denied. The user is an Engineer');
        });
    }

    public function test_engineer_is_denied_the_same_contract_balance_question(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('You do not have permission to view that data.'))]);

        $contract = Contract::factory()->create([
            'contract_number' => 'HMC-2026-4242',
            'status' => Contract::STATUS_APPROVED,
            'total_amount' => 25000,
            'amount_paid' => 9750,
            'balance_remaining' => 15250,
        ]);
        $clientName = (string) $contract->client->full_name;

        $this->actingAs($this->userWithRole('engineer'))
            ->postJson('/api/help-bot', ['message' => 'What is the balance on contract HMC-2026-4242?'])
            ->assertOk();

        // The same question from the same database must produce the denial
        // wall and none of the record: not the amounts, not the client.
        Http::assertSent(function ($request) use ($clientName): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return str_contains($system, 'LIVE DATABASE RESULTS:')
                && str_contains($system, 'Access Denied. The user is an Engineer and cannot view contract/financial data.')
                // The prompt rule fires on the section *beginning* with the
                // denial — pin that ordering, the model depends on it.
                && preg_match('/LIVE DATABASE RESULTS:\s*Access Denied\. The user is an Engineer/', $system) === 1
                && ! str_contains($system, 'Contract HMC-2026-4242:')
                && ! str_contains($system, '15,250.00')
                && ! str_contains($system, $clientName);
        });
    }

    public function test_engineer_can_query_lot_geometry_but_not_financials(): void
    {
        Plot::factory()->create([
            'plot_number' => 'A-113',
            'section' => 'A-1',
            'lot_type' => 'single',
            'lot_view' => 'single',
            'status' => 'available',
            'capacity' => 5,
            'price' => 2000,
            'ordinance_price' => 1800,
            'lat' => 16.5874,
            'lng' => 121.1462,
            'width' => 4,
            'height' => 5,
        ]);

        $sent = [];
        Http::fake(function ($request) use (&$sent) {
            $sent[] = (string) ($request->data()['messages'][0]['content'] ?? '');

            return Http::response(self::completion('ok'));
        });

        $engineer = $this->userWithRole('engineer');

        // A lot question is allowed: geometry and status come through.
        $this->actingAs($engineer)
            ->postJson('/api/help-bot', ['message' => 'Tell me about lot A-113.'])
            ->assertOk()
            ->assertJsonPath('data.reply', "ok\n\n[View on map](/map)");

        // A price question about the same lot is financial data: blocked.
        $this->actingAs($engineer)
            ->postJson('/api/help-bot', ['message' => 'What is the price of lot A-113?'])
            ->assertOk()
            ->assertJsonPath('data.reply', "ok\n\n[View on map](/map)");

        $geometry = (string) ($sent[0] ?? '');
        $this->assertStringContainsString('LIVE DATABASE RESULTS:', $geometry);
        $this->assertStringContainsString('Lot A-113:', $geometry);
        $this->assertStringContainsString('- Section: A-1', $geometry);
        $this->assertStringContainsString('- Location: 16.587400, 121.146200', $geometry);
        $this->assertStringContainsString('- Size: 4.00 m x 5.00 m', $geometry);
        $this->assertStringContainsString('- Status: available', $geometry);
        $this->assertStringNotContainsString('2,000.00', $geometry, 'The price must be stripped from an engineer lot lookup.');
        $this->assertStringNotContainsString('1,800.00', $geometry, 'The ordinance price must be stripped too.');
        $this->assertStringNotContainsString("Permission: the user's role", $geometry, 'The allowed-role verdict line belongs to cemetery_admin/super_admin blocks only.');
        $this->assertStringNotContainsString('Access Denied. The user is an Engineer', $geometry, 'A plain lot lookup is allowed — no denial wall belongs here.');

        $priced = (string) ($sent[1] ?? '');
        $this->assertStringContainsString('Access Denied. The user is an Engineer and cannot view contract/financial data.', $priced);
        $this->assertStringContainsString('Lot A-113:', $priced, 'The lot geometry may still be shown alongside the denial.');
        $this->assertStringNotContainsString('2,000.00', $priced, 'The price must not leak through the lot block.');
    }

    public function test_a_how_to_question_about_money_carries_no_database_section(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        // "payment" is a financial word, but "How do I record..." is a guide
        // question: it must not trigger a lookup, and an engineer asking it
        // must not be handed a denial for a how-to.
        $this->actingAs($this->userWithRole('engineer'))
            ->postJson('/api/help-bot', ['message' => 'How do I record a payment?'])
            ->assertOk()
            ->assertJsonPath('data.reply', 'ok');

        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return ! str_contains($system, 'LIVE DATABASE RESULTS:')
                && ! str_contains($system, 'Access Denied. The user is an Engineer');
        });
    }

    public function test_cemetery_admin_financial_question_without_a_number_asks_for_the_identifier(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'What is the balance on the Barrientos contract?'])
            ->assertOk()
            ->assertJsonPath('data.reply', 'ok');

        // No identifier to look up — the model must be told to ask for the
        // contract number rather than guess at names.
        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return str_contains($system, 'LIVE DATABASE RESULTS:')
                && str_contains($system, 'No contract number or lot name was found in the message.');
        });
    }

    // ── Aggregate counts ───────────────────────────────────────────────

    /**
     * A plot the computed-status scopes count as "occupied": one active
     * contract on a plot with spare capacity. The factory's occupied()
     * state only writes the raw (denormalizable) status column, which the
     * scopes deliberately ignore.
     */
    private function occupiedPlot(): Plot
    {
        $plot = Plot::factory()->create(['lot_type' => 'family', 'capacity' => 4]);
        Contract::factory()->create(['plot_id' => $plot->id, 'status' => Contract::STATUS_APPROVED]);

        return $plot;
    }

    public function test_cemetery_admin_gets_real_plot_counts_in_the_prompt(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('There are 3 available plots.'))]);

        Plot::factory()->count(3)->create();
        $this->occupiedPlot();
        $this->occupiedPlot();

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'How many available plots are there?'])
            ->assertOk()
            ->assertJsonPath('data.reply', 'There are 3 available plots.');

        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return str_contains($system, 'LIVE DATABASE RESULTS:')
                && str_contains($system, '- Available plots: 3')
                && str_contains($system, "Permission: the user's role is allowed to see these records.")
                // Only what was asked: the occupied count was not requested.
                && ! str_contains($system, 'Occupied plots:')
                && ! str_contains($system, 'Access Denied. The user is an Engineer');
        });
    }

    public function test_engineer_is_denied_contract_counts(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('You do not have permission.'))]);

        Contract::factory()->count(2)->create(['status' => Contract::STATUS_PENDING_APPROVAL]);
        Contract::factory()->create(['status' => Contract::STATUS_DRAFT]);

        $this->actingAs($this->userWithRole('engineer'))
            ->postJson('/api/help-bot', ['message' => 'How many pending contracts?'])
            ->assertOk();

        // Contract counts are contract data: the denial wall, and none of
        // the numbers — not the status counts, not a total, not a breakdown.
        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return preg_match('/LIVE DATABASE RESULTS:\s*Access Denied\. The user is an Engineer/', $system) === 1
                && ! str_contains($system, 'Contracts (pending_approval)')
                && ! str_contains($system, '- Total contracts')
                && ! str_contains($system, 'Contracts by status:');
        });
    }

    public function test_cemetery_admin_generic_contract_counts_break_down_by_status(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        Contract::factory()->count(2)->create(['status' => Contract::STATUS_PENDING_APPROVAL]);
        Contract::factory()->count(3)->create(['status' => Contract::STATUS_APPROVED]);

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'How many contracts are there in total?'])
            ->assertOk()
            ->assertJsonPath('data.reply', 'ok');

        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            // No status was named, so the block carries the total plus the
            // per-status breakdown — order-independent fragments.
            return str_contains($system, '- Total contracts: 5')
                && str_contains($system, '- Contracts by status:')
                && str_contains($system, 'pending_approval 2')
                && str_contains($system, 'approved 3');
        });
    }

    public function test_engineer_gets_plot_counts_but_never_a_denial_for_them(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        Plot::factory()->count(3)->create();
        $this->occupiedPlot();
        $this->occupiedPlot();

        $this->actingAs($this->userWithRole('engineer'))
            ->postJson('/api/help-bot', ['message' => 'How many available and occupied plots are there?'])
            ->assertOk()
            ->assertJsonPath('data.reply', 'ok');

        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return str_contains($system, '- Available plots: 3')
                && str_contains($system, '- Occupied plots: 2')
                && ! str_contains($system, 'Access Denied. The user is an Engineer');
        });
    }

    // ── Company name + role-aware fallback ─────────────────────────────

    public function test_the_company_name_comes_from_settings(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        Setting::set('cemetery_name', 'St. Peter Memorial Park');

        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'How do I create a contract?'])
            ->assertOk()
            ->assertJsonPath('data.reply', 'ok');

        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return str_contains($system, 'St. Peter Memorial Park')
                && str_contains($system, 'USER GUIDE:');
        });
    }

    public function test_an_unconfigured_install_uses_a_neutral_identity(): void
    {
        Http::fake(['api.openai.com/*' => Http::response(self::completion('ok'))]);

        // No cemetery_name row: the bot must not invent one.
        $this->actingAs($this->userWithRole('cemetery_admin'))
            ->postJson('/api/help-bot', ['message' => 'How do I create a contract?'])
            ->assertOk()
            ->assertJsonPath('data.reply', 'ok');

        Http::assertSent(function ($request): bool {
            $system = (string) ($request->data()['messages'][0]['content'] ?? '');

            return str_contains($system, 'You are the cemetery management system Help Bot.');
        });
    }

    public function test_the_fallback_contact_is_role_aware(): void
    {
        $sent = [];
        Http::fake(function ($request) use (&$sent) {
            $sent[] = (string) ($request->data()['messages'][0]['content'] ?? '');

            return Http::response(self::completion('ok'));
        });

        // An out-of-guide question exercises the fallback rule rather than
        // the guide corpus, so the role-specific contact is the thing that
        // varies across the three prompts.
        foreach (['engineer', 'cemetery_admin', 'super_admin'] as $role) {
            $this->actingAs($this->userWithRole($role))
                ->postJson('/api/help-bot', ['message' => 'How do I defragment the flux capacitor?'])
                ->assertOk()
                ->assertJsonPath('data.reply', 'ok');
        }

        $this->assertStringContainsString('the Engineering Lead or the System Administrator', $sent[0]);
        $this->assertStringNotContainsString('the Cemetery Admin memorial clerk', $sent[0]);
        $this->assertStringNotContainsString('the Cemetery Admin Supervisor', $sent[0]);
        $this->assertStringContainsString('the Cemetery Admin Supervisor', $sent[1]);
        $this->assertStringContainsString('IT Support', $sent[2]);
        // The synonym rule ships in every prompt.
        $this->assertStringContainsString('"design", "draw", "create" and "edit" as synonyms', $sent[0]);
    }
}
