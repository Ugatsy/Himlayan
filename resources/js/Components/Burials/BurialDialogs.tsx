import React from 'react';
import { CheckCircle2, User } from 'lucide-react';
import type { Burial, Plot } from '@/types';
import {
    AdminButton,
    AdminField,
    AdminInput,
    AdminModal,
    AdminSelect,
    AdminTextarea,
} from '@/Components/Admin/AdminUi';
import type { BurialFormState } from './burialHelpers';

/** Schedule a new interment. */
export function ScheduleBurialModal({
    form,
    plots,
    onChange,
    onSubmit,
    onClose,
}: {
    form: BurialFormState;
    plots: Plot[];
    onChange: (patch: Partial<BurialFormState>) => void;
    onSubmit: () => void;
    onClose: () => void;
}) {
    return (
        <AdminModal
            title="Schedule Burial Service"
            subtitle="Clerk Portal"
            icon={<User className="w-4 h-4" />}
            onClose={onClose}
            footer={
                <div className="flex items-center gap-2.5">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Cancel
                    </AdminButton>
                    <AdminButton
                        variant="primary"
                        onClick={onSubmit}
                        className="flex-[2]"
                    >
                        Schedule Service
                    </AdminButton>
                </div>
            }
        >
            <AdminField label="Deceased Full Name *" htmlFor="burial_name">
                <AdminInput
                    id="burial_name"
                    type="text"
                    value={form.deceasedName}
                    onChange={(e) => onChange({ deceasedName: e.target.value })}
                    placeholder="e.g. Fernando Poe"
                    icon={<User className="w-4 h-4" />}
                    className="text-xs"
                />
            </AdminField>

            <div className="grid grid-cols-2 gap-3">
                <AdminField label="Date of Birth" htmlFor="burial_dob">
                    <AdminInput
                        id="burial_dob"
                        type="date"
                        value={form.dateOfBirth}
                        onChange={(e) => onChange({ dateOfBirth: e.target.value })}
                        className="text-xs"
                    />
                </AdminField>

                <AdminField label="Date of Death *" htmlFor="burial_dod">
                    <AdminInput
                        id="burial_dod"
                        type="date"
                        value={form.dateOfDeath}
                        onChange={(e) => onChange({ dateOfDeath: e.target.value })}
                        className="text-xs"
                    />
                </AdminField>
            </div>

            <AdminField
                label="Scheduled Burial Date & Time *"
                htmlFor="burial_datetime"
            >
                <AdminInput
                    id="burial_datetime"
                    type="datetime-local"
                    value={form.burialDate}
                    onChange={(e) => onChange({ burialDate: e.target.value })}
                    className="text-xs"
                />
            </AdminField>

            <AdminField label="Target Lot Location *" htmlFor="burial_plot">
                <AdminSelect
                    id="burial_plot"
                    value={form.plotId}
                    onChange={(e) => onChange({ plotId: e.target.value })}
                    className="text-xs"
                >
                    {plots.length === 0 ? (
                        <option value="">No plots available</option>
                    ) : (
                        plots.map((p) => (
                            <option key={p.id} value={p.id}>
                                Lot #{p.plot_number} (Section {p.section}) — {p.lot_type.replace('_', ' ')}
                            </option>
                        ))
                    )}
                </AdminSelect>
            </AdminField>

            <AdminField
                label="Operational & Chapel Notes"
                htmlFor="burial_notes"
                hint="Chapel rites, priest details, special canopy setup…"
            >
                <AdminTextarea
                    id="burial_notes"
                    rows={2}
                    value={form.notes}
                    onChange={(e) => onChange({ notes: e.target.value })}
                    placeholder="e.g. Chapel rites, priest details, special canopy setup..."
                    className="text-xs"
                />
            </AdminField>
        </AdminModal>
    );
}

/**
 * Approval stamps the completion time server-side, so the dialog only
 * confirms intent — it never writes on its own.
 */
export function ApproveBurialModal({
    burial,
    onConfirm,
    onClose,
    busy,
}: {
    burial: Burial;
    onConfirm: () => void;
    onClose: () => void;
    busy: boolean;
}) {
    return (
        <AdminModal
            title="Approve Burial?"
            subtitle={burial.deceased_name}
            icon={<CheckCircle2 className="w-4 h-4" />}
            onClose={onClose}
            maxWidth="sm"
            footer={
                <div className="flex items-center gap-2.5">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Cancel
                    </AdminButton>
                    <AdminButton
                        variant="primary"
                        onClick={onConfirm}
                        disabled={busy}
                        className="flex-1"
                    >
                        {busy ? 'Approving...' : 'Approve Burial'}
                    </AdminButton>
                </div>
            }
        >
            <p className="text-xs leading-relaxed text-muted-fg">
                This will mark{' '}
                <span className="font-semibold text-foreground">{burial.deceased_name}</span> as
                completed and record the approval timestamp.
            </p>
        </AdminModal>
    );
}