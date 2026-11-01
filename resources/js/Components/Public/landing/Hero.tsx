import React from 'react';
import { motion } from 'motion/react';
import { BlurText } from '@/Components/Public/BlurText';
import { HimlayanMark } from '@/Components/Brand/HimlayanMark';
import { HeroSearch, type LovedOneSuggestion } from './HeroSearch';

import municipalHallImg from '@/assets/images/Solano_Municipal_Hall.jpg';

interface HeroProps {
    children?: React.ReactNode;
    query: string;
    onQueryChange: (value: string) => void;
    suggestions: LovedOneSuggestion[];
    onSelect: (name: string) => void;
    onSubmit: (event: React.FormEvent) => void;
    isSuggestionOpen: boolean;
    onSuggestionOpenChange: (open: boolean) => void;
}

/**
 * The landing hero.
 *
 * Backdrop is the Solano Municipal Hall under a navy wash with a radial
 * vignette, so the hall reads as the seat of government behind the portal
 * rather than competing with the type.
 *
 * The centred mark is the Himlayan logo, drawn through `HimlayanMark` so the
 * transparent padding of the source PNG is cropped away and the visible
 * artwork — not the 500×500 canvas — is what the height means. It is the
 * dominant element of the hero: `HimlayanMark` takes a pixel height, so the
 * responsive sizes come from `zoom`, which (unlike `scale`) resizes the
 * layout box as well as the paint, keeping the mark centred and keeping the
 * honest box height at every breakpoint instead of leaving a gap under a
 * shrunken logo.
 *
 * Reveal order — logo, then subhead, then the search pill, then the trust bar —
 * is staggered so the page assembles itself once on load. Both section links
 * that used to sit under the search were removed; the navbar and the footer
 * still reach the map and the inquirer form.
 */
export const Hero: React.FC<HeroProps> = ({
    children,
    query,
    onQueryChange,
    suggestions,
    onSelect,
    onSubmit,
    isSuggestionOpen,
    onSuggestionOpenChange,
}) => (
    <section className="relative flex min-h-[100svh] w-full items-center justify-center overflow-hidden bg-navy pb-10 pt-24">
        <img
            src={municipalHallImg}
            alt="Solano Municipal Hall"
            className="absolute inset-0 h-full w-full scale-110 object-cover object-center"
            style={{
                filter:
                    'saturate(0.75) contrast(1.05) brightness(0.8) sepia(0.15) blur(1.5px)',
            }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-navy/75 via-navy/45 to-navy" />
        <div
            className="absolute inset-0"
            style={{
                background:
                    'radial-gradient(ellipse at center, transparent 30%, color-mix(in oklab, var(--color-navy) 70%, transparent) 100%)',
            }}
        />

        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col items-center px-5 text-center">
            <motion.div
                initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                animate={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.2 }}
                // 280px of visible artwork: ~400px wide on desktop, ~248px on a
                // phone once the 0.62 zoom is applied. The drop shadow sits on
                // the mark itself, never on this wrapper — `motion` writes an
                // inline `filter` here as it animates, which would win over any
                // filter utility on the same element.
                className="mb-5 [zoom:0.62] sm:mb-6 sm:[zoom:0.82] md:[zoom:1]"
            >
                <HimlayanMark
                    height={280}
                    alt="Himlayan Memorial Park logo"
                    className="drop-shadow-[0_8px_40px_rgba(0,0,0,0.55)]"
                />
            </motion.div>

            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.3em] text-gold">
                Municipality of Solano
            </p>

            <BlurText
                as="h1"
                text="Honoring Lives, Preserving Memories"
                delay={0.3}
                className="font-heading text-4xl font-bold italic leading-[1.08] text-navy-fg drop-shadow-2xl sm:text-6xl"
            />

            <motion.p
                initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                animate={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.5 }}
                className="mx-auto mb-8 mt-5 max-w-xl text-sm font-medium leading-relaxed text-navy-fg/80 drop-shadow sm:text-base"
            >
                Browse available memorial lots, get walking directions, locate a loved one on the
                map, and submit burial inquiries — with dignity.
            </motion.p>

            <HeroSearch
                query={query}
                onQueryChange={onQueryChange}
                suggestions={suggestions}
                onSelect={onSelect}
                onSubmit={onSubmit}
                isOpen={isSuggestionOpen}
                onOpenChange={onSuggestionOpenChange}
            />

            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 1, delay: 1.1 }}
                className="w-full max-w-sm sm:max-w-none"
            >
                {/* Below sm this string is ~44 glyphs; at the desktop tracking
                    it cannot fit a phone and used to overflow the pill. Full
                    width with tighter tracking lets it wrap to two centred
                    lines, and the corner radius softens so a two-line pill does
                    not read as a lozenge. */}
                <span className="block w-full rounded-2xl border border-white/15 bg-navy-deep/70 px-5 py-2.5 text-center text-[10px] font-bold uppercase leading-relaxed tracking-[0.12em] text-gold-soft shadow-xl backdrop-blur-md sm:w-auto sm:rounded-full sm:px-6 sm:text-[11px] sm:tracking-[0.25em]">
                    Serving Families with Integrity &amp; Dignity
                </span>
            </motion.div>
            {children}
        </div>
    </section>
);

export default Hero;