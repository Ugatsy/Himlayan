import React, { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, MapPin, Search } from 'lucide-react';

export interface LovedOneSuggestion {
    id: string;
    name: string;
    plotNumber: string;
    section: string;
}

interface HeroSearchProps {
    query: string;
    onQueryChange: (value: string) => void
    suggestions: LovedOneSuggestion[];
    onSelect: (name: string) => void;
    onSubmit: (event: React.FormEvent) => void;
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
}

/**
 * The "Find a loved one" pill on the landing hero, with the name auto-suggest.
 *
 * Suggestions come from the deceased records already loaded by the page (each
 * plot's occupying contracts), so the list is always real records — a name that
 * is not interred simply produces the empty state rather than a guess.
 */
export const HeroSearch: React.FC<HeroSearchProps> = ({
    query,
    onQueryChange,
    suggestions,
    onSelect,
    onSubmit,
    isOpen,
    onOpenChange,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target as Node)
            ) {
                onOpenChange(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [onOpenChange]);

    const showSuggestions = isOpen && query.trim() !== '';

    return (
        <div ref={containerRef} className="relative mb-8 w-full max-w-xl">
            <motion.form
                onSubmit={onSubmit}
                initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                animate={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.7 }}
                className="flex w-full items-center gap-2 rounded-full border border-white/40 bg-parchment-card/95 p-1.5 shadow-2xl backdrop-blur-md"
            >
                <Search className="ml-3 h-5 w-5 shrink-0 text-navy" />
                <input
                    type="text"
                    value={query}
                    onChange={(event) => {
                        onQueryChange(event.target.value);
                        onOpenChange(true);
                    }}
                    onFocus={() => onOpenChange(true)}
                    placeholder="Find a loved one (e.g. Maria, Santos)…"
                    aria-label="Find a loved one"
                    className="min-w-0 flex-1 appearance-none border-none bg-transparent px-2 font-body text-sm font-medium text-ink placeholder:text-ink-muted/70 focus:outline-none"
                />
                <button
                    type="submit"
                    aria-label="Search"
                    className="shrink-0 cursor-pointer rounded-full bg-navy px-5 py-3 text-xs font-bold text-parchment-card shadow-md transition hover:bg-navy-soft"
                >
                    Search
                </button>
            </motion.form>

            {showSuggestions && (
                <div className="animate-fadeIn absolute left-0 right-0 top-full z-50 mt-2 max-h-64 divide-y divide-parchment-line overflow-y-auto rounded-2xl border border-parchment-line bg-parchment-card text-left shadow-2xl">
                    {suggestions.length > 0 ? (
                        suggestions.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => onSelect(item.name)}
                                className="group flex w-full cursor-pointer items-center justify-between px-4 py-3 transition-colors hover:bg-parchment"
                            >
                                <div>
                                    <div className="flex items-center gap-2 text-xs font-bold text-ink group-hover:text-navy">
                                        <span>{item.name}</span>
                                        <span className="rounded border border-gold/40 bg-parchment px-1.5 py-0.5 text-[9px] font-semibold uppercase text-gold-deep">
                                            Deceased
                                        </span>
                                    </div>
                                    <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                                        <MapPin className="inline h-3 w-3 shrink-0 text-gold-deep" />
                                        <span>
                                            Lot {item.plotNumber}
                                            {item.section ? ` • Section ${item.section}` : ''}
                                        </span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-1 text-xs font-semibold text-navy group-hover:text-navy-soft">
                                    <span>Locate on Map</span>
                                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                                </div>
                            </button>
                        ))
                    ) : (
                        <p className="p-4 text-center text-xs italic text-ink-muted">
                            No matching records found for &ldquo;{query}&rdquo;. Try a first or last
                            name like &ldquo;Maria&rdquo; or &ldquo;Santos&rdquo;.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
};

export default HeroSearch;