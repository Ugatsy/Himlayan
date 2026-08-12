import React, { useEffect, useState } from 'react';
import { Save, Settings2, Map, Users, Check, DoorOpen, Plus, Hand } from 'lucide-react';
import type { ReactNode } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';
import type { AdminModuleKey, EngineerToolKey, FeatureFlagEntry, FeaturesConfig, MapVisibilityKey, PublicToolKey } from '@/types';

type Flags = Record<string, boolean>;

interface RoleModule {
    label: string;
    enabled: boolean;
}

const COLOR_SWATCHES: Partial<Record<MapVisibilityKey, string>> = {
    available: 'bg-[#00c853]',
    reserved: 'bg-[#f59e0b]',
    occupied: 'bg-[#ff1744]',
};

const PLOT_COLOR_FLAGS: MapVisibilityKey[] = ['available', 'reserved', 'occupied'];

const ROLE_LABELS: Record<string, string> = {
    rcc: 'RCC',
};

const ROLE_DESCRIPTIONS: Record<string, string> = {
    rcc: 'Records, Contracts & Payments officer',
};

function EngineerToolIcon({ tool }: { tool: EngineerToolKey }) {
    switch (tool) {
        case 'standard':
            return (
                <div className="w-[18px] h-[30px] border-[1.5px] border-slate-800 rounded-[1.5px] bg-transparent" />
            );
        case 'apartment':
            return (
                <div className="w-[18px] h-[30px] border-[1.5px] border-slate-800 rounded-[1.5px] bg-transparent p-[1.5px] flex items-center justify-center">
                    <div className="w-full h-full border border-slate-800 rounded-[1px] flex items-center justify-center">
                        <span className="font-sans font-extrabold text-[11px] text-slate-800 leading-none">2</span>
                    </div>
                </div>
            );
        case 'ground':
            return (
                <div className="w-[18px] h-[30px] border-[1.5px] border-slate-800 rounded-[1.5px] bg-transparent flex items-center justify-center">
                    <div className="w-2.5 h-2.5 border-[1.5px] border-slate-800 rotate-45 bg-transparent" />
                </div>
            );
        case 'block':
            return (
                <div className="w-[28px] h-[22px] border-2 border-dashed border-amber-500 rounded-[3px] bg-amber-500/20 flex items-center justify-center font-mono font-black text-[9px] text-amber-700">
                    A-1
                </div>
            );
        case 'entrance':
            return (
                <div className="w-6 h-6 border-2 border-[#0d9488] rounded-full bg-transparent flex items-center justify-center shadow-[0_0_6px_rgba(13,148,136,0.6)]">
                    <div className="w-3.5 h-3.5 rounded-full bg-[#0d9488] flex items-center justify-center">
                        <DoorOpen className="w-2.5 h-2.5 text-white" />
                    </div>
                </div>
            );
        case 'point':
            return (
                <div className="w-6 h-6 border-[1.5px] border-slate-800 rounded-full bg-transparent flex items-center justify-center">
                    <div className="w-3.5 h-3.5 rounded-full bg-[#009bb4]" />
                </div>
            );
        case 'border':
            return (
                <div className="w-6 h-6 border-[1.5px] border-slate-800 rounded-full bg-transparent flex items-center justify-center">
                    <div className="w-3.5 h-3.5 rounded-full bg-[#10b981]" />
                </div>
            );
        case 'select':
            return <Plus className="w-6 h-6 text-slate-800 stroke-[1.5]" />;
        case 'pan':
            return <Hand className="w-6 h-6 text-slate-800 stroke-[1.5]" />;
    }
}

