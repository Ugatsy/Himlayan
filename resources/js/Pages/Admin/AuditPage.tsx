import React, { useEffect, useState, useMemo } from 'react';
import {
    ShieldAlert,
    Activity,
    RefreshCw,
    Search,
    Shield,
    Filter,
    LogIn,
    AlertTriangle,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { ActivityLog } from '@/types';
import AdminLayout from '@/Layouts/AdminLayout';

const LOGIN_ACTIONS = new Set(['LOGIN_SUCCESS', 'GOOGLE_LOGIN_SUCCESS']);
const FAILED_LOGIN_ACTIONS = new Set([
    'LOGIN_FAILED',
    'GOOGLE_LOGIN_REJECTED',
    'GOOGLE_LOGIN_UNKNOWN_USER',
    'SSO_REJECTED_UNAUTHORIZED',
    'GOOGLE_LOGIN_INACTIVE_USER',
]);

export default function AuditPage() {
    const [logs, setLogs] = useState<ActivityLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [selectedAccount, setSelectedAccount] = useState<string>('ALL');
    const [actionFilter, setActionFilter] = useState<string>('ALL');
    const [page, setPage] = useState(1);
    const pageSize = 10;

    const fetchLogs = async () => {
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
    };

    useEffect(() => {
        fetchLogs();
    }, []);

    // Compute Login Stats
    const stats = useMemo(() => {
        const totalLogs = logs.length;
        const logins = logs.filter((l) => LOGIN_ACTIONS.has(l.action));
        const adminLogins = logins.filter((l) => l.user_email?.includes('admin@')).length;
        const failedLogins = logs.filter((l) => FAILED_LOGIN_ACTIONS.has(l.action)).length;
        const deniedAttempts = logs.filter((l) => l.action === 'ACCESS_DENIED').length;

        return {
            totalLogs,
            totalLogins: logins.length,
            adminLogins,
            failedLogins,
            deniedAttempts,
        };
    }, [logs]);

    // Filtered Logs
    const filteredLogs = useMemo(() => {
        return logs.filter((l) => {
            // Account filter
            if (selectedAccount !== 'ALL') {
                if (selectedAccount === 'admin' && !l.user_email?.includes('admin@')) return false;
            }

            // Action filter
            if (actionFilter === 'LOGIN' && !LOGIN_ACTIONS.has(l.action)) return false;
            if (actionFilter === 'FAILED' && !FAILED_LOGIN_ACTIONS.has(l.action)) return false;
            if (actionFilter === 'RISK' && l.action !== 'ACCESS_DENIED') return false;
            if (
                actionFilter === 'SYSTEM' &&
                (LOGIN_ACTIONS.has(l.action) ||
                    FAILED_LOGIN_ACTIONS.has(l.action) ||
                    l.action === 'ACCESS_DENIED')
            )
                return false;

            // Search query
            if (search.trim()) {
                const q = search.toLowerCase();
                const matchEmail = l.user_email?.toLowerCase().includes(q);
                const matchAction = l.action.toLowerCase().includes(q);
                const matchModule = l.module.toLowerCase().includes(q);
                const matchDesc = l.description.toLowerCase().includes(q);
                if (!matchEmail && !matchAction && !matchModule && !matchDesc) return false;
            }

            return true;
        });
    }, [logs, selectedAccount, actionFilter, search]);

    // Reset to first page whenever filters change
    useEffect(() => {
        setPage(1);
    }, [selectedAccount, actionFilter, search]);

    const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
    const currentPage = Math.min(page, totalPages);
    const paginatedLogs = filteredLogs.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    const getRoleBadge = (email?: string) => {
        if (!email) return <span className="text-slate-400 font-medium">System</span>;
        if (email.includes('admin@')) {
            return (
                <span className="inline-flex items-center gap-1 bg-purple-50 text-purple-800 border border-purple-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                    <Shield className="w-3 h-3 text-purple-600" /> Super Admin ({email})
                </span>
            );
        }
        return <span className="text-slate-700 font-semibold">{email}</span>;
    };

    const getActionBadge = (action: string) => {
        if (LOGIN_ACTIONS.has(action)) {
            return (
                <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-900 border border-emerald-300 px-2 py-0.5 rounded text-[10px] font-bold">
                    <LogIn className="w-3 h-3 text-emerald-700" /> {action.replace(/_/g, ' ')}
                </span>
            );
        }
        if (FAILED_LOGIN_ACTIONS.has(action)) {
            return (
                <span className="inline-flex items-center gap-1 bg-rose-100 text-rose-900 border border-rose-300 px-2 py-0.5 rounded text-[10px] font-bold">
                    <AlertTriangle className="w-3 h-3 text-rose-600" /> {action.replace(/_/g, ' ')}
                </span>
            );
        }
        if (action === 'ACCESS_DENIED') {
            return (
                <span className="inline-flex items-center gap-1 bg-rose-600 text-white border border-rose-700 px-2 py-0.5 rounded text-[10px] font-bold">
                    <ShieldAlert className="w-3 h-3" /> ACCESS DENIED
                </span>
            );
        }
        return (
            <span className="bg-slate-100 text-slate-800 border border-slate-200 px-2 py-0.5 rounded text-[10px] font-bold">
                {action}
            </span>
        );
    };

    return (
        <div className="space-y-6">
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">
                        Security & Authentication Audit
                    </span>
                    <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">
                        System Audit Trail Logs
                    </h1>
                    <p className="text-xs text-slate-500 mt-1">
                        Real-time activity and access monitoring for RCC Clerk, Cemetery Engineer, and Super Admin
                        user logins.
                    </p>
                </div>

                <button
                    onClick={fetchLogs}
                    disabled={loading}
                    className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs transition-all cursor-pointer shrink-0 self-start sm:self-auto"
                >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    <span>Refresh Logs</span>
                </button>
            </div>

            {/* Login Monitoring Summary Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            Super Admin Logins
                        </span>
                        <Shield className="w-4 h-4 text-purple-600" />
                    </div>
                    <div className="text-2xl font-bold text-slate-900 mt-2">{stats.adminLogins}</div>
                    <span className="text-[11px] text-purple-700 font-medium">admin@himlayan.gov.ph</span>
                </div>

                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            Total Audit Events
                        </span>
                        <Activity className="w-4 h-4 text-slate-600" />
                    </div>
                    <div className="text-2xl font-bold text-slate-900 mt-2">{stats.totalLogs}</div>
                    <span className="text-[11px] text-slate-500 font-medium">Recorded Session Logs</span>
                </div>

                <div className={`rounded-2xl p-4 shadow-xs border ${stats.deniedAttempts > 0 ? 'bg-rose-50/70 border-rose-200' : 'bg-white border-slate-200/80'}`}>
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            Blocked Access Attempts
                        </span>
                        <ShieldAlert className={`w-4 h-4 ${stats.deniedAttempts > 0 ? 'text-rose-600' : 'text-slate-400'}`} />
                    </div>
                    <div className={`text-2xl font-bold mt-2 ${stats.deniedAttempts > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                        {stats.deniedAttempts}
                    </div>
                    <span className={`text-[11px] font-medium ${stats.deniedAttempts > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                        {stats.deniedAttempts > 0 ? '⚠ Risk — review below' : 'No risk events'}
                    </span>
                </div>

                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            Failed Logins
                        </span>
                        <AlertTriangle className="w-4 h-4 text-amber-500" />
                    </div>
                    <div className="text-2xl font-bold text-slate-900 mt-2">{stats.failedLogins}</div>
                    <span className="text-[11px] text-slate-500 font-medium">Invalid credential attempts</span>
                </div>
            </div>

            {/* Search & Filtering Bar */}
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs space-y-3 md:space-y-0 md:flex md:items-center md:justify-between md:gap-4">
                <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search email, action, module or description..."
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-500 transition-all placeholder:text-slate-400"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 text-slate-500 text-xs shrink-0">
                        <Filter className="w-3.5 h-3.5" />
                        <span className="font-semibold">Account:</span>
                    </div>
                    <select
                        value={selectedAccount}
                        onChange={(e) => setSelectedAccount(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-emerald-500 cursor-pointer font-medium"
                    >
                        <option value="ALL">All Accounts</option>
                        <option value="admin">Super Admin (admin@himlayan.gov.ph)</option>
                    </select>

                    <select
                        value={actionFilter}
                        onChange={(e) => setActionFilter(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-emerald-500 cursor-pointer font-medium"
                    >
                        <option value="ALL">All Actions</option>
                        <option value="LOGIN">User Logins Only</option>
                        <option value="FAILED">Failed Logins</option>
                        <option value="RISK">⚠ Blocked Access (Risk)</option>
                        <option value="SYSTEM">System &amp; Operations</option>
                    </select>
                </div>
            </div>

            {/* Audit Log Table */}
            <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
                {loading ? (
                    <div className="p-12 text-center text-slate-500 text-xs">Loading audit logs...</div>
                ) : filteredLogs.length === 0 ? (
                    <div className="p-12 text-center text-slate-500 text-xs">
                        No audit logs found matching the selected criteria.
                    </div>
                ) : (
                    <>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs text-slate-600">
                                <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                                    <tr>
                                        <th className="p-4">Timestamp</th>
                                        <th className="p-4">Module</th>
                                        <th className="p-4">Action</th>
                                        <th className="p-4">User Account</th>
                                        <th className="p-4">Description</th>
                                        <th className="p-4">Attempted URL</th>
                                        <th className="p-4">Risk</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {paginatedLogs.map((l) => (
                                        <tr key={l.id} className={`transition-colors ${l.action === 'ACCESS_DENIED' ? 'bg-rose-50/50 hover:bg-rose-50' : 'hover:bg-slate-50/80'}`}>
                                            <td className="p-4 font-mono text-slate-500 whitespace-nowrap">
                                                {l.created_at
                                                    ? new Date(l.created_at).toLocaleString()
                                                    : l.createdAt
                                                      ? new Date(l.createdAt).toLocaleString()
                                                      : 'N/A'}
                                            </td>
                                            <td className="p-4 font-bold text-emerald-800">{l.module}</td>
                                            <td className="p-4">{getActionBadge(l.action)}</td>
                                            <td className="p-4 whitespace-nowrap">{getRoleBadge(l.user_email)}</td>
                                            <td className="p-4 text-slate-700 font-medium leading-relaxed">
                                                {l.description}
                                            </td>
                                            <td className="p-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                                                {l.attempted_url ?? '—'}
                                            </td>
                                            <td className="p-4 whitespace-nowrap">
                                                {l.risk_level === 'high' ? (
                                                    <span className="inline-flex items-center gap-1 bg-rose-600 text-white px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide">
                                                        ⚠ High
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-300">—</span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-4">
                            <span className="text-[11px] text-slate-500 font-medium">
                                Showing {filteredLogs.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}–
                                {Math.min(currentPage * pageSize, filteredLogs.length)} of {filteredLogs.length} entries
                            </span>
                            <div className="flex items-center gap-1.5">
                                <button
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    disabled={currentPage <= 1}
                                    className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                >
                                    Prev
                                </button>
                                <span className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-slate-900 text-white">
                                    {currentPage} / {totalPages}
                                </span>
                                <button
                                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    disabled={currentPage >= totalPages}
                                    className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                >
                                    Next
                                </button>
                            </div>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}

AuditPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
