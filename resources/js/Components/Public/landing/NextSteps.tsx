import React from 'react';
import { router } from '@inertiajs/react';
import { BlurText } from '@/Components/Public/BlurText';
import cemeteryMemorialBgImg from '@/assets/images/cemetery_memorial_bg_1784966447707.jpg';

interface NextStepsProps {
    mapEnabled: boolean;
    inquiryEnabled: boolean;
    inquirerFormEnabled: boolean;
}

/**
 * The closing call to action over a blurred cemetery photograph.
 *
 * Every button is gated on its own feature flag, so disabling a tool removes
 * its button rather than leaving a link to a 404.
 *
 * A second, narrower "Ready to take the next step?" card used to follow this
 * section and repeat two of these three buttons. It was removed; this row is
 * now the page's only closing call to action.
 */
export const NextSteps: React.FC<NextStepsProps> = ({
    mapEnabled,
    inquiryEnabled,
    inquirerFormEnabled,
}) => (
    <section className="relative overflow-hidden bg-navy py-24 text-center text-navy-fg">
        <img
            src={cemeteryMemorialBgImg}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="absolute inset-0 h-full w-full scale-105 object-cover opacity-45 blur-md"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-navy/85 via-navy/70 to-navy/90" />

        <div className="relative z-10 mx-auto max-w-4xl px-4">
            <span className="mb-4 inline-block rounded-full border border-gold/40 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.2em] text-gold">
                Why Himlayan
            </span>
            <BlurText
                text="Built to Serve Families & Community"
                className="font-heading text-3xl font-bold italic text-navy-fg sm:text-5xl"
            />
            <p className="mx-auto mb-10 mt-5 max-w-2xl text-sm text-navy-fg/75 sm:text-base">
                One record per lot and per contract, so the availability you read on the map is
                the availability the office holds.
            </p>

            <div className="flex flex-wrap justify-center gap-4">
                {mapEnabled && (
                    <button
                        type="button"
                        onClick={() => router.visit('/map')}
                        className="cursor-pointer rounded-full bg-gold px-8 py-4 text-sm font-bold text-navy shadow-lg transition-transform hover:scale-105"
                    >
                        Browse the Memorial Map
                    </button>
                )}
                {inquirerFormEnabled && (
                    <button
                        type="button"
                        onClick={() => router.visit('/inquirer-form')}
                        className="cursor-pointer rounded-full border border-gold/40 bg-navy/70 px-8 py-4 text-sm font-bold text-navy-fg backdrop-blur-md transition-colors hover:bg-navy-soft"
                    >
                        Start an Inquirer Form
                    </button>
                )}
                {inquiryEnabled && (
                    <button
                        type="button"
                        onClick={() => router.visit('/inquiry')}
                        className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-8 py-4 text-sm font-bold text-navy-fg backdrop-blur-md transition-colors hover:bg-white/20"
                    >
                        Submit an Inquiry
                    </button>
                )}
            </div>
        </div>
    </section>
);

export default NextSteps;