import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    CalendarDays,
    CircleDollarSign,
    Download,
    FileSpreadsheet,
    Filter,
    NotebookText,
    Plus,
    ReceiptText,
    Search,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Burial } from '@/types';
import RccLayout from '@/Layouts/RccLayout';
import {
    AdminButton,
    AdminInput,
    AdminPageHeader,
    AdminPagination,
    AdminPanel,
    AdminSelect,
    AdminStatCard,
} from '@/Components/Admin/AdminUi';
import LedgerTable from '@/Components/Ledger/LedgerTable';
import LedgerViewModal, { LedgerDeleteModal } from '@/Components/Ledger/LedgerDialogs';
import { LedgerAddModal, LedgerEditModal } from '@/Components/Ledger/LedgerFormModals';
import {
    EMPTY_LEDGER_ADD_FORM,
    EMPTY_LEDGER_FORM,
    downloadLedgerCsv,
    formatAmount,
    getSectionLabel,
    ledgerFormFromBurial,
    type LedgerAddFormState,
    type LedgerFormState,
} from '@/Components/Ledger/ledgerForm';

const PAGE_SIZE = 25;

type LedgerDialog =
    | { kind: 'none' }
    | { kind: 'view'; entry: Burial }
    | { kind: 'edit'; entry: Burial }
    | { kind: 'add' }
    | { kind: 'delete'; entry: Burial };

