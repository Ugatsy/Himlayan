import React from 'react';
import type { ReactNode } from 'react';

/**
 * Structural surfaces for the Super Admin area.
 *
 * These extract the design language already established by
 * `Pages/Admin/DashboardPage.tsx` — navy/gold tokens instead of hardcoded
 * emerald/slate scales, `rounded-lg` panels instead of `rounded-2xl` cards,
 * Sora (`font-display`) headings, Manrope body inherited from
 * `.dashboard-scope`, and `text-xs` supporting copy.
 *
 * Deliberately motion-free, matching the dashboard and the admin shell: no
 * scale/fade transitions, no hover transforms, no pulsing, no automatic focus.
 * Every value rendered by consumers must come from the API — nothing here
 * seeds a placeholder count.
 */

/* ── Page header ─────────────────────────────────────────────────────── */

interface AdminPageHeaderProps {
    /** Small navy eyebrow above the title. */
    eyebrow: string;
    title: string;
    description?: ReactNode;
    /** Right-aligned controls (buttons, filters). */
    actions?: ReactNode;
}

export function AdminPageHeader({
    eyebrow,
    title,
    description,
    actions,
}: AdminPageHeaderProps) {
    return (
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
            <div className="min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-widest text-primary">
                    {eyebrow}
                </span>
                <h1 className="font-display text-2xl font-bold text-foreground mt-1">{title}</h1>
                {description && (
                    <p className="text-xs text-muted-fg mt-1 max-w-2xl">{description}</p>
                )}
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
    );
}

/* ── Panel ───────────────────────────────────────────────────────────── */

interface AdminPanelProps {
    children: ReactNode;
    className?: string;
}

/** Base surface: `bg-card` + hairline border + `rounded-lg` + `shadow-sm`. */
export function AdminPanel({ children, className = '' }: AdminPanelProps) {
    return (
        <div className={`bg-card border border-border rounded-lg shadow-sm ${className}`}>
            {children}
        </div>
    );
}

interface AdminPanelHeaderProps {
    title: ReactNode;
    subtitle?: ReactNode;
    /** Right-aligned control inside the header rule. */
    action?: ReactNode;
    /** Trailing glyph, e.g. an attention indicator. */
    icon?: ReactNode;
}

export function AdminPanelHeader({ title, subtitle, action, icon }: AdminPanelHeaderProps) {
    return (
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
                <h2 className="font-display font-bold text-foreground text-sm">{title}</h2>
                {subtitle && <p className="text-[11px] text-muted-fg">{subtitle}</p>}
            </div>
            {action}
            {icon}
        </div>
    );
}

/* ── Stat card ───────────────────────────────────────────────────────── */

interface AdminStatCardProps {
    label: string;
    value: ReactNode;
    detail?: ReactNode;
    icon: React.ComponentType<{ className?: string }>;
    /** Gold treatment for rows an administrator should act on. */
    attention?: boolean;
}

/** Mirrors the dashboard KPI card, including its attention variant. */
export function AdminStatCard({
    label,
    value,
    detail,
    icon: Icon,
    attention = false,
}: AdminStatCardProps) {
    return (
        <div
            className={`bg-card border rounded-lg p-4 shadow-sm flex items-start justify-between min-h-[104px] ${
                attention ? 'border-secondary bg-secondary/10' : 'border-border'
            }`}
        >
            <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-fg block">
                    {label}
                </span>
                <span className="font-display text-2xl font-bold text-foreground block mt-2 break-words">
                    {value}
                </span>
                {detail && <span className="text-[10px] text-muted-fg block mt-1">{detail}</span>}
            </div>
            <div
                className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 ${
                    attention ? 'bg-secondary/20 text-secondary-fg' : 'bg-primary/10 text-primary'
                }`}
            >
                <Icon className="w-4 h-4" />
            </div>
        </div>
    );
}

/* ── Definition list ─────────────────────────────────────────────────── */

export interface AdminDescriptionRow {
    term: ReactNode;
    value: ReactNode;
    /** Renders the value in destructive red (e.g. missing configuration). */
    danger?: boolean;
}

interface AdminDescriptionListProps {
    rows: AdminDescriptionRow[];
}

export function AdminDescriptionList({ rows }: AdminDescriptionListProps) {
    return (
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
            {rows.map((row, index) => (
                <React.Fragment key={index}>
                    <dt className="text-muted-fg">{row.term}</dt>
                    <dd
                        className={`font-semibold break-words ${
                            row.danger ? 'text-destructive' : 'text-foreground'
                        }`}
                    >
                        {row.value}
                    </dd>
                </React.Fragment>
            ))}
        </dl>
    );
}