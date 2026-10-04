import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin, Search } from 'lucide-react';
import type { Plot, PlotAssignment } from '@/types';
import RccLayout from '@/Layouts/RccLayout';
import PlotPickerModal from '@/Components/Admin/PlotPickerModal';
import {
    AdminAlert,
    AdminButton,
    AdminInput,
    AdminPageHeader,
    AdminPanel,
    AdminStatCard,
} from '@/Components/Admin/AdminUi';
import PlotAssignmentTable from '@/Components/PlotAssignment/PlotAssignmentTable';
import {
    AssignmentHistoryModal,
    UnassignPlotModal,
    VerifyAssignmentModal,
} from '@/Components/PlotAssignment/PlotAssignmentDialogs';
import {
    TABS,
    type AssignPlotContract,
    type AssignPlotStats,
    type TabKey,
} from '@/Components/PlotAssignment/plotAssignmentHelpers';

const PAGE_SIZE = 25;

export default function PlotAssignmentPage() {
    const [activeTab, setActiveTab] = useState<TabKey>('unassigned');
    const [contracts, setContracts] = useState<AssignPlotContract[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [total, setTotal] = useState(0);
    const [stats, setStats] = useState<AssignPlotStats>({
        total: 0,
        unassigned: 0,
        assigned: 0,
        verified: 0,
    });

    const [pickerOpen, setPickerOpen] = useState(false);
    const [selectedContract, setSelectedContract] = useState<AssignPlotContract | null>(null);
    const [assigning, setAssigning] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [historyOpen, setHistoryOpen] = useState(false);
    const [historyContract, setHistoryContract] = useState<AssignPlotContract | null>(null);
    const [historyData, setHistoryData] = useState<PlotAssignment[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);

    const [verifyConfirm, setVerifyConfirm] = useState<AssignPlotContract | null>(null);
    const [unassignConfirm, setUnassignConfirm] = useState<AssignPlotContract | null>(null);
    const [actionLoading, setActionLoading] = useState(false);

    const fetchStats = useCallback(async () => {
        try {
            const res = await window.axios.get('/api/assign-plot/stats');
            if (res.data?.success) {
                setStats(res.data.data);
            }
        } catch {
            // stats are non-critical
        }
    }, []);

    const fetchContracts = useCallback(async (p: number, q: string, tab: TabKey) => {
        setLoading(true);
        setError(null);
        try {
            const res = await window.axios.get('/api/assign-plot', {
                params: {
                    page: p,
                    per_page: PAGE_SIZE,
                    search: q || undefined,
                    assignment_status: tab,
                },
            });
            if (res.data?.success) {
                setContracts(res.data.data);
                setTotalPages(res.data.meta?.last_page ?? 1);
                setTotal(res.data.meta?.total ?? 0);
            }
        } catch {
            setError('Failed to load contracts.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchContracts(page, search, activeTab);
        void fetchStats();
    }, [page, activeTab, search, fetchContracts, fetchStats]);

    const handleTabChange = (tab: TabKey) => {
        setActiveTab(tab);
        setPage(1);
        setSearch('');
    };

    const handleConfirmPlot = async (plot: Plot) => {
        if (!selectedContract) return;

        setAssigning(true);
        setError(null);
        try {
            const res = await window.axios.post(
                `/api/assign-plot/${selectedContract.id}/assign`,
                { plot_id: plot.id },
            );
            if (res.data?.success) {
                setPickerOpen(false);
                setSelectedContract(null);
                await fetchContracts(page, search, activeTab);
                await fetchStats();
            } else {
                setError(res.data?.error || 'Failed to assign plot.');
            }
        } catch (err) {
            setError(
                (err as { response?: { data?: { error?: string } } }).response?.data?.error ||
                    'Failed to assign plot.',
            );
        } finally {
            setAssigning(false);
        }
    };

    const runAction = async (
        contract: AssignPlotContract,
        path: 'verify' | 'unassign',
        failureMessage: string,
        onDone: () => void,
    ) => {
        setActionLoading(true);
        setError(null);
        try {
            const res = await window.axios.post(`/api/assign-plot/${contract.id}/${path}`);
            if (res.data?.success) {
                onDone();
                await fetchContracts(page, search, activeTab);
                await fetchStats();
            } else {
                setError(res.data?.error || failureMessage);
            }
        } catch (err) {
            setError(
                (err as { response?: { data?: { error?: string } } }).response?.data?.error ||
                    failureMessage,
            );
        } finally {
            setActionLoading(false);
        }
    };

    const handleVerify = () => {
        if (!verifyConfirm) return;
        void runAction(
            verifyConfirm,
            'verify',
            'Failed to verify assignment.',
            () => setVerifyConfirm(null),
        );
    };

    const handleUnassign = () => {
        if (!unassignConfirm) return;
        void runAction(
            unassignConfirm,
            'unassign',
            'Failed to unassign plot.',
            () => setUnassignConfirm(null),
        );
    };

    const handleOpenHistory = async (contract: AssignPlotContract) => {
        setHistoryContract(contract);
        setHistoryOpen(true);
        setHistoryLoading(true);
        try {
            const res = await window.axios.get(`/api/assign-plot/${contract.id}/history`);
            if (res.data?.success) {
                setHistoryData(res.data.data);
            }
        } catch {
            setHistoryData([]);
        } finally {
            setHistoryLoading(false);
        }
    };

    const statCards = [
        {
            label: 'Total Records',
            value: stats.total,
            detail: 'Imported legacy contracts',
            icon: MapPin,
        },
        {
            label: 'Unassigned',
            value: stats.unassigned,
            detail: stats.unassigned > 0 ? 'Awaiting a plot' : 'All assigned',
            icon: MapPin,
            attention: stats.unassigned > 0,
        },
        {
            label: 'Assigned',
            value: stats.assigned,
            detail: 'Pending verification',
            icon: MapPin,
            attention: stats.assigned > 0,
        },
        {
            label: 'Verified',
            value: stats.verified,
            detail: 'Plot match confirmed',
            icon: MapPin,
        },
    ];

    return (
        <RccLayout>
            <div className="space-y-6">
                <AdminPageHeader
                    eyebrow="Records"
                    title="Plot Assignment Management"
                    description="Manage legacy imported records and assign them to current cemetery map plots."
                />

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

                {/* Tabs */}
                <div className="bg-muted rounded-md p-1 inline-flex gap-1 w-fit">
                    {TABS.map((tab) => {
                        const count = stats[tab.key];
                        const isActive = activeTab === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => handleTabChange(tab.key)}
                                aria-pressed={isActive}
                                className={`px-4 py-2 rounded text-xs font-bold cursor-pointer ${
                                    isActive
                                        ? 'bg-card text-foreground border border-border'
                                        : 'text-muted-fg hover:text-foreground'
                                }`}
                            >
                                {tab.label}
                                <span
                                    className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full ${
                                        isActive
                                            ? 'bg-primary/10 text-primary'
                                            : 'bg-border text-muted-fg'
                                    }`}
                                >
                                    {count}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {error && <AdminAlert title="Error:">{error}</AdminAlert>}

                {/* Search */}
                <div className="flex items-center gap-3">
                    <AdminInput
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && setPage(1)}
                        placeholder="Search by contract #, deceased, client, legacy location..."
                        aria-label="Search plot assignments"
                        icon={<Search className="w-4 h-4" />}
                        className="max-w-md"
                    />
                    <AdminButton
                        variant="primary"
                        onClick={() => setPage(1)}
                        icon={<Search className="w-3.5 h-3.5" />}
                    >
                        Search
                    </AdminButton>
                </div>

                <AdminPanel className="overflow-hidden">
                    <PlotAssignmentTable
                        contracts={contracts}
                        loading={loading}
                        activeTab={activeTab}
                        assigning={assigning}
                        onAssign={(c) => {
                            setSelectedContract(c);
                            setPickerOpen(true);
                        }}
                        onVerify={setVerifyConfirm}
                        onUnassign={setUnassignConfirm}
                        onHistory={(c) => void handleOpenHistory(c)}
                    />
                </AdminPanel>

                {/* Pagination */}
                {totalPages > 1 && (
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] text-muted-fg">
                            Page {page} of {totalPages} ({total} records)
                        </p>
                        <div className="flex items-center gap-2">
                            <AdminButton
                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                disabled={page <= 1}
                                aria-label="Previous page"
                                className="px-3"
                            >
                                <ChevronLeft className="w-4 h-4" />
                            </AdminButton>
                            <AdminButton
                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                disabled={page >= totalPages}
                                aria-label="Next page"
                                className="px-3"
                            >
                                <ChevronRight className="w-4 h-4" />
                            </AdminButton>
                        </div>
                    </div>
                )}
            </div>

            <PlotPickerModal
                show={pickerOpen}
                onConfirm={(plot) => void handleConfirmPlot(plot)}
                onCancel={() => {
                    setPickerOpen(false);
                    setSelectedContract(null);
                }}
            />

            {verifyConfirm && (
                <VerifyAssignmentModal
                    contract={verifyConfirm}
                    onConfirm={handleVerify}
                    onClose={() => setVerifyConfirm(null)}
                    busy={actionLoading}
                />
            )}

            {unassignConfirm && (
                <UnassignPlotModal
                    contract={unassignConfirm}
                    onConfirm={handleUnassign}
                    onClose={() => setUnassignConfirm(null)}
                    busy={actionLoading}
                />
            )}

            {historyOpen && (
                <AssignmentHistoryModal
                    contract={historyContract}
                    entries={historyData}
                    loading={historyLoading}
                    onClose={() => setHistoryOpen(false)}
                />
            )}
        </RccLayout>
    );
}