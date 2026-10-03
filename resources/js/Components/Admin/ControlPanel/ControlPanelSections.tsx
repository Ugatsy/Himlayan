import React from 'react';
import type { ReactNode } from 'react';
import { DoorOpen, Hand, Plus } from 'lucide-react';
import type { EngineerToolKey, MapVisibilityKey } from '@/types';
import {
    AdminBadge,
    AdminPanel,
    AdminPanelHeader,
    AdminToggle,
} from '@/Components/Admin/AdminUi';

/** Map status swatches mirror the colours the maps actually render. */
const COLOR_SWATCHES: Partial<Record<MapVisibilityKey, string>> = {
    available: 'bg-[#00c853]',
    occupied: 'bg-[#ff1744]',
};

export const PLOT_COLOR_FLAGS: MapVisibilityKey[] = ['available', 'occupied'];

const ROLE_LABELS: Record<string, string> = {
    rcc: 'RCC',
};

const ROLE_DESCRIPTIONS: Record<string, string> = {
    rcc: 'Records, Contracts & Payments officer',
};

/** Diagram glyphs for each engineer tool, recoloured onto dashboard tokens. */
export function EngineerToolIcon({ tool }: { tool: EngineerToolKey }) {
    switch (tool) {
        case 'standard':
            return (
                <div className="w-[18px] h-[30px] border-[1.5px] border-foreground rounded-[1.5px]" />
            );
        case 'apartment':
            return (
                <div className="w-[18px] h-[30px] border-[1.5px] border-foreground rounded-[1.5px] p-[1.5px] flex items-center justify-center">
                    <div className="w-full h-full border border-foreground rounded-[1px] flex items-center justify-center">
                        <span className="font-extrabold text-[11px] text-foreground leading-none">
                            2
                        </span>
                    </div>
                </div>
            );
        case 'ground':
            return (
                <div className="w-[18px] h-[30px] border-[1.5px] border-foreground rounded-[1.5px] flex items-center justify-center">
                    <div className="w-2.5 h-2.5 border-[1.5px] border-foreground rotate-45" />
                </div>
            );
        case 'block':
            return (
                <div className="w-[28px] h-[22px] border-2 border-dashed border-secondary rounded-[3px] bg-secondary/20 flex items-center justify-center font-mono font-black text-[9px] text-secondary-fg">
                    A-1
                </div>
            );
        case 'entrance':
            return (
                <div className="w-6 h-6 border-2 border-[#0d9488] rounded-full flex items-center justify-center">
                    <div className="w-3.5 h-3.5 rounded-full bg-[#0d9488] flex items-center justify-center">
                        <DoorOpen className="w-2.5 h-2.5 text-white" />
                    </div>
                </div>
            );
        case 'point':
            return (
                <div className="w-6 h-6 border-[1.5px] border-foreground rounded-full flex items-center justify-center">
                    <div className="w-3.5 h-3.5 rounded-full bg-[#009bb4]" />
                </div>
            );
        case 'border':
            return (
                <div className="w-6 h-6 border-[1.5px] border-foreground rounded-full flex items-center justify-center">
                    <div className="w-3.5 h-3.5 rounded-full bg-[#10b981]" />
                </div>
            );
        case 'select':
            return <Plus className="w-6 h-6 text-foreground stroke-[1.5]" />;
        case 'pan':
            return <Hand className="w-6 h-6 text-foreground stroke-[1.5]" />;
    }
}

/** A labelled row with an on/off switch — the recurring unit of this page. */
export function FlagRow({
    title,
    description,
    enabled,
    flagKey,
    onToggle,
    leading,
}: {
    title: string;
    description?: string;
    enabled: boolean;
    flagKey: string;
    onToggle: (key: string) => void;
    leading?: ReactNode;
}) {
    return (
        <div className="flex items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-3 min-w-0">
                {leading}
                <div className="min-w-0">
                    <span className="block text-xs font-semibold text-foreground">{title}</span>
                    {description && (
                        <span className="block text-[11px] text-muted-fg">{description}</span>
                    )}
                </div>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
                <span
                    className={`text-[10px] font-bold uppercase ${
                        enabled ? 'text-success' : 'text-muted-fg'
                    }`}
                >
                    {enabled ? 'On' : 'Off'}
                </span>
                <AdminToggle
                    enabled={enabled}
                    onToggle={() => onToggle(flagKey)}
                    label={`${enabled ? 'Disable' : 'Enable'} ${title}`}
                />
            </div>
        </div>
    );
}

