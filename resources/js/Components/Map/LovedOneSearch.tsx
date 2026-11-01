import { ArrowRight, MapPin, Search } from 'lucide-react';
import { useEffect, useRef } from 'react';

/**
 * A deceased match, as produced by the page's own matcher.
 *
 * Generic over the extra fields the page's match type carries. The search only
 * reads the five fields below, but its select handler needs the whole match,
 * including the plot it belongs to, and that plot is what preserves the
 * cemetery: a deceased record has no cemetery of its own. Narrowing the prop
 * here would throw that away and force the page to look the match back up by
 * name, which is exactly the ambiguity the matcher's comment warns about.
 */
export interface LovedOneSuggestion {
    id: string;
    name: string;
    plotNumber: string;
    section: string;
    type?: 'deceased' | 'plot';
    dateStr?: string;
}

/** The page's match type, passed through untouched on selection. */
export type LovedOneSuggestionLike<T> = T & LovedOneSuggestion;

interface LovedOneSearchProps<T extends LovedOneSuggestion> {
    query: string;
    onQueryChange: (value: string) => void;
    onSubmit: (event: React.FormEvent) => void;
    suggestions: T[];
    isOpen: boolean;
    onOpen: () => void;
    /** Receives the original match object, not a narrowed copy. */
    onSelectSuggestion: (suggestion: T) => void;
    /** Transient confirmation message shown under the form. */
    feedback: string | null;
    /**
     * Called when a click lands outside the search. The page owns the open state
     * and the ref, because the same outside-click handling used to wrap both the
     * form and its dropdown.
     */
    onPointerOutside: () => void;
    className?: string;
    /**
     * True when the last lookup failed (network/server error) — shown
     * instead of the "no results" state, with a retry action. There is no
     * other fallback once the suggestion list depends on a server request:
     * an empty `suggestions` array must never be read as "no matches" when
     * it could just as easily mean "the request failed".
     */
    error?: boolean;
    onRetry?: () => void;
}

/**
 * "Find a loved one": the search a visitor uses to reach a grave.
 *
 * Moved to the top of the map from the bottom. At the bottom it had three
 * problems that all came from the same cause: it sat above the fixed bottom tab
 * bar, so its position was a guess about that bar's height; it was centred, so it
 * overlapped whatever the legend put in the top left; and its suggestions opened
 * upwards, which meant the first result was the furthest from the thumb that
 * opened it. At the top, below the header, all three resolve.
 *
 * The input is 16px rather than 14px on purpose. iOS Safari zooms the viewport
 * when a focused input computes to under 16px, and there is no way to opt out, so
 * a smaller field would zoom the map out from under the visitor as soon as they
 * started typing.
 */
