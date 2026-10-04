import React from 'react';
import { motion } from 'motion/react';
import { SectionHeading } from './SectionHeading';

interface StatsProps {
    mapUsageCount: number;
    availablePlotsCount: number;
}

/**
 * The three headline numbers. Two are read live — the map visit counter and
 * the count of plots with no active contract — and the third is the literal
 * 24/7, because public access genuinely is round the clock.
 *
 * The live counter re-keys on its value so the spring pop replays whenever a
 * background refresh moves the number.
 */
export const Stats: React.FC<StatsProps> = ({ mapUsageCount, availablePlotsCount }) => {
    const stats = [
        {
            value: mapUsageCount.toLocaleString(),
            label: 'Map visits',
            description:
                'Families who have explored the digital memorial map from home and abroad.',
            isLiveCounter: true,
        },
        {
            value: `${availablePlotsCount}`,
            label: 'Available lots',
            description:
                'Lots with no active contract against them, counted from live records.',
            isLiveCounter: false,
        },
        {
            value: '24/7',
            label: 'Public access',
            description:
                'Search, live lot status and inquiries any time of day, without an account.',
            isLiveCounter: false,
        },
    ];

    return (
        <section className="relative border-y border-parchment-line bg-parchment-card py-20">
            <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
                <SectionHeading
                    eyebrow="Our Mission"
                    title="Modernizing Memorial Services with Clarity"
                    blurb="Himlayan Memorial Park combines sacred tradition with modern digital mapping, contract workflows, and public transparency."
                />

                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                    {stats.map((stat, index) => (
                        <motion.div
                            key={stat.label}
                            initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                            whileInView={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                            viewport={{ once: true, amount: 0.2 }}
                            transition={{ duration: 0.8, delay: index * 0.15 }}
                            className="rounded-2xl border border-parchment-line bg-parchment p-7 transition-all duration-300 hover:shadow-lg"
                        >
                            <p className="overflow-hidden font-heading text-4xl font-bold italic text-navy sm:text-5xl">
                                {stat.isLiveCounter ? (
                                    <motion.span
                                        key={mapUsageCount}
                                        initial={{ scale: 1.35, y: -6, color: '#4a6fa5' }}
                                        animate={{ scale: 1, y: 0, color: '#16233d' }}
                                        transition={{
                                            duration: 0.5,
                                            type: 'spring',
                                            stiffness: 350,
                                            damping: 20,
                                        }}
                                        className="inline-block"
                                    >
                                        {mapUsageCount.toLocaleString()}
                                    </motion.span>
                                ) : (
                                    stat.value
                                )}
                            </p>
                            <p className="mt-2 text-xs font-bold uppercase tracking-wider text-ink">
                                {stat.label}
                            </p>
                            <p className="mt-2 text-sm text-ink-muted">{stat.description}</p>
                        </motion.div>
                    ))}
                </div>
            </div>
        </section>
    );
};

export default Stats;