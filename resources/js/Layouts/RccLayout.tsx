import React, { useEffect, useMemo, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { AuthUser } from '@/types/inertia';
import { UserNotification } from '@/types';
import {
    LayoutDashboard,
    FileText,
    MapPin,
    Scale,
    Bell,
    PanelLeftClose,
    PanelLeftOpen,
    Briefcase,
    BookOpen,
} from 'lucide-react';

import AccountMenu from '@/Components/AccountMenu';
import HelpBotWidget from '@/Components/HelpBot/HelpBotWidget';

import solanoLguSealImg from '@/assets/images/solano_lgu_seal.jpg';
import { HimlayanMark } from '@/Components/Brand/HimlayanMark';

interface RccLayoutProps {
    children: React.ReactNode;
}

/**
 * RCC (Records & Cemetery Clerk) shell.
 *
 * Calm by design: no width/movement animation on the sidebar, no hover scale
 * on the seal or logo, no transitions on account controls, and no automatic
 * focus anywhere. The avatar is the only account affordance — it opens
 * AccountMenu, which links to /profile and signs out.
 *
 * Responsive: below `lg` the sidebar is removed entirely and replaced by a
 * fixed bottom navigation bar built from the same `filteredNavItems` list the
 * sidebar renders, so the two cannot drift apart. Unlike the admin shell the
 * item count is feature-flag dependent, so the bottom bar sizes its grid from
 * `filteredNavItems.length` instead of a fixed column count. At `lg` and above
 * the sidebar is the only navigation and the bottom bar is not rendered.
 */
export default function RccLayout({ children }: RccLayoutProps) {
    const { url, props } = usePage();
    const user = props.auth.user as AuthUser | null;
    const [collapsed, setCollapsed] = useState(false);
    const [notifications, setNotifications] = useState<UserNotification[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [bellOpen, setBellOpen] = useState(false);

    const currentPath = url.split('?')[0];

    // Derived from the authenticated session rather than hardcoded, so the
    // shell never mislabels the person signed in.
    const roleContext = useMemo(() => {
        switch (user?.role) {
            case 'rcc':
                return 'RCC Staff Workspace';
            case 'super_admin':
                return 'System Administration';
            case 'engineer':
                return 'Engineer Workspace';
            default:
                return 'Operations Workspace';
        }
    }, [user?.role]);

    useEffect(() => {
        const fetchNotifications = async () => {
            try {
                const res = await window.axios.get('/api/user-notifications', { params: { unread_only: true } });
                if (res.data?.success) {
                    setNotifications(res.data.data);
                    setUnreadCount(res.data.unread_count);
                }
            } catch (e) { void e; }
        };
        void fetchNotifications();
        const interval = setInterval(() => {
            void fetchNotifications();
        }, 60000);
        return () => clearInterval(interval);
    }, []);

    const timeAgo = (dateStr: string) => {
        const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
        if (seconds < 60) return `${Math.max(0, seconds)}s ago`;
        const minutes = Math.floor(seconds / 60);
        if (minutes < 60) return `${minutes}m ago`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours}h ago`;
        const days = Math.floor(hours / 24);
        return `${days}d ago`;
    };

    const handleMarkRead = async (notification: UserNotification) => {
        setNotifications((prev) => prev.map((n) => (n.id === notification.id ? { ...n, is_read: true } : n)));
        setUnreadCount((c) => Math.max(0, c - 1));
        try {
            await window.axios.post(`/api/user-notifications/${notification.id}/read`);
        } catch (e) { void e; }
        if (notification.link) {
            router.get(notification.link);
        }
    };

    const handleMarkAllRead = async () => {
        try {
            const res = await window.axios.post('/api/user-notifications/read-all');
            if (res.data?.success) {
                setNotifications(res.data.data);
                setUnreadCount(0);
            }
        } catch (e) { void e; }
    };

    const navItems = [
        { name: 'Dashboard', path: '/rcc/dashboard', icon: LayoutDashboard, module: 'dashboard' },
        { name: 'Contracts', path: '/rcc/contracts', icon: FileText, module: 'contracts' },
        { name: 'Map', path: '/rcc/map', icon: MapPin, module: 'map' },
        { name: 'Reports', path: '/rcc/reports', icon: Briefcase, module: 'reports' },
        { name: 'Ordinance', path: '/rcc/ordinance', icon: Scale, module: 'ordinance' },
        // No `module`: /guide is the manual for every role and is never
        // flag-gated, so it survives moduleEnabled() and the bottom bar's
        // count-driven grid sizes itself around the extra item.
        { name: 'Help & Guide', path: '/guide', icon: BookOpen },
        // "My Profile" is intentionally absent: the avatar is the account entry
        // point (AccountMenu), so it is not repeated as a nav row.
    ];

    const moduleEnabled = (item: (typeof navItems)[number]) => {
        if (!item.module) return true;
        // A super_admin can technically reach roleCan() == true for every
        // module, but /rcc/* is behind a strict role:rcc gate, so treat the
        // session's own role as the only source of truth here.
        const role = user?.role === 'rcc' ? 'rcc' : user?.role === 'engineer' ? 'engineer' : null;
        if (!role) return false;
        const roles = props.features?.roles?.[role];
        // `?? true` mirrors FeatureService::isEnabled(), which treats a
        // missing settings row as enabled — only an explicit '0' hides an item.
        if (!(roles?.[item.module as keyof typeof roles]?.enabled ?? true)) return false;
        // Map route also has feature:map — hide nav when the public map flag is off
        if (item.module === 'map' && !(props.features?.tools?.map?.enabled ?? true)) return false;
        return true;
    };

    const filteredNavItems = navItems.filter((item) => moduleEnabled(item));

    return (
        <div className="dashboard-scope h-screen overflow-hidden flex">
            <aside
                className={`hidden lg:flex lg:static top-0 bottom-0 left-0 z-50 bg-primary text-primary-fg border-r border-primary-dark flex-col justify-between ${
                    collapsed ? 'w-20' : 'w-64'
                }`}
            >
                <div>
                    <div className={`p-4 border-b-4 border-secondary flex items-center gap-2 ${collapsed ? 'flex-col justify-center' : 'justify-between'}`}>
                        <Link href="/" className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2 sm:gap-2.5'}`}>
                            <img
                                src={solanoLguSealImg}
                                alt="LGU Solano Seal"
                                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full object-cover shadow-sm border border-primary-fg/30 shrink-0"
                            />
                            {!collapsed && (
                                <div className="flex flex-col min-w-0">
                                    {/* 32 is the landing header's scale scaled to
                                        the sidebar: the wordmark is the identity,
                                        the seal is the municipal partner, and the
                                        two read as one lockup. */}
                                    <HimlayanMark height={32} alt="Himlayan ng Bayan Logo" className="opacity-95" />
                                </div>
                            )}
                        </Link>
                        <div className="flex items-center gap-1">
                            <button
                                onClick={() => setCollapsed((c) => !c)}
                                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                                className="hidden lg:flex p-2 rounded-md text-primary-fg/60 hover:text-primary-fg hover:bg-primary-fg/10 cursor-pointer"
                            >
                                {collapsed ? <PanelLeftOpen className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
                            </button>
                        </div>
                    </div>

                    <nav className="p-4 space-y-1 overflow-y-auto max-h-[calc(100vh-180px)]">
                        {filteredNavItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = currentPath === item.path;
                            return (
                                <Link
                                    key={item.path}
                                    href={item.path}
                                    title={collapsed ? item.name : undefined}
                                    className={`relative flex items-center gap-3 py-2.5 pr-3.5 text-xs font-medium ${
                                        collapsed ? 'justify-center pl-2' : 'pl-3.5'
                                    } ${
                                        isActive
                                            ? 'border-l-4 border-secondary bg-primary-fg/10 text-primary-fg font-bold'
                                            : 'border-l-4 border-transparent text-primary-fg/70 hover:text-primary-fg hover:bg-primary-fg/10'
                                    }`}
                                >
                                    <Icon className="w-4 h-4 shrink-0" />
                                    {!collapsed && <span>{item.name}</span>}
                                </Link>
                            );
                        })}
                    </nav>
                </div>

                <div className="p-4 border-t border-primary-fg/15">
                    {collapsed ? (
                        <div className="flex flex-col items-center">
                            <AccountMenu
                                user={user}
                                align="left"
                                triggerClassName="w-9 h-9 justify-center"
                                interactive={false}
                            />
                        </div>
                    ) : (
                        <div className="flex items-center gap-2.5 overflow-hidden">
                            <AccountMenu user={user} align="left" triggerClassName="w-8 h-8" interactive={false} />
                            <div className="overflow-hidden">
                                <span className="font-bold text-xs text-primary-fg block truncate">
                                    {user?.full_name || user?.name}
                                </span>
                                <span className="text-[10px] text-secondary uppercase font-semibold block truncate">
                                    {roleContext}
                                </span>
                            </div>
                        </div>
                    )}
                </div>
            </aside>

            <div className="flex-1 flex flex-col min-w-0 min-h-0">
                {/* Brand blue, matching the sidebar so the two nav surfaces read
                    as one shell. Floating panels (notifications, account menu)
                    stay on bg-card so they remain readable over the blue. */}
                <header className="h-14 lg:h-16 bg-primary border-b border-primary-dark px-4 lg:px-6 flex items-center justify-between gap-2 z-30 shrink-0">
                    <div className="flex items-center gap-2.5 lg:gap-3 min-w-0">
                        {/* Brand mark — the sidebar logo is hidden below lg, so the
                            header carries the identity on small screens. The wordmark
                            shows at every width, exactly as it does in the public
                            landing header, so the product reads the same on a phone
                            as it does on the desktop shell. The date/role block next
                            to it already truncates, so the bar never overflows. */}
                        <Link href="/" aria-label="Himlayan home" className="lg:hidden shrink-0 flex items-center gap-2">
                            <img
                                src={solanoLguSealImg}
                                alt="LGU Solano Seal"
                                className="w-8 h-8 rounded-full object-cover border-2 border-primary-fg/30 shadow-sm"
                            />
                            <HimlayanMark height={26} alt="Himlayan ng Bayan Logo" className="opacity-95" />
                        </Link>
                        <div className="leading-tight min-w-0">
                            <p className="text-[11px] text-primary-fg/70 truncate">
                                {new Date().toLocaleDateString('en-PH', {
                                    weekday: 'long',
                                    month: 'long',
                                    day: 'numeric',
                                    year: 'numeric',
                                })}
                            </p>
                            <p className="font-display text-sm font-semibold text-primary-fg truncate">
                                {roleContext}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 lg:gap-3 shrink-0">
                        <div className="relative">
                            <button
                                onClick={() => setBellOpen((o) => !o)}
                                title="Notifications"
                                aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
                                aria-expanded={bellOpen}
                                className="relative p-2 rounded-md text-primary-fg/70 hover:text-primary-fg hover:bg-primary-fg/10 cursor-pointer"
                            >
                                <Bell className="w-5 h-5" />
                                {unreadCount > 0 && (
                                    <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-destructive text-white text-[10px] font-bold flex items-center justify-center">
                                        {unreadCount > 99 ? '99+' : unreadCount}
                                    </span>
                                )}
                            </button>
                            {bellOpen && (
                                <>
                                    <div className="fixed inset-0 z-40" onClick={() => setBellOpen(false)} />
                                    <div className="absolute right-0 mt-2 w-[min(20rem,calc(100vw-2rem))] max-h-96 overflow-y-auto bg-card rounded-md shadow-lg border border-border z-50">
                                        <div className="flex items-center justify-between px-4 py-3 border-b border-border sticky top-0 bg-card">
                                            <span className="text-sm font-bold text-foreground">Notifications</span>
                                            <button
                                                onClick={handleMarkAllRead}
                                                className="text-[11px] font-semibold text-primary hover:text-primary-dark cursor-pointer"
                                            >
                                                Mark all read
                                            </button>
                                        </div>
                                        <div>
                                            {notifications.length === 0 ? (
                                                <div className="px-4 py-8 text-center text-xs text-muted-fg">No notifications</div>
                                            ) : (
                                                notifications.map((n) => (
                                                    <button
                                                        key={n.id}
                                                        onClick={() => handleMarkRead(n)}
                                                        className="w-full text-left px-4 py-3 hover:bg-muted border-b border-border/60 flex items-start gap-2.5 cursor-pointer"
                                                    >
                                                        {!n.is_read && <span className="w-2 h-2 rounded-full bg-primary mt-1 shrink-0" />}
                                                        <span className="min-w-0">
                                                            <span className="block font-medium text-xs text-foreground">{n.title}</span>
                                                            {n.body && (
                                                                <span className="block text-xs text-muted-fg line-clamp-2 mt-0.5">{n.body}</span>
                                                            )}
                                                            <span className="block text-[10px] text-muted-fg mt-1">
                                                                {timeAgo(n.created_at || n.createdAt)}
                                                            </span>
                                                        </span>
                                                    </button>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>

                        <AccountMenu user={user} align="right" triggerClassName="h-9 w-9 justify-center" />
                    </div>
                </header>

                {/* pb-24 clears the fixed bottom navigation bar below lg; at lg
                    and above the sidebar is the navigation, so the padding
                    returns to the normal value. overflow-x-hidden guarantees the
                    page body never scrolls sideways — wide tables scroll inside
                    their own container instead. */}
                <main className="flex-1 px-4 py-4 pb-24 lg:px-6 lg:py-6 overflow-y-auto overflow-x-hidden dashboard-scope">
                    {children}
                </main>
            </div>

            {/* BOTTOM NAVIGATION — below lg only. Built from the same
                filteredNavItems list the sidebar renders. The grid width is
                computed from the item count because feature flags can hide
                modules, so a fixed grid-cols-5 would leave dead columns.
                No profile block, no collapse button, no branding: the header
                already shows the signed-in user on small screens. */}
            <nav
                aria-label="RCC sections"
                style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
                className="lg:hidden fixed inset-x-0 bottom-0 z-40 bg-primary border-t border-primary-dark shadow-[0_-2px_10px_rgba(4,17,38,0.30)]"
            >
                {filteredNavItems.length > 0 && (
                    <div
                        className="grid"
                        style={{
                            gridTemplateColumns: `repeat(${filteredNavItems.length}, minmax(0, 1fr))`,
                        }}
                    >
                        {filteredNavItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = currentPath === item.path;
                            return (
                                <Link
                                    key={item.path}
                                    href={item.path}
                                    aria-current={isActive ? 'page' : undefined}
                                    className={`relative flex min-h-12 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium leading-none transition-colors ${
                                        isActive ? 'text-primary-fg font-bold' : 'text-primary-fg/65'
                                    }`}
                                >
                                    <span
                                        className={`flex items-center justify-center rounded-full px-3 py-1 ${
                                            isActive ? 'bg-primary-fg/15' : ''
                                        }`}
                                    >
                                        <Icon className="h-5 w-5 shrink-0" />
                                    </span>
                                    <span className="max-w-full truncate">{item.name}</span>
                                    <span
                                        aria-hidden="true"
                                        className={`absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-8 rounded-b ${
                                            isActive ? 'bg-secondary' : 'bg-transparent'
                                        }`}
                                    />
                                </Link>
                            );
                        })}
                    </div>
                )}
            </nav>

            {/* AI Help Bot — floating launcher with its fixed panel. The
                conversation belongs to the shell (every RCC page), not to any
                one page, so it lives here rather than in each Inertia page. */}
            <HelpBotWidget />
        </div>
    );
}
