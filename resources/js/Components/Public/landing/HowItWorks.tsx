import React from 'react';
import { motion } from 'motion/react';
import { STEP_CARDS } from './content';
import { SectionHeading } from './SectionHeading';

/**
 * The three-step walkthrough. Each step keeps its photograph — the cemetery
 * photos are the only place the public sees the actual grounds — with a
 * gold-ruled numeral so the sequence reads at a glance on mobile.
 */
export const HowItWorks: React.FC = () => (
    <section className="border-t border-parchment-line bg-parchment-card py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHeading
                eyebrow="How it works"
                title="Three simple steps"
                blurb="From finding a space to standing in front of it, without a single trip to the office to ask."
            />

            <ol className="grid gap-8 md:grid-cols-3">
                {STEP_CARDS.map((step, index) => (
                    <motion.li
                        key={step.step}
                        initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                        whileInView={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                        viewport={{ once: true, amount: 0.2 }}
                        transition={{ duration: 0.8, delay: index * 0.15 }}
                        className="group flex flex-col overflow-hidden rounded-2xl border border-parchment-line bg-parchment transition-all duration-300 hover:border-gold/50 hover:shadow-lg"
                    >
                        <div className="relative h-44 overflow-hidden">
                            <img
                                src={step.image}
                                alt={step.title}
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-navy/70 to-transparent" />
                            <span className="absolute bottom-4 left-4 font-heading text-4xl font-bold italic text-gold-soft drop-shadow">
                                {step.step}
                            </span>
                        </div>
                        <div className="flex flex-1 flex-col border-t-2 border-gold px-6 py-6">
                            <h3 className="font-heading text-lg font-bold text-ink">{step.title}</h3>
                            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                                {step.description}
                            </p>
                        </div>
                    </motion.li>
                ))}
            </ol>
        </div>
    </section>
);

export default HowItWorks;