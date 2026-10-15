import React from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  LineChart,
  XAxis,
  YAxis,
  Line,
  CartesianGrid,
} from 'recharts';
import { formatPeso } from '@/lib/money';

/**
 * Dashboard chart primitives.
 *
 * Every value rendered here originates from the dashboard API — plot status
 * counts come from Plot::whereAvailable/whereOccupied/whereFull (live
 * contract relationships) and the collections series comes from a real
 * GROUP-BY-free PHP aggregation over the payments table. Nothing is seeded,
 * defaulted, or estimated; a month with no payments arrives as 0 and is drawn
 * as 0.
 */

export interface PlotStatusSlice {
    name: string;
    value: number;
    color: string;
}

export interface CollectionPoint {
    month: string;
    label: string;
    total: number;
}

interface PlotStatusChartProps {
    data: PlotStatusSlice[];
}

interface CollectionsChartProps {
    data: CollectionPoint[];
}

/**
 * Reference palette, mirrored from the `@theme` tokens in
 * resources/css/app.css.
 *
 * These have to be literal because they are handed to Recharts as SVG `fill`
 * values, and an SVG presentation attribute cannot resolve a CSS variable.
 * They are the brand navy/gold/parchment scale converted oklch -> sRGB:
 *
 *   navy              oklch(0.24 0.06 258)   -> #0B1F3B
 *   gold              oklch(0.74 0.11 80)    -> #CFA354
 *   parchment         oklch(0.968 0.009 85)  -> #F7F4EE
 *   parchment-card    oklch(0.992 0.005 85)  -> #FEFCF9
 *   parchment-muted   oklch(0.928 0.012 83)  -> #EBE7DE
 *   parchment-line    oklch(0.885 0.014 82)  -> #DED8CF
 *   ink               oklch(0.27 0.032 258)  -> #1D2736
 *   ink-muted         oklch(0.5 0.028 258)   -> #5A6474
 *
 * Re-theming the brand means re-deriving these too — see the `@theme inline`
 * block in app.css for the semantic names they stand in for. `oklch()` is not
 * usable here: Safari only gained `oklch()` in 15.4 and these render inside
 * `fill`/`stroke` attributes on every dashboard load.
 */
const NAVY = '#0B1F3B';
const GOLD = '#CFA354';
const GREEN = '#1F9D6B';
const RED = '#DC2626';
const MUTED_FG = '#5A6474';
const BORDER = '#DED8CF';
const CARD = '#FEFCF9';
const FOREGROUND = '#1D2736';
const MUTED = '#EBE7DE';

const TOOLTIP_STYLE = {
    backgroundColor: CARD,
    border: `1px solid ${BORDER}`,
    borderRadius: '6px',
    fontSize: '12px',
    color: FOREGROUND,
    boxShadow: '0 4px 12px rgba(0,0,0,0.06)',
};

export function PlotStatusChart({ data }: PlotStatusChartProps) {
    const total = data.reduce((sum, slice) => sum + slice.value, 0);

    return (
        <div className="bg-card border border-border rounded-lg p-4 lg:p-5 shadow-sm space-y-4 flex flex-col min-w-0">
            <div>
                <h3 className="font-display text-sm font-bold text-foreground">Plot Availability</h3>
                <p className="text-[11px] text-muted-fg mt-0.5">
                    Derived from live contract records
                </p>
            </div>

            {total === 0 ? (
                <div className="flex-1 min-h-[192px] flex items-center justify-center border-2 border-dashed border-border rounded-md">
                    <p className="text-xs text-muted-fg">No plots mapped yet</p>
                </div>
            ) : (
                <>
                    <div className="h-48 flex-1 min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie
                                    data={data}
                                    dataKey="value"
                                    nameKey="name"
                                    cx="50%"
                                    cy="50%"
                                    innerRadius={55}
                                    outerRadius={80}
                                    paddingAngle={5}
                                    stroke="none"
                                >
                                    {data.map((entry) => (
                                        <Cell key={entry.name} fill={entry.color} />
                                    ))}
                                </Pie>
                                <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={{ fontWeight: 600 }} />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mt-2 shrink-0">
                        {data.map((slice) => (
                            <div
                                key={slice.name}
                                className="flex items-center justify-between p-2 rounded-md bg-muted border border-border"
                            >
                                <div className="flex items-center gap-2">
                                    <div
                                        className="w-2.5 h-2.5 rounded-full shrink-0"
                                        style={{ backgroundColor: slice.color }}
                                    />
                                    <span className="text-[10px] font-bold text-muted-fg uppercase tracking-wider">
                                        {slice.name}
                                    </span>
                                </div>
                                <span className="text-xs font-bold text-foreground">{slice.value}</span>
                            </div>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}

export function CollectionsChart({ data }: CollectionsChartProps) {
    const hasCollections = data.some((point) => point.total > 0);

    return (
        <div className="lg:col-span-2 bg-card border border-border rounded-lg p-4 lg:p-5 shadow-sm space-y-4 min-w-0">
            <div>
                <h3 className="font-display text-sm font-bold text-foreground">
                    Collections — Last 12 Months
                </h3>
                <p className="text-[11px] text-muted-fg mt-0.5">
                    Historical totals from recorded payments, not a forecast
                </p>
            </div>

            <div className="h-64 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
                        <CartesianGrid stroke={BORDER} strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" stroke={MUTED_FG} fontSize={10} tickLine={false} axisLine={false} />
                        <YAxis
                            stroke={MUTED_FG}
                            fontSize={10}
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(value) => formatPeso(value, 0)}
                            width={72}
                        />
                        <Tooltip
                            contentStyle={TOOLTIP_STYLE}
                            formatter={(value, _name, item) => [
                                formatPeso(item.payload.total),
                                'Collected',
                            ]}
                            labelFormatter={(_label, payload) => {
                                const point = payload?.[0]?.payload as CollectionPoint | undefined;
                                return point ? `${point.label} ${point.month}` : '';
                            }}
                        />
                        <Line
                            type="monotone"
                            dataKey="total"
                            stroke={NAVY}
                            strokeWidth={3}
                            dot={{ r: 4, fill: NAVY, strokeWidth: 2, stroke: CARD }}
                            activeDot={{ r: 6 }}
                        />
                    </LineChart>
                </ResponsiveContainer>
            </div>

            {!hasCollections && (
                <p className="text-[11px] text-muted-fg text-center -mt-2">
                    No payments recorded in the last 12 months.
                </p>
            )}
        </div>
    );
}

export { GOLD, GREEN, NAVY, RED };
