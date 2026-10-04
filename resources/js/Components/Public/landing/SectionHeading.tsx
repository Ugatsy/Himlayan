import React from 'react';
import { BlurText } from '@/Components/Public/BlurText';

interface SectionHeadingProps {
    eyebrow: string;
    title: string;
    blurb?: string;
    /** `onNavy` for the sections that sit on the navy background. */
    tone?: 'parchment' | 'navy';
    delay?: number;
}

/**
 * The badge + blurred-reveal heading + optional blurb that opens every landing
 * section. Centralised so the rhythm (tracking, scale, spacing) is identical
 * down the page instead of drifting section to section.
 */
export const SectionHeading: React.FC<SectionHeadingProps> = ({
    eyebrow,
    title,
    blurb,
    tone = 'parchment',
    delay = 0,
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
                text={title}
                delay={delay}
                className={`mt-5 font-heading text-3xl font-bold italic leading-tight sm:text-5xl ${
                    isNavy ? 'text-navy-fg' : 'text-ink'
                }`}
            />
            {blurb && (
                <p
                    className={`mt-4 text-sm leading-relaxed sm:text-base ${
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