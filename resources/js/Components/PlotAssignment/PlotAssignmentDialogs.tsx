import React from 'react';
import { CheckCircle2, History, MapPin, XCircle } from 'lucide-react';
import type { PlotAssignment } from '@/types';
import {
    AdminAlert,
    AdminBadge,
    AdminButton,
    AdminEmptyState,
    AdminModal,
    AdminSkeleton,
} from '@/Components/Admin/AdminUi';
import {
    deceasedOf,
    formatDateTime,
    historyTone,
    type AssignPlotContract,
} from './plotAssignmentHelpers';

function SummaryRow({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="flex justify-between gap-4">
            <span className="text-muted-fg">{label}</span>
            <span className="font-semibold text-foreground text-right break-words">{value}</span>
        </div>
    );
}

function ContractSummary({ contract }: { contract: AssignPlotContract }) {
    return (
        <div className="bg-muted border border-border rounded-md p-4 space-y-2 text-xs">
            <SummaryRow label="Deceased" value={deceasedOf(contract)} />
            <SummaryRow label="Contract" value={contract.contract_number || '—'} />
            <SummaryRow
                label="Legacy Location"
                value={
                    <span className="font-mono">{contract.legacy_plot_location || '—'}</span>
                }
            />
            <SummaryRow
                label="Current Plot"
                value={<span className="text-primary">{contract.plot?.plot_number || '—'}</span>}
            />
        </div>
    );
}

/** Confirm the physical plot match before the assignment is locked in. */
export function VerifyAssignmentModal({
    contract,
    onConfirm,
    onClose,
    busy,
}: {
    contract: AssignPlotContract;
    onConfirm: () => void;
    onClose: () => void;
    busy: boolean;
}) {
    return (
        <AdminModal
            title="Verify Plot Assignment"
            subtitle="Confirm that the current plot assignment is physically correct."
            icon={<CheckCircle2 className="w-4 h-4" />}
            onClose={onClose}
            footer={
                <div className="flex items-center justify-end gap-2">
                    <AdminButton variant="ghost" onClick={onClose}>
                        Cancel
                    </AdminButton>
                    <AdminButton variant="primary" onClick={onConfirm} disabled={busy}>
                        {busy ? 'Confirming...' : 'Confirm Verification'}
                    </AdminButton>
                </div>
            }
        >
            <ContractSummary contract={contract} />
        </AdminModal>
    );
}

/** Unassigning is reversible — the history is deliberately kept. */
export function UnassignPlotModal({
    contract,
    onConfirm,
    onClose,
    busy,
}: {
    contract: AssignPlotContract;
    onConfirm: () => void;
    onClose: () => void;
    busy: boolean;
}) {
    return (
        <AdminModal
            title="Unassign Plot"
            subtitle="Remove the current plot assignment from this contract."
            icon={<XCircle className="w-4 h-4" />}
            iconTone="danger"
            onClose={onClose}
            footer={
                <div className="flex items-center justify-end gap-2">
                    <AdminButton variant="ghost" onClick={onClose}>
                        Cancel
                    </AdminButton>
                    <AdminButton variant="danger" onClick={onConfirm} disabled={busy}>
                        {busy ? 'Confirming...' : 'Confirm Unassign'}
                    </AdminButton>
                </div>
            }
        >
            <div className="bg-muted border border-border rounded-md p-4 space-y-2 text-xs">
                <SummaryRow label="Deceased" value={deceasedOf(contract)} />
                <SummaryRow label="Contract" value={contract.contract_number || '—'} />
                <SummaryRow
                    label="Current Plot"
                    value={
                        <span className="text-destructive">
                            {contract.plot?.plot_number || '—'}
                        </span>
                    }
                />
            </div>

            <AdminAlert tone="warning">
                The assignment history will be preserved. The contract will return to an
                unassigned state.
            </AdminAlert>
        </AdminModal>
    );
}

/** Audit trail of every assign / unassign / verify on one contract. */
export function AssignmentHistoryModal({
    contract,
    entries,
    loading,
    onClose,
}: {
    contract: AssignPlotContract | null;
    entries: PlotAssignment[];
    loading: boolean;
    onClose: () => void;
}) {
    return (
        <AdminModal
            title="Assignment History"
            subtitle={contract ? deceasedOf(contract) : undefined}
            icon={<History className="w-4 h-4" />}
            onClose={onClose}
            footer={
                <AdminButton variant="ghost" onClick={onClose} className="w-full">
                    Close
                </AdminButton>
            }
        >
            {loading ? (
                <div className="space-y-2">
                    <AdminSkeleton className="h-16 w-full" />
                    <AdminSkeleton className="h-16 w-full" />
                </div>
            ) : entries.length === 0 ? (
                <AdminEmptyState
                    icon={History}
                    title="No assignment history found."
                    description="Nothing has been assigned or unassigned for this contract yet."
                />
            ) : (
                <div className="space-y-3">
                    {entries.map((h) => (
                        <div
                            key={h.id}
                            className="bg-muted border border-border rounded-md p-4 text-xs space-y-2"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <AdminBadge
                                    tone={historyTone(h.status)}
                                    icon={
                                        h.status === 'verified' ? (
                                            <CheckCircle2 className="w-3 h-3" />
                                        ) : h.status === 'assigned' ? (
                                            <MapPin className="w-3 h-3" />
                                        ) : (
                                            <XCircle className="w-3 h-3" />
                                        )
                                    }
                                >
                                    {h.status}
                                </AdminBadge>
                                <span className="text-[10px] text-muted-fg">
                                    {formatDateTime(h.created_at)}
                                </span>
                            </div>
                            {h.plot && <SummaryRow label="Plot" value={h.plot.plot_number} />}
                            {h.assignedByUser && (
                                <SummaryRow
                                    label="Assigned by"
                                    value={h.assignedByUser.full_name}
                                />
                            )}
                            {h.unassignedByUser && (
                                <SummaryRow
                                    label="Unassigned by"
                                    value={h.unassignedByUser.full_name}
                                />
                            )}
                            {h.verifiedByUser && (
                                <SummaryRow
                                    label="Verified by"
                                    value={h.verifiedByUser.full_name}
                                />
                            )}
                            {h.reason && <SummaryRow label="Reason" value={h.reason} />}
                        </div>
                    ))}
                </div>
            )}
        </AdminModal>
    );
}