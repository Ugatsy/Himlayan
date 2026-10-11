import React, { useEffect } from 'react';
import type { ReactNode } from 'react';

/* ── Badge ───────────────────────────────────────────────────────────── */

export type AdminBadgeTone = 'primary' | 'success' | 'warning' | 'danger' | 'muted';

const BADGE_TONES: Record<AdminBadgeTone, string> = {
    primary: 'bg-primary/10 text-primary',
    success: 'bg-success/10 text-success',
    warning: 'bg-secondary/20 text-secondary-fg',
    danger: 'bg-destructive/10 text-destructive',
    muted: 'bg-muted text-muted-fg',
};

interface AdminBadgeProps {
    children: ReactNode;
    tone?: AdminBadgeTone;
    icon?: ReactNode;
    className?: string;
    title?: string;
}

export function AdminBadge({
    children,
    tone = 'muted',
    icon,
    className = '',
    title,
}: AdminBadgeProps) {
    return (
        <span
            title={title}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${BADGE_TONES[tone]} ${className}`}
        >
            {icon}
            {children}
        </span>
    );
}

/* ── Alerts ──────────────────────────────────────────────────────────── */

interface AdminAlertProps {
    tone?: 'danger' | 'success' | 'warning';
    title?: string;
    children: ReactNode;
}

export function AdminAlert({ tone = 'danger', title, children }: AdminAlertProps) {
    const tones = {
        danger: 'bg-destructive/10 border-destructive/30 text-destructive',
        success: 'bg-success/10 border-success/30 text-success',
        warning: 'bg-secondary/10 border-secondary/40 text-secondary-fg',
    } as const;

    return (
        <div role="alert" className={`rounded-md border px-3.5 py-2.5 text-xs ${tones[tone]}`}>
            {title && <span className="font-bold">{title} </span>}
            {children}
        </div>
    );
}

/* ── States ──────────────────────────────────────────────────────────── */

interface AdminEmptyStateProps {
    icon: React.ComponentType<{ className?: string }>;
    title: ReactNode;
    description?: ReactNode;
}

export function AdminEmptyState({ icon: Icon, title, description }: AdminEmptyStateProps) {
    return (
        <div className="px-5 py-12 text-center">
            <Icon className="w-7 h-7 text-muted-fg mx-auto mb-2" />
            <p className="text-xs font-semibold text-foreground">{title}</p>
            {description && <p className="text-[11px] text-muted-fg mt-1">{description}</p>}
        </div>
    );
}

/**
 * Static skeletons — no pulsing, no spinner, mirroring the dashboard's
 * deliberate "calm by default" loading state.
 */
export function AdminSkeleton({ className = '' }: { className?: string }) {
    return <div className={`rounded-lg bg-muted ${className}`} aria-hidden="true" />;
}

/* ── Pagination ──────────────────────────────────────────────────────── */

interface AdminPaginationProps {
    page: number;
    totalPages: number;
    totalItems: number;
    pageSize: number;
    onChange: (page: number) => void;
}

export function AdminPagination({
    page,
    totalPages,
    totalItems,
    pageSize,
    onChange,
}: AdminPaginationProps) {
    const first = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
    const last = Math.min(page * pageSize, totalItems);

    return (
        <div className="px-5 py-3 border-t border-border flex items-center justify-between gap-4">
            <span className="text-[11px] text-muted-fg">
                Showing {first}–{last} of {totalItems} entries
            </span>
            <div className="flex items-center gap-1.5">
                <AdminPaginationButton
                    onClick={() => onChange(Math.max(1, page - 1))}
                    disabled={page <= 1}
                    label="Previous page"
                >
                    Prev
                </AdminPaginationButton>
                <span className="px-3 py-2 rounded-md text-[11px] font-bold bg-primary text-primary-fg">
                    {page} / {totalPages}
                </span>
                <AdminPaginationButton
                    onClick={() => onChange(Math.min(totalPages, page + 1))}
                    disabled={page >= totalPages}
                    label="Next page"
                >
                    Next
                </AdminPaginationButton>
            </div>
        </div>
    );
}

function AdminPaginationButton({
    onClick,
    disabled,
    label,
    children,
}: {
    onClick: () => void;
    disabled: boolean;
    label: string;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            className="px-3 py-2 rounded-md text-[11px] font-bold border border-border text-primary hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
            {children}
        </button>
    );
}

/* ── Save bar ────────────────────────────────────────────────────────── */

interface AdminSaveBarProps {
    status: ReactNode;
    onSave: () => void;
    saving: boolean;
    saveLabel: string;
    savingLabel?: string;
    icon?: ReactNode;
}

export function AdminSaveBar({
    status,
    onSave,
    saving,
    saveLabel,
    savingLabel = 'Saving...',
    icon,
}: AdminSaveBarProps) {
    return (
        <div className="sticky bottom-0 bg-card/95 backdrop-blur border border-border rounded-lg shadow-lg px-5 py-3 flex items-center justify-between gap-4">
            <div className="text-xs text-muted-fg min-w-0">{status}</div>
            <button
                type="button"
                onClick={onSave}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-primary hover:bg-primary-dark disabled:opacity-50 text-primary-fg border border-transparent px-4 py-2 text-xs font-bold disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
                {icon}
                {saving ? savingLabel : saveLabel}
            </button>
        </div>
    );
}

/* ── Modal ───────────────────────────────────────────────────────────── */

interface AdminModalProps {
    title: string;
    subtitle?: ReactNode;
    icon?: ReactNode;
    iconTone?: 'primary' | 'danger';
    onClose: () => void;
    children: ReactNode;
    footer?: ReactNode;
    maxWidth?: 'sm' | 'md';
    /**
     * `'plain'` (default) is the flat header every existing dialog uses —
     * one scrolling column. `'band'` is an opt-in upgrade: a navy gradient
     * header pinned above the scroll area, a gold rule beneath it, and the
     * footer docked at the bottom edge of the card.
     */
    headerVariant?: 'plain' | 'band';
}

const MODAL_ICON_TONES = {
    primary: 'bg-primary/10 text-primary',
    danger: 'bg-destructive/10 text-destructive',
} as const;

/**
 * Static modal — no fade and no scale, matching the profile dialogs and the
 * dashboard's motion-free intent. Mounted only by the caller, so rendering is
 * entirely driven by which dialog is open.
 */
export function AdminModal({
    title,
    subtitle,
    icon,
    iconTone = 'primary',
    onClose,
    children,
    footer,
    maxWidth = 'md',
    headerVariant = 'plain',
}: AdminModalProps) {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    const band = headerVariant === 'band';
    const width = maxWidth === 'sm' ? 'max-w-sm' : 'max-w-md';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div onClick={onClose} className="absolute inset-0 bg-foreground/40" aria-hidden="true" />
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className={`relative z-10 w-full ${width} bg-card border border-border rounded-lg shadow-xl ${
                    band
                        ? 'flex max-h-[90vh] flex-col overflow-hidden'
                        : 'p-5 space-y-4 max-h-[90vh] overflow-y-auto'
                }`}
            >
                {band ? (
                    <>
                        <div className="rounded-t-lg bg-gradient-to-br from-primary via-primary to-primary-dark px-5 py-4">
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                    {icon && (
                                        <div className="w-9 h-9 rounded-md bg-white/15 ring-1 ring-white/25 text-white flex items-center justify-center shrink-0">
                                            {icon}
                                        </div>
                                    )}
                                    <div className="min-w-0">
                                        <h2 className="font-display text-sm font-bold text-white">
                                            {title}
                                        </h2>
                                        {subtitle && (
                                            <p className="text-[11px] text-white/70 leading-snug mt-0.5">
                                                {subtitle}
                                            </p>
                                        )}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={onClose}
                                    aria-label="Close dialog"
                                    className="p-1.5 rounded-md text-white/70 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
                                >
                                    <XIcon />
                                </button>
                            </div>
                        </div>
                        <div className="h-0.5 bg-secondary" aria-hidden="true" />
                        <div className="text-xs px-5 py-4 space-y-4 overflow-y-auto">
                            {children}
                        </div>
                        {footer && (
                            <div className="shrink-0 border-t border-border bg-muted/40 px-5 py-4">
                                {footer}
                            </div>
                        )}
                    </>
                ) : (
                    <>
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                {icon && (
                                    <div
                                        className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 ${MODAL_ICON_TONES[iconTone]}`}
                                    >
                                        {icon}
                                    </div>
                                )}
                                <div className="min-w-0">
                                    <h2 className="font-display text-sm font-bold text-foreground">
                                        {title}
                                    </h2>
                                    {subtitle && (
                                        <p className="text-[11px] text-muted-fg">{subtitle}</p>
                                    )}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Close dialog"
                                className="p-1.5 rounded-md text-muted-fg hover:text-foreground hover:bg-muted cursor-pointer shrink-0"
                            >
                                <XIcon />
                            </button>
                        </div>

                        <div className="text-xs">{children}</div>

                        {footer && <div className="pt-3 border-t border-border">{footer}</div>}
                    </>
                )}
            </div>
        </div>
    );
}

/* ── Toast ───────────────────────────────────────────────────────────── */

export type AdminToastTone = 'success' | 'warning' | 'error';

interface AdminToastProps {
    tone: AdminToastTone;
    message: string;
    onDismiss: () => void;
}

const TOAST_TONES: Record<AdminToastTone, string> = {
    success: 'bg-success',
    warning: 'bg-secondary-fg',
    error: 'bg-destructive',
};

export function AdminToast({ tone, message, onDismiss }: AdminToastProps) {
    return (
        <div
            role="status"
            className={`fixed top-4 right-4 z-[100] px-4 py-3 rounded-md shadow-lg text-xs font-bold text-white flex items-center gap-2 ${TOAST_TONES[tone]}`}
        >
            <span className="min-w-0">{message}</span>
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss notification"
                className="ml-1 opacity-70 hover:opacity-100 cursor-pointer"
            >
                <XIcon />
            </button>
        </div>
    );
}

export function XIcon() {
    return (
        <svg
            className="w-4 h-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
        >
            <path d="M18 6 6 18M6 6l12 12" />
        </svg>
    );
}