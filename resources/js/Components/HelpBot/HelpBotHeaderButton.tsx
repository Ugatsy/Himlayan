import React, { useEffect, useRef, useState } from 'react';
import HelpBotPanel from '@/Components/HelpBot/HelpBotPanel';

interface HelpBotHeaderButtonProps {
    /** Pass the shell's icon-button idle classes so it matches its siblings. */
    iconClassName?: string;
}

/**
 * Navbar-mounted Help Bot trigger for the Engineer header.
 *
 * The panel drops below the fixed header on the right instead of floating
 * bottom-right: on the workspace the bottom-right corner is the map control
 * stack (MapStatusBar) and the bottom-centre is the drawing toolbar, so a
 * floating button there would sit on live controls — the shell owns those
 * offsets, and this stays inside the header's own popover layer instead.
 *
 * Positioned against the trigger (like the bell and download popovers), not
 * the viewport, so it aligns with the icon column at every width.
 */
export default function HelpBotHeaderButton({ iconClassName = '' }: HelpBotHeaderButtonProps) {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    // Outside click and Escape close the panel — same contract as the other
    // header popovers, but self-contained because this component owns both
    // the trigger and the panel.
    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    return (
        <div className="relative" ref={rootRef}>
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-label="Help Bot"
                aria-expanded={open}
                aria-controls="help-bot-panel"
                title="Help Bot"
                className={`cursor-pointer rounded-full border border-transparent p-1 transition-all ${iconClassName}`}
            >
                {/* Same mascot as the floating launcher, sized to sit beside
                    the 16px header icons without breaking their row rhythm.
                    alt="" — the button's aria-label carries the meaning. */}
                <img
                    src="/images/mummy-bot.png"
                    alt=""
                    className="h-7 w-7 rounded-full object-cover"
                />
            </button>
            <HelpBotPanel
                open={open}
                onClose={() => setOpen(false)}
                className="absolute right-0 top-12"
            />
        </div>
    );
}
