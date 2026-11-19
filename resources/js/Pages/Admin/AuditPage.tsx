import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Filter, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ActivityLog } from '@/types';
import AdminLayout from '@/Layouts/AdminLayout';
import { AdminPageHeader } from '@/Components/Admin/AdminUi';
import PaginationRow from '@/Components/Reports/PaginationRow';
import { SelectField, inputCls } from '@/Components/Reports/FilterFields';
import {
    ACCOUNT_OPTIONS,
    ACTION_OPTIONS,
    AUDIT_PAGE_SIZE,
    CATEGORY_PARAMS,
    MODULE_LABELS,
    ActionBadge,
    UserBadge,
    auditFilterChips,
    formatTimestamp,
} from '@/Components/Admin/Audit/auditView';

/** Whole-table card counts returned by the paginated audit endpoint. */
interface AuditSummary {
    total: number;
    admin_logins: number;
    failed_logins: number;
    denied: number;
}

interface AuditPagination {
    page: number;
    perPage: number;
    total: number;
    totalPages: number;
}

const ACCENT = {
    default: 'text-foreground',
    emerald: 'text-primary',
    amber: 'text-secondary-fg',
    rose: 'text-destructive',
} as const;

export default function AuditPage() {
    const [logs, setLogs] = useState<ActivityLog[]>([]);
    const [summary, setSummary] = useState<AuditSummary | null>(null);
    const [pagination, setPagination] = useState<AuditPagination | null>(null);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [account, setAccount] = useState('ALL');
    const [action, setAction] = useState('ALL');
    const [page, setPage] = useState(1);
    const [refreshTick, setRefreshTick] = useState(0);
    const deferredSearch = useDeferredValue(search);

    // Discard responses that lose the race to a newer request.
    const requestSeq = useRef(0);

    // Filter changes jump back to page 1 in the same batch, so the fetch that
    // follows already carries the new page (same as the Cemetery Admin table pages).
    const handleSearchChange = (value: string) => {
        setSearch(value);
        setPage(1);
    };
    const handleAccountChange = (value: string) => {
        setAccount(value);
        setPage(1);
    };
    const handleActionChange = (value: string) => {
        setAction(value);
        setPage(1);
    };
    const clearFilters = () => {
        setSearch('');
        setAccount('ALL');
        setAction('ALL');
        setPage(1);
    };

    const params = useMemo(() => {
        const p: Record<string, string | number> = { page, per_page: AUDIT_PAGE_SIZE };
        const q = deferredSearch.trim();
        if (q) p.q = q;
        if (account !== 'ALL') p.account = account;
        const category = CATEGORY_PARAMS[action];
        if (category) p.category = category;
        return p;
    }, [page, deferredSearch, account, action]);

    const fetchLogs = useCallback(
        async (silent = false) => {
            const seq = ++requestSeq.current;
            if (!silent) setLoading(true);
            try {
                const res = await window.axios.get('/api/audit', { params });
                if (seq !== requestSeq.current || !res.data?.success) return;
                setLogs(res.data.data ?? []);
                setSummary(res.data.summary ?? null);
                setPagination(res.data.pagination ?? null);
            } catch (err) {
                if (seq !== requestSeq.current) return;
                console.error('Error fetching audit logs:', err);
            } finally {
                if (seq === requestSeq.current && !silent) setLoading(false);
            }
        },
        [params],
    );

    useEffect(() => {
        void fetchLogs();
    }, [fetchLogs, refreshTick]);

    const chips = auditFilterChips(account, action);
    const resultCount = pagination?.total ?? 0;
    const busy = loading && logs.length === 0;
    const noRows = !busy && resultCount === 0;
    const counts = summary ?? { total: 0, admin_logins: 0, failed_logins: 0, denied: 0 };

    const summaryCards: Array<{ label: string; value: number; accent: keyof typeof ACCENT }> = [
        { label: 'Total audit events', value: counts.total, accent: 'default' },
        { label: 'Super admin logins', value: counts.admin_logins, accent: 'emerald' },
        { label: 'Blocked access', value: counts.denied, accent: 'rose' },
        { label: 'Failed logins', value: counts.failed_logins, accent: 'amber' },
    ];

    return (
        <div className="h-full flex flex-col gap-4 lg:gap-6 min-h-0">
            {/* Pinned shell: header + filters stay put, the table scrolls below */}
            <div className="shrink-0 space-y-4">
                <AdminPageHeader
                    eyebrow="Security &amp; Authentication Audit"
                    title="System Audit Trail Logs"
                    description="Real-time activity and access monitoring for Super Admin, Cemetery Admin and Cemetery Engineer accounts."
                    actions={
                        <button
                            type="button"
                            onClick={() => setRefreshTick((t) => t + 1)}
                            disabled={loading}
                            className="border border-border bg-card hover:bg-muted text-foreground font-bold px-3 py-2 rounded-md text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            title="Reload the audit archive"
                        >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Refresh Logs
                        </button>
                    }
                />

                {/* Filters — same card, chips and record count as the Cemetery Admin tables */}
                <div className="bg-card border border-border/80 rounded-md p-4 shadow-sm space-y-3">
                    <div className="flex flex-wrap items-end gap-3">
                        <div className="flex-1 min-w-[180px]">
                            <label
                                className="block text-[10px] font-bold uppercase text-muted-fg mb-1"
                                htmlFor="audit-search"
                            >
                                Search
                            </label>
                            <div className="relative">
                                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-fg pointer-events-none" />
                                <input
                                    id="audit-search"
                                    type="search"
                                    value={search}
                                    onChange={(e) => handleSearchChange(e.target.value)}
                                    placeholder="Email, action, module or description…"
                                    className={`${inputCls} pl-9`}
                                />
                            </div>
                        </div>
                        <SelectField
                            id="audit-account"
                            label="Account"
                            value={account}
                            onChange={handleAccountChange}
                            options={ACCOUNT_OPTIONS}
                        />
                        <SelectField
                            id="audit-action"
                            label="Action"
                            value={action}
                            onChange={handleActionChange}
                            options={ACTION_OPTIONS}
                        />
                        <button
                            type="button"
                            onClick={clearFilters}
                            disabled={chips.length === 0 && deferredSearch.trim() === ''}
                            className="px-3 py-2 rounded-md border border-border text-xs font-bold text-muted-fg hover:bg-muted disabled:opacity-40 cursor-pointer flex items-center gap-1"
                        >
                            <Filter className="w-3.5 h-3.5" />
                            Clear
                        </button>
                    </div>

                    {chips.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border">
                            <span className="text-[10px] font-bold uppercase text-muted-fg">Filters:</span>
                            {chips.map((chip) => (
                                <span
                                    key={chip}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success/10 border border-success/25 text-[10px] font-bold text-success"
                                >
                                    {chip}
                                    <button
                                        type="button"
                                        onClick={clearFilters}
                                        className="hover:text-primary cursor-pointer"
                                        aria-label="Clear filters"
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
                                </span>
                            ))}
                            <span className="ml-auto text-[11px] font-bold text-muted-fg">
                                {resultCount.toLocaleString()} record{resultCount === 1 ? '' : 's'}
                            </span>
                        </div>
                    ) : (
                        <div className="text-[11px] text-muted-fg font-semibold">
                            {resultCount.toLocaleString()} record{resultCount === 1 ? '' : 's'} (no filters)
                        </div>
                    )}
                </div>

                {/* Whole-archive card counts — the filters above describe the table, not the archive */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {summaryCards.map((card) => (
                        <div key={card.label} className="bg-card border border-border/80 rounded-md p-4 shadow-sm">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-fg">
                                {card.label}
                            </div>
                            <p className={`mt-1 text-xl font-display font-bold ${ACCENT[card.accent]}`}>
                                {card.value.toLocaleString()}
                            </p>
                        </div>
                    ))}
                </div>
            </div>

            {/* Table card */}
            <div
                className={`bg-card border border-border/80 rounded-md shadow-sm overflow-hidden flex flex-col flex-1 min-h-0 ${
                    loading && logs.length > 0 ? 'opacity-60 pointer-events-none' : ''
                }`}
            >
                {busy ? (
                    <div className="p-16 text-center text-muted-fg text-xs">
                        <div className="h-8 w-8 rounded-lg bg-muted mx-auto mb-3" />
                        <p className="font-semibold text-muted-fg">Loading audit logs…</p>
                    </div>
                ) : noRows ? (
                    <div className="p-16 text-center text-muted-fg text-xs space-y-2">
                        <ShieldCheck className="w-10 h-10 text-muted-fg/40 mx-auto" />
                        <p className="font-bold text-muted-fg">No audit logs match the current filters.</p>
                        <button
                            type="button"
                            onClick={clearFilters}
                            className="mt-2 px-4 py-2 rounded-md border border-border bg-card text-foreground font-bold text-xs cursor-pointer hover:bg-muted"
                        >
                            Clear Filters
                        </button>
                    </div>
                ) : (
                    <>
                        <div className="flex-1 min-h-0 overflow-auto">
                            <table className="w-full text-left text-xs text-muted-fg border-collapse min-w-[1000px]">
                                <thead>
                                    <tr className="bg-primary text-white">
                                        <th
                                            colSpan={7}
                                            className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase"
                                        >
                                            Security &amp; Authentication Audit
                                        </th>
                                    </tr>
                                    <tr className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider font-bold">
                                        <th className="p-3 pl-6 sticky top-0 z-10 bg-muted border-b border-border">Timestamp</th>
                                        <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Module</th>
                                        <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Action</th>
                                        <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">User Account</th>
                                        <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Description</th>
                                        <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Attempted URL</th>
                                        <th className="p-3 pr-6 sticky top-0 z-10 bg-muted border-b border-border">Risk</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border font-semibold">
                                    {logs.map((log) => (
                                        <tr
                                            key={log.id}
                                            className={`hover:bg-muted/50 ${
                                                log.action === 'ACCESS_DENIED' ? 'bg-destructive/5' : ''
                                            }`}
                                        >
                                            <td className="p-3 pl-6 font-mono text-[10px] text-muted-fg whitespace-nowrap">
                                                {formatTimestamp(log)}
                                            </td>
                                            <td className="p-3 font-bold text-primary">
                                                {MODULE_LABELS[log.module] ?? log.module}
                                            </td>
                                            <td className="p-3">
                                                <ActionBadge action={log.action} />
                                            </td>
                                            <td className="p-3 whitespace-nowrap">
                                                <UserBadge email={log.user_email} action={log.action} />
                                            </td>
                                            <td className="p-3 text-foreground">
                                                <span className="block max-w-[340px]">{log.description}</span>
                                            </td>
                                            <td className="p-3 font-mono text-[10px] text-muted-fg">
                                                <span className="block max-w-[200px] truncate">
                                                    {log.attempted_url ?? '—'}
                                                </span>
                                            </td>
                                            <td className="p-3 pr-6">
                                                {log.risk_level === 'high' ? (
                                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold border bg-destructive/10 text-destructive border-destructive/25">
                                                        High
                                                    </span>
                                                ) : (
                                                    <span className="text-muted-fg">—</span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <PaginationRow
                            page={pagination?.page ?? 1}
                            pageSize={pagination?.perPage ?? AUDIT_PAGE_SIZE}
                            total={resultCount}
                            unit="events"
                            onPageChange={setPage}
                        />
                    </>
                )}
            </div>
        </div>
    );
}

AuditPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
