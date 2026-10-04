import React from 'react';
import { CheckCircle2, History, MapPin } from 'lucide-react';
import {
    AdminBadge,
    AdminButton,
    AdminEmptyState,
    AdminSkeleton,
    AdminTable,
    AdminTableBody,
    AdminTableHead,
    AdminTd,
    AdminTh,
    AdminTr,
} from '@/Components/Admin/AdminUi';
import { formatClientName } from '@/lib/clientFormat';
import {
    deceasedOf,
    type AssignPlotContract,
    type TabKey,
} from './plotAssignmentHelpers';

interface PlotAssignmentTableProps {
    contracts: AssignPlotContract[];
    loading: boolean;
    activeTab: TabKey;
    assigning: boolean;
    onAssign: (contract: AssignPlotContract) => void;
    onVerify: (contract: AssignPlotContract) => void;
    onUnassign: (contract: AssignPlotContract) => void;
    onHistory: (contract: AssignPlotContract) => void;
}

const EMPTY_COPY: Record<TabKey, string> = {
    unassigned:
        'All imported contracts have been assigned, or no legacy import has been run yet.',
    assigned: 'No contracts are pending verification.',
    verified: 'No assignments have been verified yet.',
};

/** Worklist of legacy imported contracts being matched to current map plots. */
export default function PlotAssignmentTable({
    contracts,
    loading,
    activeTab,
    assigning,
    onAssign,
    onVerify,
    onUnassign,
    onHistory,
}: PlotAssignmentTableProps) {
    if (loading) {
        return (
            <div className="p-12 space-y-3">
                <AdminSkeleton className="h-10 w-full" />
                <AdminSkeleton className="h-10 w-full" />
                <AdminSkeleton className="h-10 w-full" />
            </div>
        );
    }

    if (contracts.length === 0) {
        return (
            <AdminEmptyState
                icon={MapPin}
                title={`No ${activeTab} records`}
                description={EMPTY_COPY[activeTab]}
            />
        );
    }

    return (
        <AdminTable>
            <AdminTableHead>
                <AdminTh className="pl-5">Contract #</AdminTh>
                <AdminTh>Deceased</AdminTh>
                <AdminTh>Client</AdminTh>
                <AdminTh>Legacy Location</AdminTh>
                <AdminTh>Current Plot</AdminTh>
                <AdminTh>Import Batch</AdminTh>
                <AdminTh>Status</AdminTh>
                <AdminTh className="text-right">Action</AdminTh>
            </AdminTableHead>
            <AdminTableBody>
                {contracts.map((c) => (
                    <AdminTr key={c.id}>
                        <AdminTd className="pl-5 font-semibold text-foreground">
                            {c.contract_number || '—'}
                        </AdminTd>
                        <AdminTd className="text-foreground">{deceasedOf(c)}</AdminTd>
                        <AdminTd className="text-foreground">
                            {formatClientName(c.client) || '—'}
                        </AdminTd>
                        <AdminTd>
                            {c.legacy_plot_location ? (
                                <span className="font-mono text-foreground text-[11px]">
                                    {c.legacy_plot_location}
                                </span>
                            ) : (
                                <span className="text-muted-fg italic">—</span>
                            )}
                        </AdminTd>
                        <AdminTd>
                            {c.plot ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-primary">
                                    <MapPin className="w-3 h-3" />
                                    {c.plot.plot_number}
                                </span>
                            ) : (
                                <span className="text-muted-fg">—</span>
                            )}
                        </AdminTd>
                        <AdminTd className="text-muted-fg">
                            {c.importBatch?.source_file || '—'}
                        </AdminTd>
                        <AdminTd>
                            {c.assignment_status === 'verified' ? (
                                <AdminBadge
                                    tone="success"
                                    icon={<CheckCircle2 className="w-3 h-3" />}
                                >
                                    Verified
                                </AdminBadge>
                            ) : c.assignment_status === 'assigned' ? (
                                <AdminBadge
                                    tone="warning"
                                    icon={<MapPin className="w-3 h-3" />}
                                >
                                    Assigned
                                </AdminBadge>
                            ) : c.status === 'for_plot_assignment' ? (
                                <AdminBadge tone="muted">For Plot Assignment</AdminBadge>
                            ) : (
                                <span className="text-xs text-muted-fg capitalize">{c.status}</span>
                            )}
                        </AdminTd>
                        <AdminTd className="text-right">
                            <div className="flex items-center justify-end gap-1.5">
                                {activeTab === 'unassigned' && (
                                    <AdminButton
                                        variant="primary"
                                        disabled={assigning}
                                        onClick={() => onAssign(c)}
                                        className="text-[11px]"
                                    >
                                        Assign Plot
                                    </AdminButton>
                                )}
                                {activeTab === 'assigned' && (
                                    <>
                                        <AdminButton
                                            variant="primary"
                                            onClick={() => onVerify(c)}
                                            className="text-[11px]"
                                        >
                                            Verify
                                        </AdminButton>
                                        <AdminButton
                                            onClick={() => onUnassign(c)}
                                            className="text-[11px] text-destructive hover:bg-destructive/10"
                                        >
                                            Unassign
                                        </AdminButton>
                                    </>
                                )}
                                <AdminButton
                                    onClick={() => onHistory(c)}
                                    title="View assignment history"
                                    aria-label="View assignment history"
                                    className="px-2.5"
                                >
                                    <History className="w-3.5 h-3.5" />
                                </AdminButton>
                            </div>
                        </AdminTd>
                    </AdminTr>
                ))}
            </AdminTableBody>
        </AdminTable>
    );
}