/** One flag with its current on-screen state. */
export interface FlagItem {
    key: string;
    label: string;
    description?: string;
    enabled: boolean;
}

export interface ModuleFlag extends FlagItem {}

/** Super Admin always has everything; these panels control the other roles. */
export function RoleAccessPanel({
    role,
    modules,
    moduleCount,
    onToggle,
}: {
    role: string;
    modules: ModuleFlag[];
    /** Denominator for the badge — every module the system knows about. */
    moduleCount: number;
    onToggle: (key: string) => void;
}) {
    const enabled = modules.filter((m) => m.enabled).length;

    return (
        <AdminPanel className="overflow-hidden">
            <AdminPanelHeader
                title={ROLE_LABELS[role] ?? role}
                subtitle={ROLE_DESCRIPTIONS[role] ?? ''}
                action={
                    <AdminBadge tone="primary">
                        {enabled} / {moduleCount} modules
                    </AdminBadge>
                }
            />
            <div className="divide-y divide-border">
                {modules.map((m) => (
                    <FlagRow
                        key={m.key}
                        title={m.label}
                        enabled={m.enabled}
                        flagKey={`role.${role}.${m.key}`}
                        onToggle={onToggle}
                    />
                ))}
            </div>
        </AdminPanel>
    );
}

/** Engineer GIS tools, with the plot status colour switches underneath. */
export function EngineerToolsPanel({
    tools,
    plotColors,
    onToggle,
}: {
    tools: Array<FlagItem & { key: EngineerToolKey }>;
    plotColors: Array<FlagItem & { key: MapVisibilityKey }>;
    onToggle: (key: string) => void;
}) {
    const enabled = tools.filter((t) => t.enabled).length;

    return (
        <AdminPanel className="overflow-hidden">
            <AdminPanelHeader
                title="Engineer"
                subtitle="Map &amp; cemetery layout engineer"
                action={
                    <AdminBadge tone="primary">
                        {enabled} / {tools.length} tools
                    </AdminBadge>
                }
            />
            <div className="divide-y divide-border">
                {tools.map((t) => (
                    <FlagRow
                        key={t.key}
                        title={t.label}
                        description={t.description}
                        enabled={t.enabled}
                        flagKey={`tool.engineer.${t.key}`}
                        onToggle={onToggle}
                        leading={
                            <span className="w-9 h-9 rounded-md bg-muted border border-border flex items-center justify-center shrink-0">
                                <EngineerToolIcon tool={t.key} />
                            </span>
                        }
                    />
                ))}
            </div>

            <div className="px-5 py-4 border-t border-border bg-muted/50">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-fg block">
                    Plot Status Colours
                </span>
                <span className="text-[10px] text-muted-fg block mt-0.5 mb-2.5">
                    Choose which status colours the maps render.
                </span>
                <div className="space-y-1">
                    {plotColors.map((t) => (
                        <FlagRow
                            key={t.key}
                            title={t.label}
                            enabled={t.enabled}
                            flagKey={`map.show_${t.key}`}
                            onToggle={onToggle}
                            leading={
                                <span
                                    className={`w-4 h-5 rounded-[2px] border border-border shrink-0 ${
                                        COLOR_SWATCHES[t.key] ?? 'bg-muted-fg'
                                    }`}
                                />
                            }
                        />
                    ))}
                </div>
            </div>
        </AdminPanel>
    );
}

/** Generic flag list panel used by the Public Tools and Map Visibility tabs. */
export function FlagListPanel({
    title,
    subtitle,
    items,
    flagPrefix,
    onToggle,
}: {
    title: string;
    subtitle: string;
    items: FlagItem[];
    flagPrefix: string;
    onToggle: (key: string) => void;
}) {
    const enabled = items.filter((t) => t.enabled).length;

    return (
        <AdminPanel className="overflow-hidden">
            <AdminPanelHeader
                title={title}
                subtitle={subtitle}
                action={
                    <AdminBadge tone="primary">
                        {enabled} / {items.length}
                    </AdminBadge>
                }
            />
            <div className="divide-y divide-border">
                {items.map((item) => (
                    <FlagRow
                        key={item.key}
                        title={item.label}
                        description={item.description}
                        enabled={item.enabled}
                        flagKey={`${flagPrefix}${item.key}`}
                        onToggle={onToggle}
                    />
                ))}
            </div>
        </AdminPanel>
    );
}