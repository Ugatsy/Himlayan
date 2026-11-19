import React, { useEffect, useMemo, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';
import { Bell, ChevronRight, Home, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import type { AuthUser } from '@/types/inertia';
import type { UserNotification } from '@/types';
import AccountMenu from '@/Components/AccountMenu';
import { filterNavByFeatures, navItemsForRole, roleContextFor } from '@/lib/dashboardNav';
import solanoLguSealImg from '@/assets/images/solano_lgu_seal.jpg';
import { HimlayanMark } from '@/Components/Brand/HimlayanMark';

interface AuthenticatedLayoutProps {
    header?: ReactNode;
    /**
     * Optional: a page may fill the body through `header` alone. `Profile/Edit`
     * does, and used to pass a `<Head title>` here purely to satisfy this prop
     * — the `<head>` is server-rendered now, so there is nothing to pass.
     */
    children?: ReactNode;
}

function timeAgo(dateStr: string): string {
    const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
    if (seconds < 60) return `${Math.max(0, seconds)}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
}

/**
 * Shell for pages reachable outside a role workspace — currently /profile,
 * which every role can open.
 *
 * Uses the same calm design language as the Admin and Cemetery Admin dashboards: navy
 * sidebar, gold active indicator, Manrope/Sora. No width/movement animation,
 * no hover scale on the seal or logo, no transitions on account controls.
 * Navigation resolves from the authenticated role so a user can always get
 * back to the workspace they came from.
 */
export default function AuthenticatedLayout({
    header,
    children,
}: AuthenticatedLayoutProps) {
    const { url, props } = usePage();
    const user = props.auth.user as AuthUser | null;

    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const [notifications, setNotifications] = useState<UserNotification[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [bellOpen, setBellOpen] = useState(false);

    const currentPath = url.split('?')[0];

    const roleContext = useMemo(() => roleContextFor(user?.role), [user?.role]);

    const navItems = useMemo(
        () => filterNavByFeatures(navItemsForRole(user?.role), user?.role, props.features),
        [user?.role, props.features],
    );

    /**
     * Header breadcrumb: [workspace home, current page].
     *
     * The home segment reads the *unfiltered* nav, so a flag-disabled module
     * can never shift it onto another row — a Cemetery Admin with the dashboard module
     * off would otherwise breadcrumb from "Contracts". `null` means the path
     * is unknown to this shell, and the header then falls back to the plain
     * role context it showed before breadcrumbs existed.
     */
    const breadcrumb = useMemo(() => {
        const home = navItemsForRole(user?.role)[0] ?? null;
        if (!home) return null;

        const current = navItems.find((item) => item.path === currentPath);
        // /guide and /profile are not nav rows on every shell, and their page
        // titles are the labels a reader actually recognises.
        const knownLabels: Record<string, string> = {
            '/guide': 'User Guide',
            '/profile': 'My Profile',
        };
        const label = knownLabels[currentPath] ?? current?.name ?? null;

        return label ? { home, label } : null;
    }, [user?.role, navItems, currentPath]);

    useEffect(() => {
        const fetchNotifications = async () => {
            try {
                const res = await window.axios.get('/api/user-notifications', {
                    params: { unread_only: true },
                });
                if (res.data?.success) {
                    setNotifications(res.data.data);
                    setUnreadCount(res.data.unread_count);
                }
            } catch (e) {
                void e;
            }
        };
        void fetchNotifications();
        const interval = setInterval(() => {
            void fetchNotifications();
        }, 60000);
        return () => clearInterval(interval);
    }, []);

    const handleMarkRead = async (notification: UserNotification) => {
        setNotifications((prev) =>
            prev.map((n) => (n.id === notification.id ? { ...n, is_read: true } : n)),
        );
        setUnreadCount((c) => Math.max(0, c - 1));
        try {
            await window.axios.post(`/api/user-notifications/${notification.id}/read`);
        } catch (e) {
            void e;
        }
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
        } catch (e) {
            void e;
        }
    };

    return (
        <div className="dashboard-scope h-screen overflow-hidden flex">
            {sidebarOpen && (
                <div
                    onClick={() => setSidebarOpen(false)}
                    className="fixed inset-0 bg-foreground/40 z-40 lg:hidden"
                />
            )}

            <aside
                className={`fixed lg:static top-0 bottom-0 left-0 z-50 bg-primary text-primary-fg border-r border-primary-dark flex flex-col justify-between ${
                    sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
                } ${collapsed ? 'w-20' : 'w-64'}`}
            >
                <div>
                    <div
                        className={`p-4 border-b-4 border-secondary flex items-center gap-2 ${
                            collapsed ? 'flex-col justify-center' : 'justify-between'
                        }`}
                    >
                        <Link
                            href="/"
                            className={`flex items-center ${
                                collapsed ? 'justify-center' : 'gap-2 sm:gap-2.5'
                            }`}
                        >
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
                                {collapsed ? (
                                    <PanelLeftOpen className="w-5 h-5" />
                                ) : (
                                    <PanelLeftClose className="w-5 h-5" />
                                )}
                            </button>
                            <button
                                onClick={() => setSidebarOpen(false)}
                                aria-label="Close navigation"
                                className="lg:hidden text-primary-fg/60 hover:text-primary-fg"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                    </div>

                    {/* The nav stays visible on every page, including /profile, so the
                        workspace links remain reachable and the active
                        route keeps its selection highlight. */}
                    <nav className="p-4 space-y-1 overflow-y-auto max-h-[calc(100vh-180px)]">
                        {navItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = currentPath === item.path;
                            return (
                                <Link
                                    key={item.path}
                                    href={item.path}
                                    onClick={() => setSidebarOpen(false)}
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
                <header className="h-16 bg-card/95 border-b border-border px-6 flex items-center justify-between z-30 shrink-0">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => setSidebarOpen(true)}
                            aria-label="Open navigation"
                            className="lg:hidden p-2 rounded-md text-muted-fg hover:text-foreground hover:bg-muted"
                        >
                            <Menu className="w-5 h-5" />
                        </button>
                        <div className="leading-tight">
                            <p className="text-[11px] text-muted-fg">
                                {new Date().toLocaleDateString('en-PH', {
                                    weekday: 'long',
                                    month: 'long',
                                    day: 'numeric',
                                    year: 'numeric',
                                })}
                            </p>
                            {breadcrumb ? (
                                <nav aria-label="Breadcrumb" className="mt-0.5 flex items-center gap-1.5 text-sm">
                                    <Link
                                        href={breadcrumb.home.path}
                                        className="flex min-w-0 items-center gap-1.5 font-medium text-muted-fg transition-colors hover:text-primary"
                                    >
                                        <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                        <span className="truncate">{breadcrumb.home.name}</span>
                                    </Link>
                                    <ChevronRight
                                        className="w-3.5 h-3.5 shrink-0 text-muted-fg/60"
                                        aria-hidden="true"
                                    />
                                    <span className="truncate font-semibold text-foreground">
                                        {breadcrumb.label}
                                    </span>
                                </nav>
                            ) : (
                                <p className="font-display text-sm font-semibold text-foreground">
                                    {roleContext}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="relative">
                            <button
                                onClick={() => setBellOpen((o) => !o)}
                                title="Notifications"
                                aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
                                aria-expanded={bellOpen}
                                className="relative p-2 rounded-md text-muted-fg hover:text-foreground hover:bg-muted cursor-pointer"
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
                                    <div
                                        className="fixed inset-0 z-40"
                                        onClick={() => setBellOpen(false)}
                                    />
                                    <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto bg-card rounded-md shadow-lg border border-border z-50">
                                        <div className="flex items-center justify-between px-4 py-3 border-b border-border sticky top-0 bg-card">
                                            <span className="text-sm font-bold text-foreground">
                                                Notifications
                                            </span>
                                            <button
                                                onClick={handleMarkAllRead}
                                                className="text-[11px] font-semibold text-primary hover:text-primary-dark cursor-pointer"
                                            >
                                                Mark all read
                                            </button>
                                        </div>
                                        <div>
                                            {notifications.length === 0 ? (
                                                <div className="px-4 py-8 text-center text-xs text-muted-fg">
                                                    No notifications
                                                </div>
                                            ) : (
                                                notifications.map((n) => (
                                                    <button
                                                        key={n.id}
                                                        onClick={() => handleMarkRead(n)}
                                                        className="w-full text-left px-4 py-3 hover:bg-muted border-b border-border/60 flex items-start gap-2.5 cursor-pointer"
                                                    >
                                                        {!n.is_read && (
                                                            <span className="w-2 h-2 rounded-full bg-primary mt-1 shrink-0" />
                                                        )}
                                                        <span className="min-w-0">
                                                            <span className="block font-medium text-xs text-foreground">
                                                                {n.title}
                                                            </span>
                                                            {n.body && (
                                                                <span className="block text-xs text-muted-fg line-clamp-2 mt-0.5">
                                                                    {n.body}
                                                                </span>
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

                        <AccountMenu
                            user={user}
                            align="right"
                            triggerClassName="h-9 w-9 justify-center"
                        />
                    </div>
                </header>

                <main className="flex-1 p-6 overflow-y-auto dashboard-scope">
                    {header}
                    {children}
                </main>
            </div>
        </div>
    );
}
