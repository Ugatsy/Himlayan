import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Map, Save, Settings2, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';
import type {
    AdminModuleKey,
    EngineerToolKey,
    FeatureFlagEntry,
    FeaturesConfig,
    MapVisibilityKey,
    PublicToolKey,
    RoleModuleEntry,
} from '@/types';
import {
    AdminAlert,
    AdminPageHeader,
    AdminSaveBar,
    AdminSkeleton,
    AdminStatCard,
} from '@/Components/Admin/AdminUi';
import {
    EngineerToolsPanel,
    FlagListPanel,
    PLOT_COLOR_FLAGS,
    RoleAccessPanel,
    type FlagItem,
} from '@/Components/Admin/ControlPanel/ControlPanelSections';

type Flags = Record<string, boolean>;

type ControlTab = 'roles' | 'tools' | 'map';

export default function ControlPanelPage() {
    const [features, setFeatures] = useState<FeaturesConfig | null>(null);
    const [flags, setFlags] = useState<Flags>({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<ControlTab>('roles');

    const flattenConfig = useCallback((data: FeaturesConfig): Flags => {
        const out: Flags = {};
        (Object.entries(data.tools) as [PublicToolKey, FeatureFlagEntry][]).forEach(([k, v]) => {
            out[`feature.${k}`] = v.enabled;
        });
        (Object.entries(data.map_visibility) as [MapVisibilityKey, FeatureFlagEntry][]).forEach(
            ([k, v]) => {
                out[`map.show_${k}`] = v.enabled;
            },
        );
        (
            Object.entries(data.roles) as [string, Record<AdminModuleKey, RoleModuleEntry>][]
        ).forEach(([role, modules]) => {
            Object.entries(modules).forEach(([module, entry]) => {
                out[`role.${role}.${module}`] = entry.enabled;
            });
        });
        (Object.entries(data.engineer_tools) as [EngineerToolKey, FeatureFlagEntry][]).forEach(
            ([k, v]) => {
                out[`tool.engineer.${k}`] = v.enabled;
            },
        );
        return out;
    }, []);

    useEffect(() => {
        const fetchFeatures = async () => {
            try {
                const res = await window.axios.get('/api/features');
                if (res.data?.success) {
                    const data = res.data.data as FeaturesConfig;
                    setFeatures(data);
                    setFlags(flattenConfig(data));
                }
            } catch (err) {
                console.error('Error fetching features:', err);
                setErrorMsg(
                    (err as { response?: { data?: { message?: string } } }).response?.data
                        ?.message || 'Failed to load feature configuration.',
                );
            } finally {
                setLoading(false);
            }
        };
        void fetchFeatures();
    }, [flattenConfig]);

    const toggleFlag = (key: string) => {
        setSaved(false);
        setFlags((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    const handleSave = async () => {
        setSaving(true);
        setSaved(false);
        setErrorMsg(null);
        try {
            await window.axios.put('/api/features', { flags });
            const res = await window.axios.get('/api/features');
            if (res.data?.success) {
                const data = res.data.data as FeaturesConfig;
                setFeatures(data);
                setFlags(flattenConfig(data));
            }
            setSaved(true);
            window.setTimeout(() => setSaved(false), 3000);
        } catch (err) {
            console.error('Error saving features:', err);
            setErrorMsg(
                (err as { response?: { data?: { message?: string } } }).response?.data?.message ||
                    'Failed to save feature configuration.',
            );
        } finally {
            setSaving(false);
        }
    };

    // Every list below reflects the pending local state, so the on-screen
    // counts describe what is in front of the administrator, not what was last
    // saved to the settings table.
    const lists = useMemo(() => {
        const asFlag = <T extends string>(
            entries: [T, FeatureFlagEntry][],
            prefix: string,
        ): Array<FlagItem & { key: T }> =>
            entries.map(([key, meta]) => ({
                key,
                label: meta.label,
                description: meta.description,
                enabled: flags[`${prefix}${key}`] ?? meta.enabled,
            }));

        const roles = Object.entries(features?.roles ?? {}).map(([role, modules]) => ({
            role,
            modules: (Object.entries(modules ?? {}) as [AdminModuleKey, RoleModuleEntry][]).map(
                ([key, entry]) => ({
                    key,
                    label: entry.label,
                    enabled: flags[`role.${role}.${key}`] ?? entry.enabled,
                }),
            ),
        }));

        const engineerTools = asFlag(
            Object.entries(features?.engineer_tools ?? {}) as [EngineerToolKey, FeatureFlagEntry][],
            'tool.engineer.',
        );

        const mapFlags = asFlag(
            Object.entries(features?.map_visibility ?? {}) as [MapVisibilityKey, FeatureFlagEntry][],
            'map.show_',
        );

        return {
            roles,
            engineerTools,
            plotColors: mapFlags.filter((m) => PLOT_COLOR_FLAGS.includes(m.key)),
            mapDetails: mapFlags.filter((m) => !PLOT_COLOR_FLAGS.includes(m.key)),
            publicTools: asFlag(
                Object.entries(features?.tools ?? {}) as [PublicToolKey, FeatureFlagEntry][],
                'feature.',
            ),
        };
    }, [features, flags]);

    const onCount = (items: Array<{ enabled: boolean }>) => items.filter((i) => i.enabled).length;

    const moduleCount = features?.admin_modules?.length ?? 0;

    const statCards = [
        {
            label: 'Public Tools Live',
            value: `${onCount(lists.publicTools)} / ${lists.publicTools.length}`,
            detail: 'Visible on the public website',
            icon: Settings2,
        },
        {
            label: 'RCC Modules Granted',
            value: `${onCount(lists.roles.find((r) => r.role === 'rcc')?.modules ?? [])} / ${
                lists.roles.find((r) => r.role === 'rcc')?.modules.length ?? 0
            }`,
            detail: 'Super Admin always has full access',
            icon: Users,
        },
        {
            label: 'Engineer Tools',
            value: `${onCount(lists.engineerTools)} / ${lists.engineerTools.length}`,
            detail: 'GIS tools available to engineers',
            icon: Map,
        },
        {
            label: 'Map Layers Shown',
            value: `${onCount(lists.mapDetails) + onCount(lists.plotColors)} / ${
                lists.mapDetails.length + lists.plotColors.length
            }`,
            detail: 'Details rendered on the public map',
            icon: Map,
        },
    ];

    const tabs: Array<{
        key: ControlTab;
        label: string;
        icon: React.ComponentType<{ className?: string }>;
    }> = [
        { key: 'roles', label: 'Role Access Matrix', icon: Users },
        { key: 'tools', label: 'Public Tools', icon: Settings2 },
        { key: 'map', label: 'Map Visibility', icon: Map },
    ];

    return (
        <div className="space-y-6">
            <AdminPageHeader
                eyebrow="System Configuration"
                title="Control Panel"
                description="Turn tools on/off and grant or revoke module access per role. Changes apply immediately; disabled tools are hidden from navigation and their URLs return 404."
            />

            {errorMsg && <AdminAlert title="Error:">{errorMsg}</AdminAlert>}

            {loading ? (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {Array.from({ length: 4 }).map((_, i) => (
                            <AdminSkeleton key={i} className="h-28" />
                        ))}
                    </div>
                    <AdminSkeleton className="h-72" />
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {statCards.map(({ label, value, detail, icon }) => (
                            <AdminStatCard
                                key={label}
                                label={label}
                                value={value}
                                detail={detail}
                                icon={icon}
                            />
                        ))}
                    </div>

                    {/* Tabs */}
                    <div className="flex flex-wrap gap-2">
                        {tabs.map((tab) => {
                            const Icon = tab.icon;
                            const isActive = activeTab === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    onClick={() => setActiveTab(tab.key)}
                                    aria-pressed={isActive}
                                    className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-bold cursor-pointer ${
                                        isActive
                                            ? 'bg-primary text-primary-fg'
                                            : 'bg-card border border-border text-muted-fg hover:bg-muted hover:text-foreground'
                                    }`}
                                >
                                    <Icon className="w-4 h-4" />
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                    {activeTab === 'roles' && features && (
                        <div className="space-y-6">
                            <div className="rounded-md bg-secondary/10 border border-secondary/40 px-4 py-3 text-xs text-secondary-fg">
                                <span className="font-bold">Super Admin</span> always has access to
                                every module. Use the matrix below to control what{' '}
                                <span className="font-bold">RCC</span> accounts can see and use, and
                                which GIS tools are available to{' '}
                                <span className="font-bold">Engineer</span> accounts.
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                {lists.roles.map(({ role, modules }) => (
                                    <RoleAccessPanel
                                        key={role}
                                        role={role}
                                        modules={modules}
                                        moduleCount={moduleCount}
                                        onToggle={toggleFlag}
                                    />
                                ))}

                                <EngineerToolsPanel
                                    tools={lists.engineerTools}
                                    plotColors={lists.plotColors}
                                    onToggle={toggleFlag}
                                />
                            </div>
                        </div>
                    )}

                    {activeTab === 'tools' && (
                        <FlagListPanel
                            title="Public Tools"
                            subtitle="Toggle which features are available on the public website."
                            items={lists.publicTools}
                            flagPrefix="feature."
                            onToggle={toggleFlag}
                        />
                    )}

                    {activeTab === 'map' && (
                        <FlagListPanel
                            title="Public Map Visibility"
                            subtitle="Choose which details the public map shows on markers, popups and the navigator."
                            items={lists.mapDetails}
                            flagPrefix="map.show_"
                            onToggle={toggleFlag}
                        />
                    )}

                    <AdminSaveBar
                        onSave={() => void handleSave()}
                        saving={saving}
                        saveLabel="Save Changes"
                        icon={<Save className="w-4 h-4" />}
                        status={
                            saved ? (
                                <span className="text-success font-semibold inline-flex items-center gap-1.5">
                                    <Check className="w-4 h-4" /> Changes saved successfully.
                                </span>
                            ) : (
                                'Unsaved changes will not take effect until you save.'
                            )
                        }
                    />
                </>
            )}
        </div>
    );
}

ControlPanelPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;