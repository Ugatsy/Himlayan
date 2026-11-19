import React, { useEffect, useState } from 'react';
import {
    AlertTriangle,
    ArrowUpRight,
    BadgeCheck,
    CalendarDays,
    FileText,
    Globe,
    MapPinned,
    MessageSquare,
    Settings,
    ShieldAlert,
    ShieldCheck,
    Users,
    Wallet,
} from 'lucide-react';
import { router } from '@inertiajs/react';
import type { ReactNode } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';
import { formatPeso } from '@/lib/money';
import {
    PlotStatusChart,
    CollectionsChart,
    type CollectionPoint,
    type PlotStatusSlice,
} from '@/Components/Admin/DashboardCharts';

interface AdminSummary {
    totalPlots: number;
    availablePlots: number;
    occupiedPlots: number;
    fullPlots: number;
    occupancyRate: number;
    totalContracts: number;
    activeContracts: number;
    releasedContracts: number;
    cancelledContracts: number;
    totalRevenue: number;
    totalPayments: number;
    outstandingBalance: number;
    pendingInquiries: number;
    totalInquiries: number;
    scheduledBurials: number;
    completedBurials: number;
    totalBurials: number;
    totalClients: number;
    totalDeceasedRecords: number;
}

interface AdminUsers {
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    usersByRole: Record<string, number>;
    pendingFirstLogin: number;
    neverSignedIn: number;
    outstandingInvites: number;
    expiredInvites: number;
}

interface AuditRow {
    id: string;
    action: string;
    module: string;
    description: string;
    user_email: string | null;
    risk_level: string | null;
    created_at: string | null;
}

interface AdminSecurity {
    highRiskEvents24h: number;
    blockedAccess7d: number;
    failedLogins24h: number;
    logins24h: number;
    totalAuditEvents: number;
    recentActivity: AuditRow[];
}

interface AdminConfiguration {
    settings: {
        cemetery_name: string;
        address: string;
        office_contact: string;
        visiting_hours: string;
        default_department: string;
    };
    addressConfigured: boolean;
    disabledFlags: string[];
}

interface AdminDashboardPayload {
    summary: AdminSummary;
    users: AdminUsers;
    security: AdminSecurity;
    configuration: AdminConfiguration;
    collections: CollectionPoint[];
}

const roleLabels: Record<string, string> = {
    super_admin: 'Super Admin',
    cemetery_admin: 'Cemetery Admin',
    engineer: 'Engineer',
};

const moduleLabels: Record<string, string> = {
    RBAC: 'Access Control',
    Auth: 'Authentication',
    Users: 'User Accounts',
    Contracts: 'Contracts',
    Payments: 'Payments',
    Burials: 'Burials',
    Inquiries: 'Inquiries',
    'Control Panel': 'Control Panel',
    Settings: 'Settings',
    Collaboration: 'Collaboration',
    Renewals: 'Renewals',
    Mail: 'Mail',
    Profile: 'Profile',
    Clients: 'Clients',
    Ordinance: 'Ordinance',
    Map: 'Map',
};