export default function ControlPanelPage() {
    const [features, setFeatures] = useState<FeaturesConfig | null>(null);
    const [flags, setFlags] = useState<Flags>({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<'roles' | 'tools' | 'map'>('roles');

    useEffect(() => {
        const fetchFeatures = async () => {
            try {
                const res = await window.axios.get('/api/features');
                if (res.data?.success) {
                    const data = res.data.data as FeaturesConfig;
                    setFeatures(data);
                    setFlags(flattenConfig(data));
                }
            } catch (err: any) {
                console.error('Error fetching features:', err);
                setErrorMsg(err.response?.data?.message || 'Failed to load feature configuration.');
            } finally {
                setLoading(false);
            }
        };
        fetchFeatures();
    }, []);

    const flattenConfig = (data: FeaturesConfig): Flags => {
        const out: Flags = {};
        (Object.entries(data.tools) as [PublicToolKey, FeatureFlagEntry][]).forEach(([k, v]) => {
            out[`feature.${k}`] = v.enabled;
        });
        (Object.entries(data.map_visibility) as [MapVisibilityKey, FeatureFlagEntry][]).forEach(([k, v]) => {
            out[`map.show_${k}`] = v.enabled;
        });
        (Object.entries(data.roles) as [string, Record<AdminModuleKey, RoleModule>][]).forEach(([role, modules]) => {
            Object.entries(modules).forEach(([module, entry]) => {
                out[`role.${role}.${module}`] = entry.enabled;
            });
        });
        (Object.entries(data.engineer_tools) as [EngineerToolKey, FeatureFlagEntry][]).forEach(([k, v]) => {
            out[`tool.engineer.${k}`] = v.enabled;
        });
        return out;
    };

    const toggleFlag = (key: string) => {
        setFlags((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    const roleModules = (role: string): Array<{ key: AdminModuleKey; label: string; enabled: boolean }> => {
        const roles = features?.roles ?? {};
        const modules: Record<AdminModuleKey, RoleModule> = roles[role as keyof typeof roles] ?? ({} as Record<AdminModuleKey, RoleModule>);
        return Object.entries(modules).map(([k, v]) => ({
            key: k as AdminModuleKey,
            label: v.label,
            enabled: flags[`role.${role}.${k}`] ?? v.enabled,
        }));
    };

    const enabledCount = (role: string) =>
        roleModules(role).filter((m) => m.enabled).length;

    const engineerTools = (): Array<{ key: EngineerToolKey; label: string; description: string; enabled: boolean }> => {
        const tools = features?.engineer_tools ?? ({} as Record<EngineerToolKey, FeatureFlagEntry>);
        return (Object.entries(tools) as [EngineerToolKey, FeatureFlagEntry][]).map(([k, v]) => ({
            key: k,
            label: v.label,
            description: v.description,
            enabled: flags[`tool.engineer.${k}`] ?? v.enabled,
        }));
    };

    const engineerToolsCount = () => engineerTools().filter((t) => t.enabled).length;

    const handleSave = async () => {
        setSaving(true);
        setSaved(false);
        setErrorMsg(null);
        try {
            await window.axios.put('/api/features', { flags });
            const res = await window.axios.get('/api/features');
            if (res.data?.success) {
                setFeatures(res.data.data);
            }
            setSaved(true);
            setTimeout(() => setSaved(false), 3000);
        } catch (err: any) {
            console.error('Error saving features:', err);
            setErrorMsg(err.response?.data?.message || 'Failed to save feature configuration.');
        } finally {
            setSaving(false);
        }
    };

    const renderToggle = (key: string, enabled: boolean) => (
        <button
            type="button"
            onClick={() => toggleFlag(key)}
            aria-pressed={enabled}
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                enabled ? 'bg-emerald-600' : 'bg-slate-300'
            }`}
        >
            <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    enabled ? 'translate-x-4.5' : 'translate-x-1'
                }`}
            />
        </button>
    );

    const moduleCount = features?.admin_modules?.length ?? 0;

    const tabs = [
        { key: 'roles' as const, label: 'Role Access Matrix', icon: Users },
        { key: 'tools' as const, label: 'Public Tools', icon: Settings2 },
        { key: 'map' as const, label: 'Map Visibility', icon: Map },
    ];

    return (
        <div className="space-y-6">
            <div>
                <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">System Configuration</span>
                <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Control Panel</h1>
                <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                    Turn tools on/off and grant or revoke module access per role. Changes apply immediately; disabled
                    tools are hidden from navigation and their URLs return 404.
                </p>
            </div>

            {errorMsg && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3.5 py-2.5 rounded-xl">
                    <span className="font-bold">Error:</span> {errorMsg}
                </div>
            )}

            {loading ? (
                <div className="bg-white border border-slate-200/80 rounded-2xl p-10 text-center text-slate-500 text-sm">
                    Loading control panel...
                </div>
            ) : (
                <>
                    {/* Tabs */}
                    <div className="flex flex-wrap gap-2">
                        {tabs.map((tab) => {
                            const Icon = tab.icon;
                            const isActive = activeTab === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    onClick={() => setActiveTab(tab.key)}
                                    className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                                        isActive
                                            ? 'bg-emerald-700 text-white shadow-sm'
                                            : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900 hover:bg-slate-100'
                                    }`}
                                >
                                    <Icon className="w-4 h-4" />
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                    {activeTab === 'roles' && (
                        <div className="space-y-6">
                            <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4 text-xs text-emerald-900">
                                <span className="font-bold">Super Admin</span> always has access to every module. Use the
                                matrix below to control what <span className="font-bold">RCC</span> accounts can see and use,
                                and which GIS tools are available to <span className="font-bold">Engineer</span> accounts.
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                {Object.keys(features?.roles ?? {}).map((role) => (
                                    <div key={role} className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
                                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                                            <div>
                                                <span className="font-heading font-bold text-slate-900 block">
                                                    {ROLE_LABELS[role] ?? role}
                                                </span>
                                                <span className="text-[10px] text-slate-500 block mt-0.5">
                                                    {ROLE_DESCRIPTIONS[role] ?? ''}
                                                </span>
                                            </div>
                                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-full px-2.5 py-1">
                                                {enabledCount(role)} / {moduleCount} modules
                                            </span>
                                        </div>
                                        <div className="divide-y divide-slate-50">
                                            {roleModules(role).map((m) => (
                                                <div key={m.key} className="flex items-center justify-between px-5 py-2.5">
                                                    <span className="text-xs text-slate-700 font-medium">{m.label}</span>
                                                    <div className="flex items-center gap-2">
                                                        <span
                                                            className={`text-[10px] font-bold ${
                                                                m.enabled ? 'text-emerald-600' : 'text-slate-400'
                                                            }`}
                                                        >
                                                            {m.enabled ? 'On' : 'Off'}
                                                        </span>
                                                        {renderToggle(`role.${role}.${m.key}`, m.enabled)}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}

                                {features && (
                                    <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
                                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                                            <div>
                                                <span className="font-heading font-bold text-slate-900 block">Engineer</span>
                                                <span className="text-[10px] text-slate-500 block mt-0.5">
                                                    Map & cemetery layout engineer
                                                </span>
                                            </div>
                                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-full px-2.5 py-1">
                                                {engineerToolsCount()} / {Object.keys(features.engineer_tools).length} tools
                                            </span>
                                        </div>
                                        <div className="divide-y divide-slate-50">
                                            {engineerTools().map((t) => (
                                                <div key={t.key} className="flex items-center justify-between px-5 py-2.5">
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        <span className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                                                            <EngineerToolIcon tool={t.key} />
                                                        </span>
                                                        <div className="min-w-0">
                                                            <span className="text-xs text-slate-700 font-medium block">{t.label}</span>
                                                            <span className="text-[10px] text-slate-400 block truncate">{t.description}</span>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0 ml-3">
                                                        <span
                                                            className={`text-[10px] font-bold ${
                                                                t.enabled ? 'text-emerald-600' : 'text-slate-400'
                                                            }`}
                                                        >
                                                            {t.enabled ? 'On' : 'Off'}
                                                        </span>
                                                        {renderToggle(`tool.engineer.${t.key}`, t.enabled)}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {/* Plot Status Colors */}
                                        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/60">
                                            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 block">
                                                Plot Status Colors
                                            </span>
                                            <span className="text-[10px] text-slate-400 block mt-0.5 mb-2">
                                                Toggle which status colors the maps render.
                                            </span>
                                            <div className="space-y-1.5">
                                                {(Object.entries(features.map_visibility) as [MapVisibilityKey, FeatureFlagEntry][])
                                                    .filter(([k]) => PLOT_COLOR_FLAGS.includes(k))
                                                    .map(([key, meta]) => (
                                                        <div key={key} className="flex items-center justify-between gap-2">
                                                            <div className="flex items-center gap-2.5 min-w-0">
                                                                <span
                                                                    className={`w-4 h-5 rounded-[2px] shadow-2xs shrink-0 ${
                                                                        COLOR_SWATCHES[key] ?? 'bg-slate-300'
                                                                    }`}
                                                                />
                                                                <span className="text-xs text-slate-700 font-medium truncate">{meta.label}</span>
                                                            </div>
                                                            <div className="flex items-center gap-2 shrink-0">
                                                                <span
                                                                    className={`text-[10px] font-bold ${
                                                                        flags[`map.show_${key}`] ? 'text-emerald-600' : 'text-slate-400'
                                                                    }`}
                                                                >
                                                                    {flags[`map.show_${key}`] ? 'On' : 'Off'}
                                                                </span>
                                                                {renderToggle(`map.show_${key}`, flags[`map.show_${key}`])}
                                                            </div>
                                                        </div>
                                                    ))}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'tools' && features && (
                        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
                            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                                <div>
                                    <span className="font-heading font-bold text-slate-900 block">Public Tools</span>
                                    <span className="text-[10px] text-slate-500 block mt-0.5">
                                        Toggle which features are available on the public website.
                                    </span>
                                </div>
                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-full px-2.5 py-1">
                                    {Object.keys(features.tools).filter((k) => flags[`feature.${k}`]).length} / {Object.keys(features.tools).length}
                                </span>
                            </div>
                            <div className="divide-y divide-slate-50">
                                {(Object.entries(features.tools) as [PublicToolKey, FeatureFlagEntry][]).map(([key, meta]) => (
                                    <div key={key} className="flex items-center justify-between px-5 py-3">
                                        <div>
                                            <span className="text-xs text-slate-700 font-medium block">{meta.label}</span>
                                            <span className="text-[10px] text-slate-400 block">{meta.description}</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span
                                                className={`text-[10px] font-bold ${
                                                    flags[`feature.${key}`] ? 'text-emerald-600' : 'text-slate-400'
                                                }`}
                                            >
                                                {flags[`feature.${key}`] ? 'On' : 'Off'}
                                            </span>
                                            {renderToggle(`feature.${key}`, flags[`feature.${key}`])}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {activeTab === 'map' && features && (
                        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
                            <div className="px-5 py-4 border-b border-slate-100">
                                <span className="font-heading font-bold text-slate-900 block">Public Map Visibility</span>
                                <span className="text-[10px] text-slate-500 block mt-0.5">
                                    Choose which details the public map shows on markers, popups and the navigator.
                                </span>
                            </div>
                            <div className="divide-y divide-slate-50">
                                {(Object.entries(features.map_visibility) as [MapVisibilityKey, FeatureFlagEntry][])
                                    .filter(([key]) => !PLOT_COLOR_FLAGS.includes(key))
                                    .map(([key, meta]) => (
                                        <div key={key} className="flex items-center justify-between px-5 py-3">
                                            <div>
                                                <span className="text-xs text-slate-700 font-medium block">{meta.label}</span>
                                                <span className="text-[10px] text-slate-400 block">{meta.description}</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span
                                                    className={`text-[10px] font-bold ${
                                                        flags[`map.show_${key}`] ? 'text-emerald-600' : 'text-slate-400'
                                                    }`}
                                                >
                                                    {flags[`map.show_${key}`] ? 'On' : 'Off'}
                                                </span>
                                                {renderToggle(`map.show_${key}`, flags[`map.show_${key}`])}
                                            </div>
                                        </div>
                                    ))}
                            </div>
                        </div>
                    )}

                    {/* Save bar */}
                    <div className="sticky bottom-0 bg-white/95 backdrop-blur border border-slate-200 rounded-2xl shadow-lg px-5 py-3 flex items-center justify-between">
                        <div className="flex items-center gap-3 text-xs">
                            {saved ? (
                                <span className="text-emerald-600 font-semibold flex items-center gap-1.5">
                                    <Check className="w-4 h-4" /> Changes saved successfully.
                                </span>
                            ) : (
                                <span className="text-slate-500">Unsaved changes will not take effect until you save.</span>
                            )}
                        </div>
                        <button
                            onClick={handleSave}
                            disabled={saving}
                            className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-6 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer shadow transition-colors"
                        >
                            <Save className="w-4 h-4" />
                            <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}

ControlPanelPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
