import React from 'react';
import { router } from '@inertiajs/react';
import { motion } from 'motion/react';
import { BlurText } from '@/Components/Public/BlurText';
import cemeteryMemorialBgImg from '@/assets/images/cemetery_memorial_bg_1784966447707.jpg';

interface NextStepsProps {
    mapEnabled: boolean;
    inquiryEnabled: boolean;
    inquirerFormEnabled: boolean;
}

/**
 * The closing call to action over a blurred cemetery photograph, plus the
 * narrower "next step" card that tells a visitor which form to actually use.
 *
 * Every button is gated on its own feature flag, so disabling the inquiry tool
 * removes the button rather than leaving a link to a 404.
 */
export const NextSteps: React.FC<NextStepsProps> = ({
    mapEnabled,
    inquiryEnabled,
    inquirerFormEnabled,
}) => (
    <>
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

        {(inquirerFormEnabled || inquiryEnabled) && (
            <section className="bg-parchment py-20">
                <motion.div
                    initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                    whileInView={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{ duration: 0.8 }}
                    className="relative mx-auto max-w-4xl overflow-hidden rounded-3xl bg-navy px-6 py-10 text-center shadow-2xl sm:px-12"
                >
                    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-navy-soft/40 blur-3xl" />
                        <div className="absolute -bottom-16 -left-16 h-48 w-48 rounded-full bg-gold/15 blur-2xl" />
                    </div>

                    <div className="relative z-10">
                        <h2 className="font-heading text-2xl font-bold italic text-navy-fg sm:text-4xl">
                            Ready to take the next step?
                        </h2>
                        <p className="mx-auto mb-8 mt-4 max-w-2xl text-sm text-navy-fg/75 sm:text-base">
                            Start with the Inquirer Form for a burial request — it computes the current
                            ordinance fee and assigns you a reference ID. Use the inquiry form if you
                            only want to ask about a specific lot.
                        </p>

                        <div className="mx-auto flex max-w-lg flex-col gap-3 sm:flex-row">
                            {inquirerFormEnabled && (
                                <button
                                    type="button"
                                    onClick={() => router.visit('/inquirer-form')}
                                    className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-gold px-6 py-4 text-sm font-bold text-navy transition-colors hover:bg-gold-soft"
                                >
                                    <span>Start an Inquirer Form</span>
                                </button>
                            )}
                            {inquiryEnabled && (
                                <button
                                    type="button"
                                    onClick={() => router.visit('/inquiry')}
                                    className={`flex cursor-pointer items-center justify-center gap-2 rounded-full border px-6 py-4 text-sm font-bold transition-colors ${
                                        inquirerFormEnabled
                                            ? 'border-white/20 bg-white/10 text-navy-fg hover:bg-white/20'
                                            : 'flex-1 bg-gold text-navy hover:bg-gold-soft'
                                    }`}
                                >
                                    <span>Ask an Inquiry</span>
                                </button>
                            )}
                        </div>
                        <p className="mt-4 text-[11px] text-navy-fg/50">
                            Both forms go straight to the RCC Memorial Clerks. No account needed.
                        </p>
                    </div>
                </motion.div>
            </section>
        )}
    </>
);

export default NextSteps;