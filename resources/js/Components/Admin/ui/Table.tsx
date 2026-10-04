import React from 'react';
import type { ReactNode } from 'react';

/**
 * Data table primitives. The header is a muted uppercase rule and rows divide
 * on the hairline border, matching the administrative activity table on the
 * dashboard.
 */

export function AdminTable({ children }: { children: ReactNode }) {
    return (
        <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">{children}</table>
        </div>
    );
}

export function AdminTableHead({ children }: { children: ReactNode }) {
    return (
        <thead className="bg-muted/70 uppercase text-muted-fg">
            <tr>{children}</tr>
        </thead>
    );
}

/** `children` is optional so a cell can act as an unlabelled spacer column. */
export function AdminTh({ children, className = '' }: { children?: ReactNode; className?: string }) {
    return <th className={`px-5 py-3 font-bold whitespace-nowrap ${className}`}>{children}</th>;
}

export function AdminTableBody({ children }: { children: ReactNode }) {
    return <tbody className="divide-y divide-border">{children}</tbody>;
}

export function AdminTr({ children, className = '' }: { children: ReactNode; className?: string }) {
    return <tr className={`hover:bg-muted/50 ${className}`}>{children}</tr>;
}

/** `title` carries the full value for cells whose text is truncated. */
export function AdminTd({
    children,
    className = '',
    title,
}: {
    children: ReactNode;
    className?: string;
    title?: string;
}) {
    return (
        <td title={title} className={`px-5 py-3 align-middle ${className}`}>
            {children}
        </td>
    );
}