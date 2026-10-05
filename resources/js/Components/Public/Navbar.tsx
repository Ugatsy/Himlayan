import React from 'react';
import { Link, usePage } from '@inertiajs/react';
import { motion } from 'motion/react';
import { Home, MapPin, ClipboardList, LogIn, LayoutDashboard } from 'lucide-react';
import himlayanLogoImg from '@/assets/images/himlayan.png';
import type { AuthUser } from '../../types/inertia';

/**
 * Public navigation — shared by every public page (home, map, inquiry,
 * inquirer form).
 *
 * Navy bar, gold seam. Three zones on desktop:
 *   left    — the LGU seal and the municipality it belongs to
 *   centre  — the labelled pill nav, absolutely centred in the bar
 *   right   — the account entry (Login, or Dashboard when signed in)
 *
 * Below md the centre pill is replaced by a floating bottom tab bar, which is
 * the reference treatment — it keeps the thumb-reachable links clear of the
 * header's account button. The account entry stays inside the header at every
 * width so Login never migrates into the tab bar.
 *
 * "Find a loved one" is deliberately NOT here: it belongs only to the home and
 * map pages, and each renders its own search.
 */

interface NavLink {
    name: string;
    /** Shorter label for the bottom tab bar. */
    short: string;
    path: string;
    icon: React.ComponentType<{ className?: string }>;
    /** Feature-flag key that gates this link, or null when always shown. */
    flag: string | null;
}

const navLinks: NavLink[] = [
    { name: 'Home Page', short: 'Home', path: '/', icon: Home, flag: null },
    { name: 'Interactive Map', short: 'Map', path: '/map', icon: MapPin, flag: null },
    {
        name: 'Inquirer Form',
        short: 'Inquire',
        path: '/inquirer-form',
        icon: ClipboardList,
        flag: 'inquirer_form',
    },
];

export const Navbar: React.FC = () => {
    const { url, props } = usePage();
    const { auth } = props;
    const user = (auth?.user as AuthUser | null) ?? null;
    const features = props.features;

    const mapEnabled = features?.tools?.map?.enabled ?? true;
    const inquirerFormEnabled = features?.tools?.inquirer_form?.enabled ?? true;

    const currentPath = url.split('?')[0];

    const visibleNavLinks = navLinks.filter((link) => {
        if (link.flag === 'inquirer_form') return inquirerFormEnabled;
        if (link.path === '/map') return mapEnabled;
        return true;
    });

    // RBAC: engineers go to their own portal, staff to the admin dashboard.
    const accountHref =
        user?.role === 'engineer'
            ? '/engineer'
            : user?.role === 'rcc'
              ? '/rcc/dashboard'
              : '/admin/dashboard';

    const accountLabel = user
        ? user.role === 'engineer'
            ? 'My Workspace'
            : 'Dashboard'
        : 'Login';

    return (
        <>
            <motion.header
                initial={{ y: -24, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ duration: 0.6, ease: 'easeOut' }}
                className="fixed inset-x-0 top-0 z-50 h-16 border-b border-white/10 bg-navy/90 backdrop-blur-md"
            >
                {/* Gold hairline along the base of the bar — the brand seam. */}
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-gold/70 to-transparent" />

                <div className="relative mx-auto grid h-full max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 md:grid-cols-[1fr_auto_1fr] md:px-8">
                    <div className="flex min-w-0 items-center gap-2.5">
                        {/* The Himlayan mark owns the header; the Municipality of
                            Solano seal belongs to the page, in the hero.
                            Its wordmark is white and its wreath gold, so it needs
                            no filter on navy. The asset is a 500×500 canvas whose
                            visible mark is only the middle 328×229, so it is
                            sized generously to compensate for the transparent
                            padding — h-9 would render it illegibly small. */}
                        <img
                            src={himlayanLogoImg}
                            alt="Himlayan"
                            className="h-14 w-14 shrink-0 object-contain"
                        />
                        <p className="truncate font-heading text-sm font-bold text-navy-fg">
                            Himlayan
                        </p>
                    </div>

                    <nav
                        aria-label="Public sections"
                        className="hidden items-center gap-1 rounded-full border border-white/15 bg-white/10 p-1 backdrop-blur-md md:flex"
                    >
                        {visibleNavLinks.map((link) => {
                            const Icon = link.icon;
                            const isActive = currentPath === link.path;
                            return (
                                <Link
                                    key={link.path}
                                    href={link.path}
                                    aria-current={isActive ? 'page' : undefined}
                                    className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                                        isActive
                                            ? 'bg-parchment-card text-navy shadow-sm'
                                            : 'text-navy-fg/80 hover:bg-white/10 hover:text-navy-fg'
                                    }`}
                                >
                                    <Icon className="h-3.5 w-3.5" />
                                    {link.name}
                                </Link>
                            );
                        })}
                    </nav>

                    <div className="flex justify-end">
                        <Link
                            href={user ? accountHref : '/login'}
                            aria-label={accountLabel}
                            className="flex items-center gap-2 rounded-full bg-gold px-4 py-2 text-xs font-bold text-navy shadow-md transition hover:bg-gold-soft"
                        >
                            {user ? (
                                <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                                <LogIn className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>{accountLabel}</span>
                        </Link>
                    </div>
                </div>
            </motion.header>

            {/* Below md: floating bottom tab bar. Section links only — the
                account entry stays in the header at every width. */}
            <nav
                aria-label="Public sections"
                className="fixed inset-x-3 bottom-3 z-40 flex justify-around rounded-2xl border border-white/10 bg-navy/92 p-1.5 shadow-2xl backdrop-blur-md md:hidden"
            >
                {visibleNavLinks.map((link) => {
                    const Icon = link.icon;
                    const isActive = currentPath === link.path;
                    return (
                        <Link
                            key={link.path}
                            href={link.path}
                            aria-current={isActive ? 'page' : undefined}
                            className={`flex flex-1 flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-semibold transition-colors ${
                                isActive ? 'bg-white/10 text-gold' : 'text-navy-fg/75'
                            }`}
                        >
                            <Icon className="h-5 w-5" />
                            {link.short}
                        </Link>
                    );
                })}
            </nav>
        </>
    );
};