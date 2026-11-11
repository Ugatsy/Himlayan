import React, { useEffect, useRef, useState } from 'react';
import {
    Building2,
    Check,
    Clock,
    Info,
    MapPin,
    Phone,
    Save,
    Search,
} from 'lucide-react';
import type { ReactNode } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';
import {
    AdminAlert,
    AdminButton,
    AdminField,
    AdminInput,
    AdminPageHeader,
    AdminPanel,
    AdminPanelHeader,
    AdminSkeleton,
} from '@/Components/Admin/AdminUi';

interface GeocodeResult {
    display_name: string;
    lat: string | null;
    lon: string | null;
    type: string | null;
}

/** Where each setting surfaces, so an administrator knows what a change affects. */
const FIELD_IMPACT: Record<string, ReactNode> = {
    'Cemetery Name': 'Public pages, printed contracts and burial permits.',
    Address: 'Public pages, printed contracts and burial permits.',
    'Office Contact': 'Public pages and correspondence footers.',
    'Visiting Hours': 'Public pages and gate signage.',
    Institution:
        'Pre-fills the Institution field when adding a staff account, and names the office on the public Inquirer Form ("Himlayan office" when blank).',
};

export default function SettingsPage() {
    const [cemeteryName, setCemeteryName] = useState('');
    const [address, setAddress] = useState('');
    const [officeContact, setOfficeContact] = useState('');
    const [visitingHours, setVisitingHours] = useState('');
    const [defaultDepartment, setDefaultDepartment] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    // Address live-filter (geocoding autocomplete) state
    const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
    const [addressOpen, setAddressOpen] = useState(false);
    const [addressLoading, setAddressLoading] = useState(false);
    const [geocodeError, setGeocodeError] = useState<string | null>(null);
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        const fetchSettings = async () => {
            try {
                const res = await window.axios.get('/api/settings');
                if (res.data?.success) {
                    const s = res.data.data;
                    setCemeteryName(s.cemetery_name ?? '');
                    setAddress(s.address ?? '');
                    setOfficeContact(s.office_contact ?? '');
                    setVisitingHours(s.visiting_hours ?? '');
                    setDefaultDepartment(s.default_department ?? '');
                }
            } catch (err) {
                console.error('Error fetching settings:', err);
                setErrorMsg('Could not load the current settings. Check your connection and retry.');
            } finally {
                setLoading(false);
            }
        };
        void fetchSettings();

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
        };
    }, []);

    const handleAddressChange = (value: string) => {
        setAddress(value);
        setGeocodeError(null);
        setAddressOpen(true);
        setSaved(false);

        if (debounceRef.current) clearTimeout(debounceRef.current);

        const query = value.trim();
        if (query.length < 3) {
            setSuggestions([]);
            setAddressLoading(false);
            return;
        }

        setAddressLoading(true);
        debounceRef.current = setTimeout(async () => {
            try {
                const res = await window.axios.get('/api/settings/geocode', { params: { q: query } });
                if (res.data?.success) {
                    setSuggestions(res.data.data);
                } else {
                    setSuggestions([]);
                    setGeocodeError(res.data?.error || 'Could not load address suggestions.');
                }
            } catch (err) {
                console.error('Error geocoding address:', err);
                setSuggestions([]);
                setGeocodeError(
                    (err as { response?: { data?: { error?: string } } }).response?.data?.error ||
                        'Could not load address suggestions.',
                );
            } finally {
                setAddressLoading(false);
            }
        }, 400);
    };

    const selectAddress = (s: GeocodeResult) => {
        setAddress(s.display_name);
        setSuggestions([]);
        setAddressOpen(false);
        setAddressLoading(false);
    };

    const closeSuggestions = () => {
        window.setTimeout(() => {
            setAddressOpen(false);
            setSuggestions([]);
        }, 150);
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        setSaved(false);
        setErrorMsg(null);
        try {
            await window.axios.put('/api/settings', {
                cemetery_name: cemeteryName,
                address,
                office_contact: officeContact,
                visiting_hours: visitingHours,
                default_department: defaultDepartment,
            });
            setSaved(true);
            window.setTimeout(() => setSaved(false), 3000);
        } catch (err) {
            console.error('Error saving settings:', err);
            setErrorMsg(
                (err as { response?: { data?: { error?: string } } }).response?.data?.error ||
                    'Failed to save settings.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-6">
            <AdminPageHeader
                eyebrow="System Configuration"
                title="Administrative Settings"
                description="Cemetery identity, contact details and visiting policy. These values are printed on public pages and on generated contracts and permits."
            />

            {errorMsg && <AdminAlert title="Error:">{errorMsg}</AdminAlert>}

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)] gap-6 items-start">
                <AdminPanel>
                    <AdminPanelHeader
                        title="Cemetery profile"
                        subtitle="Saved to the settings table and published to the public site."
                    />

                    {loading ? (
                        <div className="p-5 space-y-4">
                            {Array.from({ length: 5 }).map((_, i) => (
                                <div key={i} className="space-y-1.5">
                                    <AdminSkeleton className="h-3 w-32" />
                                    <AdminSkeleton className="h-10 w-full" />
                                </div>
                            ))}
                        </div>
                    ) : (
                        <form onSubmit={handleSave} className="p-5 space-y-5">
                            <AdminField
                                label="Cemetery Name"
                                htmlFor="cemetery_name"
                                hint={FIELD_IMPACT['Cemetery Name']}
                            >
                                <AdminInput
                                    id="cemetery_name"
                                    type="text"
                                    value={cemeteryName}
                                    onChange={(e) => {
                                        setCemeteryName(e.target.value);
                                        setSaved(false);
                                    }}
                                    placeholder="Himlayan"
                                    icon={<Building2 className="w-4 h-4" />}
                                />
                            </AdminField>

                            <AdminField
                                label="Address"
                                htmlFor="address"
                                hint={FIELD_IMPACT['Address']}
                            >
                                <div className="relative">
                                    <AdminInput
                                        id="address"
                                        type="text"
                                        value={address}
                                        onChange={(e) => handleAddressChange(e.target.value)}
                                        onFocus={() => {
                                            setAddressOpen(true);
                                            if (address.trim().length >= 3) {
                                                handleAddressChange(address);
                                            }
                                        }}
                                        onBlur={closeSuggestions}
                                        placeholder="e.g. Solano, Nueva Vizcaya"
                                        icon={<MapPin className="w-4 h-4" />}
                                        trailing={
                                            addressLoading ? (
                                                <span
                                                    role="status"
                                                    aria-label="Searching for addresses"
                                                    className="block h-3.5 w-3.5 rounded-full border-2 border-muted-fg border-t-transparent animate-spin"
                                                />
                                            ) : undefined
                                        }
                                    />

                                    {addressOpen && suggestions.length > 0 && (
                                        <div className="absolute z-20 mt-1.5 w-full bg-card border border-border rounded-md shadow-lg max-h-56 overflow-y-auto">
                                            {suggestions.map((s, idx) => (
                                                <button
                                                    key={`${s.display_name}-${idx}`}
                                                    type="button"
                                                    onMouseDown={(e) => {
                                                        e.preventDefault();
                                                        selectAddress(s);
                                                    }}
                                                    className="w-full text-left px-3.5 py-2.5 hover:bg-muted flex items-start gap-2 border-b border-border/60 last:border-0 cursor-pointer text-xs text-foreground"
                                                >
                                                    <Search className="w-3.5 h-3.5 text-primary mt-0.5 shrink-0" />
                                                    <span className="leading-snug">{s.display_name}</span>
                                                </button>
                                            ))}
                                        </div>
                                    )}

                                    {addressOpen && !addressLoading && geocodeError && (
                                        <div className="absolute z-20 mt-1.5 w-full bg-card border border-destructive/30 rounded-md shadow-lg px-3.5 py-2.5 text-xs text-destructive">
                                            {geocodeError}
                                        </div>
                                    )}
                                </div>
                            </AdminField>

                            <AdminField
                                label="Administration Office Contact"
                                htmlFor="office_contact"
                                hint={FIELD_IMPACT['Office Contact']}
                            >
                                <AdminInput
                                    id="office_contact"
                                    type="text"
                                    value={officeContact}
                                    onChange={(e) => {
                                        setOfficeContact(e.target.value);
                                        setSaved(false);
                                    }}
                                    placeholder="+63 2 8922 4500"
                                    icon={<Phone className="w-4 h-4" />}
                                />
                            </AdminField>

                            <AdminField
                                label="Visiting Hours Policy"
                                htmlFor="visiting_hours"
                                hint={FIELD_IMPACT['Visiting Hours']}
                            >
                                <AdminInput
                                    id="visiting_hours"
                                    type="text"
                                    value={visitingHours}
                                    onChange={(e) => {
                                        setVisitingHours(e.target.value);
                                        setSaved(false);
                                    }}
                                    placeholder="Monday to Sunday: 6:00 AM - 6:00 PM"
                                    icon={<Clock className="w-4 h-4" />}
                                />
                            </AdminField>

                            <AdminField
                                label="Institution"
                                htmlFor="default_department"
                                hint={FIELD_IMPACT['Institution']}
                            >
                                <AdminInput
                                    id="default_department"
                                    type="text"
                                    value={defaultDepartment}
                                    onChange={(e) => {
                                        setDefaultDepartment(e.target.value);
                                        setSaved(false);
                                    }}
                                    placeholder="e.g. LGU Solano"
                                    icon={<Building2 className="w-4 h-4" />}
                                />
                            </AdminField>

                            <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-border">
                                <AdminButton
                                    type="submit"
                                    variant="primary"
                                    disabled={saving}
                                    icon={<Save className="w-4 h-4" />}
                                >
                                    {saving ? 'Saving...' : 'Save System Settings'}
                                </AdminButton>

                                {saved && (
                                    <span className="text-xs font-semibold text-success inline-flex items-center gap-1.5">
                                        <Check className="w-4 h-4" /> Settings saved successfully.
                                    </span>
                                )}
                            </div>
                        </form>
                    )}
                </AdminPanel>

                {/* Reference panel — what each field is used for. */}
                <AdminPanel>
                    <AdminPanelHeader
                        title="Where these values appear"
                        subtitle="Read-only reference for the fields on the left."
                    />
                    <div className="divide-y divide-border">
                        {Object.entries(FIELD_IMPACT).map(([label, impact]) => (
                            <div key={label} className="px-5 py-3.5">
                                <span className="flex items-center gap-2 text-xs font-semibold text-foreground">
                                    <Info className="w-3.5 h-3.5 text-primary shrink-0" />
                                    {label}
                                </span>
                                <span className="block text-[11px] text-muted-fg mt-1 pl-5.5">
                                    {impact}
                                </span>
                            </div>
                        ))}
                    </div>

                    <div className="px-5 py-4 border-t border-border bg-muted/50">
                        <p className="text-[11px] text-muted-fg">
                            Changes are recorded in the audit trail under the{' '}
                            <span className="font-bold text-foreground">Settings</span> module.
                        </p>
                    </div>
                </AdminPanel>
            </div>
        </div>
    );
}

SettingsPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;