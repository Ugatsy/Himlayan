import React, { useEffect, useRef, useState } from 'react';
import { Link, usePage } from '@inertiajs/react';
import { Loader2, SendHorizontal, X } from 'lucide-react';
import { askHelpBot, type HelpBotTurn } from '@/lib/helpBot';

interface ChatMessage {
    id: number;
    role: 'user' | 'assistant';
    content: string;
}

interface HelpBotPanelProps {
    open: boolean;
    onClose: () => void;
    /** Positioning classes — the panel is fixed, so its wrapper decides where. */
    className?: string;
    /** Optional inline positioning (used when the launcher is dragged). */
    style?: React.CSSProperties;
}

/**
 * Render a chat message, turning internal Markdown links [text](/route) into
 * Inertia links. External links are already stripped server-side.
 */
function renderMessageContent(content: string, onClose: () => void): React.ReactNode {
    const parts = content.split(/(\[[^\]]+\]\(\/[^)]*\))/g);

    return parts.map((part, index) => {
        const match = part.match(/^\[([^\]]+)\]\((\/[^)]*)\)$/);

        if (match) {
            return (
                <Link
                    key={index}
                    href={match[2]}
                    onClick={onClose}
                    className="font-medium text-primary underline underline-offset-2"
                >
                    {match[1]}
                </Link>
            );
        }

        return <React.Fragment key={index}>{part}</React.Fragment>;
    });
}

/** Starter questions for the empty state; each sends on click. */
const STAFF_SUGGESTIONS = [
    'How do I create a new contract?',
    'How do I assign a plot?',
    'How do I run the occupancy report?',
];

const GUEST_SUGGESTIONS = [
    'What are the cemetery hours?',
    'How do I find a loved one on the map?',
    'How do I submit an inquiry?',
];

/**
 * Prior turns replayed with each question. The server re-caps to its own
 * configured limit, so this is a UI-side courtesy cap, not the security one.
 */
const REPLAYED_TURNS = 10;

/**
 * The Help Bot conversation window.
 *
 * Self-contained: it owns the thread, the draft and the request state, so
 * both launchers (the floating widget in the Cemetery Admin/Admin shells and the navbar
 * button in the Engineer header) render it without duplicating any logic.
 *
 * It stays mounted while closed — the thread survives open/close, matching
 * the engineer dock's "mounted and hidden with CSS" pattern — and only
 * focuses its input on the `open` transition, never on page load.
 */