export default function LotLedgerPage() {
    const [entries, setEntries] = useState<Burial[]>([]);
    const [loading, setLoading] = useState(true);

    const [search, setSearch] = useState('');
    const [termFilter, setTermFilter] = useState<string>('all');
    const [page, setPage] = useState(1);

    const [dialog, setDialog] = useState<LedgerDialog>({ kind: 'none' });
    const [addForm, setAddForm] = useState<LedgerAddFormState>(EMPTY_LEDGER_ADD_FORM);
    const [editForm, setEditForm] = useState<LedgerFormState>(EMPTY_LEDGER_FORM);
    const [submitting, setSubmitting] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const currentYear = new Date().getFullYear();

    const fetchEntries = useCallback(async () => {
        setLoading(true);
        try {
            const res = await window.axios.get('/api/burials');
            if (res.data?.success) {
                setEntries(res.data.data);
            }
        } catch (err) {
            console.error('Error fetching ledger entries:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchEntries();
    }, [fetchEntries]);

    /* ── Filtering ─────────────────────────────────────────────────── */

    const filtered = useMemo(() => {
        const q = search.toLowerCase();
        return entries.filter((b) => {
            const matchesSearch =
                (b.deceased_name || '').toLowerCase().includes(q) ||
                (b.deceased_name_new || '').toLowerCase().includes(q) ||
                getSectionLabel(b).toLowerCase().includes(q) ||
                (b.tomb_lot_no || '').toLowerCase().includes(q) ||
                (b.ledger_number || '').toLowerCase().includes(q) ||
                (b.receipt_number || '').toLowerCase().includes(q) ||
                (b.informant_name || '').toLowerCase().includes(q);

            const endYear = b.term_end ? parseInt(b.term_end, 10) : NaN;
            const matchesTerm =
                termFilter === 'all' ||
                (termFilter === 'active' && !Number.isNaN(endYear) && endYear >= currentYear) ||
                (termFilter === 'expired' && !Number.isNaN(endYear) && endYear < currentYear) ||
                (termFilter === 'open' && Number.isNaN(endYear));

            return matchesSearch && matchesTerm;
        });
    }, [entries, search, termFilter, currentYear]);

    useEffect(() => {
        setPage(1);
    }, [search, termFilter]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const paginated = filtered.slice(
        (currentPage - 1) * PAGE_SIZE,
        currentPage * PAGE_SIZE,
    );

    /* ── Ledger totals, from loaded rows only ──────────────────────── */

    const stats = useMemo(() => {
        const totalCollected = entries.reduce((sum, b) => sum + (Number(b.amount_paid) || 0), 0);
        const activeTerms = entries.filter((b) => {
            const y = b.term_end ? parseInt(b.term_end, 10) : NaN;
            return !Number.isNaN(y) && y >= currentYear;
        }).length;
        const missingOr = entries.filter((b) => !b.receipt_number).length;

        return { totalCollected, activeTerms, missingOr };
    }, [entries, currentYear]);

    /* ── Actions ───────────────────────────────────────────────────── */

    const closeDialog = () => setDialog({ kind: 'none' });

    const openEdit = (entry: Burial) => {
        setEditForm(ledgerFormFromBurial(entry));
        setDialog({ kind: 'edit', entry });
    };

    const openAdd = () => {
        setAddForm(EMPTY_LEDGER_ADD_FORM);
        setDialog({ kind: 'add' });
    };

    const handleAddSubmit = async () => {
        if (!addForm.deceasedName.trim()) return;
        setSubmitting(true);
        try {
            const res = await window.axios.post('/api/lot-ledger', {
                deceased_name: addForm.deceasedName,
                section: addForm.section || undefined,
                tomb_lot_no: addForm.tombLotNo || undefined,
                tomb_lot_letter: addForm.tombLotLetter || undefined,
                tomb_size: addForm.tombSize || undefined,
                ledger_number: addForm.ledgerNumber || undefined,
                receipt_number: addForm.receiptNumber || undefined,
                date_paid: addForm.datePaid || undefined,
                amount_paid: addForm.amountPaid || undefined,
                term_begin: addForm.termBegin || undefined,
                term_end: addForm.termEnd || undefined,
                informant_name: addForm.name || undefined,
                informant_address_no: addForm.addressNo || undefined,
                informant_address_street: addForm.addressStreet || undefined,
                informant_address_brgy: addForm.addressBrgy || undefined,
                informant_address_town: addForm.addressTown || undefined,
                remarks: addForm.remarks || undefined,
            });
            if (res.data?.success) {
                closeDialog();
                setAddForm(EMPTY_LEDGER_ADD_FORM);
                await fetchEntries();
            }
        } catch (err) {
            console.error('Error adding ledger entry:', err);
        } finally {
            setSubmitting(false);
        }
    };

    const handleEditSubmit = async () => {
        if (dialog.kind !== 'edit') return;
        setSubmitting(true);
        try {
            const res = await window.axios.put(`/api/lot-ledger/${dialog.entry.id}`, {
                receipt_number: editForm.receiptNumber || null,
                date_paid: editForm.datePaid || null,
                amount_paid: editForm.amountPaid || null,
                term_begin: editForm.termBegin || null,
                term_end: editForm.termEnd || null,
                informant_name: editForm.name || null,
                informant_address_no: editForm.addressNo || null,
                informant_address_street: editForm.addressStreet || null,
                informant_address_brgy: editForm.addressBrgy || null,
                informant_address_town: editForm.addressTown || null,
                remarks: editForm.remarks || null,
            });
            if (res.data?.success) {
                closeDialog();
                await fetchEntries();
            }
        } catch (err) {
            console.error('Error updating ledger entry:', err);
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteEntry = async (entry: Burial) => {
        setDeleting(true);
        try {
            const res = await window.axios.delete(`/api/lot-ledger/${entry.id}`);
            if (res.data?.success) {
                closeDialog();
                await fetchEntries();
            }
        } catch (err) {
            console.error('Error deleting ledger entry:', err);
        } finally {
            setDeleting(false);
        }
    };

    const handleExportToExcel = () => downloadLedgerCsv(filtered);

    const asOfLabel = new Date().toLocaleDateString('en-PH', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
    });

    const statCards: Array<{
        label: string;
        value: ReactNode;
        detail: ReactNode;
        icon: React.ComponentType<{ className?: string }>;
        attention?: boolean;
    }> = [
        {
            label: 'Ledger Entries',
            value: entries.length.toLocaleString(),
            detail: 'Rental lots on record',
            icon: NotebookText,
        },
        {
            label: 'Total Collected',
            value: formatAmount(stats.totalCollected),
            detail: 'Sum of recorded amounts paid',
            icon: CircleDollarSign,
        },
        {
            label: 'Active Terms',
            value: stats.activeTerms.toLocaleString(),
            detail: `Terms ending ${currentYear} or later`,
            icon: CalendarDays,
        },
        {
            label: 'Missing OR No.',
            value: stats.missingOr.toLocaleString(),
            detail: stats.missingOr > 0 ? 'No official receipt recorded' : 'All entries have an OR',
            icon: ReceiptText,
            attention: stats.missingOr > 0,
        },
    ];

    return (
        <div className="space-y-6">
            <AdminPageHeader
                eyebrow="Municipal Cemetery"
                title="Lot Rental Ledger"
                description="Official receipts, amounts paid, contract terms, and informants for every rental lot."
                actions={
                    <>
                        <AdminButton onClick={openAdd} icon={<Plus className="w-3.5 h-3.5" />}>
                            Add New Ledger
                        </AdminButton>
                        <AdminButton
                            onClick={handleExportToExcel}
                            title="Export ledger to Excel friendly CSV"
                            icon={<Download className="w-3.5 h-3.5 text-primary" />}
                        >
                            Export to Excel
                        </AdminButton>
                    </>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {statCards.map(({ label, value, detail, icon, attention }) => (
                    <AdminStatCard
                        key={label}
                        label={label}
                        value={value}
                        detail={detail}
                        icon={icon}
                        attention={attention}
                    />
                ))}
            </div>

            <AdminPanel className="p-4">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <AdminInput
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search deceased, tomb, OR no., informant..."
                        aria-label="Search the ledger"
                        icon={<Search className="w-4 h-4" />}
                        className="lg:max-w-md"
                    />

                    <div className="flex items-center gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-fg">
                            <Filter className="w-3.5 h-3.5" />
                            Term
                        </span>
                        <AdminSelect
                            value={termFilter}
                            onChange={(e) => setTermFilter(e.target.value)}
                            aria-label="Filter by contract term"
                            className="w-auto"
                        >
                            <option value="all">All Terms</option>
                            <option value="active">Active</option>
                            <option value="expired">Expired</option>
                            <option value="open">No Term Recorded</option>
                        </AdminSelect>
                    </div>
                </div>
            </AdminPanel>

            <AdminPanel className="overflow-hidden">
                <LedgerTable
                    entries={paginated}
                    loading={loading}
                    asOfLabel={asOfLabel}
                    onView={(entry) => setDialog({ kind: 'view', entry })}
                    onEdit={openEdit}
                    onDelete={(entry) => setDialog({ kind: 'delete', entry })}
                />

                {!loading && filtered.length > 0 && (
                    <AdminPagination
                        page={currentPage}
                        totalPages={totalPages}
                        totalItems={filtered.length}
                        pageSize={PAGE_SIZE}
                        onChange={setPage}
                    />
                )}
            </AdminPanel>

            {dialog.kind === 'view' && (
                <LedgerViewModal entry={dialog.entry} onClose={closeDialog} />
            )}

            {dialog.kind === 'edit' && (
                <LedgerEditModal
                    entry={dialog.entry}
                    form={editForm}
                    onChange={(patch) => setEditForm((prev) => ({ ...prev, ...patch }))}
                    onSubmit={() => void handleEditSubmit()}
                    onClose={closeDialog}
                    saving={submitting}
                />
            )}

            {dialog.kind === 'add' && (
                <LedgerAddModal
                    form={addForm}
                    onChange={(patch) => setAddForm((prev) => ({ ...prev, ...patch }))}
                    onSubmit={() => void handleAddSubmit()}
                    onClose={closeDialog}
                    submitting={submitting}
                />
            )}

            {dialog.kind === 'delete' && (
                <LedgerDeleteModal
                    onConfirm={() => void handleDeleteEntry(dialog.entry)}
                    onClose={closeDialog}
                    deleting={deleting}
                />
            )}
        </div>
    );
}

LotLedgerPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;