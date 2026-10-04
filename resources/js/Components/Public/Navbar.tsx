import React, { useEffect, useState } from 'react';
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

import solanoLguSealImg from '../../assets/images/solano_lgu_seal.jpg';
import himlayanLogoOfficialImg from '../../assets/images/himlayan.png';

/**
 * Public navigation — shared by every public page (home, map, inquiry,
 * inquirer form), so the branding and the section shortcuts stay put as the
 * visitor moves between them.
 *
 * Section links are circular icon buttons pinned to the right, which keeps the
 * bar short enough to sit above the hero without a separate nav row.
 * "Find a loved one" is deliberately NOT here: it belongs only to the home and
 * map pages, and each renders its own floating search.
 */
const navLinks: { name: string; path: string; icon: React.ComponentType<{ className?: string }>; flag: string | null }[] = [
    { name: 'Home Page', path: '/', icon: Home, flag: null },
    { name: 'Interactive Map', path: '/map', icon: MapPin, flag: null },
    { name: 'Inquirer Form', path: '/inquirer-form', icon: ClipboardList, flag: 'inquirer_form' },
];

export const Navbar: React.FC = () => {
    const [scrolled, setScrolled] = useState(false);
    const { url, props } = usePage();
    const { auth } = props;
    const user = (auth?.user as AuthUser | null) ?? null;
    const features = props.features;

    const mapEnabled = features?.tools?.map?.enabled ?? true;
    const inquirerFormEnabled = features?.tools?.inquirer_form?.enabled ?? true;

    useEffect(() => {
        const handleScroll = () => {
            setScrolled(window.scrollY > 40);
        };
        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    const currentPath = url.split('?')[0];

    const visibleNavLinks = navLinks.filter((link) => {
        if (link.flag === 'inquirer_form') return inquirerFormEnabled;
        if (link.path === '/map') return mapEnabled;
        return true;
    });

    return (
        <motion.header
            initial={{ y: -50, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.6 }}
            // Fixed heights (h-14 / h-16) rather than vertical padding, so the
            // floating "Find a loved one" bar can sit at an exact offset with
            // `top-14 sm:top-16` and never overlap the header.
            className={`fixed top-0 left-0 right-0 z-50 h-14 sm:h-16 px-3 sm:px-8 lg:px-16 flex items-center transition-all duration-300 ${
                scrolled
                    ? 'bg-white/95 backdrop-blur-md shadow-md border-b border-slate-200 text-slate-900'
                    : 'bg-white/90 backdrop-blur-md border-b border-slate-200/80 text-slate-900'
            }`}
        >
            <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 w-full min-w-0">
                {/* Brand: Himlayan logo | LGU Solano seal */}
                <Link href="/" className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 group">
                    <img
                        src={himlayanLogoOfficialImg}
                        alt="Himlayan Memorial Park Logo"
                        className="h-7 sm:h-10 max-w-[92px] sm:max-w-[200px] object-contain shrink group-hover:opacity-90 transition-opacity"
                    />
                    <span className="text-slate-300 font-light text-base sm:text-xl select-none shrink-0">
                        |
                    </span>
                    <img
                        src={solanoLguSealImg}
                        alt="LGU Solano Seal"
                        className="w-9 h-9 sm:w-11 sm:h-11 rounded-full object-cover shadow-sm border border-slate-200 shrink-0 group-hover:scale-105 transition-transform"
                    />
                </Link>

                {/* Circular section shortcuts, top right */}
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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
                                className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition-all ${
                                    isActive
                                        ? 'bg-blue-700 text-white shadow-sm'
                                        : 'text-slate-600 hover:text-blue-700 hover:bg-blue-50 border border-slate-200'
                                }`}
                            >
                                <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                            </Link>
                        );
                    })}

                    {/* Account CTA — icon only on phones so the row still fits */}
                    {user ? (
                        <Link
                            // RBAC: engineers go to their own portal, staff to the admin dashboard.
                            href={user.role === 'engineer' ? '/engineer' : user.role === 'rcc' ? '/rcc/dashboard' : '/admin/dashboard'}
                            title="Dashboard"
                            aria-label="Dashboard"
                            className="w-9 h-9 sm:w-auto sm:h-10 sm:px-5 rounded-full bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-all shrink-0"
                        >
                            <LayoutDashboard className="w-4 h-4 shrink-0" />
                            <span className="hidden sm:inline">
                                {user.role === 'engineer' ? 'My Workspace' : 'Dashboard'}
                            </span>
                        </Link>
                    ) : (
                        <Link
                            href="/login"
                            title="Login"
                            aria-label="Login"
                            className="w-9 h-9 sm:w-auto sm:h-10 sm:px-5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold font-body flex items-center justify-center gap-2 shadow-sm transition-all hover:scale-105 shrink-0"
                        >
                            <LogIn className="w-4 h-4 shrink-0" />
                            <span className="hidden sm:inline">Login</span>
                        </Link>
                    )}
                </div>
            </div>
        </motion.header>
    );
};
