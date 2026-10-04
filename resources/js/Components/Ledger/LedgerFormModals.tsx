import React from 'react';
import { Pencil, Plus } from 'lucide-react';
import type { Burial } from '@/types';
import { AdminButton, AdminField, AdminInput, AdminModal } from '@/Components/Admin/AdminUi';
import { getTombLabel, type LedgerAddFormState, type LedgerFormState } from './ledgerForm';
import { InformantFields, LedgerCoreFields } from './LedgerFields';

/** Correct the ledger fields on a row that already exists. */
export function LedgerEditModal({
    entry,
    form,
    onChange,
    onSubmit,
    onClose,
    saving,
}: {
    entry: Burial;
    form: LedgerFormState;
    onChange: (patch: Partial<LedgerFormState>) => void;
    onSubmit: () => void;
    onClose: () => void;
    saving: boolean;
}) {
    return (
        <AdminModal
            title={entry.deceased_name || 'Entry'}
            subtitle={`Ledger entry — ${getTombLabel(entry)}`}
            icon={<Pencil className="w-4 h-4" />}
            onClose={onClose}
            footer={
                <div className="flex items-center gap-3">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Cancel
                    </AdminButton>
                    <AdminButton
                        variant="primary"
                        onClick={onSubmit}
                        disabled={saving}
                        className="flex-1"
                    >
                        {saving ? 'Saving...' : 'Save Ledger Changes'}
                    </AdminButton>
                </div>
            }
        >
            <LedgerCoreFields form={form} onChange={onChange} />
            <InformantFields form={form} onChange={onChange} />
        </AdminModal>
    );
}

/** Record a brand new ledger row, including its tomb/lot identity. */
export function LedgerAddModal({
    form,
    onChange,
    onSubmit,
    onClose,
    submitting,
}: {
    form: LedgerAddFormState;
    onChange: (patch: Partial<LedgerAddFormState>) => void;
    onSubmit: () => void;
    onClose: () => void;
    submitting: boolean;
}) {
    const canSubmit = form.deceasedName.trim().length > 0 && !submitting;

    return (
        <AdminModal
            title="New Lot Rental Ledger Entry"
            subtitle="Add New Entry"
            icon={<Plus className="w-4 h-4" />}
            onClose={onClose}
            footer={
                <div className="flex items-center gap-3">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Cancel
                    </AdminButton>
                    <AdminButton
                        variant="primary"
                        onClick={onSubmit}
                        disabled={!canSubmit}
                        className="flex-1"
                    >
                        {submitting ? 'Saving...' : 'Add Ledger Entry'}
                    </AdminButton>
                </div>
            }
        >
            <AdminField
                label="Deceased Name *"
                htmlFor="add_deceased_name"
                hint="Required — identifies who the lot is recorded against."
            >
                <AdminInput
                    id="add_deceased_name"
                    type="text"
                    value={form.deceasedName}
                    onChange={(e) => onChange({ deceasedName: e.target.value })}
                    placeholder="e.g. Juan Dela Cruz"
                    className="text-xs"
                />
            </AdminField>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <AdminField label="Section" htmlFor="add_section">
                    <AdminInput
                        id="add_section"
                        type="text"
                        value={form.section}
                        onChange={(e) => onChange({ section: e.target.value })}
                        placeholder="e.g. Block A"
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="Tomb/Lot No." htmlFor="add_tomb_lot_no">
                    <AdminInput
                        id="add_tomb_lot_no"
                        type="text"
                        value={form.tombLotNo}
                        onChange={(e) => onChange({ tombLotNo: e.target.value })}
                        placeholder="e.g. 120"
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="Lot Letter" htmlFor="add_tomb_lot_letter">
                    <AdminInput
                        id="add_tomb_lot_letter"
                        type="text"
                        value={form.tombLotLetter}
                        onChange={(e) => onChange({ tombLotLetter: e.target.value })}
                        placeholder="e.g. A"
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="Size" htmlFor="add_tomb_size">
                    <AdminInput
                        id="add_tomb_size"
                        type="text"
                        value={form.tombSize}
                        onChange={(e) => onChange({ tombSize: e.target.value })}
                        placeholder="e.g. 3.0"
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="Ledger No." htmlFor="add_ledger_number">
                    <AdminInput
                        id="add_ledger_number"
                        type="text"
                        value={form.ledgerNumber}
                        onChange={(e) => onChange({ ledgerNumber: e.target.value })}
                        placeholder="e.g. 1636"
                        className="text-xs"
                    />
                </AdminField>
            </div>

            <LedgerCoreFields form={form} onChange={onChange} />

            <InformantFields form={form} onChange={onChange} />
        </AdminModal>
    );
}