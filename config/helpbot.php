<?php

return [

    /*
    |--------------------------------------------------------------------------
    | AI Help Bot (/api/help-bot)
    |--------------------------------------------------------------------------
    |
    | The staff chat widget answers questions from docs/user-guide/USER_GUIDE.md
    | through an OpenAI-compatible chat-completions API (both OpenAI and
    | OpenRouter speak it).
    |
    | PROVIDER IS OPTIONAL. `auto` picks whichever key is filled —
    | OPENAI_API_KEY first, then OPENROUTER_API_KEY. A deployment with neither
    | is not broken: the endpoint answers 503 `not_configured` and the widget
    | says so. That makes the key itself the kill switch for the feature.
    |
    | Every request spends real provider tokens, so the request budget is
    | deliberately NOT configurable here — it is hardcoded in
    | AppServiceProvider::configureRateLimiting() (`throttle:help-bot`) for the
    | same reason the login budgets are: an env edit should not be able to
    | uncap a billable endpoint.
    |
    */

    // 'auto' | 'openai' | 'openrouter'
    'provider' => env('HELP_BOT_PROVIDER', 'auto'),

    'openai' => [
        'key' => env('OPENAI_API_KEY'),
        'model' => env('OPENAI_MODEL', 'gpt-4o-mini'),
        // OpenAI-compatible base URL; overridden only for proxies/gateways.
        'url' => env('OPENAI_BASE_URL', 'https://api.openai.com/v1/chat/completions'),
    ],

    'openrouter' => [
        'key' => env('OPENROUTER_API_KEY'),
        'model' => env('OPENROUTER_MODEL', 'openai/gpt-4o-mini'),
        'url' => env('OPENROUTER_BASE_URL', 'https://openrouter.ai/api/v1/chat/completions'),
    ],

    // Low temperature: the answers are retrieval from one document, not prose.
    'temperature' => (float) env('HELP_BOT_TEMPERATURE', 0.2),

    // ~2-3 short paragraphs or a numbered step list. Generous, not open-ended.
    'max_tokens' => (int) env('HELP_BOT_MAX_TOKENS', 700),

    // AI providers are slower than this app's own endpoints; a tight timeout
    // turns a slow completion into a user-visible error for no benefit.
    'timeout' => (int) env('HELP_BOT_TIMEOUT', 45),

    // Prior turns replayed with each question so the thread has context.
    'history_messages' => (int) env('HELP_BOT_HISTORY_MESSAGES', 10),

    /*
    | The guide is ~93 KB of Markdown; sending it whole on every question is
    | wasteful, and it only grows. The corpus is sanitized (images and link
    | targets stripped, whitespace collapsed) and hard-capped here. 12,000
    | characters (~3k tokens) keeps the prompt inside free-tier provider limits
    | (OpenRouter free accounts reject prompts above ~6k-14k tokens) while
    | still covering the most common workflows; raise it if you have paid
    | credits. The cache key includes this value.
    */
    'guide_max_chars' => (int) env('HELP_BOT_GUIDE_MAX_CHARS', 12000),

];