export default function DashboardPage() {
    const [data, setData] = useState<AdminDashboardPayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;

        const load = async () => {
            setLoading(true);
            setError(null);
            try {
                const res = await window.axios.get('/api/admin/dashboard');
                if (cancelled) return;
                if (res.data?.success) {
                    setData(res.data.data as AdminDashboardPayload);
                } else {
                    setError('The dashboard service returned an unexpected response.');
                }
            } catch (err) {
                if (cancelled) return;
                const status = (err as { response?: { status?: number } }).response?.status;
                setError(
                    status === 403
                        ? 'You do not have permission to view this dashboard.'
                        : 'Could not load dashboard metrics. Check your connection and retry.',
                );
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        void load();
        return () => {
            cancelled = true;
        };
    }, []);

    if (loading) {
        // Static skeletons — no pulsing, no spinner. Calm by default.
        return (
            <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
                <div className="h-16 w-64 rounded-md bg-muted" />
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="h-28 rounded-lg bg-muted" />
                    ))}
                </div>
                <div className="grid gap-4 lg:grid-cols-3">
                    <div className="h-72 rounded-lg bg-muted lg:col-span-2" />
                    <div className="h-72 rounded-lg bg-muted" />
                </div>
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="flex flex-col items-center justify-center py-24 text-center space-y-3">
                <AlertTriangle className="w-8 h-8 text-destructive" />
                <p className="text-sm font-semibold text-foreground">Dashboard unavailable</p>
                <p className="text-xs text-muted-fg max-w-sm">{error}</p>
                <button
                    onClick={() => window.location.reload()}
                    className="mt-2 px-4 py-2 rounded-md bg-primary hover:bg-primary-dark text-primary-fg text-xs font-bold cursor-pointer"
                >
                    Retry
                </button>
            </div>
        );
    }

    const { summary, users, security, configuration, collections } = data;

    // Only categories that genuinely exist in the database. There is no
    // "reserved" plot status anywhere in the schema, so it is not invented
    // here to fill the chart.
    //
    // Occupied wears the brand navy and Full the brand gold so the ring reads
    // as the same product as the shell around it. Available stays green
    // deliberately: green is "completed/available" in this app, not chrome,
    // and recolouring it would fight the success semantics. These are the
    // hex mirrors of the `@theme` tokens — see DashboardCharts.tsx.
    const plotStatusData: PlotStatusSlice[] = [
        { name: 'Available', value: summary.availablePlots, color: '#1F9D6B' },
        { name: 'Occupied', value: summary.occupiedPlots, color: '#0B1F3B' },
        { name: 'Full', value: summary.fullPlots, color: '#CFA354' },
    ];

    const kpis = [
        {
            label: 'Total Mapped Plots',
            value: summary.totalPlots.toLocaleString(),
            detail: `${summary.availablePlots.toLocaleString()} available`,
            icon: MapPinned,
        },
        {
            label: 'Plot Utilisation',
            value: `${summary.occupancyRate}%`,
            detail: `${summary.occupiedPlots.toLocaleString()} occupied · ${summary.fullPlots.toLocaleString()} full`,
            icon: Globe,
        },
        {
            label: 'Total Collections',
            value: formatPeso(summary.totalRevenue),
            detail: `Lifetime · ${summary.totalPayments.toLocaleString()} payments`,
            icon: Wallet,
        },
        {
            label: 'Contracts',
            value: summary.totalContracts.toLocaleString(),
            detail: `${summary.activeContracts.toLocaleString()} in progress`,
            icon: FileText,
        },
        {
            label: 'Pending Inquiries',
            value: summary.pendingInquiries.toLocaleString(),
            detail: `of ${summary.totalInquiries.toLocaleString()} submitted`,
            icon: MessageSquare,
        },
        {
            label: 'Scheduled Interments',
            value: summary.scheduledBurials.toLocaleString(),
            detail: `${summary.completedBurials.toLocaleString()} completed`,
            icon: CalendarDays,
        },
        {
            label: 'Staff Accounts',
            value: users.totalUsers.toLocaleString(),
            detail: `${users.activeUsers.toLocaleString()} active`,
            icon: Users,
        },
        {
            label: 'Suspended Accounts',
            value: users.suspendedUsers.toLocaleString(),
            detail: users.suspendedUsers > 0 ? 'Requires review' : 'None suspended',
            icon: ShieldAlert,
            attention: users.suspendedUsers > 0,
        },
    ];

    // Attention rows are built only from real counters. A row is rendered
    // when its count is above zero; zero means there is nothing to act on.
    const attentionRows = [
        {
            severity: 'High' as const,
            label: 'High-risk security events',
            description: 'Recorded in the last 24 hours',
            count: security.highRiskEvents24h,
            to: '/admin/audit',
        },
        {
            severity: 'High' as const,
            label: 'Blocked access attempts',
            description: 'Role or feature gate refused a request (7 days)',
            count: security.blockedAccess7d,
            to: '/admin/audit',
        },
        {
            severity: 'Medium' as const,
            label: 'Failed logins',
            description: 'Last 24 hours',
            count: security.failedLogins24h,
            to: '/admin/audit',
        },
        {
            severity: 'Medium' as const,
            label: 'Suspended accounts',
            description: 'Access revoked pending review',
            count: users.suspendedUsers,
            to: '/admin/users',
        },
        {
            severity: 'Low' as const,
            label: 'Accounts pending first login',
            description: 'Authorized but have never signed in',
            count: users.pendingFirstLogin,
            to: '/admin/users',
        },
        {
            severity: 'Low' as const,
            label: 'Expired invitations',
            description: 'Sent but never accepted',
            count: users.expiredInvites,
            to: '/admin/users',
        },
        {
            severity: 'Low' as const,
            label: 'Disabled feature flags',
            description: 'Modules or tools switched off in the Control Panel',
            count: configuration.disabledFlags.length,
            to: '/admin/control-panel',
        },
        {
            severity: 'Low' as const,
            label: 'Cemetery address not set',
            description: 'Shown on public pages and printed contracts',
            count: configuration.addressConfigured ? 0 : 1,
            to: '/admin/settings',
        },
    ].filter((row) => row.count > 0);

    const quickActions = [
        { label: 'User Accounts', to: '/admin/users', icon: Users },
        { label: 'Audit Logs', to: '/admin/audit', icon: ShieldCheck },
        { label: 'Control Panel', to: '/admin/control-panel', icon: Settings },
        { label: 'Settings', to: '/admin/settings', icon: Settings },
    ];

    const roleBreakdown = Object.entries(users.usersByRole);

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
                <div>
                    <span className="text-[11px] font-bold uppercase tracking-widest text-primary">
                        System health &amp; security
                    </span>
                    <h1 className="font-display text-2xl font-bold text-foreground mt-1">
                        Administration Dashboard
                    </h1>
                    <p className="text-xs text-muted-fg mt-1 max-w-2xl">
                        Accounts, access, security signals, configuration and recent administrative
                        actions — every figure a live count from the database.
                    </p>
                </div>
            </div>

            {/* KPI cards — 2 columns on phones, 4 from lg up */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
                {kpis.map(({ label, value, detail, icon: Icon, attention }) => (
                    <div
                        key={label}
                        className={`bg-card border rounded-lg p-4 shadow-sm flex items-start justify-between min-h-[104px] ${
                            attention ? 'border-secondary bg-secondary/10' : 'border-border'
                        }`}
                    >
                        <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-fg block">
                                {label}
                            </span>
                            <span className="font-display text-2xl font-bold text-foreground block mt-2 break-words">
                                {value}
                            </span>
                            <span className="text-[10px] text-muted-fg block mt-1">{detail}</span>
                        </div>
                        <div
                            className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 ${
                                attention ? 'bg-secondary/20 text-secondary-fg' : 'bg-primary/10 text-primary'
                            }`}
                        >
                            <Icon className="w-4 h-4" />
                        </div>
                    </div>
                ))}
            </div>

            {/* Needs attention + quick actions */}
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.7fr)]">
                <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
                    <div className="flex items-center justify-between border-b border-border px-5 py-4">
                        <div>
                            <h2 className="font-display font-bold text-foreground text-sm">
                                Needs attention
                            </h2>
                            <p className="text-[11px] text-muted-fg">
                                {attentionRows.length > 0
                                    ? 'Active items, ordered by severity'
                                    : 'Nothing currently requires action'}
                            </p>
                        </div>
                        <AlertTriangle
                            className={`w-5 h-5 ${
                                attentionRows.length > 0 ? 'text-secondary-fg' : 'text-muted-fg'
                            }`}
                        />
                    </div>

                    {attentionRows.length === 0 ? (
                        <div className="px-5 py-12 text-center">
                            <BadgeCheck className="w-7 h-7 text-success mx-auto mb-2" />
                            <p className="text-xs font-semibold text-foreground">
                                No security or account issues detected.
                            </p>
                            <p className="text-[11px] text-muted-fg mt-1">
                                Nothing in the last 24 hours needs administrator review.
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-border">
                            {attentionRows.map((row) => (
                                <button
                                    key={row.label}
                                    onClick={() => router.visit(row.to)}
                                    className="w-full grid grid-cols-[auto_1fr_auto] items-center gap-3 px-5 py-3 text-left hover:bg-muted cursor-pointer"
                                >
                                    <span
                                        className={`min-w-16 rounded px-2 py-1 text-center text-[10px] font-bold uppercase ${
                                            row.severity === 'High'
                                                ? 'bg-destructive/10 text-destructive'
                                                : row.severity === 'Medium'
                                                  ? 'bg-secondary/20 text-secondary-fg'
                                                  : 'bg-muted text-muted-fg'
                                        }`}
                                    >
                                        {row.severity}
                                    </span>
                                    <span className="min-w-0">
                                        <span className="block text-sm font-semibold text-foreground">
                                            {row.label}
                                        </span>
                                        <span className="block text-[11px] text-muted-fg truncate">
                                            {row.description}
                                        </span>
                                    </span>
                                    <span className="flex items-center gap-3">
                                        <span className="font-display text-xl font-bold text-foreground">
                                            {row.count}
                                        </span>
                                        <ArrowUpRight className="w-4 h-4 text-muted-fg" />
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                <div className="bg-primary text-primary-fg rounded-lg p-5 shadow-sm flex flex-col">
                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="font-display font-bold text-sm">Quick actions</h2>
                            <p className="text-[11px] text-primary-fg/60">Common administrative tasks</p>
                        </div>
                        <Settings className="w-5 h-5 text-secondary" />
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2 flex-1">
                        {quickActions.map(({ label, to, icon: Icon }, index) => (
                            <button
                                key={label}
                                onClick={() => router.visit(to)}
                                className={`h-auto min-h-16 rounded-md px-3 py-3 text-xs font-semibold flex flex-col items-center justify-center gap-1.5 cursor-pointer ${
                                    index === 0
                                        ? 'bg-secondary text-secondary-fg hover:bg-secondary/85'
                                        : 'border border-primary-fg/20 bg-primary-fg/5 hover:bg-primary-fg/10'
                                }`}
                            >
                                <Icon className="w-4 h-4" />
                                {label}
                            </button>
                        ))}
                    </div>

                    <div className="mt-4 pt-4 border-t border-primary-fg/15">
                        <p className="text-[10px] uppercase tracking-wider text-primary-fg/50 font-bold mb-2">
                            Accounts by role
                        </p>
                        {roleBreakdown.length === 0 ? (
                            <p className="text-[11px] text-primary-fg/60">No accounts on record.</p>
                        ) : (
                            <div className="flex flex-wrap gap-1.5">
                                {roleBreakdown.map(([role, count]) => (
                                    <span
                                        key={role}
                                        className="text-[10px] font-semibold rounded px-2 py-0.5 bg-primary-fg/10 text-primary-fg/80"
                                    >
                                        {roleLabels[role] ?? role}: {count}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Charts — single column below lg, 3-up from lg up */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <CollectionsChart data={collections} />
                <PlotStatusChart data={plotStatusData} />
            </div>

            {/* Administrative activity */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
                <div className="flex items-center justify-between border-b border-border px-5 py-4">
                    <div>
                        <h2 className="font-display font-bold text-foreground text-sm">
                            Administrative activity
                        </h2>
                        <p className="text-[11px] text-muted-fg">
                            Most recent {security.recentActivity.length} audit events, highest risk
                            first
                        </p>
                    </div>
                    <button
                        onClick={() => router.visit('/admin/audit')}
                        className="px-3 py-1.5 rounded-md border border-border text-xs font-semibold text-primary hover:bg-muted cursor-pointer inline-flex items-center gap-1"
                    >
                        View all <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                </div>

                {security.recentActivity.length === 0 ? (
                    <div className="px-5 py-12 text-center">
                        <p className="text-xs text-muted-fg">No audit events recorded yet.</p>
                    </div>
                ) : (
                    <>
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-muted/70 uppercase text-muted-fg">
                                    <tr>
                                        <th className="px-5 py-3 font-bold">Risk</th>
                                        <th className="px-5 py-3 font-bold">Time</th>
                                        <th className="px-5 py-3 font-bold">User</th>
                                        <th className="px-5 py-3 font-bold">Module</th>
                                        <th className="px-5 py-3 font-bold">Action</th>
                                        <th className="px-5 py-3 font-bold">Description</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {security.recentActivity.map((log) => (
                                        <tr key={log.id} className="hover:bg-muted/50">
                                            <td className="px-5 py-3">
                                                {log.risk_level ? (
                                                    <span
                                                        className={`rounded px-2 py-1 text-[10px] font-bold uppercase ${
                                                            log.risk_level === 'high'
                                                                ? 'bg-destructive/10 text-destructive'
                                                                : log.risk_level === 'medium'
                                                                  ? 'bg-secondary/20 text-secondary-fg'
                                                                  : 'bg-muted text-muted-fg'
                                                        }`}
                                                    >
                                                        {log.risk_level}
                                                    </span>
                                                ) : (
                                                    <span className="text-muted-fg">—</span>
                                                )}
                                            </td>
                                            <td className="px-5 py-3 font-mono text-[10px] text-muted-fg whitespace-nowrap">
                                                {log.created_at
                                                    ? new Date(log.created_at.replace(' ', 'T')).toLocaleString()
                                                    : '—'}
                                            </td>
                                            <td className="px-5 py-3 text-foreground">
                                                {log.user_email ?? 'System'}
                                            </td>
                                            <td className="px-5 py-3 font-semibold text-primary">
                                                {moduleLabels[log.module] ?? log.module}
                                            </td>
                                            <td className="px-5 py-3 font-semibold text-foreground">
                                                {log.action}
                                            </td>
                                            <td className="px-5 py-3 text-muted-fg">
                                                <span className="block max-w-[320px] truncate">
                                                    {log.description}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="md:hidden divide-y divide-border">
                            {security.recentActivity.map((log) => (
                                <div key={log.id} className="px-5 py-3">
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                        <span className="text-[10px] font-bold uppercase text-primary">
                                            {moduleLabels[log.module] ?? log.module}
                                        </span>
                                        <span className="font-mono text-[10px] text-muted-fg">
                                            {log.created_at
                                                ? new Date(log.created_at.replace(' ', 'T')).toLocaleString()
                                                : ''}
                                        </span>
                                    </div>
                                    <p className="text-xs font-semibold text-foreground">
                                        {log.action}
                                    </p>
                                    <p className="text-[11px] text-muted-fg mt-0.5">
                                        {log.description}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </div>

            {/* Configuration */}
            <div className="grid gap-4 md:grid-cols-2">
                <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
                    <h2 className="font-display font-bold text-foreground text-sm mb-4">
                        System configuration
                    </h2>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
                        <dt className="text-muted-fg">Cemetery</dt>
                        <dd className="font-semibold text-foreground">
                            {configuration.settings.cemetery_name}
                        </dd>
                        <dt className="text-muted-fg">Address</dt>
                        <dd className={configuration.addressConfigured ? 'text-foreground' : 'text-destructive font-semibold'}>
                            {configuration.settings.address || 'Not configured'}
                        </dd>
                        <dt className="text-muted-fg">Office contact</dt>
                        <dd className="text-foreground">
                            {configuration.settings.office_contact || '—'}
                        </dd>
                        <dt className="text-muted-fg">Visiting hours</dt>
                        <dd className="text-foreground">
                            {configuration.settings.visiting_hours || '—'}
                        </dd>
                        <dt className="text-muted-fg">Default department</dt>
                        <dd className="text-foreground">
                            {configuration.settings.default_department || '—'}
                        </dd>
                    </dl>
                    <button
                        onClick={() => router.visit('/admin/settings')}
                        className="mt-4 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                        Edit settings
                    </button>
                </div>

                <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
                    <h2 className="font-display font-bold text-foreground text-sm mb-4">
                        Activity &amp; directory volume
                    </h2>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
                        <dt className="text-muted-fg">Audit events recorded</dt>
                        <dd className="font-semibold text-foreground">
                            {security.totalAuditEvents.toLocaleString()}
                        </dd>
                        <dt className="text-muted-fg">Successful logins (24 h)</dt>
                        <dd className="font-semibold text-foreground">{security.logins24h}</dd>
                        <dt className="text-muted-fg">Outstanding balance</dt>
                        <dd className="font-semibold text-foreground">
                            {formatPeso(summary.outstandingBalance)}
                        </dd>
                        <dt className="text-muted-fg">Clients on file</dt>
                        <dd className="font-semibold text-foreground">
                            {summary.totalClients.toLocaleString()}
                        </dd>
                        <dt className="text-muted-fg">Deceased records</dt>
                        <dd className="font-semibold text-foreground">
                            {summary.totalDeceasedRecords.toLocaleString()}
                        </dd>
                        <dt className="text-muted-fg">Released contracts</dt>
                        <dd className="font-semibold text-foreground">
                            {summary.releasedContracts.toLocaleString()}
                        </dd>
                    </dl>
                    {configuration.disabledFlags.length > 0 && (
                        <div className="mt-4 pt-4 border-t border-border">
                            <p className="text-[10px] uppercase tracking-wider text-muted-fg font-bold mb-2">
                                Disabled feature flags
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {configuration.disabledFlags.map((flag) => (
                                    <span
                                        key={flag}
                                        className="text-[10px] font-semibold rounded px-2 py-0.5 bg-secondary/20 text-secondary-fg"
                                    >
                                        {flag}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

DashboardPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
