import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Activity,
    AlertTriangle,
    Filter,
    LogIn,
    RefreshCw,
    Search,
    Shield,
    ShieldAlert,
    ShieldCheck,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { ActivityLog } from '@/types';
import AdminLayout from '@/Layouts/AdminLayout';
import {
    AdminBadge,
    AdminEmptyState,
    AdminInput,
    AdminPageHeader,
    AdminPagination,
    AdminPanel,
    AdminSelect,
    AdminSkeleton,
    AdminStatCard,
    AdminTable,
    AdminTableBody,
    AdminTableHead,
    AdminTd,
    AdminTh,
    AdminTr,
} from '@/Components/Admin/AdminUi';

const LOGIN_ACTIONS = new Set(['LOGIN_SUCCESS', 'GOOGLE_LOGIN_SUCCESS']);
const FAILED_LOGIN_ACTIONS = new Set([
    'LOGIN_FAILED',
    'GOOGLE_LOGIN_REJECTED',
    'GOOGLE_LOGIN_UNKNOWN_USER',
    'SSO_REJECTED_UNAUTHORIZED',
    'GOOGLE_LOGIN_INACTIVE_USER',
]);

const PAGE_SIZE = 10;

/** Module codes recorded by the backend, labelled for administrators. */
const MODULE_LABELS: Record<string, string> = {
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

const formatTimestamp = (log: ActivityLog): string => {
    const raw = log.created_at ?? log.createdAt;
    if (!raw) return '—';
    // SQLite/MySQL return "YYYY-MM-DD HH:MM:SS"; make it parseable by Date.
    const date = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

function ActionBadge({ action }: { action: string }) {
    if (action === 'ACCESS_DENIED') {
        return (
            <AdminBadge tone="danger" icon={<ShieldAlert className="w-3 h-3" />}>
                Access denied
            </AdminBadge>
        );
    }
    if (FAILED_LOGIN_ACTIONS.has(action)) {
        return (
            <AdminBadge tone="danger" icon={<AlertTriangle className="w-3 h-3" />}>
                {action.replace(/_/g, ' ')}
            </AdminBadge>
        );
    }
    if (LOGIN_ACTIONS.has(action)) {
        return (
            <AdminBadge tone="success" icon={<LogIn className="w-3 h-3" />}>
                {action.replace(/_/g, ' ')}
            </AdminBadge>
        );
    }
    return <AdminBadge tone="muted">{action.replace(/_/g, ' ')}</AdminBadge>;
}

function UserBadge({ email }: { email?: string }) {
    if (!email) {
        return <span className="text-[11px] text-muted-fg">System</span>;
    }
    if (email.includes('admin@')) {
        return (
            <AdminBadge tone="primary" icon={<Shield className="w-3 h-3" />}>
                Super Admin
            </AdminBadge>
        );
    }
    return <span className="text-xs font-semibold text-foreground">{email}</span>;
}

export default function AuditPage() {
    const [logs, setLogs] = useState<ActivityLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [selectedAccount, setSelectedAccount] = useState<string>('ALL');
    const [actionFilter, setActionFilter] = useState<string>('ALL');
    const [page, setPage] = useState(1);

    const fetchLogs = useCallback(async () => {
        setLoading(true);
        try {
            const res = await window.axios.get('/api/audit');
            if (res.data?.success) {
                setLogs(res.data.data);
            }
        } catch (err) {
            console.error('Error fetching audit logs:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchLogs();
    }, [fetchLogs]);

    // Counters are derived from the loaded rows only — never fabricated.
    const stats = useMemo(() => {
        const logins = logs.filter((l) => LOGIN_ACTIONS.has(l.action));
        return {
            totalLogs: logs.length,
            adminLogins: logins.filter((l) => l.user_email?.includes('admin@')).length,
            failedLogins: logs.filter((l) => FAILED_LOGIN_ACTIONS.has(l.action)).length,
            deniedAttempts: logs.filter((l) => l.action === 'ACCESS_DENIED').length,
        };
    }, [logs]);

    const filteredLogs = useMemo(() => {
        return logs.filter((l) => {
            if (selectedAccount === 'admin' && !l.user_email?.includes('admin@')) {
                return false;
            }

            if (actionFilter === 'LOGIN' && !LOGIN_ACTIONS.has(l.action)) return false;
            if (actionFilter === 'FAILED' && !FAILED_LOGIN_ACTIONS.has(l.action)) return false;
            if (actionFilter === 'RISK' && l.action !== 'ACCESS_DENIED') return false;
            if (
                actionFilter === 'SYSTEM' &&
                (LOGIN_ACTIONS.has(l.action) ||
                    FAILED_LOGIN_ACTIONS.has(l.action) ||
                    l.action === 'ACCESS_DENIED')
            ) {
                return false;
            }

            if (search.trim()) {
                const q = search.toLowerCase();
                const matches =
                    l.user_email?.toLowerCase().includes(q) ||
                    l.action.toLowerCase().includes(q) ||
                    l.module.toLowerCase().includes(q) ||
                    l.description.toLowerCase().includes(q);
                if (!matches) return false;
            }

            return true;
        });
    }, [logs, selectedAccount, actionFilter, search]);

    // Reset to first page whenever filters change.
    useEffect(() => {
        setPage(1);
    }, [selectedAccount, actionFilter, search]);

    const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const paginatedLogs = filteredLogs.slice(
        (currentPage - 1) * PAGE_SIZE,
        currentPage * PAGE_SIZE,
    );

    const statCards: Array<{
        label: string;
        value: number;
        detail: ReactNode;
        icon: React.ComponentType<{ className?: string }>;
        attention?: boolean;
    }> = [
        {
            label: 'Total Audit Events',
            value: stats.totalLogs,
            detail: 'Recorded session logs',
            icon: Activity,
        },
        {
            label: 'Super Admin Logins',
            value: stats.adminLogins,
            detail: 'Sessions from admin@himlayan.gov.ph',
            icon: Shield,
        },
        {
            label: 'Blocked Access',
            value: stats.deniedAttempts,
            detail: stats.deniedAttempts > 0 ? 'Review the risk rows below' : 'No risk events',
            icon: ShieldAlert,
            attention: stats.deniedAttempts > 0,
        },
        {
            label: 'Failed Logins',
            value: stats.failedLogins,
            detail: 'Invalid credential attempts',
            icon: AlertTriangle,
        },
    ];

    return (
        <div className="space-y-6">
            <AdminPageHeader
                eyebrow="Security &amp; Authentication Audit"
                title="System Audit Trail Logs"
                description="Real-time activity and access monitoring for Super Admin, RCC Clerk and Cemetery Engineer accounts."
                actions={
                    <button
                        onClick={() => void fetchLogs()}
                        disabled={loading}
                        className="inline-flex items-center gap-2 rounded-md bg-primary hover:bg-primary-dark disabled:opacity-50 text-primary-fg text-xs font-bold px-4 py-2 cursor-pointer"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Refresh Logs
                    </button>
                }
            />

            {/* Login monitoring summary */}
            {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <AdminSkeleton key={i} className="h-28" />
                    ))}
                </div>
            ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {statCards.map(({ label, value, detail, icon, attention }) => (
                        <AdminStatCard
                            key={label}
                            label={label}
                            value={value.toLocaleString()}
                            detail={detail}
                            icon={icon}
                            attention={attention}
                        />
                    ))}
                </div>
            )}

            {/* Search & filtering */}
            <AdminPanel className="p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <AdminInput
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search email, action, module or description..."
                        aria-label="Search audit logs"
                        icon={<Search className="w-4 h-4" />}
                        className="lg:max-w-md"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-fg">
                            <Filter className="w-3.5 h-3.5" />
                            Filter
                        </span>
                        <AdminSelect
                            value={selectedAccount}
                            onChange={(e) => setSelectedAccount(e.target.value)}
                            aria-label="Filter by account"
                            className="w-auto"
                        >
                            <option value="ALL">All Accounts</option>
                            <option value="admin">Super Admin (admin@himlayan.gov.ph)</option>
                        </AdminSelect>

                        <AdminSelect
                            value={actionFilter}
                            onChange={(e) => setActionFilter(e.target.value)}
                            aria-label="Filter by action"
                            className="w-auto"
                        >
                            <option value="ALL">All Actions</option>
                            <option value="LOGIN">User Logins Only</option>
                            <option value="FAILED">Failed Logins</option>
                            <option value="RISK">Blocked Access (Risk)</option>
                            <option value="SYSTEM">System &amp; Operations</option>
                        </AdminSelect>
                    </div>
                </div>
            </AdminPanel>

            {/* Audit log table */}
            <AdminPanel className="overflow-hidden">
                {loading ? (
                    <div className="p-12 text-center">
                        <AdminSkeleton className="h-4 w-40 mx-auto" />
                        <p className="text-[11px] text-muted-fg mt-3">Loading audit logs...</p>
                    </div>
                ) : filteredLogs.length === 0 ? (
                    <AdminEmptyState
                        icon={ShieldCheck}
                        title="No audit logs found"
                        description="Nothing matches the selected filters. Widen the search or clear the action filter."
                    />
                ) : (
                    <>
                        <AdminTable>
                            <AdminTableHead>
                                <AdminTh>Timestamp</AdminTh>
                                <AdminTh>Module</AdminTh>
                                <AdminTh>Action</AdminTh>
                                <AdminTh>User Account</AdminTh>
                                <AdminTh>Description</AdminTh>
                                <AdminTh>Attempted URL</AdminTh>
                                <AdminTh>Risk</AdminTh>
                            </AdminTableHead>
                            <AdminTableBody>
                                {paginatedLogs.map((log) => (
                                    <AdminTr
                                        key={log.id}
                                        className={
                                            log.action === 'ACCESS_DENIED' ? 'bg-destructive/5' : ''
                                        }
                                    >
                                        <AdminTd className="font-mono text-[10px] text-muted-fg whitespace-nowrap">
                                            {formatTimestamp(log)}
                                        </AdminTd>
                                        <AdminTd className="font-semibold text-primary">
                                            {MODULE_LABELS[log.module] ?? log.module}
                                        </AdminTd>
                                        <AdminTd>
                                            <ActionBadge action={log.action} />
                                        </AdminTd>
                                        <AdminTd className="whitespace-nowrap">
                                            <UserBadge email={log.user_email} />
                                        </AdminTd>
                                        <AdminTd className="text-foreground">
                                            <span className="block max-w-[340px]">
                                                {log.description}
                                            </span>
                                        </AdminTd>
                                        <AdminTd className="font-mono text-[10px] text-muted-fg">
                                            <span className="block max-w-[200px] truncate">
                                                {log.attempted_url ?? '—'}
                                            </span>
                                        </AdminTd>
                                        <AdminTd>
                                            {log.risk_level === 'high' ? (
                                                <AdminBadge tone="danger">High</AdminBadge>
                                            ) : (
                                                <span className="text-muted-fg">—</span>
                                            )}
                                        </AdminTd>
                                    </AdminTr>
                                ))}
                            </AdminTableBody>
                        </AdminTable>

                        <AdminPagination
                            page={currentPage}
                            totalPages={totalPages}
                            totalItems={filteredLogs.length}
                            pageSize={PAGE_SIZE}
                            onChange={setPage}
                        />
                    </>
                )}
            </AdminPanel>
        </div>
    );
}

AuditPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;