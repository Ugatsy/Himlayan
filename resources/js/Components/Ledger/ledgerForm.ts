import type { Burial } from '@/types';

/** Informant block — identical in the add and edit forms. */
export interface InformantForm {
    name: string;
    addressNo: string;
    addressStreet: string;
    addressBrgy: string;
    addressTown: string;
}

/** The ledger fields an existing row can be corrected on. */
export interface LedgerFormState extends InformantForm {
    receiptNumber: string;
    datePaid: string;
    amountPaid: string;
    termBegin: string;
    termEnd: string;
    remarks: string;
}

/** A new row also carries its tomb/lot identity and ledger number. */
export interface LedgerAddFormState extends LedgerFormState {
    deceasedName: string;
    section: string;
    tombLotNo: string;
    tombLotLetter: string;
    tombSize: string;
    ledgerNumber: string;
}

export const EMPTY_LEDGER_FORM: LedgerFormState = {
    receiptNumber: '',
    datePaid: '',
    amountPaid: '',
    termBegin: '',
    termEnd: '',
    remarks: '',
    name: '',
    addressNo: '',
    addressStreet: '',
    addressBrgy: '',
    addressTown: '',
};

export const EMPTY_LEDGER_ADD_FORM: LedgerAddFormState = {
    ...EMPTY_LEDGER_FORM,
    deceasedName: '',
    section: '',
    tombLotNo: '',
    tombLotLetter: '',
    tombSize: '',
    ledgerNumber: '',
};

/** Load the editable ledger fields from an existing row. */
export function ledgerFormFromBurial(b: Burial): LedgerFormState {
    return {
        receiptNumber: b.receipt_number || '',
        datePaid: b.date_paid ? String(b.date_paid).split('T')[0] : '',
        amountPaid:
            b.amount_paid !== undefined && b.amount_paid !== null ? String(b.amount_paid) : '',
        termBegin: b.term_begin || '',
        termEnd: b.term_end || '',
        remarks: b.remarks || '',
        name: b.informant_name || '',
        addressNo: b.informant_address_no || '',
        addressStreet: b.informant_address_street || '',
        addressBrgy: b.informant_address_brgy || '',
        addressTown: b.informant_address_town || '',
    };
}

/* ── Formatters ──────────────────────────────────────────────────────── */

export function formatLedgerDate(value?: string | null): string {
    if (!value) return '—';
    const dt = new Date(value);
    return Number.isNaN(dt.getTime()) ? value : dt.toLocaleDateString('en-PH', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    });
}

export function formatAmount(value?: number | string | null): string {
    if (value === undefined || value === null || value === '') return '—';
    const n = Number(value);
    if (Number.isNaN(n)) return '—';
    return n.toLocaleString('en-PH', {
        style: 'currency',
        currency: 'PHP',
        maximumFractionDigits: 2,
    });
}

export const getSectionLabel = (b: Burial): string => b.section || b.plot?.section || '';

export function getTombLabel(b: Burial): string {
    return `${getSectionLabel(b) || '—'} ${b.tomb_lot_no || ''}${
        b.tomb_lot_letter ? `-${b.tomb_lot_letter}` : ''
    }`.trim();
}

export const getInformantAddress = (b: Burial): string =>
    [b.informant_address_no, b.informant_address_street, b.informant_address_brgy, b.informant_address_town]
        .filter(Boolean)
        .join(', ') || 'No address recorded';

/* ── Export ─────────────────────────────────────────────────────────── */

/** The ledger column set, mirrored by the CSV export. */
const EXPORT_HEADERS = [
    'Official Receipt No.',
    'Amount Paid',
    'Term Beginning',
    'Term Termination',
    'Informant Name',
    'Addr No.',
    'Addr Street',
    'Addr Brgy',
    'Addr Town',
    'Remarks',
];

/**
 * Download the supplied rows as a CSV that opens cleanly in Excel. Quotes are
 * escaped per RFC 4180, and every field is quoted so leading zeros and peso
 * values survive the import.
 */
export function downloadLedgerCsv(entries: Burial[]): void {
    const rows = entries.map((b) => [
        b.receipt_number || '',
        b.amount_paid !== undefined && b.amount_paid !== null ? String(b.amount_paid) : '',
        b.term_begin || '',
        b.term_end || '',
        b.informant_name || '',
        b.informant_address_no || '',
        b.informant_address_street || '',
        b.informant_address_brgy || '',
        b.informant_address_town || '',
        b.remarks || '',
    ]);

    const csv =
        'data:text/csv;charset=utf-8,' +
        [
            EXPORT_HEADERS.join(','),
            ...rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')),
        ].join('\n');

    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csv));
    link.setAttribute('download', 'Lot_Rental_Ledger_Export.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}