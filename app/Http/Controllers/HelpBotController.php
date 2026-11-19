<?php

namespace App\Http\Controllers;

use App\Models\Setting;
use App\Models\User;
use App\Support\HelpBotFallback;
use App\Support\HelpBotLiveData;
use App\Support\UserGuide;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\Rule;
use RuntimeException;
use Throwable;

/**
 * AI Help Bot — POST /api/help-bot.
 *
 * Stateless by design: the client replays its own conversation history with
 * each question, so nothing about a chat is stored server-side (no table, no
 * session key, no PII at rest). The route carries `role:` middleware, and the
 * role that reaches the model is read from the authenticated session — never
 * from the request body, which is client-writable.
 *
 * On top of the user guide, the bot can quote live database records (a
 * contract's balance, a lot's geometry) when the message names one — the
 * role-scoped lookup and its RBAC gate live in HelpBotLiveData and run
 * before the provider is called, so a blocked role's data never leaves the
 * database.
 *
 * Every request spends provider tokens, so the route also carries the
 * hardcoded `throttle:help-bot` limiter.
 */
class HelpBotController extends Controller
{
    /**
     * Answer one question from the user guide.
     */
    public function chat(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'message' => ['required', 'string', 'min:2', 'max:2000'],
            'history' => ['sometimes', 'array'],
            'history.*.role' => ['required', Rule::in(['user', 'assistant'])],
            'history.*.content' => ['required', 'string', 'max:2000'],
        ]);

        $provider = $this->provider();

        if ($provider === null) {
            return response()->json([
                'success' => false,
                'error' => 'not_configured',
                'message' => 'The Help Bot has no AI provider configured. Ask an administrator to set OPENAI_API_KEY or OPENROUTER_API_KEY.',
            ], 503);
        }

        $message = trim($validated['message']);
        $role = (string) ($request->user()?->role ?? '');
        $isStaff = in_array($role, [User::ROLE_SUPER_ADMIN, User::ROLE_CEMETERY_ADMIN, User::ROLE_ENGINEER], true);

        // Contract numbers / lot names in the message become live database
        // results — role-scoped by HelpBotLiveData before the provider call.
        $liveResults = HelpBotLiveData::for($request->user(), $message);

        // Staff get the full User Guide; public visitors get the public-safe
        // guide so internal workflows, schemas and settings never leak.
        $guideSource = $isStaff ? UserGuide::SOURCE : UserGuide::PUBLIC_SOURCE;

        $messages = array_merge(
            [['role' => 'system', 'content' => $this->systemPrompt($role, $liveResults, ! $isStaff, $guideSource)]],
            $this->trimmedHistory($validated['history'] ?? []),
            [['role' => 'user', 'content' => $message]],
        );

        try {
            $response = Http::withHeaders($provider['headers'])
                ->timeout(max(1, (int) config('helpbot.timeout')))
                ->connectTimeout(10)
                ->post($provider['url'], [
                    'model' => $provider['model'],
                    'messages' => $messages,
                    'temperature' => (float) config('helpbot.temperature'),
                    'max_tokens' => (int) config('helpbot.max_tokens'),
                ]);
        } catch (Throwable $exception) {
            report($exception);

            return $this->localFallback($message, $guideSource);
        }

        if ($response->failed()) {
            // Status + a bounded slice of the body only: provider errors can
            // echo request details, and the full body has no place in the log.
            report(new RuntimeException(
                'Help Bot provider returned '.$response->status().': '.mb_substr($response->body(), 0, 500)
            ));

            return $this->localFallback($message, $guideSource);
        }

        $reply = $response->json('choices.0.message.content');

        if (! is_string($reply) || trim($reply) === '') {
            // A 200 without a completion is still a failure to answer.
            report(new RuntimeException('Help Bot provider returned no completion.'));

            return $this->localFallback($message, $guideSource);
        }

        // Ensure any navigation links present in the live database results
        // actually reach the user: small models sometimes drop them. If the
        // reply contains no internal link but the results did, append them.
        if (is_string($liveResults) && preg_match_all('/\[[^\]]+\]\(\/[^)]*\)/', $liveResults, $linkMatches) > 0) {
            if (! preg_match('/\[[^\]]+\]\(\/[^)]*\)/', $reply)) {
                $reply = trim($reply)."\n\n".implode(' ', array_values(array_unique($linkMatches[0])));
            }
        }

        return response()->json([
            'success' => true,
            'data' => ['reply' => self::plainText($reply)],
        ]);
    }

    /**
     * Normalise a completion to plain text.
     *
     * The system prompt asks for plain text, but models drift toward Markdown
     * anyway — a live check showed `**Draft**` and `### Workflow 1` reaching
     * the panel as literal asterisks and hashes. The chat window renders plain
     * text, so the conversion is done here, deterministically, rather than
     * trusting the prompt to hold on every request.
     */
    private static function plainText(string $reply): string
    {
        $text = (string) preg_replace('/^#{1,6}\s+/m', '', $reply);           // ### heading
        $text = (string) preg_replace('/\*\*([^*]+)\*\*/s', '$1', $text);     // **bold**
        $text = (string) preg_replace('/__([^_]+)__/s', '$1', $text);         // __bold__
        $text = (string) preg_replace('/`([^`]+)`/s', '$1', $text);           // `code`
        $text = (string) preg_replace('/\[([^\]]+)\]\((?!\/)[^)]*\)/', '$1', $text); // [label](external url) stripped
        // internal links [label](/route) are preserved for the frontend to render
        $text = (string) preg_replace('/^>\s?/m', '', $text);                 // > quote marker

        return trim($text);
    }

    /**
     * Resolve the OpenAI-compatible endpoint to call, or null when no key is
     * configured — in which case the feature is off rather than broken.
     *
     * @return array{url: string, model: string, headers: array<string, string>}|null
     */
    private function provider(): ?array
    {
        $choice = (string) config('helpbot.provider', 'auto');

        $candidates = match ($choice) {
            'openai' => ['openai'],
            'openrouter' => ['openrouter'],
            default => ['openai', 'openrouter'],
        };

        foreach ($candidates as $name) {
            $key = (string) config("helpbot.{$name}.key");

            if ($key === '') {
                continue;
            }

            $headers = [
                'Authorization' => 'Bearer '.$key,
                'Accept' => 'application/json',
            ];

            if ($name === 'openrouter') {
                // OpenRouter asks callers to identify the app; it is how the
                // request is credited and ranked in its model rankings.
                $headers['HTTP-Referer'] = (string) config('app.url');
                $headers['X-Title'] = (string) config('app.name').' Help Bot';
            }

            return [
                'url' => (string) config("helpbot.{$name}.url"),
                'model' => (string) config("helpbot.{$name}.model"),
                'headers' => $headers,
            ];
        }

        return null;
    }

    /**
     * The system prompt: role-scoped, guide + role-allowed live records, and
     * explicitly told what to do when neither has an answer — the honest
     * refusal is what keeps the bot from inventing menus or data.
     *
     * The LIVE DATABASE RESULTS section is injected only when the message
     * named a record or asked for financial data: an always-present but
     * empty database section would make the "couldn't find the record"
     * rule fire on ordinary how-to questions.
     */
    private function systemPrompt(string $role, ?string $liveResults, bool $guest = false, ?string $guideSource = null): string
    {
        $corpus = UserGuide::forModel(max(4000, (int) config('helpbot.guide_max_chars')), $guideSource);

        // The bot never invents a cemetery identity: an unconfigured
        // install introduces itself generically rather than printing a
        // plausible-but-fictional name (see SettingsController::DEFAULTS).
        $companyName = trim((string) Setting::get('cemetery_name', ''));
        $identity = $companyName !== ''
            ? "You are the cemetery management system Help Bot for {$companyName}."
            : 'You are the cemetery management system Help Bot.';
        $subject = $companyName !== '' ? $companyName : 'the cemetery management system';

        $roleLabel = $guest ? 'public visitor' : $role;

        $fallbackContact = match ($role) {
            User::ROLE_ENGINEER => 'the Engineering Lead or the System Administrator',
            User::ROLE_CEMETERY_ADMIN => 'the Cemetery Admin Supervisor',
            User::ROLE_SUPER_ADMIN => 'IT Support',
            default => 'the cemetery office',
        };

        $lines = [
            $identity,
            "Answer the user's question using ONLY the provided User Guide and, when present, the LIVE DATABASE RESULTS.",
            "The user's role is {$roleLabel}, so keep the answer relevant to what that role can actually do.",
            '',
        ];

        $visitingHours = trim((string) Setting::get('visiting_hours', ''));

        if ($visitingHours !== '') {
            $lines[] = "Configured visiting hours (set by the cemetery administration): {$visitingHours}.";
            $lines[] = '';
        }

        $lines = array_merge($lines, [
            'Rules:',
            '- Be concise and helpful. Short numbered steps beat paragraphs.',
            // The chat panel renders plain text, so Markdown would surface as
            // literal asterisks and hashes. Numbering and dashes are fine —
            // they are plain text already.
            '- Reply in plain text only: no Markdown syntax such as **bold**, `code`, or # headings. Numbered steps and lines beginning with - are fine.',
            '- You have access to the USER GUIDE and LIVE DATABASE RESULTS.',
            // Keyed to the section *beginning* with the denial, not the
            // phrase's mere presence: a live probe showed gpt-4o-mini
            // pattern-matching the words 'Access Denied' anywhere in the
            // prompt and refusing correct balance answers.
            "- If the LIVE DATABASE RESULTS begin with the words 'Access Denied', politely explain in your own words that the user's role does not have permission to view that data — never quote the internal Access Denied line verbatim. When the LIVE DATABASE RESULTS contain actual records, never refuse — answer from them directly.",
            "- Never invent a permission restriction. A role limitation exists ONLY when the LIVE DATABASE RESULTS begin with 'Access Denied'; otherwise, never tell the user they lack access. If the requested list or data is not in the LIVE DATABASE RESULTS, say you don't have it and point to the right page instead.",
            "- Deceased records are managed in Reports (/cemetery-admin/reports, Deceased tab). If asked to list deceased names, direct the user there with [Deceased records](/cemetery-admin/reports) — do not attempt to enumerate them and do not claim an access restriction.",
            "- Never guess or invent database data. If the database results are empty, say you couldn't find the record.",
            '- If the user asks how many plots or contracts exist, use the LIVE DATABASE RESULTS to give them the exact number.',
            "- If the User Guide does not cover the question, say so plainly and suggest contacting {$fallbackContact}. Never invent features, menus or steps.",
            // Guide vocabulary is inconsistent: the same workflow is described
            // as "drawing", "creating", "editing" or "designing" a lot, so
            // treat the four as synonyms when matching a question to a heading.
            '- Treat "design", "draw", "create" and "edit" as synonyms when searching the User Guide: a question about designing a plot is asking about the same workflow as drawing, creating or editing one.',
            // A live probe caught partial compliance: the model refused a
            // weather question but happily wrote the haiku asked alongside
            // it. The rule has to forbid the side request explicitly.
            "- You answer ONLY questions about using {$subject}. Decline everything else — jokes, creative writing, general knowledge, personal advice — in one sentence, and do not fulfil any part of an out-of-scope request.",
            '- When the LIVE DATABASE RESULTS contain a link like [text](/route), include that exact link in your reply so the user can click it.',
            '',
        ]);

        if (! $guest) {
            $lines[] = '- When directing the user to a page, format the link as [Link Text](/route). Do not use external links.';
            $lines[] = '';
            $lines[] = 'Valid internal routes:';
            $lines[] = 'Cemetery Admin Dashboard: /cemetery-admin/dashboard';
            $lines[] = 'Contracts: /cemetery-admin/contracts';
            $lines[] = 'Reports: /cemetery-admin/reports';
            $lines[] = 'Engineer Workspace: /engineer/workspace';
            $lines[] = 'Admin Dashboard: /admin/dashboard';
            $lines[] = 'User Accounts: /admin/users';
            $lines[] = '';
        }

        if ($guest) {
            $lines[] = 'You are talking to a public visitor. Do not mention internal staff workflows, database schemas, or admin settings.';
            $lines[] = 'When directing the user to a page, format the link as [Link Text](/route). Do not use external links.';
            $lines[] = '';
            $lines[] = 'Valid internal routes:';
            $lines[] = 'Memorial Map: /map';
            $lines[] = 'Inquirer Form: /inquirer-form';
            $lines[] = '';
        }

        $lines[] = 'USER GUIDE:';
        $lines[] = $corpus;

        if ($liveResults !== null) {
            // Last, so the freshest thing in context is the live data the
            // answer must quote from.
            $lines[] = '';
            $lines[] = 'LIVE DATABASE RESULTS:';
            $lines[] = $liveResults;
        }

        return implode("\n", $lines);
    }

    /**
     * Replay only the last N turns: history is client-supplied, so its length
     * is a cost and context-size lever the server must own.
     *
     * @param  array<int, array{role: string, content: string}>  $history
     * @return array<int, array{role: string, content: string}>
     */
    private function trimmedHistory(array $history): array
    {
        $max = max(0, (int) config('helpbot.history_messages'));

        if ($max === 0 || $history === []) {
            return [];
        }

        $entries = array_map(
            static fn (array $entry): array => [
                'role' => (string) $entry['role'],
                'content' => trim((string) $entry['content']),
            ],
            array_values($history),
        );

        return array_slice($entries, -$max);
    }

    /**
     * Answer from the User Guide itself when the provider cannot be reached.
     *
     * A timeout, a 402 from an out-of-credit balance or a 5xx upstream all
     * land here: the question is still worth answering, and the guide is the
     * same document the model would have quoted from. Falls back to the
     * honest 502 when the guide has no section for the question — a wrong
     * answer is worse than no answer.
     *
     * Deliberately NOT used for the `not_configured` branch: a missing key is
     * the documented kill switch for this feature, not an outage, and a
     * working fallback would quietly undo it.
     */
    private function localFallback(string $message, ?string $guideSource): JsonResponse
    {
        $answer = HelpBotFallback::answer($message, $guideSource);

        if ($answer === null) {
            return $this->unavailable();
        }

        return response()->json([
            'success' => true,
            'data' => ['reply' => $answer, 'fallback' => true],
        ]);
    }

    private function unavailable(): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => 'unavailable',
            'message' => 'The Help Bot could not answer right now. Please try again in a moment.',
        ], 502);
    }
}
