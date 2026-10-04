import React from 'react';
import { router } from '@inertiajs/react';
import { motion } from 'motion/react';
import { ClipboardList, MapPin } from 'lucide-react';
import { BlurText } from '@/Components/Public/BlurText';
import { HeroSearch, type LovedOneSuggestion } from './HeroSearch';

import municipalHallImg from '@/assets/images/Solano_Municipal_Hall.jpg';
import himlayanLogoImg from '@/assets/images/himlayan.png';

interface HeroProps {
    query: string;
    onQueryChange: (value: string) => void;
    suggestions: LovedOneSuggestion[];
    onSelect: (name: string) => void;
    onSubmit: (event: React.FormEvent) => void;
    isSuggestionOpen: boolean;
    onSuggestionOpenChange: (open: boolean) => void;
    inquirerFormEnabled: boolean;
}

/**
 * The landing hero.
 *
 * Backdrop is the Solano Municipal Hall under a navy wash with a radial
 * vignette, so the hall reads as the seat of government behind the portal
 * rather than competing with the type.
 *
 * The Himlayan wordmark is a transparent PNG, so it sits straight on the
 * backdrop — no card. It is near-black with gold flourishes, which would vanish
 * on navy, so it is knocked to white with `brightness-0 invert` (the same
 * treatment the dashboard sidebars already use) rather than being boxed in a
 * light panel.
 *
 * Reveal order — logo, then subhead, then the search pill, then the shortcuts,
 * then the trust bar — is staggered so the page assembles itself once on load.
 */
export const Hero: React.FC<HeroProps> = ({
    query,
    onQueryChange,
    suggestions,
    onSelect,
    onSubmit,
    isSuggestionOpen,
    onSuggestionOpenChange,
    inquirerFormEnabled,
}) => (
    <section className="relative flex min-h-[100svh] w-full items-center justify-center overflow-hidden bg-navy pt-24">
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

        <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-col items-center px-5 text-center">
            <motion.img
                initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                animate={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.2 }}
                src={himlayanLogoImg}
                alt="Himlayan"
                className="mb-6 h-24 w-auto brightness-0 invert drop-shadow-[0_4px_18px_rgba(0,0,0,0.55)] sm:h-28"
            />

            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.3em] text-gold">
                Solano Public Cemetery Portal
            </p>

            <BlurText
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
                initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                animate={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.9 }}
                className="mb-10 flex flex-wrap justify-center gap-3"
            >
                <button
                    type="button"
                    onClick={() => router.visit('/map')}
                    className="flex cursor-pointer items-center gap-2 rounded-full border border-white/25 bg-navy/70 px-5 py-2.5 text-xs font-semibold text-navy-fg shadow-lg backdrop-blur-md transition-all hover:scale-105 hover:bg-navy-soft/80"
                >
                    <MapPin className="h-3.5 w-3.5 text-gold" />
                    <span>View Interactive Map</span>
                </button>
                {inquirerFormEnabled && (
                    <button
                        type="button"
                        onClick={() => router.visit('/inquirer-form')}
                        className="flex cursor-pointer items-center gap-2 rounded-full border border-white/25 bg-navy/70 px-5 py-2.5 text-xs font-semibold text-navy-fg shadow-lg backdrop-blur-md transition-all hover:scale-105 hover:bg-navy-soft/80"
                    >
                        <ClipboardList className="h-3.5 w-3.5 text-gold" />
                        <span>Start an Inquirer Form</span>
                    </button>
                )}
            </motion.div>

            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 1, delay: 1.1 }}
            >
                <span className="rounded-full border border-white/15 bg-navy-deep/70 px-6 py-2.5 text-[11px] font-bold uppercase tracking-[0.25em] text-gold-soft shadow-xl backdrop-blur-md">
                    Serving Families with Integrity &amp; Dignity
                </span>
            </motion.div>
        </div>
    </section>
);

export default Hero;