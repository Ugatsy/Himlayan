import React from 'react';
import { BlurText } from '@/Components/Public/BlurText';

interface SectionHeadingProps {
    eyebrow: string;
    title: string;
    blurb?: string;
    /** `onNavy` for the sections that sit on the navy background. */
    tone?: 'parchment' | 'navy';
    delay?: number;
    /** Heading level. `h2` for a section under the page `h1`; pass `h3` when nested. */
    as?: 'h2' | 'h3';
}

/**
 * The badge + blurred-reveal heading + optional blurb that opens every landing
 * section. Centralised so the rhythm (tracking, scale, spacing) is identical
 * down the page instead of drifting section to section.
 *
 * `as` matters for more than styling: the reveal splits the title into
 * per-word `<span>`s, so without a real heading element the whole page would
 * have no `<h1>` at all and every section title would read as body copy to a
 * screen reader and a crawler.
 */
export const SectionHeading: React.FC<SectionHeadingProps> = ({
    eyebrow,
    title,
    blurb,
    tone = 'parchment',
    delay = 0,
    as = 'h2',
}) => {
    const isNavy = tone === 'navy';

    return (
        <div className="mx-auto mb-12 max-w-3xl text-center">
            <span
                className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-bold uppercase tracking-[0.2em] ${
                    isNavy
                        ? 'border-gold/40 bg-navy-deep text-gold'
                        : 'border-parchment-line bg-parchment-card text-gold-deep'
                }`}
            >
                {eyebrow}
            </span>
            <BlurText
                as={as}
                text={title}
                delay={delay}
                className={`mt-5 font-heading text-3xl font-bold italic leading-tight sm:text-5xl ${
                    isNavy ? 'text-navy-fg' : 'text-ink'
                }`}
            />
            {blurb && (
                <p
                    className={`mt-5 text-sm leading-relaxed sm:text-base ${
                        isNavy ? 'text-navy-fg/70' : 'text-ink-muted'
                    }`}
                >
                    {blurb}
                </p>
            )}
        </div>
    );
};

export default SectionHeading;