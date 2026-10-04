import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { router } from '@inertiajs/react';
import { ArrowRight, Eye, MapPin, Trees, X, ZoomIn } from 'lucide-react';
import { SectionHeading } from './SectionHeading';
import {
    GALLERY_CATEGORIES,
    GALLERY_ITEMS,
    type GalleryCategory,
    type GalleryItem,
} from './content';

interface GalleryProps {
    activeCategory: GalleryCategory | 'ALL';
    onCategoryChange: (category: GalleryCategory | 'ALL') => void;
    selectedItem: GalleryItem | null;
    onSelectItem: (item: GalleryItem | null) => void;
}

const filters: Array<{ label: string; value: GalleryCategory | 'ALL' }> = [
    { label: 'All Lot Types', value: 'ALL' },
    ...GALLERY_CATEGORIES.map((category) => ({ label: category, value: category })),
];

const Lightbox: React.FC<{
    item: GalleryItem;
    onClose: () => void;
}> = ({ item, onClose }) => (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
        <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="absolute inset-0 cursor-default bg-navy/85 backdrop-blur-md"
        />
        <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.3 }}
            className="relative w-full max-w-3xl overflow-hidden rounded-3xl border border-white/15 bg-navy-deep shadow-2xl"
        >
            <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="absolute right-4 top-4 z-30 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-navy/80 text-navy-fg transition-colors hover:bg-navy-soft"
            >
                <X className="h-5 w-5" />
            </button>

            <div className="relative aspect-[16/9] w-full bg-navy">
                <img src={item.image} alt={item.title} className="h-full w-full object-cover" />
                <div className="absolute left-4 top-4 flex items-center gap-2">
                    <span className="rounded-full bg-gold px-3 py-1 text-xs font-bold text-navy shadow-md">
                        {item.badge}
                    </span>
                    <span className="rounded-full border border-gold/40 bg-navy/90 px-3 py-1 text-xs font-bold text-gold-soft">
                        {item.category}
                    </span>
                </div>
            </div>

            <div className="space-y-4 p-6 sm:p-8">
                <div>
                    <h3 className="font-heading text-2xl font-bold italic text-navy-fg">
                        {item.title}
                    </h3>
                    <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-gold">
                        {item.specs}
                    </p>
                </div>

                <p className="text-sm leading-relaxed text-navy-fg/75">{item.description}</p>

                <div className="flex justify-end border-t border-white/10 pt-4">
                    <button
                        type="button"
                        onClick={() => {
                            onClose();
                            router.visit('/map');
                        }}
                        className="flex cursor-pointer items-center gap-2 rounded-full bg-gold px-6 py-3 text-xs font-bold text-navy transition-colors hover:bg-gold-soft"
                    >
                        <MapPin className="h-4 w-4" />
                        <span>View these lots on the Map</span>
                    </button>
                </div>
            </div>
        </motion.div>
    </div>
);

/**
 * The lot-type gallery. Each card states what the system actually records for
 * that lot type — the size basis, how the fee is computed, how availability is
 * tracked — and opens the same detail in a lightbox on click.
 *
 * The grid is wrapped in `AnimatePresence mode="popLayout"` so filtering
 * cross-fades the cards instead of snapping; without it the `exit` props on
 * the cards never play.
 */
