import { jsonRequest } from '@/lib/jsonRequest';

/**
 * One prior turn the widget replays with each question. The endpoint is
 * stateless — the conversation lives here, not in a table — so history is
 * what gives the bot its thread.
 */
export interface HelpBotTurn {
    role: 'user' | 'assistant';
    content: string;
}

export type HelpBotResult =
    | { kind: 'ok'; reply: string }
    | { kind: 'error'; message: string; notConfigured: boolean };

const FALLBACK_ERROR =
    'The Help Bot could not answer right now. Please try again in a moment.';

const NOT_CONFIGURED_ERROR =
    'The Help Bot is not configured yet. Ask an administrator to set the AI provider key (OPENAI_API_KEY or OPENROUTER_API_KEY).';

/**
 * Ask the bot one question.
 *
 * Goes through jsonRequest rather than window.axios so the 429 back-pressure
 * retry matches the rest of the Inertia pages: the endpoint sits behind both
 * the generic api limiter and its own tighter help-bot budget, and an
 * unretried 429 would surface to the user as a failure rather than a pause.
 */
export async function askHelpBot(
    message: string,
    history: HelpBotTurn[],
): Promise<HelpBotResult> {
    const response = await jsonRequest('/api/help-bot', 'POST', {
        message,
        history,
    });

    if (response.ok) {
        const data = response.body.data;
        const reply =
            data !== null && typeof data === 'object'
                ? (data as Record<string, unknown>).reply
                : undefined;

        if (typeof reply === 'string' && reply.trim()) {
            return { kind: 'ok', reply };
        }

        return { kind: 'error', message: FALLBACK_ERROR, notConfigured: false };
    }

    // 503 is the "no API key configured" answer — a setup gap, not an outage,
    // so it gets copy that names the fix instead of "try again later".
    if (response.status === 503 || response.body.error === 'not_configured') {
        return {
            kind: 'error',
            message: NOT_CONFIGURED_ERROR,
            notConfigured: true,
        };
    }

    const serverMessage = response.body.message;

    return {
        kind: 'error',
        message:
            typeof serverMessage === 'string' && serverMessage.trim()
                ? serverMessage
                : FALLBACK_ERROR,
        notConfigured: false,
    };
}