function LovedOneSearch<T extends LovedOneSuggestion>({
    query,
    onQueryChange,
    onSubmit,
    suggestions,
    isOpen,
    onOpen,
    onSelectSuggestion,
    feedback,
    onPointerOutside,
    className = '',
    error = false,
    onRetry,
}: LovedOneSearchProps<T>) {
    const containerRef = useRef<HTMLDivElement>(null);

    // Only listen while the dropdown is open. With the dropdown closed there is
    // nothing for an outside click to dismiss, but the listener still fired and
    // dispatched a same-value setIsDropdownOpen(false) on the page. That update
    // bails out without changing any state, yet it still runs the page's render
    // function whenever another update lane is pending — React re-renders the
    // page, skips its children and shows up as a phantom re-render on every
    // pointerdown (e.g. each drag of the navigator sheet). Subscribing only when
    // open keeps outside clicks meaningful and mousedowns elsewhere silent.
    useEffect(() => {
        if (!isOpen) return;
        const onMouseDown = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                onPointerOutside();
            }
        };
        document.addEventListener('mousedown', onMouseDown);
        return () => document.removeEventListener('mousedown', onMouseDown);
    }, [isOpen, onPointerOutside]);

    return (
        <div ref={containerRef} className={`pointer-events-auto ${className}`}>
            <form
                onSubmit={onSubmit}
                className="w-full bg-white/95 backdrop-blur-md rounded-full px-2 py-2 flex items-center gap-2 shadow-2xl border border-slate-200/90"
            >
                <Search className="w-5 h-5 text-blue-800 ml-3 shrink-0" aria-hidden="true" />
                <input
                    type="text"
                    value={query}
                    onChange={(e) => {
                        onQueryChange(e.target.value);
                        onOpen();
                    }}
                    onFocus={onOpen}
                    placeholder="Find a loved one (e.g. Maria, Santos)..."
                    aria-label="Find a loved one"
                    className="w-full bg-transparent text-slate-900 placeholder-slate-500 text-base font-body focus:outline-none px-2 font-medium appearance-none border-none"
                />
                <button
                    type="submit"
                    aria-label="Search"
                    className="size-11 shrink-0 bg-blue-700 hover:bg-blue-800 text-white rounded-full flex items-center justify-center font-semibold shadow-md transition-transform hover:scale-105 cursor-pointer"
                >
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
            </form>

            {/* Opens downward now that the form is at the top. */}
            {isOpen && query.trim() !== '' && (
                <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-slate-200/90 rounded-2xl shadow-2xl z-50 overflow-y-auto max-h-[40dvh] divide-y divide-slate-100 text-left animate-fadeIn">
                    {error ? (
                        <div className="p-4 text-center text-xs text-slate-600 space-y-2">
                            <p>Search is temporarily unavailable. Please check your connection and try again.</p>
                            {onRetry && (
                                <button
                                    type="button"
                                    onClick={onRetry}
                                    className="font-bold text-blue-700 hover:text-blue-800 underline cursor-pointer"
                                >
                                    Retry search
                                </button>
                            )}
                        </div>
                    ) : suggestions.length > 0 ? (
                        suggestions.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => onSelectSuggestion(item)}
                                className="w-full px-4 py-3 hover:bg-blue-50/70 flex items-center justify-between transition-colors group cursor-pointer text-left"
                            >
                                <div className="min-w-0">
                                    <div className="text-xs font-bold text-slate-900 group-hover:text-blue-800 flex items-center gap-2">
                                        <span className="truncate">{item.name}</span>
                                        {item.type === 'deceased' && (
                                            <span className="text-[9px] bg-blue-100 text-blue-800 border border-blue-300 px-1.5 py-0.2 rounded font-semibold uppercase shrink-0">
                                                Deceased
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5 font-medium flex items-center gap-1">
                                        <MapPin
                                            className="w-3 h-3 text-blue-600 inline shrink-0"
                                            aria-hidden="true"
                                        />
                                        {/* Labelled from the plot's own record. This used to prefix every
                                            suggestion with a hardcoded "Himlayan Memorial
                                            Park", which named a cemetery that may not
                                            exist in the account at all. */}
                                        <span>
                                            Lot {item.plotNumber}
                                            {item.section ? ` • Section ${item.section}` : ''}
                                        </span>
                                        {item.dateStr && ` (${item.dateStr})`}
                                    </div>
                                </div>
                                <div className="flex items-center gap-1 text-xs font-semibold text-blue-700 group-hover:text-blue-800 shrink-0">
                                    <span>Locate on Map</span>
                                    <ArrowRight
                                        className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1"
                                        aria-hidden="true"
                                    />
                                </div>
                            </button>
                        ))
                    ) : (
                        <div className="p-4 text-center text-xs text-slate-500 italic">
                            No matching records found for "{query}". Try a first or last name like
                            "Maria" or "Santos".
                        </div>
                    )}
                </div>
            )}

            {/* Announced to screen readers only. A visible "Selected X at Lot
                Y… map zoomed" card used to sit here on every selection — the
                highlighted grave and the compact sheet now carry that
                confirmation visually, so a sighted visitor does not also get
                a floating banner repeating it. */}
            <div role="status" aria-live="polite" className="sr-only">
                {feedback}
            </div>
        </div>
    );
};

export default LovedOneSearch;