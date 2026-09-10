import React, { useEffect, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { AuthUser } from '@/types/inertia';
import { UserNotification } from '@/types';
import {
    LayoutDashboard,
    Users,
    FileText,
    NotebookText,
    Calendar,
    BarChart3,
    MapPin,
    Grid,
    GitBranch,
    ShieldAlert,
    Settings,
    Scale,
    LogOut,
    Menu,
    X,
    MessageSquare,
    Bell,
    PanelLeftClose,
    PanelLeftOpen,
    Camera,
    Eye,
    EyeOff,
} from 'lucide-react';

import solanoLguSealImg from '@/assets/images/solano_lgu_seal_1784964597638.jpg';
import himlayanLogoImg from '@/assets/images/himlayan_ng_bayan_logo_2026.png';

interface AdminLayoutProps {
    children: React.ReactNode;
}

function resolveAvatarUrl(avatar: string | null | undefined): string | null {
    if (!avatar) return null;
    if (avatar.startsWith('data:') || avatar.startsWith('http') || avatar.startsWith('/storage/')) {
        return avatar;
    }
    return `/storage/${avatar}`;
}

export default function AdminLayout({ children }: AdminLayoutProps) {
    const { url, props } = usePage();
    const user = props.auth.user as AuthUser | null;
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const [notifications, setNotifications] = useState<UserNotification[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [pendingInquiriesCount, setPendingInquiriesCount] = useState(0);
    const [draftContractsCount, setDraftContractsCount] = useState(0);
    const [bellOpen, setBellOpen] = useState(false);

    const [profileOpen, setProfileOpen] = useState(false);
    const [profileForm, setProfileForm] = useState({
        name: '',
        email: '',
        phone: '',
        department: '',
        address: '',
        avatar: '',
    });
    const [profilePassword, setProfilePassword] = useState({ current_password: '', new_password: '', new_password_confirmation: '' });
    const [showCurrentPassword, setShowCurrentPassword] = useState(false);
    const profileAvatarInputRef = React.useRef<HTMLInputElement>(null);
    const [profileSaving, setProfileSaving] = useState(false);
    const [profileMessage, setProfileMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const currentPath = url.split('?')[0];
    const currentPathRef = React.useRef(currentPath);
    currentPathRef.current = currentPath;

    // Reset badge when navigating to that page
    useEffect(() => {
        if (currentPath === '/admin/inquiries') {
            setPendingInquiriesCount(0);
        }
        if (currentPath === '/admin/contracts') {
            setDraftContractsCount(0);
        }
    }, [currentPath]);

    useEffect(() => {
        let initialFetchDone = false;
        const fetchNotifications = async () => {
            try {
                const res = await window.axios.get('/api/user-notifications', { params: { unread_only: true } });
                if (res.data?.success) {
                    setNotifications(res.data.data);
                    setUnreadCount(res.data.unread_count);
                }
            } catch (e) { void e; }
        };
        const fetchPendingInquiries = async () => {
            try {
                const res = await window.axios.get('/api/inquiries', { params: { status: 'pending' } });
                if (res.data?.success && initialFetchDone && currentPathRef.current !== '/admin/inquiries') {
                    setPendingInquiriesCount(res.data.data.length);
                }
            } catch (e) { void e; }
        };
        const fetchDraftContracts = async () => {
            try {
                const res = await window.axios.get('/api/contracts', { params: { status: 'draft' } });
                if (res.data?.success && initialFetchDone && currentPathRef.current !== '/admin/contracts') {
                    setDraftContractsCount(res.data.data.length);
                }
            } catch (e) { void e; }
        };
        fetchNotifications();
        // Skip initial badge fetch — let the reset effect clear first
        setTimeout(() => { initialFetchDone = true; }, 100);
        const interval = setInterval(() => {
            fetchNotifications();
            fetchPendingInquiries();
            fetchDraftContracts();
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
        setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
        setUnreadCount(0);
        try {
            await window.axios.post('/api/user-notifications/read-all');
        } catch (e) { void e; }
    };

    const openProfileModal = () => {
        setProfileForm({
            name: user?.full_name || user?.name || '',
            email: user?.email || '',
            phone: user?.phone || '',
            department: user?.department || '',
            address: user?.address || '',
            avatar: user?.avatar || '',
        });
        setProfilePassword({ current_password: '', new_password: '', new_password_confirmation: '' });
        setShowCurrentPassword(false);
        setProfileMessage(null);
        setProfileOpen(true);
        (async () => {
            try {
                const res = await window.axios.get('/api/settings');
                const institution = res.data?.data?.default_department;
                const managedAddress = res.data?.data?.address;
                setProfileForm((prev) => ({
                    ...prev,
                    department: institution || prev.department,
                    address: managedAddress || prev.address,
                }));
            } catch (e) { void e; }
        })();
    };

    const closeProfileModal = () => {
        setProfileOpen(false);
        setProfileMessage(null);
    };

    const handleProfileChange = (field: string, value: string) => {
        setProfileForm((prev) => ({ ...prev, [field]: value }));
    };

    const handleProfilePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 11);
        handleProfileChange('phone', digits);
    };

    const handleProfileAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = () => {
            const result = reader.result as string;
            if (!result) return;

            const img = new Image();
            img.onload = () => {
                const size = 256;
                const canvas = document.createElement('canvas');
                const scale = Math.min(size / img.width, size / img.height, 1);
                canvas.width = Math.max(1, Math.round(img.width * scale));
                canvas.height = Math.max(1, Math.round(img.height * scale));
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    setProfileForm((prev) => ({ ...prev, avatar: result }));
                    return;
                }
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                setProfileForm((prev) => ({ ...prev, avatar: canvas.toDataURL('image/jpeg', 0.85) }));
            };
            img.src = result;
        };
        reader.readAsDataURL(file);
    };

    const handleProfileSave = async () => {
        setProfileSaving(true);
        setProfileMessage(null);
        try {
            const res = await window.axios.put('/api/profile', {
                name: profileForm.name,
                email: profileForm.email,
                phone: profileForm.phone || null,
                department: profileForm.department || null,
                address: profileForm.address || null,
                avatar: profileForm.avatar || null,
                current_password: profilePassword.current_password || null,
                new_password: profilePassword.new_password || null,
                new_password_confirmation: profilePassword.new_password_confirmation || null,
            });
            if (res.data?.success) {
                setProfileMessage({ type: 'success', text: 'Profile updated successfully.' });
                setProfilePassword({ current_password: '', new_password: '', new_password_confirmation: '' });
                router.reload({ only: ['auth'] });
            } else {
                setProfileMessage({ type: 'error', text: res.data?.message || 'Failed to update profile.' });
            }
        } catch (err: any) {
            setProfileMessage({ type: 'error', text: err.response?.data?.message || err.response?.data?.errors?.email?.[0] || 'Failed to update profile.' });
        } finally {
            setProfileSaving(false);
        }
    };

    const navItems = [
        { name: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard, module: 'dashboard' },
        { name: 'Contracts', path: '/admin/contracts', icon: FileText, roleExclude: 'super_admin', module: 'contracts' },
        { name: 'Assign Plot', path: '/admin/assign-plot', icon: MapPin, roleExclude: 'super_admin', module: 'contracts' },
        { name: 'Documents', path: '/admin/documents', icon: FileText, roleExclude: 'super_admin', module: 'contracts' },
        { name: 'Audit Logs', path: '/admin/audit', icon: ShieldAlert, roleExclude: 'rcc', module: 'audit' },
        { name: 'User Accounts', path: '/admin/users', icon: Users, roleRequired: 'super_admin' },
        { name: 'Control Panel', path: '/admin/control-panel', icon: LayoutDashboard, roleRequired: 'super_admin' },
        { name: 'Settings', path: '/admin/settings', icon: Settings, roleRequired: 'super_admin' },
        { name: 'Deceased Records', path: '/admin/records', icon: Calendar, roleExclude: 'super_admin', module: 'records' },
        { name: 'Lot Ledger', path: '/admin/payments', icon: NotebookText, roleExclude: 'super_admin', module: 'payments' },
        { name: 'Burial Scheduling', path: '/admin/burials', icon: Calendar, roleExclude: 'super_admin', module: 'burials' },
        { name: 'Ordinance', path: '/admin/ordinance', icon: Scale, roleExclude: 'super_admin', module: 'ordinance' },
        { name: 'Reports', path: '/admin/reports', icon: BarChart3, roleExclude: 'super_admin', module: 'reports' },
        { name: 'Map Editor', path: '/admin/map-editor', icon: MapPin, roleExclude: ['rcc', 'super_admin'], module: 'map_editor' },
        { name: 'Plots Inventory', path: '/admin/plots', icon: Grid, roleExclude: ['rcc', 'super_admin'], module: 'plots' },
        { name: 'Pathways Graph', path: '/admin/pathways', icon: GitBranch, roleExclude: ['rcc', 'super_admin'], module: 'pathways' },
    ];

    const moduleEnabled = (item: (typeof navItems)[number]) => {
        if (!item.module || user?.role === 'super_admin') return true;
        const role = user?.role === 'engineer' ? 'engineer' : user?.role === 'rcc' ? 'rcc' : null;
        if (!role) return false;
        const roles = props.features?.roles?.[role];
        return roles?.[item.module as keyof typeof roles]?.enabled ?? true;
    };

    const filteredNavItems = navItems.filter(
        (item) =>
            moduleEnabled(item) &&
            (!item.roleRequired || user?.role === item.roleRequired) &&
            (!item.roleExclude ||
                (Array.isArray(item.roleExclude)
                    ? !item.roleExclude.includes(user?.role || '')
                    : user?.role !== item.roleExclude))
    );

    const handleLogout = () => {
        router.post('/logout');
    };

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900 font-body flex">
            {sidebarOpen && (
                <div
                    onClick={() => setSidebarOpen(false)}
                    className="fixed inset-0 bg-black/40 z-40 lg:hidden backdrop-blur-sm"
                />
            )}

            <aside
                className={`fixed lg:static top-0 bottom-0 left-0 z-50 bg-white border-r border-slate-200 flex flex-col justify-between transition-all duration-300 ${
                    sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
                } ${collapsed ? 'w-20' : 'w-64'}`}
            >
                <div>
                    <div className={`p-4 border-b border-slate-200 flex items-center gap-2 ${collapsed ? 'flex-col justify-center' : 'justify-between'}`}>
                        <Link href="/" className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2 sm:gap-2.5'} group`}>
                            <img
                                src={solanoLguSealImg}
                                alt="LGU Solano Seal"
                                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full object-cover shadow-sm border border-slate-200 group-hover:scale-105 transition-transform shrink-0"
                            />
                            {!collapsed && (
                                <>
                                    <span className="text-slate-300 font-light text-lg sm:text-xl select-none px-0.5">|</span>
                                    <div className="flex flex-col min-w-0">
                                        <img
                                            src={himlayanLogoImg}
                                            alt="Himlayan ng Bayan Logo"
                                            className="h-9 sm:h-10 max-w-[180px] sm:max-w-[220px] object-contain group-hover:opacity-90 transition-opacity"
                                        />
                                    </div>
                                </>
                            )}
                        </Link>
                        <div className="flex items-center gap-1">
                            <button
                                onClick={() => setCollapsed((c) => !c)}
                                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                                className="hidden lg:flex p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                                {collapsed ? <PanelLeftOpen className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
                            </button>
                            <button
                                onClick={() => setSidebarOpen(false)}
                                className="lg:hidden text-slate-400 hover:text-slate-700"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                    </div>

                    <nav className="p-4 space-y-1 overflow-y-auto max-h-[calc(100vh-180px)]">
                        {filteredNavItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = currentPath === item.path;
                            const showInquiriesBadge = item.name === 'Inquiries' && pendingInquiriesCount > 0;
                            const showContractsBadge = item.name === 'Contracts' && draftContractsCount > 0;
                            return (
                                <Link
                                    key={item.path}
                                    href={item.path}
                                    onClick={() => setSidebarOpen(false)}
                                    title={collapsed ? item.name : undefined}
                                    className={`relative flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium transition-colors ${
                                        collapsed ? 'justify-center px-2' : ''
                                    } ${
                                        isActive
                                            ? 'bg-emerald-700 text-white font-bold shadow-sm'
                                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                                    }`}
                                >
                                    <Icon className="w-4 h-4 shrink-0" />
                                    {!collapsed && <span>{item.name}</span>}
                                    {showInquiriesBadge && !collapsed && (
                                        <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-emerald-500 text-white text-[10px] font-bold flex items-center justify-center">
                                            {pendingInquiriesCount > 99 ? '99+' : pendingInquiriesCount}
                                        </span>
                                    )}
                                    {showInquiriesBadge && collapsed && (
                                        <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center">
                                            {pendingInquiriesCount > 99 ? '99+' : pendingInquiriesCount}
                                        </span>
                                    )}
                                    {showContractsBadge && !collapsed && (
                                        <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-emerald-500 text-white text-[10px] font-bold flex items-center justify-center">
                                            {draftContractsCount > 99 ? '99+' : draftContractsCount}
                                        </span>
                                    )}
                                    {showContractsBadge && collapsed && (
                                        <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center">
                                            {draftContractsCount > 99 ? '99+' : draftContractsCount}
                                        </span>
                                    )}
                                </Link>
                            );
                        })}
                    </nav>
                </div>

                <div className="p-4 border-t border-slate-200 bg-slate-50">
                    {collapsed ? (
                        <div className="flex flex-col items-center gap-2">
                            <button
                                onClick={openProfileModal}
                                title="Edit Profile"
                                className="w-8 h-8 rounded-full bg-slate-200 border border-slate-300 flex items-center justify-center text-emerald-800 shrink-0 font-bold text-xs cursor-pointer hover:bg-slate-300 transition-colors overflow-hidden"
                            >
                                {user?.avatar ? (
                                    <img
                                        src={resolveAvatarUrl(user.avatar) ?? undefined}
                                        alt={user.full_name || user.name}
                                        className="w-full h-full object-cover"
                                    />
                                ) : (
                                    user?.full_name?.charAt(0) || 'U'
                                )}
                            </button>
                            <button
                                onClick={handleLogout}
                                title="Logout"
                                className="p-2 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-slate-200 transition-colors cursor-pointer"
                            >
                                <LogOut className="w-4 h-4" />
                            </button>
                        </div>
                    ) : (
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5 overflow-hidden">
                                <button
                                    onClick={openProfileModal}
                                    title="Edit Profile"
                                    className="w-8 h-8 rounded-full bg-slate-200 border border-slate-300 flex items-center justify-center text-emerald-800 shrink-0 font-bold text-xs cursor-pointer hover:bg-slate-300 transition-colors overflow-hidden"
                                >
                                    {user?.avatar ? (
                                        <img
                                            src={resolveAvatarUrl(user.avatar) ?? undefined}
                                            alt={user.full_name || user.name}
                                            className="w-full h-full object-cover"
                                        />
                                    ) : (
                                        user?.full_name?.charAt(0) || 'U'
                                    )}
                                </button>
                                <div className="overflow-hidden">
                                    <span className="font-bold text-xs text-slate-900 block truncate">{user?.full_name}</span>
                                    <span className="text-[10px] text-emerald-700 uppercase font-semibold block truncate">
                                        Role: {user?.role}
                                    </span>
                                </div>
                            </div>
                            <button
                                onClick={handleLogout}
                                title="Logout"
                                className="p-2 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-slate-200 transition-colors cursor-pointer"
                            >
                                <LogOut className="w-4 h-4" />
                            </button>
                        </div>
                    )}
                </div>
            </aside>

            <div className="flex-1 flex flex-col min-w-0">
                <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between z-30 shadow-xs">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => setSidebarOpen(true)}
                            className="lg:hidden p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                        >
                            <Menu className="w-5 h-5" />
                        </button>
                        <span className="text-xs text-slate-600 font-medium">
                            {user?.role === 'rcc' ? (
                                <span className="text-emerald-700 font-semibold tracking-widest uppercase">
                                    RCC Admin Portal
                                </span>
                            ) : user?.role === 'engineer' ? (
                                <span className="text-emerald-700 font-semibold tracking-widest uppercase">
                                    Engineer Workspace & Cemetery Mapping
                                </span>
                            ) : (
                                <span className="text-emerald-700 font-semibold tracking-widest uppercase">
                                    Super-Admin Portal
                                </span>
                            )}
                        </span>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="relative">
                            <button
                                onClick={() => setBellOpen((o) => !o)}
                                title="Notifications"
                                className="relative p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                                <Bell className="w-5 h-5" />
                                {unreadCount > 0 && (
                                    <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                                        {unreadCount > 99 ? '99+' : unreadCount}
                                    </span>
                                )}
                            </button>
                            {bellOpen && (
                                <>
                                    <div className="fixed inset-0 z-40" onClick={() => setBellOpen(false)} />
                                    <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto bg-white rounded-xl shadow-lg border border-slate-200 z-50">
                                        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 sticky top-0 bg-white">
                                            <span className="text-sm font-bold text-slate-900">Notifications</span>
                                            <button
                                                onClick={handleMarkAllRead}
                                                className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 transition-colors cursor-pointer"
                                            >
                                                Mark all read
                                            </button>
                                        </div>
                                        <div>
                                            {notifications.length === 0 ? (
                                                <div className="px-4 py-8 text-center text-xs text-slate-500">No notifications</div>
                                            ) : (
                                                notifications.map((n) => (
                                                    <button
                                                        key={n.id}
                                                        onClick={() => handleMarkRead(n)}
                                                        className="w-full text-left px-4 py-3 hover:bg-slate-50 border-b border-slate-50 flex items-start gap-2.5 cursor-pointer"
                                                    >
                                                        {!n.is_read && <span className="w-2 h-2 rounded-full bg-emerald-500 mt-1 shrink-0" />}
                                                        <span className="min-w-0">
                                                            <span className="block font-medium text-xs text-slate-900">{n.title}</span>
                                                            {n.body && (
                                                                <span className="block text-xs text-slate-600 line-clamp-2 mt-0.5">{n.body}</span>
                                                            )}
                                                            <span className="block text-[10px] text-slate-400 mt-1">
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
                    </div>
                </header>

                <main className="flex-1 p-6 overflow-y-auto bg-slate-50 text-slate-900">
                    {children}
                </main>
            </div>

            {profileOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center">
                    <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={closeProfileModal} />
                    <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
                            <div>
                                <h3 className="font-heading font-bold text-slate-900">Edit Profile</h3>
                                <p className="text-[10px] text-slate-500 mt-0.5">
                                    Update your account information below.
                                </p>
                            </div>
                            <button
                                onClick={closeProfileModal}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="px-5 py-4 space-y-4">
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={() => profileAvatarInputRef.current?.click()}
                                    title="Click to upload profile photo"
                                    aria-label="Upload profile photo"
                                    className="w-12 h-12 rounded-full bg-emerald-100 border border-emerald-200 flex items-center justify-center text-emerald-800 font-heading font-bold text-lg overflow-hidden shrink-0 group cursor-pointer relative"
                                >
                                    {profileForm.avatar ? (
                                        <img
                                            src={resolveAvatarUrl(profileForm.avatar) ?? undefined}
                                            alt={profileForm.name}
                                            className="w-full h-full object-cover"
                                        />
                                    ) : (
                                        profileForm.name.charAt(0) || 'U'
                                    )}
                                    <span className="absolute inset-0 flex items-center justify-center bg-emerald-900/50 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                        <Camera className="w-5 h-5" />
                                    </span>
                                </button>
                                <div className="flex flex-col gap-1">
                                    <span className="block text-sm font-bold text-slate-900">{profileForm.name}</span>
                                    <span className="text-[10px] text-emerald-700 uppercase font-semibold">
                                        Role: {user?.role}
                                    </span>
                                    <span className="text-[10px] text-slate-400">
                                        Click the circle to {profileForm.avatar ? 'change' : 'upload'} photo
                                    </span>
                                    <div className="flex items-center gap-2">
                                        {profileForm.avatar && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setProfileForm((prev) => ({ ...prev, avatar: '' }));
                                                    if (profileAvatarInputRef.current) {
                                                        profileAvatarInputRef.current.value = '';
                                                    }
                                                }}
                                                className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                                            >
                                                Remove
                                            </button>
                                        )}
                                        <input
                                            ref={profileAvatarInputRef}
                                            type="file"
                                            accept="image/*"
                                            onChange={handleProfileAvatarChange}
                                            className="hidden"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">Full Name</label>
                                <input
                                    type="text"
                                    value={profileForm.name}
                                    onChange={(e) => handleProfileChange('name', e.target.value)}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                                />
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">Email Address</label>
                                <input
                                    type="email"
                                    value={profileForm.email}
                                    onChange={(e) => handleProfileChange('email', e.target.value)}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                                />
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">Phone Number</label>
                                <input
                                    type="tel"
                                    inputMode="numeric"
                                    maxLength={11}
                                    value={profileForm.phone}
                                    onChange={handleProfilePhoneChange}
                                    placeholder="09171234567"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                                />
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">Institution</label>
                                <input
                                    type="text"
                                    value={profileForm.department}
                                    readOnly
                                    disabled
                                    title="Set in Settings → Institution"
                                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-400 italic cursor-not-allowed focus:outline-none"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                    Managed by the Super Admin in Settings.
                                </p>
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">Address</label>
                                <input
                                    type="text"
                                    value={profileForm.address}
                                    readOnly
                                    disabled
                                    title="Set in Settings → Address"
                                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-400 italic cursor-not-allowed focus:outline-none"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                    Managed by the Super Admin in Settings.
                                </p>
                            </div>

                            <div className="border-t border-slate-100 pt-4">
                                <span className="block text-[11px] font-bold text-slate-600 mb-3">Change Password</span>
                                <div className="space-y-3">
                                    <div className="relative">
                                        <input
                                            type={showCurrentPassword ? 'text' : 'password'}
                                            placeholder="Current password"
                                            value={profilePassword.current_password}
                                            onChange={(e) => setProfilePassword((prev) => ({ ...prev, current_password: e.target.value }))}
                                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 pr-10 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowCurrentPassword((v) => !v)}
                                            className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                                            title={showCurrentPassword ? 'Hide password' : 'Show password'}
                                            aria-label={showCurrentPassword ? 'Hide password' : 'Show password'}
                                        >
                                            {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                        </button>
                                    </div>
                                    <input
                                        type="password"
                                        placeholder="New password"
                                        value={profilePassword.new_password}
                                        onChange={(e) => setProfilePassword((prev) => ({ ...prev, new_password: e.target.value }))}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                                    />
                                    <input
                                        type="password"
                                        placeholder="Confirm new password"
                                        value={profilePassword.new_password_confirmation}
                                        onChange={(e) => setProfilePassword((prev) => ({ ...prev, new_password_confirmation: e.target.value }))}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                                    />
                                </div>
                            </div>

                            {profileMessage && (
                                <div
                                    className={`text-xs px-3.5 py-2.5 rounded-xl font-semibold ${
                                        profileMessage.type === 'success'
                                            ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                                            : 'bg-rose-50 border border-rose-200 text-rose-700'
                                    }`}
                                >
                                    {profileMessage.text}
                                </div>
                            )}
                        </div>

                        <div className="px-5 py-4 border-t border-slate-100 flex items-center justify-end gap-2">
                            <button
                                onClick={closeProfileModal}
                                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleProfileSave}
                                disabled={profileSaving}
                                className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                            >
                                {profileSaving ? 'Saving...' : 'Save Changes'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
