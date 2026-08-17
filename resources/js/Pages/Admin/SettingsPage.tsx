import React, { useEffect, useRef, useState } from 'react';
import { Save, MapPin, Loader2, Search } from 'lucide-react';
import type { ReactNode } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';

interface GeocodeResult {
  display_name: string;
  lat: string | null;
  lon: string | null;
  type: string | null;
}

export default function SettingsPage() {
  const [cemeteryName, setCemeteryName] = useState('Himlayan Memorial Park');
  const [address, setAddress] = useState('');
  const [officeContact, setOfficeContact] = useState('+63 2 8922 4500');
  const [visitingHours, setVisitingHours] = useState('Monday to Sunday: 6:00 AM - 6:00 PM');
  const [defaultDepartment, setDefaultDepartment] = useState('Himlayan Admin');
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
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await window.axios.get('/api/settings');
        if (res.data?.success) {
          const s = res.data.data;
          setCemeteryName(s.cemetery_name ?? 'Himlayan Memorial Park');
          setAddress(s.address ?? '');
          setOfficeContact(s.office_contact ?? '+63 2 8922 4500');
          setVisitingHours(s.visiting_hours ?? 'Monday to Sunday: 6:00 AM - 6:00 PM');
          setDefaultDepartment(s.default_department ?? 'Himlayan Admin');
        }
      } catch (err) {
        console.error('Error fetching settings:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, []);

  const handleAddressChange = (value: string) => {
    setAddress(value);
    setGeocodeError(null);
    setAddressOpen(true);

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
      } catch (err: any) {
        console.error('Error geocoding address:', err);
        setSuggestions([]);
        setGeocodeError(err.response?.data?.error || 'Could not load address suggestions.');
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
    setTimeout(() => {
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
        address: address,
        office_contact: officeContact,
        visiting_hours: visitingHours,
        default_department: defaultDepartment,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      console.error('Error saving settings:', err);
      setErrorMsg(err.response?.data?.error || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const inputClass = "w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20";

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">System Configuration</span>
        <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Administrative Settings</h1>
      </div>

      <form onSubmit={handleSave} className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs space-y-6 text-xs text-slate-900">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading settings...</div>
        ) : (
          <>
            <div>
              <label className="block text-slate-600 font-semibold mb-1">Cemetery Name</label>
              <input
                type="text"
                value={cemeteryName}
                onChange={(e) => setCemeteryName(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-slate-600 font-semibold mb-1">
                Address
                <span className="text-[10px] text-slate-400 font-normal ml-1">
                  (type to search, then pick from the live suggestions)
                </span>
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={inputRef}
                  type="text"
                  value={address}
                  onChange={(e) => handleAddressChange(e.target.value)}
                  onFocus={() => {
                    setAddressOpen(true);
                    if (address.trim().length >= 3) handleAddressChange(address);
                  }}
                  onBlur={closeSuggestions}
                  placeholder="e.g. Solano, Nueva Vizcaya"
                  className={`${inputClass} pl-9`}
                />
                {addressLoading && (
                  <Loader2 className="w-4 h-4 text-emerald-600 absolute right-3 top-1/2 -translate-y-1/2 animate-spin pointer-events-none" />
                )}

                {addressOpen && suggestions.length > 0 && (
                  <div className="absolute z-20 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto">
                    {suggestions.map((s, idx) => (
                      <button
                        key={`${s.display_name}-${idx}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectAddress(s);
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 flex items-start gap-2 border-b border-slate-50 last:border-0 cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                        <span className="text-slate-700 leading-snug">{s.display_name}</span>
                      </button>
                    ))}
                  </div>
                )}

                {addressOpen && !addressLoading && geocodeError && (
                  <div className="absolute z-20 mt-1.5 w-full bg-white border border-rose-200 rounded-xl shadow-xl px-3.5 py-2.5 text-rose-600">
                    {geocodeError}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="block text-slate-600 font-semibold mb-1">Administration Office Contact</label>
              <input
                type="text"
                value={officeContact}
                onChange={(e) => setOfficeContact(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-slate-600 font-semibold mb-1">Visiting Hours Policy</label>
              <input
                type="text"
                value={visitingHours}
                onChange={(e) => setVisitingHours(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-slate-600 font-semibold mb-1">
                Institution
                <span className="text-[10px] text-slate-400 font-normal ml-1">
                  (auto-fills the Institution box when adding a staff account)
                </span>
              </label>
              <input
                type="text"
                value={defaultDepartment}
                onChange={(e) => setDefaultDepartment(e.target.value)}
                placeholder="e.g. LGU Solano"
                className={inputClass}
              />
            </div>

            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3.5 py-2.5 rounded-xl">
                <span className="font-bold">Error:</span> {errorMsg}
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-6 py-3 rounded-xl flex items-center gap-2 cursor-pointer shadow-lg transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save System Settings'}</span>
              </button>
              {saved && (
                <span className="text-emerald-600 font-semibold text-xs">Settings saved successfully.</span>
              )}
            </div>
          </>
        )}
      </form>
    </div>
  );
}

SettingsPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;