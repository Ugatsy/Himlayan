import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

/** One row of the legend: a swatch and the thing it stands for. */
export interface LegendEntry {
    label: string;
    swatch: React.ReactNode;
}

interface LegendChipProps {
    items: LegendEntry[];
    /**
     * Extra classes for the wrapper that holds both the chip and the popover.
     *
     * The popover has to be a child of the same positioned element as the chip
     * for `top-full` to mean anything, so position is the caller's decision: the
     * public map needs it below the search bar and the RCC embed needs it below
     * its own cemetery navigator.
     */
    className?: string;
    /** Controlled open state, so the page can collapse the legend when it opens something else. */
    defaultOpen?: boolean;
}

/**
 * The map legend, collapsed to a chip until it is asked for.
 *
 * The legend used to be a permanently expanded strip across the top left of the
 * map. That worked on a desktop with a wide panel, but it competed with the
 * search bar for the same corner and had to be shrunk on a phone, at which point
 * the swatches were too small to tell apart. Collapsing it fixes both: a chip is
 * small enough to sit under the search bar on any screen, and the popover opens
 * over the map rather than displacing anything.
 *
 * The swatches are passed in rather than derived here, because they are the map's
 * real marker colours and the set is already declared once on the page alongside
 * the icon factory. Duplicating the colours in a second place is exactly how a
 * legend drifts out of step with what it describes.
 */
const LegendChip: React.FC<LegendChipProps> = ({ items, className = '', defaultOpen = false }) => {
    const [open, setOpen] = useState(defaultOpen);
    const panelId = useId();
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;

        const onPointerDown = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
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
        <div
            ref={containerRef}
            className={`pointer-events-auto flex flex-col items-start ${className}`}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
        >
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                aria-controls={panelId}
                className="min-h-[44px] rounded-full bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-lg px-3 flex items-center gap-1.5 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Legend
                </span>
                {open ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                )}
            </button>

            {open && (
                <div
                    id={panelId}
                    role="group"
                    aria-label="Map legend"
                    className="absolute top-full mt-2 rounded-2xl bg-white/98 backdrop-blur-md border border-slate-200/90 shadow-xl p-3 flex flex-col gap-2 w-max max-w-[min(16rem,calc(100vw-1.5rem))]"
                >
                    {items.map((item) => (
                        <span key={item.label} className="flex items-center gap-1.5">
                            {item.swatch}
                            <span className="text-[10px] font-medium text-slate-700 whitespace-nowrap">
                                {item.label}
                            </span>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
};

export default LegendChip;