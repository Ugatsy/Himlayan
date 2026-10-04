import React from 'react';
import { Trash2 } from 'lucide-react';
import { AdminTableBody, AdminTh } from '@/Components/Admin/AdminUi';

/** One ordinance period row in the editable schedule (§8.2.2). */
export interface PeriodRow {
    start_year: number | null;
    max_year: number | null;
    label: string;
    indAnnual: number;
    indDecade: number;
    famAnnual: number;
}

/** White field, hairline border, static navy focus ring — no glow, no scale. */
export const CELL_INPUT =
    'w-full h-9 rounded-md border border-border bg-card px-2.5 text-sm text-foreground placeholder:text-muted-fg focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30';

interface OrdinancePeriodTableProps {
    periods: PeriodRow[];
    /** Year options for a row's "Year To", excluding years another row holds. */
    yearToOptions: (index: number) => number[];
    onUpdate: (index: number, patch: Partial<PeriodRow>) => void;
    /** Clearing "Year To" promotes this row to the ordinance in force. */
    onSetYearTo: (index: number, value: number | null) => void;
    onRemove: (index: number) => void;
}

/**
 * Editable per-period rental rates.
 *
 * The open-ended period ("Year To" empty) is the ordinance currently in force,
 * so it is tinted green and labelled in the row itself.
 */
export default function OrdinancePeriodTable({
    periods,
    yearToOptions,
    onUpdate,
    onSetYearTo,
    onRemove,
}: OrdinancePeriodTableProps) {
    return (
        <div className="border border-border rounded-lg overflow-hidden bg-card">
            <div className="overflow-x-auto">
                <table className="w-full text-xs min-w-[680px]">
                    <thead className="bg-muted/70 border-b border-border">
                        <tr className="text-[10px] uppercase tracking-wider text-muted-fg">
                            <AdminTh className="pl-4 text-left">Ordinance / Label</AdminTh>
                            <AdminTh className="text-center w-[92px]">Year From</AdminTh>
                            <AdminTh className="text-center w-[132px]">Year To</AdminTh>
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
                                <tr
                                    key={i}
                                    className={isActive ? 'bg-success/5' : 'hover:bg-muted/50'}
                                >
                                    <td
                                        className={`pl-4 pr-2 py-2.5 ${
                                            isActive ? 'border-l-[3px] border-success' : ''
                                        }`}
                                    >
                                        <input
                                            type="text"
                                            value={p.label}
                                            placeholder={
                                                isActive
                                                    ? `${p.start_year ?? '…'} - Present`
                                                    : p.start_year !== null
                                                      ? `${p.start_year} - ${p.max_year}`
                                                      : `Before ${p.max_year}`
                                            }
                                            onChange={(e) =>
                                                onUpdate(i, { label: e.target.value })
                                            }
                                            className={`${CELL_INPUT} border-transparent bg-transparent hover:border-border focus:bg-card px-2.5`}
                                        />
                                    </td>

                                    <td className="px-2 py-2.5">
                                        <input
                                            type="number"
                                            min="1900"
                                            value={p.start_year ?? ''}
                                            placeholder="—"
                                            onChange={(e) =>
                                                onUpdate(i, {
                                                    start_year:
                                                        e.target.value === ''
                                                            ? null
                                                            : Number(e.target.value),
                                                })
                                            }
                                            className={`${CELL_INPUT} text-center`}
                                        />
                                    </td>

                                    <td className="px-2 py-2.5">
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                list={`year-to-options-${i}`}
                                                value={p.max_year ?? ''}
                                                placeholder="Present"
                                                onChange={(e) => {
                                                    const raw = e.target.value.trim();
                                                    if (raw === '') {
                                                        onSetYearTo(i, null);
                                                        return;
                                                    }
                                                    if (!/^\d{1,4}$/.test(raw)) return;
                                                    onSetYearTo(i, Number(raw));
                                                }}
                                                className={`min-w-0 flex-1 h-9 rounded-md border px-2.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring/30 cursor-pointer ${
                                                    isActive
                                                        ? 'bg-success/10 border-success text-success font-semibold placeholder:text-success'
                                                        : CELL_INPUT
                                                }`}
                                            />
                                            <datalist id={`year-to-options-${i}`}>
                                                {yearToOptions(i).map((y) => (
                                                    <option key={y} value={y} />
                                                ))}
                                            </datalist>
                                            {isActive && (
                                                <span className="shrink-0 bg-success text-white text-[8px] font-bold px-2 py-1 rounded uppercase tracking-wide">
                                                    Active
                                                </span>
                                            )}
                                        </div>
                                    </td>

                                    <td className="px-2 py-2.5">
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={p.indAnnual}
                                            onChange={(e) => {
                                                const v =
                                                    e.target.value === ''
                                                        ? 0
                                                        : Number(e.target.value);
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
                                            onChange={(e) =>
                                                onUpdate(i, {
                                                    indDecade:
                                                        e.target.value === ''
                                                            ? 0
                                                            : Number(e.target.value),
                                                })
                                            }
                                            className={`${CELL_INPUT} text-right`}
                                        />
                                    </td>

                                    <td className="px-2 py-2.5">
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={p.famAnnual}
                                            onChange={(e) =>
                                                onUpdate(i, {
                                                    famAnnual:
                                                        e.target.value === ''
                                                            ? 0
                                                            : Number(e.target.value),
                                                })
                                            }
                                            className={`${CELL_INPUT} text-right`}
                                        />
                                    </td>

                                    <td className="px-2 py-2.5 text-center">
                                        <button
                                            type="button"
                                            onClick={() => onRemove(i)}
                                            disabled={periods.length <= 1}
                                            title={
                                                periods.length <= 1
                                                    ? 'At least one period is required'
                                                    : 'Remove this period'
                                            }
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
                “Year To” accepts any year — clear it (or pick from the suggestions) to mark a
                period as <span className="font-semibold text-success">Present</span>. Only one
                period may be Present at a time; selecting it elsewhere closes the previous holder
                automatically.
            </p>
        </div>
    );
}