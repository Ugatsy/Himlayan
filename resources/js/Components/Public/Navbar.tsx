import React from 'react';
import { Link, usePage } from '@inertiajs/react';
import { motion } from 'motion/react';
import {
    MapPin,
    LogIn,
    LayoutDashboard,
    Home,
    ClipboardList,
} from 'lucide-react';
import type { AuthUser } from '../../types/inertia';

/**
 * Public navigation — shared by every public page (home, map, inquiry,
 * inquirer form).
 *
 * Header: a plain blue bar. The logos were removed, so it carries no content of
 * its own and exists purely as the brand-coloured top edge of the page.
 *
 * Section links, two treatments:
 *   md and up  — the labelled centre pill (Home Page / Interactive Map /
 *                Inquirer Form), absolutely centred in the bar.
 *   below md   — a vertical column of circular icon buttons down the right
 *                gutter, hung below the bar so they don't crowd a narrow screen.
 *
 * The account entry (Login, or Dashboard when signed in) stays inside the
 * header bar at every width — it never joins the mobile icon stack.
 *
 * "Find a loved one" is deliberately NOT here: it belongs only to the home and
 * map pages, and each renders its own search.
 */

interface NavLink {
    name: string;
    path: string;
    icon: React.ComponentType<{ className?: string }>;
    /** Feature-flag key that gates this link, or null when always shown. */
    flag: string | null;
}

const navLinks: NavLink[] = [
    { name: 'Home Page', path: '/', icon: Home, flag: null },
    { name: 'Interactive Map', path: '/map', icon: MapPin, flag: null },
    { name: 'Inquirer Form', path: '/inquirer-form', icon: ClipboardList, flag: 'inquirer_form' },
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
            {/* Blue header bar — no logos.
                Desktop (md and up) also hosts the labelled centre pill and the
                account button, absolutely positioned within the bar. */}
            <motion.header
                initial={{ y: -50, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ duration: 0.6 }}
                className="fixed top-0 left-0 right-0 z-50 h-14 md:h-16 bg-blue-700 shadow-md"
            >
                <nav
                    aria-label="Public sections"
                    className="hidden md:flex items-center absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white/15 rounded-full p-1 border border-white/20 gap-1 backdrop-blur-md"
                >
                    {visibleNavLinks.map((link) => {
                        const Icon = link.icon;
                        const isActive = currentPath === link.path;
                        return (
                            <Link
                                key={link.path}
                                href={link.path}
                                aria-current={isActive ? 'page' : undefined}
                                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-body font-semibold transition-all ${
                                    isActive
                                        ? 'bg-white text-blue-700 shadow-sm'
                                        : 'text-white/85 hover:text-white hover:bg-white/15'
                                }`}
                            >
                                <Icon className="w-3.5 h-3.5" />
                                {link.name}
                            </Link>
                        );
                    })}
                </nav>

                {/* Account entry — always inside the header bar, at every width, so
                    Login never migrates into the mobile icon stack. */}
                <Link
                    href={user ? accountHref : '/login'}
                    aria-label={accountLabel}
                    className="flex items-center gap-2 absolute right-3 md:right-8 top-1/2 -translate-y-1/2 bg-white text-blue-700 hover:bg-blue-50 rounded-full px-3 md:px-5 py-2 md:py-2.5 text-xs font-bold font-body shadow-lg transition-all"
                >
                    {user ? (
                        <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                        <LogIn className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{accountLabel}</span>
                </Link>
            </motion.header>

            {/* Below md: vertical column of circular icons in the right gutter,
                hung below the bar. Section links only — the account entry stays
                in the header at every width. This is the mobile view. */}
            <nav
                aria-label="Public sections"
                className="md:hidden fixed right-3 top-16 z-40 flex flex-col items-center gap-2.5"
            >
                {visibleNavLinks.map((link) => {
                    const Icon = link.icon;
                    const isActive = currentPath === link.path;
                    return (
                        <Link
                            key={link.path}
                            href={link.path}
                            title={link.name}
                            aria-label={link.name}
                            aria-current={isActive ? 'page' : undefined}
                            className={`w-10 h-10 rounded-full flex items-center justify-center transition-all shrink-0 ${
                                isActive
                                    ? 'bg-white text-blue-700 shadow-lg ring-2 ring-white/60'
                                    : 'bg-blue-700/90 text-white backdrop-blur-md hover:bg-white hover:text-blue-700 border border-white/25'
                            }`}
                        >
                            <Icon className="w-[18px] h-[18px]" />
                        </Link>
                    );
                })}
            </nav>
        </>
    );
};
