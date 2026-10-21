import React, { useState } from 'react';
import { X } from 'lucide-react';
import HelpBotPanel from '@/Components/HelpBot/HelpBotPanel';

/**
 * Floating Help Bot launcher for the RCC and Admin shells.
 *
 * `bottom-24` clears the fixed bottom navigation bar those shells render
 * below `lg` (plus its safe-area padding); at `lg` and above there is no bar,
 * so the button drops to `bottom-6`. The panel parks directly above the
 * button at both sizes.
 *
 * The Engineer header does not use this — its workspace's bottom-right corner
 * is the map control stack, so it mounts HelpBotHeaderButton instead.
 */
export default function HelpBotWidget() {
    const [open, setOpen] = useState(false);

    return (
        <>
            <HelpBotPanel
                open={open}
                onClose={() => setOpen(false)}
                className="fixed bottom-40 right-4 lg:bottom-24 lg:right-6"
            />
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-label={open ? 'Close Help Bot' : 'Open Help Bot'}
                aria-expanded={open}
                aria-controls="help-bot-panel"
                title="Help Bot"
                className="fixed bottom-24 right-4 z-[56] flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-primary p-1 text-primary-fg shadow-lg transition-colors hover:bg-primary-dark lg:bottom-6 lg:right-6"
            >
                {open ? (
                    <X className="h-5 w-5" />
                ) : (
                    /* The mascot, bobbing: float-bot moves the disc while its
                       drop-shadow tightens, so it hovers instead of sliding.
                       alt="" — the button's aria-label carries the meaning. */
                    <img
                        src="/images/mummy-bot.png"
                        alt=""
                        className="animate-float-bot h-full w-full rounded-full object-cover"
                    />
                )}
            </button>
        </>
    );
}
