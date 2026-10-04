import React from 'react';
import {
    Check,
    Edit,
    Eye,
    FileText,
    Mail,
    MapPin,
    MessageSquare,
    Phone,
    Trash2,
    X,
} from 'lucide-react';
import type { Inquiry } from '@/types';
import {
    AdminBadge,
    AdminEmptyState,
    AdminSkeleton,
    AdminTable,
    AdminTableBody,
    AdminTableHead,
    AdminTd,
    AdminTh,
    AdminTr,
} from '@/Components/Admin/AdminUi';
import {
    formatSubmittedOn,
    initialsOf,
    lotTypeLabel,
    peso,
    requestedPlotLabel,
    statusTone,
} from './inquiryHelpers';

interface InquiryTableProps {
    inquiries: Inquiry[];
    loading: boolean;
    onApprove: (inquiry: Inquiry) => void;
    onReject: (inquiry: Inquiry) => void;
    onView: (inquiry: Inquiry) => void;
    onEdit: (inquiry: Inquiry) => void;
    onDelete: (inquiry: Inquiry) => void;
    onOpenDeed: (inquiry: Inquiry) => void;
}

/** Public reservation requests awaiting a front-desk decision. */
export default function InquiryTable({
    inquiries,
    loading,
    onApprove,
    onReject,
    onView,
    onEdit,
    onDelete,
    onOpenDeed,
}: InquiryTableProps) {
    if (loading) {
        return (
            <div className="p-12 space-y-3">
                <p className="text-center text-[11px] text-muted-fg">
                    Loading reservation inquiries...
                </p>
                <AdminSkeleton className="h-10 w-full" />
                <AdminSkeleton className="h-10 w-full" />
                <AdminSkeleton className="h-10 w-full" />
            </div>
        );
    }

    if (inquiries.length === 0) {
        return (
            <AdminEmptyState
                icon={MessageSquare}
                title="No inquiries match the active criteria."
                description="Adjust the search or status filter, or add an inquiry taken over the phone."
            />
        );
    }

    return (
        <>
            <div className="hidden md:block overflow-x-auto">
                <AdminTable>
                    <AdminTableHead>
                        <AdminTh className="pl-5">Client Name</AdminTh>
                        <AdminTh>Contact Information</AdminTh>
                        <AdminTh>Requested Lot / Deceased</AdminTh>
                        <AdminTh>Inquiry Message</AdminTh>
                        <AdminTh>Status</AdminTh>
                        <AdminTh className="text-right pr-5">Actions</AdminTh>
                    </AdminTableHead>
                    <AdminTableBody>
                        {inquiries.map((inq) => (
                            <AdminTr key={inq.id}>
                                <AdminTd className="pl-5">
                                    <div className="flex items-center gap-3">
                                        <span className="w-8 h-8 rounded-full bg-muted border border-border flex items-center justify-center font-bold text-[11px] text-muted-fg uppercase shrink-0">
                                            {initialsOf(inq.full_name)}
                                        </span>
                                        <div className="min-w-0">
                                            <span className="font-semibold text-foreground block">
                                                {inq.full_name || ''}
                                            </span>
                                            {inq.created_at && (
                                                <span className="block text-[10px] text-muted-fg mt-0.5">
                                                    {formatSubmittedOn(inq.created_at)}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </AdminTd>

                                <AdminTd>
                                    <span className="flex items-center gap-1.5 text-foreground">
                                        <Phone className="w-3.5 h-3.5 text-primary shrink-0" />
                                        {inq.contact_number || ''}
                                    </span>
                                    {inq.email && (
                                        <span className="flex items-center gap-1.5 text-muted-fg mt-1">
                                            <Mail className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate max-w-[180px]">{inq.email}</span>
                                        </span>
                                    )}
                                </AdminTd>

                                <AdminTd>
                                    {(() => {
                                        const plot = requestedPlotLabel(inq);
                                        const lot = lotTypeLabel(inq);
                                        return (
                                            <>
                                                {plot ? (
                                                    <span className="flex items-center gap-1 text-primary font-semibold">
                                                        <MapPin className="w-3.5 h-3.5" />
                                                        <span className="truncate max-w-[180px]">{plot}</span>
                                                    </span>
                                                ) : (
                                                    <span className="text-muted-fg italic">
                                                        No Plot Selected
                                                    </span>
                                                )}

                                                {lot && (
                                                    <span className="block text-[10px] font-semibold text-muted-fg mt-0.5">
                                                        {lot}
                                                        {inq.quoted_price != null && (
                                                            <span className="text-primary">
                                                                {' '}
                                                                · {peso(inq.quoted_price)}
                                                            </span>
                                                        )}
                                                    </span>
                                                )}

                                                {inq.deceased_name && (
                                                    <span className="block text-[10px] text-muted-fg mt-0.5">
                                                        Deceased:{' '}
                                                        <span className="font-semibold text-foreground">
                                                            {inq.deceased_name}
                                                        </span>
                                                    </span>
                                                )}

                                                {inq.certificate_of_death && (
                                                    <CertificateLink path={inq.certificate_of_death} />
                                                )}
                                            </>
                                        );
                                    })()}
                                </AdminTd>

                                <AdminTd
                                    className="text-muted-fg max-w-xs truncate italic"
                                    title={inq.message}
                                >
                                    “{inq.message || 'No remarks provided.'}”
                                </AdminTd>

                                <AdminTd>
                                    <AdminBadge tone={statusTone(inq.status)}>{inq.status}</AdminBadge>
                                </AdminTd>

                                <AdminTd className="text-right pr-5 whitespace-nowrap">
                                    <InquiryActions
                                        inquiry={inq}
                                        onApprove={onApprove}
                                        onReject={onReject}
                                        onView={onView}
                                        onEdit={onEdit}
                                        onDelete={onDelete}
                                        onOpenDeed={onOpenDeed}
                                    />
                                </AdminTd>
                            </AdminTr>
                        ))}
                    </AdminTableBody>
                </AdminTable>
            </div>

            {/* Mobile: the six-column grid cannot be read on a phone. */}
            <div className="md:hidden divide-y divide-border">
                {inquiries.map((inq) => (
                    <div key={inq.id} className="px-4 py-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-8 h-8 rounded-full bg-muted border border-border flex items-center justify-center font-bold text-[11px] text-muted-fg uppercase shrink-0">
                                    {initialsOf(inq.full_name)}
                                </span>
                                <div className="min-w-0">
                                    <span className="font-semibold text-foreground text-xs block truncate">
                                        {inq.full_name || ''}
                                    </span>
                                    {inq.created_at && (
                                        <span className="block text-[10px] text-muted-fg">
                                            {formatSubmittedOn(inq.created_at)}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <AdminBadge tone={statusTone(inq.status)}>{inq.status}</AdminBadge>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                            <span className="flex items-center gap-1 text-foreground">
                                <Phone className="w-3 h-3 text-primary shrink-0" />
                                {inq.contact_number || ''}
                            </span>
                            {inq.email && (
                                <span className="flex items-center gap-1 text-muted-fg truncate max-w-full">
                                    <Mail className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{inq.email}</span>
                                </span>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            {(() => {
                                const plot = requestedPlotLabel(inq);
                                return plot ? (
                                    <span className="flex items-center gap-1 text-primary font-semibold">
                                        <MapPin className="w-3 h-3" />
                                        {plot}
                                    </span>
                                ) : (
                                    <span className="text-muted-fg italic">No Plot Selected</span>
                                );
                            })()}
                            {inq.deceased_name && (
                                <span className="text-muted-fg">
                                    Deceased:{' '}
                                    <span className="font-semibold text-foreground">
                                        {inq.deceased_name}
                                    </span>
                                </span>
                            )}
                        </div>

                        {inq.certificate_of_death && (
                            <CertificateLink path={inq.certificate_of_death} />
                        )}

                        {inq.message && (
                            <p className="text-[11px] text-muted-fg italic leading-snug">
                                “{inq.message}”
                            </p>
                        )}

                        <InquiryActions
                            inquiry={inq}
                            onApprove={onApprove}
                            onReject={onReject}
                            onView={onView}
                            onEdit={onEdit}
                            onDelete={onDelete}
                            onOpenDeed={onOpenDeed}
                        />
                    </div>
                ))}
            </div>
        </>
    );
}

function CertificateLink({ path }: { path: string }) {
    return (
        <a
            href={`/storage/${path}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[10px] font-bold text-primary hover:underline mt-0.5"
        >
            <FileText className="w-3 h-3" />
            View Certificate of Death
        </a>
    );
}

function InquiryActions({
    inquiry,
    onApprove,
    onReject,
    onView,
    onEdit,
    onDelete,
    onOpenDeed,
}: {
    inquiry: Inquiry;
    onApprove: (inq: Inquiry) => void;
    onReject: (inq: Inquiry) => void;
    onView: (inq: Inquiry) => void;
    onEdit: (inq: Inquiry) => void;
    onDelete: (inq: Inquiry) => void;
    onOpenDeed: (inq: Inquiry) => void;
}) {
    return (
        <div className="flex items-center gap-1.5 pt-0.5">
            {inquiry.status === 'pending' && (
                <>
                    <IconAction
                        label="Approve & reserve lot"
                        onClick={() => onApprove(inquiry)}
                        icon={<Check className="w-3.5 h-3.5" />}
                        tone="success"
                    />
                    <IconAction
                        label="Reject inquiry"
                        onClick={() => onReject(inquiry)}
                        icon={<X className="w-3.5 h-3.5" />}
                        tone="danger"
                    />
                </>
            )}
            <IconAction
                label="View full details"
                onClick={() => onView(inquiry)}
                icon={<Eye className="w-3.5 h-3.5" />}
            />
            <IconAction
                label="Edit details"
                onClick={() => onEdit(inquiry)}
                icon={<Edit className="w-3.5 h-3.5" />}
                tone="warning"
            />
            <IconAction
                label="Delete inquiry"
                onClick={() => onDelete(inquiry)}
                icon={<Trash2 className="w-3.5 h-3.5" />}
                tone="danger"
            />
            {inquiry.status === 'approved' && (
                <IconAction
                    label={inquiry.contract ? 'Open linked contract' : 'Create contract'}
                    onClick={() => onOpenDeed(inquiry)}
                    icon={<FileText className="w-3.5 h-3.5" />}
                    tone="primary"
                />
            )}
        </div>
    );
}

function IconAction({
    label,
    onClick,
    icon,
    tone = 'default',
}: {
    label: string;
    onClick: () => void;
    icon: React.ReactNode;
    tone?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
}) {
    const tones = {
        default: 'text-muted-fg hover:text-primary hover:bg-primary/10',
        primary: 'bg-primary text-primary-fg hover:bg-primary-dark',
        success: 'text-success hover:bg-success/10',
        warning: 'text-secondary-fg hover:bg-secondary/20',
        danger: 'text-destructive hover:bg-destructive/10',
    } as const;

    return (
        <button
            type="button"
            onClick={onClick}
            title={label}
            aria-label={label}
            className={`p-1.5 rounded-md inline-flex cursor-pointer ${tones[tone]}`}
        >
            {icon}
        </button>
    );
}