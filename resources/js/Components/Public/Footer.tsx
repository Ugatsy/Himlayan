import React, { useEffect, useState } from 'react';
import { Link, usePage } from '@inertiajs/react';
import { motion } from 'motion/react';
import { MapPin } from 'lucide-react';
import solanoLguSealImg from '@/assets/images/solano_lgu_seal.jpg';

/**
 * Public footer — rendered by every visitor-facing page (landing, inquiry,
 * inquirer form, and the map page's own layout).
 *
 * The quick links are gated on the same feature flags as the navbar, and the
 * cemetery column reads `/api/cemetery-map` directly rather than taking it as
 * a prop, so a page that has no cemetery data of its own still gets the real
 * published list. When the map tool is disabled that request 404s and the
 * column says so rather than inventing entries.
 */

interface FooterCemetery {
    id: string;
    name: string;
    location: string | null;
}

export const Footer: React.FC = () => {
    const { props } = usePage();
    const features = props.features;

    const mapEnabled = features?.tools?.map?.enabled ?? true;
    const inquiryEnabled = features?.tools?.inquiry?.enabled ?? true;
    const inquirerFormEnabled = features?.tools?.inquirer_form?.enabled ?? true;

    const [cemeteries, setCemeteries] = useState<FooterCemetery[]>([]);

    useEffect(() => {
        let cancelled = false;

        const loadCemeteries = async () => {
            try {
                const res = await window.axios.get('/api/cemetery-map');
                if (!cancelled && res.data?.success && Array.isArray(res.data.data)) {
                    setCemeteries(
                        res.data.data.map((c: { cemetery_id?: string | number; id?: string | number; name: string; location?: string | null }) => ({
                            id: String(c.cemetery_id ?? c.id),
                            name: c.name,
                            location: c.location ?? null,
                        })),
                    );
                }
            } catch {
                // The map tool can be disabled — the column stays empty.
            }
        };

        loadCemeteries();
        window.addEventListener('himlayan_plots_updated', loadCemeteries);
        return () => {
            cancelled = true;
            window.removeEventListener('himlayan_plots_updated', loadCemeteries);
        };
    }, []);

    return (
        <motion.footer
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.1 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className="relative overflow-hidden border-t border-navy-deep bg-navy text-navy-fg"
        >
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-navy-soft/25 blur-3xl" />
                <div className="absolute -bottom-24 right-1/4 h-64 w-64 rounded-full bg-gold/10 blur-3xl" />
            </div>

            <div className="relative z-10 mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
                <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-3">
                    <div className="space-y-4">
                        <div className="flex items-center gap-3">
                            <img
                                src={solanoLguSealImg}
                                alt=""
                                className="h-10 w-10 rounded-full object-cover ring-2 ring-gold/50"
                            />
                            <div className="leading-tight">
                                <p className="font-heading text-lg font-bold italic text-navy-fg">
                                    Himlayan
                                </p>
                                <p className="text-[11px] text-navy-fg/60">
                                    Municipality of Solano, Nueva Vizcaya
                                </p>
                            </div>
                        </div>
                        <p className="max-w-xs text-sm leading-relaxed text-navy-fg/65">
                            The public memorial map and cemetery records system for Himlayan Memorial
                            Park — lot availability, deceased records and burial requests, all read
                            from the same live records the office uses.
                        </p>
                    </div>

                    <div>
                        <h2 className="mb-5 font-heading text-xs font-bold uppercase tracking-[0.2em] text-gold">
                            Quick Links
                        </h2>
                        <ul className="space-y-3">
                            {[
                                { label: 'Home', href: '/', show: true },
                                { label: 'Interactive Map', href: '/map', show: mapEnabled },
                                { label: 'Inquirer Form', href: '/inquirer-form', show: inquirerFormEnabled },
                                { label: 'Inquiry Form', href: '/inquiry', show: inquiryEnabled },
                                { label: 'Staff Login', href: '/login', show: true },
                            ]
                                .filter((link) => link.show)
                                .map((link) => (
                                    <li key={link.href}>
                                        <Link
                                            href={link.href}
                                            className="text-sm text-navy-fg/70 transition-colors hover:text-gold"
                                        >
                                            {link.label}
                                        </Link>
                                    </li>
                                ))}
                        </ul>
                    </div>

                    <div>
                        <h2 className="mb-5 font-heading text-xs font-bold uppercase tracking-[0.2em] text-gold">
                            Published Cemeteries
                        </h2>
                        {cemeteries.length > 0 ? (
                            <ul className="space-y-3">
                                {cemeteries.map((cemetery) => (
                                    <li
                                        key={cemetery.id}
                                        className="flex items-start gap-3 text-sm text-navy-fg/70"
                                    >
                                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
                                        <span>
                                            <span className="block font-semibold text-navy-fg">
                                                {cemetery.name}
                                            </span>
                                            {cemetery.location && (
                                                <span className="block text-xs text-navy-fg/55">
                                                    {cemetery.location}
                                                </span>
                                            )}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-sm text-navy-fg/55">
                                No cemeteries are published on the map yet.
                            </p>
                        )}
                    </div>
                </div>

                <div className="mt-12 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-6 text-center text-xs text-navy-fg/50 sm:flex-row sm:text-left">
                    <p>&copy; {new Date().getFullYear()} Himlayan Cemetery Management System.</p>
                    <p>Lot availability, pricing and cemetery records are read live from the system.</p>
                </div>
            </div>
        </motion.footer>
    );
};

export default Footer;