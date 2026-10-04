import type { Inquiry } from '@/types';
import type { AdminBadgeTone } from '@/Components/Admin/AdminUi';

export type InquiryStatus = 'pending' | 'approved' | 'rejected';

export const INQUIRY_STATUSES: InquiryStatus[] = ['pending', 'approved', 'rejected'];

/**
 * Pending is gold — it is work waiting on a decision, not a failure.
 * Approved is the only genuinely "done" state, so it takes the green token.
 */
export const statusTone = (status?: string): AdminBadgeTone => {
    switch (status) {
        case 'approved':
            return 'success';
        case 'rejected':
            return 'danger';
        default:
            return 'warning';
    }
};

/** Shared form shape for the add and edit dialogs. */
export interface InquiryFormState {
    inquirerFirstName: string;
    inquirerLastName: string;
    inquirerMiddleInitial: string;
    inquirerGender: string;
    contactNumber: string;
    email: string;
    plotId: string;
    deceasedFirstName: string;
    deceasedLastName: string;
    deceasedMiddleInitial: string;
    deceasedGender: string;
    requestedBurialDate: string;
    message: string;
    town: string;
    barangay: string;
}

export const EMPTY_INQUIRY_FORM: InquiryFormState = {
    inquirerFirstName: '',
    inquirerLastName: '',
    inquirerMiddleInitial: '',
    inquirerGender: '',
    contactNumber: '',
    email: '',
    plotId: '',
    deceasedFirstName: '',
    deceasedLastName: '',
    deceasedMiddleInitial: '',
    deceasedGender: '',
    requestedBurialDate: '',
    message: '',
    town: '',
    barangay: '',
};

export function inquiryFormFromInquiry(inq: Inquiry): InquiryFormState {
    return {
        inquirerFirstName: inq.inquirer_first_name || '',
        inquirerLastName: inq.inquirer_last_name || '',
        inquirerMiddleInitial: inq.inquirer_middle_initial || '',
        inquirerGender: inq.inquirer_gender || '',
        contactNumber: inq.contact_number || '',
        email: inq.email || '',
        plotId: inq.plot_id || '',
        deceasedFirstName: inq.deceased_first_name || '',
        deceasedLastName: inq.deceased_last_name || '',
        deceasedMiddleInitial: inq.deceased_middle_initial || '',
        deceasedGender: inq.deceased_gender || '',
        requestedBurialDate: inq.requested_burial_date || '',
        message: inq.message || '',
        town: inq.informant_address_town || '',
        barangay: inq.informant_address_brgy || '',
    };
}

/** The lot an inquiry is pointed at — a cemetery-wide pick or a specific plot. */
export const requestedPlotLabel = (inq: Inquiry): string | null => {
    if (inq.cemetery_name) return inq.cemetery_name;
    if (inq.plot_id) return `Lot #${inq.plot?.plot_number || inq.plot_id}`;
    return null;
};

/** "Family Lot × 2 (4 sq m)" / "Individual Lot (2 sq m)". */
export const lotTypeLabel = (inq: Inquiry): string | null => {
    if (!inq.lot_type) return null;
    if (inq.lot_type === 'family') {
        const count = inq.lot_count ?? 1;
        return `Family Lot × ${count} (${count * 2} sq m)`;
    }
    return 'Individual Lot (2 sq m)';
};

export const peso = (value: number): string =>
    `₱${value.toLocaleString('en-PH', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;

export const formatSubmittedOn = (value?: string | null): string =>
    value ? `Submitted ${new Date(value).toLocaleDateString()}` : '';

export const initialsOf = (name?: string | null): string => (name || '').substring(0, 2);