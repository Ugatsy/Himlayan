import React from 'react';
import { FileText, MessageSquare, Phone, User } from 'lucide-react';
import type { Inquiry } from '@/types';
import { AdminBadge, AdminButton, AdminModal } from '@/Components/Admin/AdminUi';
import { requestedPlotLabel, statusTone } from './inquiryHelpers';

function Fact({
    label,
    children,
    tone = 'default',
}: {
    label: string;
    children: React.ReactNode;
    tone?: 'default' | 'primary' | 'muted';
}) {
    const valueTone =
        tone === 'primary' ? 'text-primary' : tone === 'muted' ? 'text-muted-fg' : 'text-foreground';

    return (
        <div className="bg-muted border border-border rounded-md p-3">
            <span className="text-muted-fg text-[10px] uppercase tracking-wider block">
                {label}
            </span>
            <div className={`font-semibold mt-1 text-xs ${valueTone}`}>{children}</div>
        </div>
    );
}

/**
 * Full inquiry record. Widens to two columns when a death certificate is on
 * file, so the document can be read without leaving the page.
 */
export default function InquiryViewModal({
    inquiry,
    onClose,
    onOpenDeed,
}: {
    inquiry: Inquiry;
    onClose: () => void;
    onOpenDeed: () => void;
}) {
    const hasCertificate = Boolean(inquiry.certificate_of_death);
    const plot = requestedPlotLabel(inquiry);

    return (
        <AdminModal
            title="Inquiry Specifications"
            subtitle={inquiry.full_name || undefined}
            icon={<MessageSquare className="w-4 h-4" />}
            onClose={onClose}
            footer={
                <div className="flex items-center gap-3">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Close Inquiry Card
                    </AdminButton>
                    {inquiry.contract && (
                        <AdminButton variant="primary" onClick={onOpenDeed} className="flex-1">
                            Open Deed
                        </AdminButton>
                    )}
                </div>
            }
        >
            <div className={`flex gap-5 ${hasCertificate ? '' : 'block'}`}>
                <div className={hasCertificate ? 'flex-1 min-w-0 space-y-3' : 'space-y-3'}>
                    {/* Prospect client + every contact channel on file */}
                    <div className="bg-muted border border-border rounded-md p-3 space-y-1">
                        <span className="text-muted-fg text-[10px] uppercase tracking-wider block">
                            Prospect Client
                        </span>
                        <div className="font-display font-bold text-foreground text-sm">
                            {inquiry.full_name || ''}
                        </div>
                        <div className="text-[11px] text-muted-fg font-mono flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            {inquiry.contact_number || ''}
                        </div>
                        {Array.isArray(inquiry.additional_contact_numbers) &&
                            inquiry.additional_contact_numbers.map((num, i) => (
                                <div
                                    key={`p-${i}`}
                                    className="text-[11px] text-muted-fg font-mono flex items-center gap-1"
                                >
                                    <Phone className="w-3 h-3" />
                                    {num}
                                </div>
                            ))}
                        {inquiry.email && (
                            <div className="text-[11px] text-muted-fg font-mono break-all">
                                {inquiry.email}
                            </div>
                        )}
                        {Array.isArray(inquiry.additional_emails) &&
                            inquiry.additional_emails.map((em, i) => (
                                <div
                                    key={`e-${i}`}
                                    className="text-[11px] text-muted-fg font-mono break-all"
                                >
                                    {em}
                                </div>
                            ))}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Fact label="Assigned Plot" tone={plot ? 'primary' : 'muted'}>
                            {plot ?? 'Unassigned'}
                        </Fact>
                        <Fact label="Inquiry Status">
                            <AdminBadge tone={statusTone(inquiry.status)}>
                                {inquiry.status}
                            </AdminBadge>
                        </Fact>
                    </div>

                    {inquiry.contract && (
                        <div className="bg-success/5 border border-success/25 rounded-md p-3 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <span className="text-success text-[10px] uppercase tracking-wider block font-bold">
                                    Linked Contract
                                </span>
                                <span className="font-semibold text-foreground block mt-1 truncate">
                                    {inquiry.contract.contract_number || inquiry.contract.id}
                                </span>
                            </div>
                            <AdminButton
                                variant="primary"
                                onClick={onOpenDeed}
                                className="shrink-0 text-[10px]"
                            >
                                Open Deed
                            </AdminButton>
                        </div>
                    )}

                    {inquiry.deceased_name && (
                        <Fact label="Deceased Individual">
                            {inquiry.deceased_name}
                            {inquiry.requested_burial_date && (
                                <span className="block text-[10px] text-muted-fg mt-1 font-normal">
                                    Requested Date: {inquiry.requested_burial_date}
                                </span>
                            )}
                        </Fact>
                    )}

                    <div className="bg-secondary/10 border border-secondary/30 rounded-md p-3.5">
                        <span className="text-secondary-fg text-[10px] uppercase tracking-wider block font-bold">
                            Client Comments
                        </span>
                        <p className="text-foreground mt-1 italic">
                            “{inquiry.message || 'No comments attached.'}”
                        </p>
                    </div>
                </div>

                {hasCertificate && (
                    <div className="flex-1 min-w-0 flex flex-col">
                        <span className="text-muted-fg text-[10px] uppercase tracking-wider block font-bold mb-2">
                            Certificate of Death
                        </span>
                        <button
                            type="button"
                            onClick={() =>
                                window.open(`/storage/${inquiry.certificate_of_death}`, '_blank')
                            }
                            className="flex-1 rounded-md border border-border overflow-hidden bg-muted flex items-center justify-center min-h-[220px] cursor-pointer hover:opacity-90"
                        >
                            <img
                                src={`/storage/${inquiry.certificate_of_death}`}
                                alt="Certificate of Death"
                                className="w-full h-full object-contain"
                            />
                        </button>
                        <span className="text-[10px] text-muted-fg mt-1.5 flex items-center gap-1">
                            <FileText className="w-3 h-3" />
                            Click the document to open it full size.
                        </span>
                    </div>
                )}
            </div>
        </AdminModal>
    );
}

/** Deletion is permanent and drops the reservation with it. */
export function InquiryDeleteModal({
    onConfirm,
    onClose,
}: {
    onConfirm: () => void;
    onClose: () => void;
}) {
    return (
        <AdminModal
            title="Are you sure?"
            subtitle="This cannot be reverted"
            icon={<User className="w-4 h-4" />}
            iconTone="danger"
            onClose={onClose}
            maxWidth="sm"
            footer={
                <div className="flex items-center gap-2.5">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Cancel
                    </AdminButton>
                    <AdminButton variant="danger" onClick={onConfirm} className="flex-1">
                        Yes, Delete
                    </AdminButton>
                </div>
            }
        >
            <p className="text-xs leading-relaxed text-muted-fg">
                This will delete the reservation inquiry permanently.
            </p>
        </AdminModal>
    );
}