export const Gallery: React.FC<GalleryProps> = ({
    activeCategory,
    onCategoryChange,
    selectedItem,
    onSelectItem,
}) => {
    const items =
        activeCategory === 'ALL'
            ? GALLERY_ITEMS
            : GALLERY_ITEMS.filter((item) => item.category === activeCategory);

    return (
        <section className="relative overflow-hidden bg-navy-deep py-20 text-navy-fg">
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                <div className="absolute left-1/4 top-0 h-96 w-96 rounded-full bg-navy-soft/25 blur-3xl" />
                <div className="absolute bottom-0 right-1/4 h-80 w-80 rounded-full bg-gold/10 blur-3xl" />
            </div>

            <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <SectionHeading
                    eyebrow="Lot type gallery"
                    title="The Lot Types We Record"
                    tone="navy"
                    blurb="Every burial space in the system is one of three lot types. Hover or click any picture for the size basis, how the fee is computed, and how availability is tracked."
                />

                <div className="-mt-4 mb-10 flex flex-wrap items-center justify-center gap-2">
                    {filters.map((filter) => (
                        <button
                            key={filter.value}
                            type="button"
                            onClick={() => onCategoryChange(filter.value)}
                            aria-pressed={activeCategory === filter.value}
                            className={`cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold transition-all duration-200 ${
                                activeCategory === filter.value
                                    ? 'border-gold bg-gold text-navy shadow-md'
                                    : 'border-white/15 bg-white/5 text-navy-fg/70 hover:bg-white/10'
                            }`}
                        >
                            {filter.label}
                        </button>
                    ))}
                </div>

                <AnimatePresence mode="popLayout">
                    <motion.div
                        key={activeCategory}
                        className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
                    >
                        {items.map((item) => (
                            <motion.button
                                key={item.id}
                                type="button"
                                layout
                                initial={{ opacity: 0, scale: 0.95 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.95 }}
                                transition={{ duration: 0.4 }}
                                onClick={() => onSelectItem(item)}
                                className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-navy text-left shadow-xl transition-all duration-300 hover:border-gold/50"
                            >
                                <div className="relative aspect-[16/10] overflow-hidden bg-navy">
                                    <img
                                        src={item.image}
                                        alt={item.title}
                                        loading="lazy"
                                        className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-110"
                                    />

                                    <div className="absolute left-3 top-3 z-10 flex items-center gap-1.5 rounded-full border border-white/15 bg-navy/85 px-3 py-1 text-[11px] font-bold text-gold-soft backdrop-blur-md">
                                        <Trees className="h-3 w-3" />
                                        <span>{item.category}</span>
                                    </div>
                                    <div className="absolute right-3 top-3 z-10">
                                        <span className="rounded-full border border-white/15 bg-navy/85 px-2.5 py-1 text-[10px] font-bold text-navy-fg backdrop-blur-md">
                                            {item.badge}
                                        </span>
                                    </div>

                                    <div className="absolute inset-0 z-20 flex translate-y-0 flex-col justify-end bg-gradient-to-t from-navy via-navy/85 to-transparent p-5 opacity-100 transition-opacity duration-300 md:opacity-0 md:group-hover:opacity-100">
                                        <div className="pointer-events-none absolute inset-0 hidden items-center justify-center md:flex">
                                            <ZoomIn className="h-10 w-10 text-gold-soft" />
                                        </div>
                                        <span className="block text-[10px] font-bold uppercase tracking-wider text-gold">
                                            {item.specs}
                                        </span>
                                        <h3 className="mt-1 font-heading text-lg font-bold italic text-navy-fg">
                                            {item.title}
                                        </h3>
                                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-navy-fg/70">
                                            {item.description}
                                        </p>
                                        <div className="mt-3 hidden items-center gap-2 text-xs font-semibold text-gold md:flex">
                                            <span>Click to read the full details</span>
                                            <ArrowRight className="h-3.5 w-3.5" />
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between border-t border-white/10 bg-navy-deep/60 p-4">
                                    <div>
                                        <h4 className="text-sm font-bold text-navy-fg transition-colors group-hover:text-gold">
                                            {item.title}
                                        </h4>
                                        <p className="text-[11px] font-medium text-navy-fg/50">
                                            {item.specs}
                                        </p>
                                    </div>
                                    <span className="ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-navy-fg/60 transition-colors group-hover:bg-gold group-hover:text-navy">
                                        <Eye className="h-4 w-4" />
                                    </span>
                                </div>
                            </motion.button>
                        ))}
                    </motion.div>
                </AnimatePresence>
            </div>

            <AnimatePresence>
                {selectedItem && (
                    <Lightbox item={selectedItem} onClose={() => onSelectItem(null)} />
                )}
            </AnimatePresence>
        </section>
    );
};

export default Gallery;