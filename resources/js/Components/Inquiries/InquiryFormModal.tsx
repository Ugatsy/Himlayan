import React from 'react';
import { Pencil, Plus, User } from 'lucide-react';
import type { Plot } from '@/types';
import {
    AdminButton,
    AdminField,
    AdminInput,
    AdminModal,
    AdminSelect,
    AdminTextarea,
} from '@/Components/Admin/AdminUi';
import {
    INQUIRY_STATUSES,
    type InquiryFormState,
    type InquiryStatus,
} from './inquiryHelpers';

/** Municipality → barangay cascade, shared by the add and edit dialogs. */
function AddressFields({
    municipalities,
    barangays,
    addressLoading,
    form,
    onChange,
    legacyTown,
    legacyBarangay,
    idPrefix,
}: {
    municipalities: string[];
    barangays: string[];
    addressLoading: boolean;
    form: InquiryFormState;
    onChange: (patch: Partial<InquiryFormState>) => void;
    legacyTown?: string;
    legacyBarangay?: string;
    idPrefix: string;
}) {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <AdminField label="Municipality" htmlFor={`${idPrefix}_town`}>
                <AdminSelect
                    id={`${idPrefix}_town`}
                    value={form.town}
                    disabled={addressLoading}
                    onChange={(e) => onChange({ town: e.target.value, barangay: '' })}
                    className="text-xs disabled:opacity-60"
                >
                    <option value="">
                        {addressLoading ? 'Loading...' : 'Select Municipality'}
                    </option>
                    {legacyTown && (
                        <option value="" disabled>
                            — Current: {legacyTown} —
                        </option>
                    )}
                    {municipalities.map((m) => (
                        <option key={m} value={m}>
                            {m}
                        </option>
                    ))}
                </AdminSelect>
            </AdminField>

            <AdminField label="Barangay" htmlFor={`${idPrefix}_barangay`}>
                <AdminSelect
                    id={`${idPrefix}_barangay`}
                    value={form.barangay}
                    disabled={!form.town}
                    onChange={(e) => onChange({ barangay: e.target.value })}
                    className="text-xs disabled:opacity-60"
                >
                    <option value="">
                        {form.town ? 'Select Barangay' : 'Select municipality first'}
                    </option>
                    {legacyBarangay && (
                        <option value="" disabled>
                            — Current: {legacyBarangay} —
                        </option>
                    )}
                    {barangays.map((b) => (
                        <option key={b} value={b}>
                            {b}
                        </option>
                    ))}
                </AdminSelect>
            </AdminField>
        </div>
    );
}

/** Last / First / Middle / Gender, used for both the inquirer and the deceased. */
function NameFields({
    form,
    onChange,
    keyPrefix,
    label,
    required,
}: {
    form: InquiryFormState;
    onChange: (patch: Partial<InquiryFormState>) => void;
    keyPrefix: 'inquirer' | 'deceased';
    label: string;
    required?: boolean;
}) {
    return (
        <AdminField label={label}>
            <div className="grid grid-cols-4 gap-2">
                <AdminInput
                    type="text"
                    value={form[`${keyPrefix}LastName`]}
                    onChange={(e) => onChange({ [`${keyPrefix}LastName`]: e.target.value })}
                    placeholder="Last Name"
                    className="text-xs"
                    aria-label={`${label} last name`}
                />
                <AdminInput
                    type="text"
                    value={form[`${keyPrefix}FirstName`]}
                    onChange={(e) => onChange({ [`${keyPrefix}FirstName`]: e.target.value })}
                    placeholder="First Name"
                    className="text-xs"
                    aria-label={`${label} first name`}
                />
                <AdminInput
                    type="text"
                    value={form[`${keyPrefix}MiddleInitial`]}
                    onChange={(e) => onChange({ [`${keyPrefix}MiddleInitial`]: e.target.value })}
                    placeholder="Middle Name"
                    maxLength={100}
                    className="text-xs"
                    aria-label={`${label} middle name`}
                />
                <AdminSelect
                    value={form[`${keyPrefix}Gender`]}
                    onChange={(e) => onChange({ [`${keyPrefix}Gender`]: e.target.value })}
                    aria-label={`${label} gender`}
                    className="text-xs"
                >
                    <option value="">Gender</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                </AdminSelect>
            </div>
            {required && <p className="text-[10px] text-muted-fg">First and last name required.</p>}
        </AdminField>
    );
}

interface InquiryFormModalProps {
    form: InquiryFormState;
    onChange: (patch: Partial<InquiryFormState>) => void;
    onSubmit: () => void;
    onClose: () => void;
    submitting: boolean;
    plots: Plot[];
    municipalities: string[];
    barangays: string[];
    addressLoading: boolean;
    legacyTown?: string;
    legacyBarangay?: string;
    /** Edit-only: process status travels with the form. */
    status?: InquiryStatus;
    onStatusChange?: (status: InquiryStatus) => void;
}

