import React from 'react';
import { motion } from 'motion/react';
import { FEATURE_CARDS } from './content';
import { SectionHeading } from './SectionHeading';

/**
 * The capability grid. Sits on navy so the page alternates parchment/navy down
 * the scroll, and the icons switch to gold to stay legible against it.
 *
 * The `gap-px` over a translucent white rule gives hairline dividers between
 * cells without a per-card border — the same trick as the reference.
 */
export const Features: React.FC = () => (
    <section className="relative overflow-hidden bg-navy py-20 text-navy-fg">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            <div className="absolute -left-24 top-1/4 h-96 w-96 rounded-full bg-navy-soft/30 blur-3xl" />
            <div className="absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-gold/10 blur-3xl" />
        </div>

        <div className="relative z-10 mx-auto max-w-6xl px-5">
            <SectionHeading
                eyebrow="What you can do"
                title="A quieter way to find your way"
                tone="navy"
            />

            <div className="mt-12 grid gap-px overflow-hidden rounded-2xl bg-white/10 sm:grid-cols-2 lg:grid-cols-3">
                {FEATURE_CARDS.map((feature, index) => (
                    <motion.div
                        key={feature.title}
                        initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                        whileInView={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                        viewport={{ once: true, amount: 0.2 }}
                        transition={{ duration: 0.8, delay: index * 0.1 }}
                        className="bg-navy p-7 transition-colors duration-300 hover:bg-navy-deep"
                    >
                        <feature.icon className="h-6 w-6 text-gold" />
                        <h3 className="mt-4 font-heading text-xl font-semibold text-navy-fg">
                            {feature.title}
                        </h3>
                        <p className="mt-2 text-sm leading-relaxed text-navy-fg/70">
                            {feature.description}
                        </p>
                    </motion.div>
                ))}
            </div>
        </div>
    </section>
);

export default Features;