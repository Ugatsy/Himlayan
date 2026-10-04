import React from 'react';
import { AdminField, AdminInput } from '@/Components/Admin/AdminUi';
import type { InformantForm, LedgerFormState } from './ledgerForm';

/**
 * The two field groups shared by the Add and Edit ledger dialogs. Each takes
 * its slice of the form plus a setter so the dialogs stay controlled without
 * prop-drilling twenty handlers.
 */

export function LedgerCoreFields({
    form,
    onChange,
}: {
    form: LedgerFormState;
    onChange: (patch: Partial<LedgerFormState>) => void;
}) {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <AdminField label="Official Receipt No." htmlFor="ledger_receipt">
                <AdminInput
                    id="ledger_receipt"
                    type="text"
                    value={form.receiptNumber}
                    onChange={(e) => onChange({ receiptNumber: e.target.value })}
                    placeholder="e.g. 1598773"
                    className="font-mono text-xs"
                />
            </AdminField>

            <AdminField label="Date Paid" htmlFor="ledger_date_paid">
                <AdminInput
                    id="ledger_date_paid"
                    type="date"
                    value={form.datePaid}
                    onChange={(e) => onChange({ datePaid: e.target.value })}
                    className="text-xs"
                />
            </AdminField>

            <AdminField label="Amount Paid" htmlFor="ledger_amount">
                <AdminInput
                    id="ledger_amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.amountPaid}
                    onChange={(e) => onChange({ amountPaid: e.target.value })}
                    placeholder="0.00"
                    className="text-xs"
                />
            </AdminField>

            <AdminField label="Term — Beginning" htmlFor="ledger_term_begin">
                <AdminInput
                    id="ledger_term_begin"
                    type="text"
                    value={form.termBegin}
                    onChange={(e) => onChange({ termBegin: e.target.value })}
                    placeholder="e.g. 2021"
                    className="text-xs"
                />
            </AdminField>

            <AdminField label="Term — Termination" htmlFor="ledger_term_end">
                <AdminInput
                    id="ledger_term_end"
                    type="text"
                    value={form.termEnd}
                    onChange={(e) => onChange({ termEnd: e.target.value })}
                    placeholder="e.g. 2031"
                    className="text-xs"
                />
            </AdminField>

            <AdminField label="Remarks" htmlFor="ledger_remarks">
                <AdminInput
                    id="ledger_remarks"
                    type="text"
                    value={form.remarks}
                    onChange={(e) => onChange({ remarks: e.target.value })}
                    className="text-xs"
                />
            </AdminField>
        </div>
    );
}

export function InformantFields({
    form,
    onChange,
}: {
    form: InformantForm;
    onChange: (patch: Partial<InformantForm>) => void;
}) {
    return (
        <div className="border-t border-border pt-4">
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-muted-fg mb-3">
                Informant Details
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <AdminField label="Name" htmlFor="informant_name">
                    <AdminInput
                        id="informant_name"
                        type="text"
                        value={form.name}
                        onChange={(e) => onChange({ name: e.target.value })}
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="House No." htmlFor="informant_address_no">
                    <AdminInput
                        id="informant_address_no"
                        type="text"
                        value={form.addressNo}
                        onChange={(e) => onChange({ addressNo: e.target.value })}
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="Street" htmlFor="informant_address_street">
                    <AdminInput
                        id="informant_address_street"
                        type="text"
                        value={form.addressStreet}
                        onChange={(e) => onChange({ addressStreet: e.target.value })}
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="Barangay" htmlFor="informant_address_brgy">
                    <AdminInput
                        id="informant_address_brgy"
                        type="text"
                        value={form.addressBrgy}
                        onChange={(e) => onChange({ addressBrgy: e.target.value })}
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="Town" htmlFor="informant_address_town">
                    <AdminInput
                        id="informant_address_town"
                        type="text"
                        value={form.addressTown}
                        onChange={(e) => onChange({ addressTown: e.target.value })}
                        className="text-xs"
                    />
                </AdminField>
            </div>
        </div>
    );
}