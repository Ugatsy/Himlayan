import React from 'react';
import { motion } from 'motion/react';
import { STEP_CARDS } from './content';
import { SectionHeading } from './SectionHeading';

/**
 * The three-step walkthrough. A symbolic icon per step, not a photograph —
 * the step is a workflow stage, not a place, so it shouldn't borrow a
 * cemetery photo. A gold line running through the icon badges ties the three
 * into one flow; it is one absolutely-positioned bar behind the badges rather
 * than a border per card, since a per-card border can't bridge the grid gaps.
 */
export const HowItWorks: React.FC = () => (
    <section className="border-t border-parchment-line bg-parchment-card py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <SectionHeading
                eyebrow="How it works"
                title="Three simple steps"
                blurb="From finding a space to standing in front of it, without a single trip to the office to ask."
            />

            <ol className="relative grid gap-12 md:grid-cols-3 md:gap-8">
                <div className="absolute left-[16.67%] right-[16.67%] top-8 hidden h-px bg-gradient-to-r from-gold/10 via-gold/60 to-gold/10 md:block" />

                {STEP_CARDS.map((step, index) => (
                    <motion.li
                        key={step.step}
                        initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                        whileInView={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                        viewport={{ once: true, amount: 0.2 }}
                        transition={{ duration: 0.8, delay: index * 0.15 }}
                        className="group relative flex flex-col items-center text-center"
                    >
                        <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full border-2 border-gold bg-parchment-card shadow-sm transition-transform duration-300 group-hover:scale-110">
                            <step.icon className="h-7 w-7 text-navy" />
                        </div>
                        <span className="mt-4 font-heading text-3xl font-bold italic text-gold-soft">
                            {step.step}
                        </span>
                        <h3 className="mt-1 font-heading text-lg font-bold text-ink">{step.title}</h3>
                        <p className="mt-2 text-sm leading-relaxed text-ink-muted">{step.description}</p>
                    </motion.li>
                ))}
            </ol>
        </div>
    </section>
);

export default HowItWorks;