/**
 * Add and edit share one dialog body — the only differences are the title, the
 * presence of the status select, and whether the fields are strictly required.
 */
export default function InquiryFormModal({
    form,
    onChange,
    onSubmit,
    onClose,
    submitting,
    plots,
    municipalities,
    barangays,
    addressLoading,
    legacyTown,
    legacyBarangay,
    status,
    onStatusChange,
}: InquiryFormModalProps) {
    const isEdit = Boolean(status);

    return (
        <AdminModal
            title={isEdit ? 'Edit Inquiry Information' : 'Add Reservation Inquiry'}
            subtitle={isEdit ? 'Update the reservation request on file' : 'Record a front-desk request'}
            icon={isEdit ? <Pencil className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            onClose={onClose}
            footer={
                <div className="flex items-center gap-2.5">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Cancel
                    </AdminButton>
                    <AdminButton
                        variant="primary"
                        onClick={onSubmit}
                        disabled={submitting}
                        className="flex-[2]"
                    >
                        {submitting
                            ? 'Saving...'
                            : isEdit
                              ? 'Save Changes'
                              : 'Save Inquiry'}
                    </AdminButton>
                </div>
            }
        >
            <NameFields
                form={form}
                onChange={onChange}
                keyPrefix="inquirer"
                label="Inquirer Name"
                required={!isEdit}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <AdminField label="Contact Number *" htmlFor="inq_contact">
                    <AdminInput
                        id="inq_contact"
                        type="text"
                        value={form.contactNumber}
                        onChange={(e) => onChange({ contactNumber: e.target.value })}
                        placeholder="0917-000-0000"
                        icon={<User className="w-4 h-4" />}
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="Email Address" htmlFor="inq_email">
                    <AdminInput
                        id="inq_email"
                        type="email"
                        value={form.email}
                        onChange={(e) => onChange({ email: e.target.value })}
                        placeholder="name@domain.com"
                        className="text-xs"
                    />
                </AdminField>
            </div>

            <AddressFields
                municipalities={municipalities}
                barangays={barangays}
                addressLoading={addressLoading}
                form={form}
                onChange={onChange}
                legacyTown={legacyTown}
                legacyBarangay={legacyBarangay}
                idPrefix="inq"
            />

            {isEdit ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <AdminField label="Target Lot" htmlFor="inq_plot">
                        <AdminSelect
                            id="inq_plot"
                            value={form.plotId}
                            onChange={(e) => onChange({ plotId: e.target.value })}
                            className="text-xs"
                        >
                            <option value="">None</option>
                            {plots.map((p) => (
                                <option key={p.id} value={p.id}>
                                    Lot #{p.plot_number} (Section {p.section})
                                </option>
                            ))}
                        </AdminSelect>
                    </AdminField>

                    <AdminField label="Process Status" htmlFor="inq_status">
                        <AdminSelect
                            id="inq_status"
                            value={status ?? 'pending'}
                            onChange={(e) => onStatusChange?.(e.target.value as InquiryStatus)}
                            className="text-xs"
                        >
                            {INQUIRY_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                    {s.charAt(0).toUpperCase() + s.slice(1)}
                                </option>
                            ))}
                        </AdminSelect>
                    </AdminField>
                </div>
            ) : (
                <AdminField label="Target Lot Designation" htmlFor="inq_plot">
                    <AdminSelect
                        id="inq_plot"
                        value={form.plotId}
                        onChange={(e) => onChange({ plotId: e.target.value })}
                        className="text-xs"
                    >
                        <option value="">-- No Specific Lot --</option>
                        {plots.map((p) => (
                            <option key={p.id} value={p.id}>
                                Lot #{p.plot_number} (Section {p.section}) —{' '}
                                {p.lot_type.replace('_', ' ')}
                            </option>
                        ))}
                    </AdminSelect>
                </AdminField>
            )}

            <NameFields
                form={form}
                onChange={onChange}
                keyPrefix="deceased"
                label="Deceased Name"
            />

            <AdminField label="Proposed Burial Date" htmlFor="inq_burial_date">
                <AdminInput
                    id="inq_burial_date"
                    type="date"
                    value={form.requestedBurialDate}
                    onChange={(e) => onChange({ requestedBurialDate: e.target.value })}
                    className="text-xs"
                />
            </AdminField>

            <AdminField
                label={isEdit ? 'Inquiry Remarks' : 'Inquiry Specifications & Message'}
                htmlFor="inq_message"
            >
                <AdminTextarea
                    id="inq_message"
                    rows={2}
                    value={form.message}
                    onChange={(e) => onChange({ message: e.target.value })}
                    placeholder="Enter details of what lot specifications the prospect client is looking for..."
                    className="text-xs"
                />
            </AdminField>
        </AdminModal>
    );
}