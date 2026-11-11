import React from 'react';
import { Trash2 } from 'lucide-react';
import { AdminTableBody, AdminTh } from '@/Components/Admin/AdminUi';
import { periodLabel, type PeriodRow } from '@/lib/ordinanceSchedule';

export type { PeriodRow };

/** White field, hairline border, static navy focus ring — no glow, no scale. */
export const CELL_INPUT =
    'w-full h-9 rounded-md border border-border bg-card px-2.5 text-sm text-foreground placeholder:text-muted-fg focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30';

const toYear = (raw: string): number | null => (raw === '' ? null : Number(raw));
const toAmount = (raw: string): number => (raw === '' ? 0 : Number(raw));

interface OrdinancePeriodTableProps {
    /** Chronological: oldest first, the ordinance in force last. */
    periods: PeriodRow[];
    onUpdate: (index: number, patch: Partial<PeriodRow>) => void;
    onStartYearChange: (index: number, start: number | null) => void;
    onRemove: (index: number) => void;
}

/**
 * Editable per-period rental rates (§8.2.2), oldest first. The last row is the
 * ordinance in force: its Year To is fixed at Present — a new ordinance is
 * enacted with "Add Ordinance", which closes it.
 */
export default function OrdinancePeriodTable({
    periods,
    onUpdate,
    onStartYearChange,
    onRemove,
}: OrdinancePeriodTableProps) {
    return (
        <div className="border border-border rounded-lg overflow-hidden bg-card">
            <div className="overflow-x-auto">
                <table className="w-full text-xs min-w-[680px]">
                    <thead className="bg-muted/70 border-b border-border">
                        <tr className="text-[10px] uppercase tracking-wider text-muted-fg">
                            <AdminTh className="pl-4 text-left">Ordinance / Label</AdminTh>
                            <AdminTh className="text-center w-[96px]">Year From</AdminTh>
                            <AdminTh className="text-center w-[120px]">Year To</AdminTh>
                            <AdminTh className="text-center w-[104px]">Ind. ₱/yr</AdminTh>
                            <AdminTh className="text-center w-[112px]">Ind. ₱/10 yrs</AdminTh>
                            <AdminTh className="text-center w-[128px]">Fam. ₱/sqm/yr</AdminTh>
                            <AdminTh className="px-2 w-12"></AdminTh>
                        </tr>
                    </thead>
                    <AdminTableBody>
                        {periods.map((p, i) => {
                            const isActive = p.max_year === null;
                            return (
                                <tr key={p.id ?? `new-${i}`} className={isActive ? 'bg-success/5' : 'hover:bg-muted/50'}>
                                    <td className={`pl-4 pr-2 py-2.5 ${isActive ? 'border-l-[3px] border-success' : ''}`}>
                                        <input
                                            type="text"
                                            value={p.label}
                                            placeholder={periodLabel(p.start_year, p.max_year)}
                                            aria-label="Ordinance label (leave blank to name it from its years)"
                                            onChange={(e) => onUpdate(i, { label: e.target.value })}
                                            className={`${CELL_INPUT} border-transparent bg-transparent hover:border-border focus:bg-card`}
                                        />
                                        {p.id === null && (
                                            <span className="ml-2.5 text-[9px] font-bold uppercase tracking-wide text-secondary-fg">
                                                Not saved yet
                                            </span>
                                        )}
                                    </td>

                                    <td className="px-2 py-2.5">
                                        <input
                                            type="number"
                                            min="1800"
                                            max="2200"
                                            value={p.start_year ?? ''}
                                            placeholder="—"
                                            aria-label="Year From"
                                            onChange={(e) => onStartYearChange(i, toYear(e.target.value))}
                                            className={`${CELL_INPUT} text-center`}
                                        />
                                    </td>

                                    <td className="px-2 py-2.5">
                                        {isActive ? (
                                            <span className="flex h-9 items-center justify-center gap-1.5 rounded-md border border-success bg-success/10 text-sm font-semibold text-success">
                                                Present
                                                <span className="bg-success text-white text-[8px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide">
                                                    In force
                                                </span>
                                            </span>
                                        ) : (
                                            <input
                                                type="number"
                                                min="1800"
                                                max="2200"
                                                value={p.max_year ?? ''}
                                                aria-label="Year To"
                                                onChange={(e) => {
                                                    // An emptied box stays closed — only Add Ordinance moves "Present".
                                                    const year = toYear(e.target.value);
                                                    if (year !== null) onUpdate(i, { max_year: year });
                                                }}
                                                className={`${CELL_INPUT} text-center`}
                                            />
                                        )}
                                    </td>

                                    <td className="px-2 py-2.5">
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={p.indAnnual}
                                            aria-label="Individual lot rate per year"
                                            onChange={(e) => {
                                                const v = toAmount(e.target.value);
                                                // §8.2.2a: decade defaults to annual × 10.
                                                onUpdate(i, { indAnnual: v, indDecade: v * 10 });
                                            }}
                                            className={`${CELL_INPUT} text-right`}
                                        />
                                    </td>

                                    <td className="px-2 py-2.5">
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={p.indDecade}
                                            aria-label="Individual lot rate per 10 years"
                                            onChange={(e) => onUpdate(i, { indDecade: toAmount(e.target.value) })}
                                            className={`${CELL_INPUT} text-right`}
                                        />
                                    </td>

                                    <td className="px-2 py-2.5">
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={p.famAnnual}
                                            aria-label="Family lot rate per square meter per year"
                                            onChange={(e) => onUpdate(i, { famAnnual: toAmount(e.target.value) })}
                                            className={`${CELL_INPUT} text-right`}
                                        />
                                    </td>

                                    <td className="px-2 py-2.5 text-center">
                                        <button
                                            type="button"
                                            onClick={() => onRemove(i)}
                                            disabled={periods.length <= 1}
                                            title={periods.length <= 1 ? 'At least one period is required' : 'Remove this period'}
                                            aria-label="Remove this period"
                                            className="p-2 rounded-md text-muted-fg hover:text-destructive hover:bg-destructive/10 disabled:hover:text-muted-fg disabled:hover:bg-transparent disabled:cursor-not-allowed cursor-pointer"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                    </AdminTableBody>
                </table>
            </div>
            <p className="text-[10px] text-muted-fg px-4 py-2.5 bg-muted/50 border-t border-border">
                Periods are listed oldest first. Leave a label blank to name it from its years. A period
                may start in the year the previous one ends (e.g. 2002 - 2013, then 2013 - Present).
                Removing the ordinance in force puts the previous one back in force; a period that
                lots were priced under cannot be removed.
            </p>
        </div>
    );
}
