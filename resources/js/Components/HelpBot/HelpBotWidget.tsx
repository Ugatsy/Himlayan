import React, { useEffect, useRef, useState } from 'react';
import { usePage } from '@inertiajs/react';
import { motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import HelpBotPanel from '@/Components/HelpBot/HelpBotPanel';

/**
 * Floating Help Bot launcher for the Cemetery Admin and Admin shells.
 *
 * The mascot is draggable (Framer Motion) so a user can park it out of the
 * way of whatever they are working on; the chat panel repositions itself to
 * follow the launcher and never leaves the viewport. Dragging does not open
 * the chat — only a genuine click (no movement) does.
 *
 * Two layers keep the drag and the hover-bob independent: the outer element
 * carries the drag (position) and the inner element carries the bob (y) plus
 * the dark disc and the image, so the background follows the image as it
 * hovers instead of staying put.
 *
 * `bottom-24` clears the fixed bottom navigation bar those shells render
 * below `lg` (plus its safe-area padding); at `lg` and above there is no bar,
 * so the button drops to `bottom-6`. The panel parks directly above the
 * button at both sizes until it is dragged.
 *
 * The Engineer header does not use this — its workspace's bottom-right corner
 * is the map control stack, so it mounts HelpBotHeaderButton instead.
 */
// Guard against duplicate mounts (e.g. cached layouts) so only one floating
// launcher is ever rendered at a time.
let helpBotMountCount = 0;

export default function HelpBotWidget() {
    const [open, setOpen] = useState(false);
    const [hovering, setHovering] = useState(false);
    const [panelPos, setPanelPos] = useState<{ left: number; top: number } | null>(null);
    const [isPrimary, setIsPrimary] = useState(false);

    const { props } = usePage();
    const user = (props as { auth?: { user?: { role?: string } | null } })?.auth?.user;
    const isGuest = !user || !['super_admin', 'cemetery_admin', 'engineer'].includes(user.role ?? '');

    const wrapperRef = useRef<HTMLDivElement>(null);
    const constraintsRef = useRef<HTMLDivElement>(null);
    const hasDragged = useRef(false);

    const reduceMotion = useReducedMotion();

    useEffect(() => {
        if (helpBotMountCount > 0) {
            setIsPrimary(false);
            return;
        }
        helpBotMountCount += 1;
        setIsPrimary(true);
        return () => {
            helpBotMountCount = Math.max(0, helpBotMountCount - 1);
        };
    }, []);

    // Keep the panel glued to the launcher (and on-screen) whenever it opens
    // or the window resizes. The first positioning happens on the next frame
    // so the launcher's rect is already laid out.
    useEffect(() => {
        if (!open) return;

        const reposition = () => {
            const wrapper = wrapperRef.current;
            if (!wrapper) return;
            const rect = wrapper.getBoundingClientRect();
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;
            const panelWidth = Math.min(352, viewportWidth - 32);
            const panelHeight = Math.min(480, viewportHeight - 224);
            const margin = 8;

            // Prefer the panel above the launcher, right-aligned with it.
            let left = rect.right - panelWidth;
            let top = rect.top - panelHeight - margin;

            // Not enough room above? Drop below instead.
            if (top < margin) {
                top = rect.bottom + margin;
            }

            left = Math.max(margin, Math.min(left, viewportWidth - panelWidth - margin));
            top = Math.max(margin, Math.min(top, viewportHeight - panelHeight - margin));

            setPanelPos({ left, top });
        };

        const frame = requestAnimationFrame(reposition);
        window.addEventListener('resize', reposition);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('resize', reposition);
        };
    }, [open]);

    if (!isPrimary) return null;
    if (isGuest) return null;

    const repositionOnDragEnd = () => {
        if (!open) return;
        requestAnimationFrame(() => {
            const wrapper = wrapperRef.current;
            if (!wrapper) return;
            const rect = wrapper.getBoundingClientRect();
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;
            const panelWidth = Math.min(352, viewportWidth - 32);
            const panelHeight = Math.min(480, viewportHeight - 224);
            const margin = 8;

            let left = rect.right - panelWidth;
            let top = rect.top - panelHeight - margin;
            if (top < margin) top = rect.bottom + margin;
            left = Math.max(margin, Math.min(left, viewportWidth - panelWidth - margin));
            top = Math.max(margin, Math.min(top, viewportHeight - panelHeight - margin));

            setPanelPos({ left, top });
        });
    };

    return (
        <>
            {/* Full-viewport drag boundary so the launcher can never leave
                the screen. pointer-events-none keeps it out of the hit test. */}
            <div
                ref={constraintsRef}
                className="pointer-events-none fixed inset-0 z-[56]"
                aria-hidden="true"
            />

            <HelpBotPanel
                open={open}
                onClose={() => setOpen(false)}
                style={panelPos ? { left: panelPos.left, top: panelPos.top } : undefined}
                className={
                    panelPos
                        ? 'fixed z-[55] h-[min(30rem,calc(100dvh-14rem))] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl'
                        : 'fixed bottom-40 right-4 z-[55] h-[min(30rem,calc(100dvh-14rem))] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl lg:bottom-24 lg:right-6'
                }
            />

            <motion.div
                ref={wrapperRef}
                drag
                dragConstraints={constraintsRef}
                dragElastic={0.1}
                dragMomentum={false}
                onDragStart={(event) => {
                    event.preventDefault();
                }}
                onPointerDown={() => {
                    hasDragged.current = false;
                }}
                onDrag={() => {
                    hasDragged.current = true;
                }}
                onDragEnd={repositionOnDragEnd}
                className="fixed bottom-24 right-4 z-[56] cursor-grab lg:bottom-6 lg:right-6 active:cursor-grabbing"
            >
                <motion.button
                    type="button"
                    onClick={() => {
                        if (hasDragged.current) {
                            hasDragged.current = false;
                            return;
                        }
                        setOpen((previous) => !previous);
                    }}
                    whileHover={{ scale: 1.05 }}
                    whileDrag={{ scale: 1.1 }}
                    animate={reduceMotion || hovering ? {} : { y: [0, -10, 0] }}
                    transition={{ repeat: Infinity, duration: 3, ease: 'easeInOut' }}
                    onMouseEnter={() => setHovering(true)}
                    onMouseLeave={() => setHovering(false)}
                    draggable={false}
                    aria-label={open ? 'Close Help Bot' : 'Open Help Bot'}
                    aria-expanded={open}
                    aria-controls="help-bot-panel"
                    title="Help Bot"
                    className="flex h-14 w-14 items-center justify-center rounded-full bg-primary p-1 text-primary-fg shadow-lg transition-colors hover:bg-primary-dark"
                >
                    {open ? (
                        <X className="h-5 w-5" />
                    ) : (
                        <img
                            src="/images/mummy-bot.png"
                            alt=""
                            draggable={false}
                            className="pointer-events-none h-full w-full rounded-full object-cover"
                        />
                    )}
                </motion.button>
            </motion.div>
        </>
    );
}