export default function HelpBotPanel({ open, onClose, className = '', style }: HelpBotPanelProps) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [draft, setDraft] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const nextId = useRef(1);
    const listRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);

    const { props } = usePage();
    const user = (props as { auth?: { user?: { role?: string } | null } })?.auth?.user;
    const isGuest = !user || !['super_admin', 'cemetery_admin', 'engineer'].includes(user.role ?? '');

    // Follow the conversation as it grows — a new message and the typing
    // indicator both change the list height.
    useEffect(() => {
        const list = listRef.current;
        if (list) list.scrollTop = list.scrollHeight;
    }, [messages, busy]);

    useEffect(() => {
        if (open) inputRef.current?.focus();
    }, [open]);

    // Escape closes, same contract as the header popovers.
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open, onClose]);

    const send = async (text: string) => {
        const question = text.trim();
        if (!question || busy) return;

        setError(null);
        setDraft('');
        setBusy(true);

        // Snapshot the thread *before* the question is appended, so history
        // carries the prior turns only.
        const history: HelpBotTurn[] = messages
            .slice(-REPLAYED_TURNS)
            .map((message) => ({ role: message.role, content: message.content }));

        setMessages((prev) => [
            ...prev,
            { id: nextId.current++, role: 'user', content: question },
        ]);

        const result = await askHelpBot(question, history);

        setBusy(false);

        if (result.kind === 'ok') {
            setMessages((prev) => [
                ...prev,
                { id: nextId.current++, role: 'assistant', content: result.reply },
            ]);
        } else {
            // The question stays in the thread; only the answer is lost.
            setError(result.message);
            inputRef.current?.focus();
        }
    };

    return (
        <div
            id="help-bot-panel"
            role="dialog"
            aria-label="Help Bot"
            style={style}
            className={`z-[55] h-[min(30rem,calc(100dvh-14rem))] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl ${
                open ? 'flex' : 'hidden'
            } ${className}`}
        >
            <div className="flex items-center gap-2.5 border-b border-border bg-primary px-4 py-3 text-primary-fg">
                {/* The same mascot the two launchers show. The gold ring keeps
                    the accent the old icon circle carried against the navy
                    header. alt="" — the title beside it names the bot. */}
                <img
                    src="/images/mummy-bot.png"
                    alt=""
                    className="h-9 w-9 shrink-0 rounded-full object-cover ring-2 ring-secondary/40"
                />
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold leading-tight">Help Bot</p>
                    <p className="text-[11px] leading-tight text-primary-fg/70">
                        {isGuest ? 'Ask about our cemetery services' : 'Answers from the User Guide'}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close Help Bot"
                    title="Close"
                    className="cursor-pointer rounded-md p-1.5 text-primary-fg/70 hover:bg-primary-fg/10 hover:text-primary-fg"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            <div
                ref={listRef}
                role="log"
                aria-live="polite"
                aria-label="Help Bot conversation"
                className="flex-1 space-y-2.5 overflow-y-auto p-3"
            >
                {messages.length === 0 && (
                    <div className="space-y-2.5">
                        <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-3 py-2 text-xs text-foreground">
                            {isGuest
                                ? 'Hi! I can help you with cemetery hours, locating a loved one, and submitting inquiries. What do you need help with?'
                                : 'Hi! I can explain how to use the system — contracts, plots, burials, reports and more. What do you need help with?'}
                        </div>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-fg">
                            Try asking
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            {(isGuest ? GUEST_SUGGESTIONS : STAFF_SUGGESTIONS).map((suggestion) => (
                                <button
                                    key={suggestion}
                                    type="button"
                                    onClick={() => void send(suggestion)}
                                    disabled={busy}
                                    className="cursor-pointer rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-muted-fg transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {suggestion}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {messages.map((message) =>
                    message.role === 'user' ? (
                        <div
                            key={message.id}
                            className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-xs text-primary-fg"
                        >
                            {renderMessageContent(message.content, onClose)}
                        </div>
                    ) : (
                        <div
                            key={message.id}
                            className="mr-auto max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm bg-muted px-3 py-2 text-xs text-foreground"
                        >
                            {renderMessageContent(message.content, onClose)}
                        </div>
                    ),
                )}

                {busy && (
                    <div
                        aria-label="Help Bot is thinking"
                        className="mr-auto flex items-center gap-1.5 rounded-2xl rounded-tl-sm bg-muted px-3 py-2 text-muted-fg"
                    >
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span className="text-[11px]">Checking the guide…</span>
                    </div>
                )}

                {error && (
                    <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
                        {error}
                    </div>
                )}
            </div>

            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    void send(draft);
                }}
                className="flex items-end gap-2 border-t border-border p-3"
            >
                <textarea
                    ref={inputRef}
                    rows={1}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                        // Enter sends; Shift+Enter is the newline the growing
                        // textarea exists for.
                        if (event.key === 'Enter' && !event.shiftKey) {
                            event.preventDefault();
                            void send(draft);
                        }
                    }}
                    placeholder={isGuest ? 'Ask about the cemetery…' : 'Ask about the system…'}
                    aria-label="Message the Help Bot"
                    className="max-h-24 min-h-9 flex-1 resize-none rounded-xl border border-border bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-fg focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <button
                    type="submit"
                    disabled={!draft.trim() || busy}
                    aria-label="Send message"
                    title="Send"
                    className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-primary text-primary-fg transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-40"
                >
                    {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                        <SendHorizontal className="h-4 w-4" />
                    )}
                </button>
            </form>
        </div>
    );
}
