import React from 'react';

/**
 * Interactive controls for the Super Admin area.
 *
 * All motion-free by design (no scale, no slide, no glow) so the admin pages
 * match the calm dashboard shell.
 */

/* ── Buttons ─────────────────────────────────────────────────────────── */

export type AdminButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON_VARIANTS: Record<AdminButtonVariant, string> = {
    primary: 'bg-primary hover:bg-primary-dark text-primary-fg border border-transparent',
    secondary: 'bg-card border border-border text-primary hover:bg-muted',
    ghost: 'bg-muted text-foreground border border-transparent hover:bg-border',
    danger: 'bg-destructive hover:bg-destructive/90 text-white border border-transparent',
};

interface AdminButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: AdminButtonVariant;
    icon?: React.ReactNode;
}

export function AdminButton({
    variant = 'secondary',
    icon,
    className = '',
    children,
    disabled,
    ...props
}: AdminButtonProps) {
    return (
        <button
            {...props}
            disabled={disabled}
            className={`inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${BUTTON_VARIANTS[variant]} ${className}`}
        >
            {icon}
            {children}
        </button>
    );
}

/* ── Fields ──────────────────────────────────────────────────────────── */

interface AdminFieldProps {
    label: string;
    hint?: React.ReactNode;
    htmlFor?: string;
    children: React.ReactNode;
}

export function AdminField({ label, hint, htmlFor, children }: AdminFieldProps) {
    return (
        <div className="space-y-1.5">
            <label
                htmlFor={htmlFor}
                className="block text-[11px] font-bold uppercase tracking-wide text-muted-fg"
            >
                {label}
            </label>
            {children}
            {hint && <p className="text-[10px] text-muted-fg">{hint}</p>}
        </div>
    );
}

/** White field, hairline border, static navy focus ring — no glow, no scale. */
export const ADMIN_INPUT_CLASS =
    'w-full rounded-md border border-border bg-card px-3 py-2.5 text-sm text-foreground placeholder:text-muted-fg focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30';

/** Read-only field — the value is owned by another settings screen. */
export const ADMIN_READONLY_INPUT_CLASS =
    'w-full rounded-md border border-border bg-muted px-3 py-2.5 text-sm text-muted-fg cursor-not-allowed';

interface AdminInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
    icon?: React.ReactNode;
    /** Trailing glyph, e.g. an in-flight marker. */
    trailing?: React.ReactNode;
}

export function AdminInput({ icon, trailing, className = '', ...props }: AdminInputProps) {
    return (
        <div className="relative">
            {icon && (
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-fg pointer-events-none">
                    {icon}
                </span>
            )}
            <input
                {...props}
                className={`${ADMIN_INPUT_CLASS} ${icon ? 'pl-9' : ''} ${
                    trailing ? 'pr-9' : ''
                } ${className}`}
            />
            {trailing && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-fg pointer-events-none">
                    {trailing}
                </span>
            )}
        </div>
    );
}

interface AdminSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {}

export function AdminSelect({ className = '', ...props }: AdminSelectProps) {
    return (
        <select
            {...props}
            className={`${ADMIN_INPUT_CLASS} cursor-pointer py-2 pr-8 ${className}`}
        />
    );
}

interface AdminTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {}

export function AdminTextarea({ className = '', ...props }: AdminTextareaProps) {
    return <textarea {...props} className={`${ADMIN_INPUT_CLASS} ${className}`} />;
}

/* ── Toggle switch ───────────────────────────────────────────────────── */

interface AdminToggleProps {
    enabled: boolean;
    onToggle: () => void;
    /** Accessible name; required so the control is never unlabelled. */
    label: string;
}

/** Navy when on, hairline track when off. Static — no slide transition. */
export function AdminToggle({ enabled, onToggle, label }: AdminToggleProps) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={label}
            title={label}
            onClick={onToggle}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full cursor-pointer ${
                enabled ? 'bg-primary' : 'bg-border'
            }`}
        >
            <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow ${
                    enabled ? 'translate-x-4.5' : 'translate-x-1'
                }`}
            />
        </button>
    );
}