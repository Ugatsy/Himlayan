import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { router } from '@inertiajs/react';
import { CheckCircle2, Filter, MessageSquare, Plus, RefreshCw, Search, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Inquiry, Plot } from '@/types';
import RccLayout from '@/Layouts/RccLayout';
import {
    AdminButton,
    AdminInput,
    AdminPageHeader,
    AdminPanel,
    AdminSelect,
    AdminStatCard,
} from '@/Components/Admin/AdminUi';
import InquiryTable from '@/Components/Inquiries/InquiryTable';
import InquiryViewModal, { InquiryDeleteModal } from '@/Components/Inquiries/InquiryViewModal';
import InquiryFormModal from '@/Components/Inquiries/InquiryFormModal';
import {
    EMPTY_INQUIRY_FORM,
    inquiryFormFromInquiry,
    type InquiryFormState,
    type InquiryStatus,
} from '@/Components/Inquiries/inquiryHelpers';
import {
    staleAddressValues,
    useAddressOptions,
} from '@/Components/Inquiries/useAddressOptions';

type InquiryDialog =
    | { kind: 'none' }
    | { kind: 'view'; inquiry: Inquiry }
    | { kind: 'edit'; inquiry: Inquiry }
    | { kind: 'add' }
    | { kind: 'delete'; inquiry: Inquiry };

