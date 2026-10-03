import React from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { AdminAlert, AdminButton, AdminField, AdminInput, AdminModal } from '@/Components/Admin/AdminUi';

interface ConfirmWordModalProps {
    /** Title, e.g. "Confirm Update". */
    title: string;
    subtitle: ReactNode;
    icon: ReactNode;
    /** The word the administrator must type, e.g. "UPDATE". */
    word: string;
    value: string;
    onChange: (value: string) => void;
    onConfirm: () => void;
    onClose: () => void;
    busy: boolean;
    confirmLabel: string;
    errorMsg: string | null;
}

/**
 * Typed-confirmation gate for irreversible account writes. The action button
 * stays enabled so the server/validation error is reachable, but nothing is
 * committed unless `word` matches — the check runs on the page before the
 * request is sent.
 */
export default function ConfirmWordModal({
    title,
    subtitle,
    icon,
    word,
    value,
    onChange,
    onConfirm,
    onClose,
    busy,
    confirmLabel,
    errorMsg,
}: ConfirmWordModalProps) {
    const danger = word === 'DELETE';

    return (
        <AdminModal
            title={title}
            subtitle={subtitle}
            icon={icon}
            iconTone={danger ? 'danger' : 'primary'}
            onClose={onClose}
            maxWidth="sm"
            footer={
                <div className="flex items-center gap-3">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Cancel
                    </AdminButton>
                    <AdminButton
                        variant={danger ? 'danger' : 'primary'}
                        onClick={onConfirm}
                        disabled={busy}
                        className="flex-1"
                    >
                        {busy ? 'Working...' : confirmLabel}
                    </AdminButton>
                </div>
            }
        >
            {errorMsg && <AdminAlert title="Error:">{errorMsg}</AdminAlert>}

            <AdminField label={`Type ${word} to confirm`} htmlFor={`confirm_${word}`}>
                <AdminInput
                    id={`confirm_${word}`}
                    type="text"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={`Type ${word}`}
                    autoComplete="off"
                    className={
                        danger
                            ? 'border-destructive/40 focus:border-destructive focus:ring-destructive/20'
                            : undefined
                    }
                />
            </AdminField>

            <p className="flex items-start gap-2 text-[11px] text-muted-fg">
                <AlertTriangle className="w-3.5 h-3.5 text-secondary-fg shrink-0 mt-px" />
                This action is recorded in the audit trail.
            </p>
        </AdminModal>
    );
}