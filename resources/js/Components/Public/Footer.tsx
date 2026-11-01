import React, { useEffect, useState } from 'react';
import { Link, usePage } from '@inertiajs/react';
import { motion } from 'motion/react';
import { Clock, MapPin, Phone } from 'lucide-react';
import solanoLguSealImg from '@/assets/images/solano_lgu_seal.jpg';

/**
 * Public footer — rendered by every visitor-facing page (landing, inquiry,
 * inquirer form, and the map page's own layout).
 *
 * The office details block is read from System Configuration
 * (Admin → System Configuration / Administrative Settings), so editing the
 * cemetery name, address, office contact or visiting hours updates the public
 * site without a redeploy. Only that public-safe subset is fetched —
 * `GET /api/settings/public` deliberately omits the staff-facing
 * `default_department`. Each row hides itself when its value is blank rather
 * than printing an empty row.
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

interface OfficeDetails {
    cemeteryName: string;
    address: string;
    officeContact: string;
    visitingHours: string;
}

export const Footer: React.FC<{
    showDevTeam?: boolean;
    devTeamAvatars?: Record<string, string | null>;
}> = ({ showDevTeam = false, devTeamAvatars = {} }) => {
    const { props } = usePage();
    const features = props.features;

    const mapEnabled = features?.tools?.map?.enabled ?? true;
    const inquiryEnabled = features?.tools?.inquiry?.enabled ?? true;
    const inquirerFormEnabled = features?.tools?.inquirer_form?.enabled ?? true;

    const [cemeteries, setCemeteries] = useState<FooterCemetery[]>([]);
    const [office, setOffice] = useState<OfficeDetails | null>(null);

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

        const loadOffice = async () => {
            try {
                const res = await window.axios.get('/api/settings/public');
                if (!cancelled && res.data?.success) {
                    const data = res.data.data ?? {};
                    setOffice({
                        cemeteryName: data.cemetery_name ?? '',
                        address: data.address ?? '',
                        officeContact: data.office_contact ?? '',
                        visitingHours: data.visiting_hours ?? '',
                    });
                }
            } catch {
                // Never block the footer on this — the columns simply stay empty.
            }
        };

        loadCemeteries();
        loadOffice();
        window.addEventListener('himlayan_plots_updated', loadCemeteries);
        return () => {
            cancelled = true;
            window.removeEventListener('himlayan_plots_updated', loadCemeteries);
        };
    }, []);

    const officeRows = [
        { key: 'address', label: 'Address', icon: MapPin, value: office?.address ?? '' },
        {
            key: 'officeContact',
            label: 'Office Contact',
            icon: Phone,
            value: office?.officeContact ?? '',
        },
        {
            key: 'visitingHours',
            label: 'Visiting Hours',
            icon: Clock,
            value: office?.visitingHours ?? '',
        },
    ].filter((row) => row.value.trim() !== '');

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
                            <div className="min-w-0 leading-tight">
                                <p className="font-heading text-lg font-bold italic text-navy-fg">
                                    {office?.cemeteryName || 'Himlayan'}
                                </p>
                                <p className="text-[11px] text-navy-fg/60">
                                    Municipality of Solano, Nueva Vizcaya
                                </p>
                            </div>
                        </div>
                        <p className="max-w-xs text-sm leading-relaxed text-navy-fg/65">
                            The public memorial map and cemetery records system for Himlayan
                            — lot availability, deceased records and burial requests, all read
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

                {/* Office details, read live from System Configuration so the
                    office edits these in one place (Admin → Administrative
                    Settings) and the public site follows. */}
                {officeRows.length > 0 && (
                    <dl className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-3">
                        {officeRows.map((row) => (
                            <div key={row.key} className="bg-navy px-5 py-4">
                                <dt className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
                                    <row.icon className="h-3.5 w-3.5 shrink-0" />
                                    {row.label}
                                </dt>
                                <dd className="mt-2 text-sm leading-relaxed text-navy-fg/80">
                                    {row.value}
                                </dd>
                            </div>
                        ))}
                    </dl>
                )}

                {showDevTeam && (
                    <div className="mt-10 flex flex-col items-start gap-3">
                        <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-gold">
                            Dev team
                        </h2>
                        <div className="flex gap-2">
                            {[
                                { initials: 'J', email: 'jamesongaluteravalera@gmail.com' },
                                { initials: 'JV', email: 'uyjosevictor13@gmail.com' },
                                { initials: 'CM', email: 'marcelinocarlo21@gmail.com' },
                            ].map(({ initials, email }) => (
                                <a
                                    key={email}
                                    href={`mailto:${email}`}
                                    aria-label={`Email ${email}`}
                                    title={email}
                                    className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-gold/40 bg-white/5 text-xs font-semibold text-navy-fg transition-colors hover:border-gold hover:bg-gold/15 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold"
                                >
                                    {initials}
                                    {devTeamAvatars[email] && (
                                        <img
                                            src={devTeamAvatars[email] ?? undefined}
                                            alt=""
                                            loading="lazy"
                                            referrerPolicy="no-referrer"
                                            className="absolute inset-0 h-full w-full object-cover"
                                            onError={(event) => { event.currentTarget.style.display = 'none'; }}
                                        />
                                    )}
                                </a>
                            ))}
                        </div>
                    </div>
                )}

                <div className="mt-12 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-6 text-center text-xs text-navy-fg/50 sm:flex-row sm:text-left">
                    <p>
                        &copy; {new Date().getFullYear()}{' '}
                        {office?.cemeteryName || 'Himlayan Cemetery Management System'}.
                    </p>
                    <p>Lot availability, pricing and cemetery records are read live from the system.</p>
                </div>
            </div>
        </motion.footer>
    );
};

export default Footer;
