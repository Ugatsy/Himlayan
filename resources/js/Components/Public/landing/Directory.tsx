import React from 'react';
import { router } from '@inertiajs/react';
import { motion } from 'motion/react';
import { ArrowRight, MapPin } from 'lucide-react';
import { SectionHeading } from './SectionHeading';
import cemeteryMemorialBgImg from '@/assets/images/cemetery_memorial_bg_1784966447707.jpg';

export interface DirectoryCemetery {
    id: string;
    name: string;
    location: string | null;
    image: string | null;
}

interface DirectoryProps {
    cemeteries: DirectoryCemetery[];
    mapEnabled: boolean;
}

/**
 * Name and location come from rows a clerk typed, so their spacing is whatever
 * was typed — a stray double space, a trailing newline, a tab. HTML collapses
 * some of that but not all of it, and a double space is visible in a line this
 * short, so the run is normalised on the way out.
 */
const tidy = (value: string): string => value.replace(/\s+/g, ' ').trim();

/**
 * The published-cemetery directory. Renders nothing when the map tool is off or
 * no cemetery has been published yet, rather than showing invented entries.
 */
export const Directory: React.FC<DirectoryProps> = ({ cemeteries, mapEnabled }) => {
    if (cemeteries.length === 0) return null;

    return (
        <section className="border-t border-parchment-line bg-parchment py-20">
            <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
                <SectionHeading
                    eyebrow="Published Cemeteries"
                    title="Cemeteries on the Interactive Map"
                    blurb="These are the cemeteries currently published on the interactive map. Each one is drawn with its saved boundary, its lots, and its walkway network."
                />

                {/* Flex-wrap, not grid: the grid put a lone cemetery in the
                    first column of a three-column track, hard against the left
                    edge. Centring the row itself keeps any count — one, two or
                    six — on the page axis. The width maths is what a `gap-6`
                    grid would have produced per column: (100% - 2 gaps)/3 for
                    three across, (100% - 1 gap)/2 for two. */}
                <div className="flex flex-wrap justify-center gap-6">
                    {cemeteries.map((cemetery, index) => (
                        <motion.div
                            key={cemetery.id}
                            initial={{ opacity: 0, y: 20 }}
                            whileInView={{ opacity: 1, y: 0 }}
                            viewport={{ once: true, amount: 0.2 }}
                            transition={{ duration: 0.8, delay: index * 0.1 }}
                            className="group flex w-full flex-col overflow-hidden rounded-2xl border border-parchment-line bg-parchment-card transition-all duration-300 hover:border-gold/50 hover:shadow-lg sm:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1rem)]"
                        >
                            <div className="relative h-40 overflow-hidden">
                                <img
                                    src={cemetery.image || cemeteryMemorialBgImg}
                                    alt={tidy(cemetery.name)}
                                    loading="lazy"
                                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                                />
                                <div className="absolute inset-0 bg-navy/45 transition-colors duration-300 group-hover:bg-navy/30" />
                                <div className="absolute left-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-parchment-card/90 backdrop-blur-sm">
                                    <MapPin className="h-5 w-5 text-navy" />
                                </div>
                            </div>
                            <div className="flex flex-1 flex-col p-6 text-center">
                                <h3 className="font-heading text-lg font-bold text-ink">
                                    {tidy(cemetery.name)}
                                </h3>
                                <p className="mt-3 flex-1 text-xs leading-relaxed text-ink-muted">
                                    {tidy(cemetery.location ?? 'Location not recorded.')}
                                </p>
                                {mapEnabled && (
                                    <button
                                        type="button"
                                        onClick={() => router.visit(`/map?cemeteryId=${encodeURIComponent(cemetery.id)}`)}
                                        className="mx-auto mt-5 inline-flex cursor-pointer items-center justify-center gap-1.5 text-xs font-bold text-gold-deep transition-colors hover:text-navy"
                                    >
                                        <span>Open on the map</span>
                                        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                                    </button>
                                )}
                            </div>
                        </motion.div>
                    ))}
                </div>
            </div>
        </section>
    );
};

export default Directory;