export default function InquiriesPage() {
    const [inquiries, setInquiries] = useState<Inquiry[]>([]);
    const [plots, setPlots] = useState<Plot[]>([]);
    const [loading, setLoading] = useState(true);

    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('all');

    const [dialog, setDialog] = useState<InquiryDialog>({ kind: 'none' });
    const [form, setForm] = useState<InquiryFormState>(EMPTY_INQUIRY_FORM);
    const [editStatus, setEditStatus] = useState<InquiryStatus>('pending');
    const [submitting, setSubmitting] = useState(false);

    const [legacy, setLegacy] = useState<{ townLegacy: string; brgyLegacy: string }>({
        townLegacy: '',
        brgyLegacy: '',
    });

    const fetchInquiries = useCallback(async () => {
        setLoading(true);
        try {
            const res = await window.axios.get('/api/inquiries');
            if (res.data?.success) {
                setInquiries(res.data.data);
            }
        } catch (err) {
            console.error('Error fetching inquiries:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchInquiries();

        const fetchPlots = async () => {
            try {
                const res = await window.axios.get('/api/plots');
                if (res.data?.success) setPlots(res.data.data);
            } catch (err) {
                console.error('Error fetching plots:', err);
            }
        };

        void fetchPlots();
    }, [fetchInquiries]);

    // The cascade follows whichever municipality the open dialog has selected.
    const activeMunicipality =
        dialog.kind === 'add' || dialog.kind === 'edit' ? form.town : '';
    const address = useAddressOptions(activeMunicipality);

    const closeDialog = () => {
        setDialog({ kind: 'none' });
        setLegacy({ townLegacy: '', brgyLegacy: '' });
    };

    const openAdd = () => {
        setForm(EMPTY_INQUIRY_FORM);
        setLegacy({ townLegacy: '', brgyLegacy: '' });
        setDialog({ kind: 'add' });
    };

    const openEdit = (inq: Inquiry) => {
        const next = inquiryFormFromInquiry(inq);
        const stale = staleAddressValues(inq, address.municipalities);
        setForm({ ...next, town: stale.townLegacy ? '' : next.town });
        setLegacy(stale);
        setEditStatus((inq.status as InquiryStatus) || 'pending');
        setDialog({ kind: 'edit', inquiry: inq });
    };

    const handleStatusChange = async (inq: Inquiry, status: InquiryStatus) => {
        try {
            const res = await window.axios.patch(`/api/inquiries/${inq.id}`, { status });
            if (res.data?.success) {
                await fetchInquiries();
            }
        } catch (err) {
            console.error('Error updating inquiry status:', err);
        }
    };

    const handleAddInquiry = async () => {
        setSubmitting(true);
        try {
            const res = await window.axios.post('/api/inquiries', {
                inquirer_first_name: form.inquirerFirstName,
                inquirer_last_name: form.inquirerLastName,
                inquirer_middle_initial: form.inquirerMiddleInitial || undefined,
                inquirer_gender: form.inquirerGender || undefined,
                contact_number: form.contactNumber,
                email: form.email,
                plot_id: form.plotId || undefined,
                message: form.message,
                requested_burial_date: form.requestedBurialDate || undefined,
                deceased_first_name: form.deceasedFirstName,
                deceased_last_name: form.deceasedLastName,
                deceased_middle_initial: form.deceasedMiddleInitial || undefined,
                deceased_gender: form.deceasedGender || undefined,
                informant_address_town: form.town || undefined,
                informant_address_brgy: form.barangay || undefined,
            });

            if (res.data?.success) {
                closeDialog();
                setForm(EMPTY_INQUIRY_FORM);
                await fetchInquiries();
            }
        } catch (err) {
            console.error('Error adding inquiry:', err);
        } finally {
            setSubmitting(false);
        }
    };

    const handleEditInquirySubmit = async () => {
        if (dialog.kind !== 'edit') return;
        setSubmitting(true);
        try {
            const res = await window.axios.put(`/api/inquiries/${dialog.inquiry.id}`, {
                inquirer_first_name: form.inquirerFirstName || undefined,
                inquirer_last_name: form.inquirerLastName || undefined,
                inquirer_middle_initial: form.inquirerMiddleInitial || undefined,
                inquirer_gender: form.inquirerGender || undefined,
                contact_number: form.contactNumber,
                email: form.email || undefined,
                plot_id: form.plotId || undefined,
                deceased_first_name: form.deceasedFirstName || undefined,
                deceased_last_name: form.deceasedLastName || undefined,
                deceased_middle_initial: form.deceasedMiddleInitial || undefined,
                deceased_gender: form.deceasedGender || undefined,
                requested_burial_date: form.requestedBurialDate || undefined,
                message: form.message || undefined,
                status: editStatus,
                informant_address_town: form.town || legacy.townLegacy || undefined,
                informant_address_brgy: form.barangay || legacy.brgyLegacy || undefined,
            });

            if (res.data?.success) {
                closeDialog();
                await fetchInquiries();
            }
        } catch (err) {
            console.error('Error updating inquiry:', err);
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteInquiry = async (inq: Inquiry) => {
        try {
            const res = await window.axios.delete(`/api/inquiries/${inq.id}`);
            if (res.data?.success) {
                closeDialog();
                await fetchInquiries();
            }
        } catch (err) {
            console.error('Error deleting inquiry:', err);
        }
    };

    /**
     * The deed action needs a contract to open. If the inquiry has none, create a
     * draft first, then land on the contract deed form either way.
     */
    const handleDeedClick = async (inq: Inquiry) => {
        if (inq.contract) {
            router.visit(`/rcc/contracts?contract=${inq.contract.id}&open=edit`);
            return;
        }
        try {
            const res = await window.axios.post(`/api/inquiries/${inq.id}/create-contract`);
            if (res.data?.success && res.data.data?.id) {
                router.visit(`/rcc/contracts?contract=${res.data.data.id}&open=edit`);
            } else {
                router.visit('/rcc/contracts?open=create');
            }
        } catch {
            router.visit('/rcc/contracts?open=create');
        }
    };

    const filtered = useMemo(() => {
        const q = search.toLowerCase();
        return inquiries.filter((inq) => {
            const matchesSearch =
                (inq.full_name || '').toLowerCase().includes(q) ||
                (inq.email || '').toLowerCase().includes(q) ||
                (inq.contact_number || '').includes(search) ||
                (inq.message || '').toLowerCase().includes(q);
            const matchesStatus = statusFilter === 'all' || inq.status === statusFilter;
            return matchesSearch && matchesStatus;
        });
    }, [inquiries, search, statusFilter]);

    const stats = useMemo(() => {
        const pending = inquiries.filter((i) => i.status === 'pending');
        const approved = inquiries.filter((i) => i.status === 'approved');
        const rejected = inquiries.filter((i) => i.status === 'rejected');
        return { total: inquiries.length, pending: pending.length, approved: approved.length, rejected: rejected.length };
    }, [inquiries]);

    const statCards: Array<{
        label: string;
        value: number;
        detail: ReactNode;
        icon: React.ComponentType<{ className?: string }>;
        attention?: boolean;
    }> = [
        {
            label: 'Total Inquiries',
            value: stats.total,
            detail: 'Reservation requests received',
            icon: MessageSquare,
        },
        {
            label: 'Awaiting Decision',
            value: stats.pending,
            detail: stats.pending > 0 ? 'Approve or reject' : 'Nothing pending',
            icon: Filter,
            attention: stats.pending > 0,
        },
        {
            label: 'Approved',
            value: stats.approved,
            detail: 'Ready for a lot deed',
            icon: CheckCircle2,
        },
        {
            label: 'Rejected',
            value: stats.rejected,
            detail: 'Declined requests',
            icon: XCircle,
        },
    ];

    const isEdit = dialog.kind === 'edit';

    return (
        <div className="space-y-6">
            <AdminPageHeader
                eyebrow="Public Service Desk"
                title="Plot Reservation Inquiries"
                description="Process inquiries from portal reservations, update clients, and coordinate plot reservations."
                actions={
                    <>
                        <AdminButton
                            onClick={() => void fetchInquiries()}
                            icon={<RefreshCw className="w-3.5 h-3.5 text-primary" />}
                        >
                            Refresh
                        </AdminButton>
                        <AdminButton
                            variant="primary"
                            onClick={openAdd}
                            icon={<Plus className="w-4 h-4" />}
                        >
                            Add Inquiry
                        </AdminButton>
                    </>
                }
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

            <AdminPanel className="p-4">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <AdminInput
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search inquirer name, email, phone..."
                        aria-label="Search inquiries"
                        icon={<Search className="w-4 h-4" />}
                        className="lg:max-w-md"
                    />

                    <div className="flex items-center gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-fg">
                            <Filter className="w-3.5 h-3.5" />
                            Status
                        </span>
                        <AdminSelect
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            aria-label="Filter by status"
                            className="w-auto"
                        >
                            <option value="all">All Statuses</option>
                            <option value="pending">Pending</option>
                            <option value="approved">Approved</option>
                            <option value="rejected">Rejected</option>
                        </AdminSelect>
                    </div>
                </div>
            </AdminPanel>

            <AdminPanel className="overflow-hidden">
                <InquiryTable
                    inquiries={filtered}
                    loading={loading}
                    onApprove={(inq) => void handleStatusChange(inq, 'approved')}
                    onReject={(inq) => void handleStatusChange(inq, 'rejected')}
                    onView={(inquiry) => setDialog({ kind: 'view', inquiry })}
                    onEdit={openEdit}
                    onDelete={(inquiry) => setDialog({ kind: 'delete', inquiry })}
                    onOpenDeed={(inq) => void handleDeedClick(inq)}
                />
            </AdminPanel>

            {dialog.kind === 'view' && (
                <InquiryViewModal
                    inquiry={dialog.inquiry}
                    onClose={closeDialog}
                    onOpenDeed={() => void handleDeedClick(dialog.inquiry)}
                />
            )}

            {(dialog.kind === 'add' || isEdit) && (
                <InquiryFormModal
                    form={form}
                    onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
                    onSubmit={() =>
                        void (isEdit ? handleEditInquirySubmit() : handleAddInquiry())
                    }
                    onClose={closeDialog}
                    submitting={submitting}
                    plots={plots}
                    municipalities={address.municipalities}
                    barangays={address.barangays}
                    addressLoading={address.loading}
                    legacyTown={isEdit ? legacy.townLegacy : undefined}
                    legacyBarangay={isEdit ? legacy.brgyLegacy : undefined}
                    status={isEdit ? editStatus : undefined}
                    onStatusChange={setEditStatus}
                />
            )}

            {dialog.kind === 'delete' && (
                <InquiryDeleteModal
                    onConfirm={() => void handleDeleteInquiry(dialog.inquiry)}
                    onClose={closeDialog}
                />
            )}
        </div>
    );
}

InquiriesPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;