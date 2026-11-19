import React, { useEffect, useMemo, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import { Phone, Mail, Search } from 'lucide-react';
import type { Inquiry, Plot } from '@/types';
import { ContractFormSection } from '@/Components/Admin/ContractFormSection';
import { formatMiddleName } from '@/lib/clientFormat';

interface OrdinanceRateRow {
  max_year: number | null;
  start_year?: number | null;
  annual: number;
  decade?: number | null;
  label?: string;
}

interface DeceasedRecordPrefill {
  id: string;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  middle_initial: string | null;
  gender: string | null;
  date_of_birth: string | null;
  date_of_death: string | null;
  plot_id: string | null;
  legacy_plot_location: string | null;
  plot?: { plot_number: string; section: string } | null;
}

interface ContractFormProps {
  defaults: Record<string, unknown>;
  origin: 'walkin' | 'inquiry';
  inquiry?: Inquiry | null;
  inquiries?: Inquiry[];
  onSelectInquiry?: (inq: Inquiry | null) => void;
  cemeteryAdminStaff: { id: string; name: string; title: string | null }[];
  ordinanceFees: {
    individual_rates?: OrdinanceRateRow[];
    family_rates?: OrdinanceRateRow[];
    family_lot_rate?: number;
    new_lot_fee?: number;
  };
  deceasedRecord?: DeceasedRecordPrefill | null;
}

export default function ContractForm({
  defaults,
  origin,
  inquiry,
  inquiries = [],
  onSelectInquiry,
  cemeteryAdminStaff,
  deceasedRecord,
}: ContractFormProps) {

  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  };

  // ── Client / Informant State ──
  const [clientLastName, setClientLastName] = useState('');
  const [clientFirstName, setClientFirstName] = useState('');
  const [clientMiddleInitial, setClientMiddleInitial] = useState('');
  const [clientGender, setClientGender] = useState('');
  const [clientContactNumbers, setClientContactNumbers] = useState<string[]>(['']);
  const [clientEmails, setClientEmails] = useState<string[]>(['']);
  const [clientAddressNo, setClientAddressNo] = useState('');
  const [clientStreet, setClientStreet] = useState('');
  const [municipalities, setMunicipalities] = useState<string[]>([]);
  const [barangays, setBarangays] = useState<string[]>([]);
  const [clientBarangay, setClientBarangay] = useState('');
  const [clientTown, setClientTown] = useState('');
  const [addressLoading, setAddressLoading] = useState(true);

  // ── Contract State ──
  const [contractType, setContractType] = useState('new');

  // ── Deceased State ──
  const [deceasedFirstName, setDeceasedFirstName] = useState('');
  const [deceasedLastName, setDeceasedLastName] = useState('');
  const [deceasedMiddleInitial, setDeceasedMiddleInitial] = useState('');
  const [deceasedGender, setDeceasedGender] = useState('');
  const [bornOnNew, setBornOnNew] = useState('');
  const [diedOnNew, setDiedOnNew] = useState('');

  // ── Cemetery Admin State ──
  const [preparerChoice, setPreparerChoice] = useState('__manual__');
  const [preparerName, setPreparerName] = useState('');
  const [preparerTitle, setPreparerTitle] = useState('');

  // ── Inquiry Search (only when origin === 'inquiry' and no inquiry selected) ──
  const [inquirySearch, setInquirySearch] = useState('');
  const [inquiryDropdownOpen, setInquiryDropdownOpen] = useState(false);
  const inquiryContainerRef = useRef<HTMLDivElement>(null);

  const filteredInquiries = useMemo(() => {
    if (!origin || origin !== 'inquiry') return [];
    return inquiries.filter((inq) => {
      if (inq.contract) return false;
      if (!inquirySearch.trim()) return true;
      const q = inquirySearch.toLowerCase();
      return (
        inq.id.toLowerCase().includes(q) ||
        (inq.full_name ?? '').toLowerCase().includes(q) ||
        (inq.inquirer_last_name ?? '').toLowerCase().includes(q) ||
        (inq.inquirer_first_name ?? '').toLowerCase().includes(q) ||
        (inq.contact_number ?? '').includes(q)
      );
    });
  }, [inquiries, inquirySearch, origin]);

  const handlePickInquiry = (inq: Inquiry) => {
    setInquiryDropdownOpen(false);
    setInquirySearch('');
    setClientLastName(inq.inquirer_last_name ?? '');
    setClientFirstName(inq.inquirer_first_name ?? '');
    setClientMiddleInitial(inq.inquirer_middle_initial ?? '');
    setClientGender(inq.inquirer_gender ?? '');
    setClientContactNumbers(inq.contact_number ? [inq.contact_number] : ['']);
    setClientEmails(inq.email ? [inq.email] : ['']);
    setClientAddressNo(inq.informant_address_no ?? '');
    setClientStreet(inq.informant_address_street ?? '');
    setClientBarangay(inq.informant_address_brgy ?? '');
    if (inq.informant_address_town) setClientTown(inq.informant_address_town);
    setDeceasedFirstName(inq.deceased_first_name ?? '');
    setDeceasedLastName(inq.deceased_last_name ?? '');
    setDeceasedMiddleInitial(inq.deceased_middle_initial ?? '');
    setDeceasedGender(inq.deceased_gender ?? '');
    setBornOnNew(inq.deceased_date_of_birth ? new Date(inq.deceased_date_of_birth).toISOString().slice(0, 10) : '');
    setDiedOnNew(inq.deceased_date_of_death ? new Date(inq.deceased_date_of_death).toISOString().slice(0, 10) : '');
    onSelectInquiry?.(inq);
  };

  // ── Pre-fill from defaults ──
  useEffect(() => {
    if (!defaults) return;
    const g = (k: string) => (defaults[k] as string) ?? '';
    if (g('deceased_first_name')) setDeceasedFirstName(g('deceased_first_name'));
    if (g('deceased_last_name')) setDeceasedLastName(g('deceased_last_name'));
    if (g('deceased_middle_initial')) setDeceasedMiddleInitial(g('deceased_middle_initial'));
    if (g('deceased_gender')) setDeceasedGender(g('deceased_gender'));
    if (g('born_on_new')) setBornOnNew(g('born_on_new'));
    if (g('died_on_new')) setDiedOnNew(g('died_on_new'));
    if (g('contract_type')) setContractType(g('contract_type'));
  }, [defaults]);

  // ── Auto-fill from pre-selected inquiry ──
  useEffect(() => {
    if (inquiry && origin === 'inquiry') {
      handlePickInquiry(inquiry);
    }
    // Seeds the form from the incoming inquiry exactly once, on mount.
  }, []);

  // ── Auto-fill from an existing (contract-less) deceased record ──
  useEffect(() => {
    if (!deceasedRecord) return;
    setDeceasedFirstName(deceasedRecord.first_name ?? '');
    setDeceasedLastName(deceasedRecord.last_name ?? '');
    setDeceasedMiddleInitial(deceasedRecord.middle_initial ?? '');
    setDeceasedGender(deceasedRecord.gender ?? '');
    setBornOnNew(deceasedRecord.date_of_birth ? deceasedRecord.date_of_birth.slice(0, 10) : '');
    setDiedOnNew(deceasedRecord.date_of_death ? deceasedRecord.date_of_death.slice(0, 10) : '');
    // Seeds the form from the incoming deceased record exactly once, on mount.
  }, []);

  // ── Nueva Vizcaya address data ──
  useEffect(() => {
    const fetchMunicipalities = async () => {
      try {
        const res = await window.axios.get('/api/inquirer/municipalities');
        if (res.data?.success && Array.isArray(res.data.data)) {
          setMunicipalities(res.data.data);
        }
      } catch (err) {
        console.error('Error fetching municipalities:', err);
      } finally {
        setAddressLoading(false);
      }
    };
    fetchMunicipalities();
  }, []);

  useEffect(() => {
    if (!clientTown) { setBarangays([]); setClientBarangay(''); return; }
    let cancelled = false;
    const fetchBarangays = async () => {
      try {
        const res = await window.axios.get('/api/inquirer/barangays', { params: { municipality: clientTown } });
        if (!cancelled && res.data?.success && Array.isArray(res.data.data)) {
          setBarangays(res.data.data);
        }
      } catch (err) {
        console.error('Error fetching barangays:', err);
        if (!cancelled) setBarangays([]);
      }
    };
    fetchBarangays();
    return () => { cancelled = true; };
  }, [clientTown]);

  // Close inquiry dropdown on outside click via ref
  useEffect(() => {
    if (!inquiryDropdownOpen) return;
    const handler = (e: MouseEvent) => {
      if (inquiryContainerRef.current && !inquiryContainerRef.current.contains(e.target as Node)) {
        setInquiryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [inquiryDropdownOpen]);

  // ── Client helpers ──
  const addClientContactNumber = () => {
    if (clientContactNumbers.length >= 3) return;
    setClientContactNumbers((prev) => [...prev, '']);
  };
  const removeClientContactNumber = (index: number) => {
    setClientContactNumbers((prev) => prev.filter((_, i) => i !== index));
  };
  const updateClientContactNumber = (index: number, value: string) => {
    setClientContactNumbers((prev) => prev.map((c, i) => (i === index ? value : c)));
  };
  const addClientEmail = () => {
    if (clientEmails.length >= 3) return;
    setClientEmails((prev) => [...prev, '']);
  };
  const removeClientEmail = (index: number) => {
    setClientEmails((prev) => prev.filter((_, i) => i !== index));
  };
  const updateClientEmail = (index: number, value: string) => {
    setClientEmails((prev) => prev.map((e, i) => (i === index ? value : e)));
  };

  // ── Submission ──
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const primaryContact = clientContactNumbers[0]?.trim() ?? '';
      const primaryEmail = clientEmails[0]?.trim() ?? '';
      const clientMiddleDisplay = formatMiddleName(clientMiddleInitial);
      const fullName = clientMiddleDisplay
        ? `${clientLastName}, ${clientFirstName} ${clientMiddleDisplay}`
        : `${clientLastName}, ${clientFirstName}`;
      const address = [clientAddressNo, clientStreet, clientBarangay ? `Brgy. ${clientBarangay}` : '', clientTown].filter(Boolean).join(', ');

      const clientRes = await window.axios.post('/api/clients', {
        full_name: fullName,
        first_name: clientFirstName.trim() || undefined,
        last_name: clientLastName.trim() || undefined,
        middle_name: clientMiddleInitial.trim() || undefined,
        contact_number: primaryContact,
        email: primaryEmail || undefined,
        address: address || undefined,
        address_no: clientAddressNo.trim() || undefined,
        street: clientStreet.trim() || undefined,
        barangay: clientBarangay.trim() || undefined,
        municipality: clientTown.trim() || undefined,
      });
      const newClientId = clientRes.data.data.id;

      const today = new Date().toISOString().slice(0, 10);
      const tenYears = new Date(Date.now() + 10 * 365.25 * 86400000).toISOString().slice(0, 10);

      const res = await window.axios.post('/api/contracts', {
        client_id: newClientId,
        contract_type: contractType,
        commencement_date: today,
        expiration_date: tenYears,
        prepared_by: preparerChoice !== '__manual__' ? preparerChoice : null,
        prepared_by_name: preparerName.trim() || null,
        prepared_by_title: preparerTitle || null,
        deceased_first_name: deceasedFirstName || null,
        deceased_last_name: deceasedLastName || null,
        deceased_middle_initial: deceasedMiddleInitial || null,
        deceased_gender: deceasedGender || null,
        died_on_new: diedOnNew || null,
        born_on_new: bornOnNew || null,
        inquiry_id: inquiry?.id || null,
        deceased_record_id: deceasedRecord?.id || null,
        plot_id: deceasedRecord?.plot_id || null,
      });

      if (res.data?.success) {
        window.dispatchEvent(new CustomEvent('himlayan_plots_updated'));
        localStorage.setItem('himlayan_plots_updated_at', Date.now().toString());
        showToast('success', 'Contract created successfully.');
        router.visit(`/cemetery-admin/contracts?workspace=${res.data.data.id}`);
      }
    } catch (err) {
      const axiosErr = err as { response?: { status?: number; data?: { error?: string; code?: string } } };
      if (axiosErr.response?.data?.error) {
        showToast('error', axiosErr.response.data.error);
      } else {
        showToast('error', 'Failed to create the contract. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {toast && (
        <div className={`fixed top-4 right-4 z-[100] px-4 py-3 rounded-md shadow-lg text-xs font-bold ${toast.type === 'success' ? 'bg-primary text-white' : 'bg-destructive text-white'}`}>
          {toast.message}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 text-xs font-semibold">

        {/* ── SECTION 1: Informant / Lessee ── */}
        <ContractFormSection title="Informant / Lessee" description="Client details and contact information">
          {origin === 'inquiry' && (
            <div ref={inquiryContainerRef} className="mb-3">
              {inquiry ? (
                <div className="bg-primary/10 border border-primary/25 rounded-md px-3 py-2.5 flex items-center justify-between">
                  <div className="text-[11px]">
                    <span className="text-primary font-bold">Selected Inquiry:</span>{' '}
                    <span className="font-bold text-primary">
                      {inquiry.full_name || [inquiry.inquirer_first_name, formatMiddleName(inquiry.inquirer_middle_initial), inquiry.inquirer_last_name].filter(Boolean).join(' ')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectInquiry?.(null);
                      setClientLastName('');
                      setClientFirstName('');
                      setClientMiddleInitial('');
                      setClientGender('');
                      setClientContactNumbers(['']);
                      setClientEmails(['']);
                      setClientAddressNo('');
                      setClientStreet('');
                      setClientBarangay('');
                      setClientTown('Solano');
                      setDeceasedFirstName('');
                      setDeceasedLastName('');
                      setDeceasedMiddleInitial('');
                      setDeceasedGender('');
                      setBornOnNew('');
                      setDiedOnNew('');
                    }}
                    className="text-[10px] font-bold text-primary hover:text-primary cursor-pointer"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-fg" />
                  <input
                    type="text"
                    value={inquirySearch}
                    onChange={(e) => { setInquirySearch(e.target.value); setInquiryDropdownOpen(true); }}
                    onFocus={() => setInquiryDropdownOpen(true)}
                    placeholder="Search inquiry to auto-fill (name, contact, or #)..."
                    className="w-full pl-9 pr-4 py-2 bg-primary/10 border border-primary/25 rounded-md text-xs focus:outline-none focus:border-primary"
                  />
                  {inquiryDropdownOpen && filteredInquiries.length > 0 && (
                    <div className="absolute z-50 mt-1 w-full bg-card border border-border rounded-md shadow-lg max-h-48 overflow-y-auto">
                      {filteredInquiries.slice(0, 15).map((inq) => (
                        <button
                          key={inq.id}
                          type="button"
                          onMouseDown={(e) => { e.preventDefault(); handlePickInquiry(inq); }}
                          className="w-full text-left px-3 py-2 text-[11px] hover:bg-success/10 border-b border-border last:border-0 cursor-pointer"
                        >
                          <span className="font-bold">#{inq.id.slice(-5)}</span>{' '}
                          <span className="font-semibold">
                            {inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ')}
                          </span>
                          <span className="text-muted-fg ml-2">{inq.contact_number || ''}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {inquiryDropdownOpen && inquirySearch.trim() !== '' && filteredInquiries.length === 0 && (
                    <div className="absolute z-50 mt-1 w-full bg-card border border-border rounded-md shadow-lg px-3 py-2 text-[10px] text-muted-fg italic">
                      No inquiries found.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="bg-muted p-3.5 rounded-md border border-border space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">Last Name *</label>
                <input type="text" required value={clientLastName} onChange={(e) => setClientLastName(e.target.value)} placeholder="Reyes" className="w-full bg-card border border-border rounded-md px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">First Name *</label>
                <input type="text" required value={clientFirstName} onChange={(e) => setClientFirstName(e.target.value)} placeholder="Juanita" className="w-full bg-card border border-border rounded-md px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">Middle Name</label>
                <input type="text" value={clientMiddleInitial} onChange={(e) => setClientMiddleInitial(e.target.value)} placeholder="Cruz" maxLength={100} className="w-full bg-card border border-border rounded-md px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">Gender *</label>
                <select required value={clientGender} onChange={(e) => setClientGender(e.target.value)} className="w-full bg-card border border-border rounded-md px-2.5 py-1.5 text-xs focus:outline-none">
                  <option value="">Select</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">Address No.</label>
                <input type="text" value={clientAddressNo} onChange={(e) => setClientAddressNo(e.target.value)} placeholder="123" className="w-full bg-card border border-border rounded-md px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">Street</label>
                <input type="text" value={clientStreet} onChange={(e) => setClientStreet(e.target.value)} placeholder="Rizal St." className="w-full bg-card border border-border rounded-md px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">Municipality *</label>
                <select
                  required
                  value={clientTown}
                  onChange={(e) => { setClientTown(e.target.value); setClientBarangay(''); }}
                  disabled={addressLoading}
                  className="w-full bg-card border border-border rounded-md px-2.5 py-1.5 text-xs focus:outline-none disabled:opacity-60"
                >
                  <option value="">{addressLoading ? 'Loading...' : 'Select'}</option>
                  {municipalities.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">Barangay *</label>
                <select
                  required
                  value={clientBarangay}
                  onChange={(e) => setClientBarangay(e.target.value)}
                  disabled={!clientTown}
                  className="w-full bg-card border border-border rounded-md px-2.5 py-1.5 text-xs focus:outline-none disabled:opacity-60"
                >
                  <option value="">{!clientTown ? 'Select municipality first' : 'Select'}</option>
                  {barangays.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">Contact Phone Number *</label>
                <div className="space-y-2">
                  {clientContactNumbers.map((num, index) => (
                    <div className="relative" key={index}>
                      <Phone className="w-3.5 h-3.5 text-muted-fg absolute left-2.5 top-2" />
                      <input type="tel" inputMode="numeric" maxLength={11} pattern="[0-9]{11}" required={index === 0} value={num} onChange={(e) => updateClientContactNumber(index, e.target.value)} placeholder={index === 0 ? '09171234567' : 'Additional 11-digit number...'} className="w-full bg-card border border-border rounded-md pl-8 pr-8 py-1.5 text-xs focus:outline-none" />
                      {index !== clientContactNumbers.length - 1 || clientContactNumbers.length >= 3 ? (
                        <button type="button" onClick={() => removeClientContactNumber(index)} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-destructive hover:bg-destructive text-white text-[10px] font-bold cursor-pointer">&times;</button>
                      ) : (
                        <button type="button" onClick={addClientContactNumber} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-primary hover:bg-primary text-white text-xs font-bold cursor-pointer">+</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-fg block mb-0.5">Email Address (Optional)</label>
                <div className="space-y-2">
                  {clientEmails.map((em, index) => (
                    <div className="relative" key={index}>
                      <Mail className="w-3.5 h-3.5 text-muted-fg absolute left-2.5 top-2" />
                      <input type="email" value={em} onChange={(e) => updateClientEmail(index, e.target.value)} placeholder={index === 0 ? 'you@example.com' : 'Additional email...'} className="w-full bg-card border border-border rounded-md pl-8 pr-8 py-1.5 text-xs focus:outline-none" />
                      {index !== clientEmails.length - 1 || clientEmails.length >= 3 ? (
                        <button type="button" onClick={() => removeClientEmail(index)} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-destructive hover:bg-destructive text-white text-[10px] font-bold cursor-pointer">&times;</button>
                      ) : (
                        <button type="button" onClick={addClientEmail} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-primary hover:bg-primary text-white text-xs font-bold cursor-pointer">+</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </ContractFormSection>

        {/* ── SECTION 2: Deceased Record ── */}
        <ContractFormSection title="Deceased Record" description="Details of the deceased to be interred">
          {deceasedRecord && (
            <div className="mb-3 bg-primary/10 border border-primary/25 rounded-md px-3 py-2.5 text-[11px]">
              <span className="text-primary font-bold">Backfilling existing record:</span>{' '}
              <span className="font-bold text-primary">
                {deceasedRecord.full_name || [deceasedRecord.first_name, deceasedRecord.last_name].filter(Boolean).join(' ')}
              </span>
              {deceasedRecord.plot ? (
                <span className="text-primary/80"> — already on Lot #{deceasedRecord.plot.plot_number} (Sec {deceasedRecord.plot.section}); this contract will keep that lot.</span>
              ) : deceasedRecord.legacy_plot_location ? (
                <span className="text-primary/80"> — recorded lot "{deceasedRecord.legacy_plot_location}" is not yet matched to a plot; assign one in the workspace after saving.</span>
              ) : null}
            </div>
          )}
          <div className="grid grid-cols-4 gap-3 mb-3">
            <div>
              <label className="block text-[11px] font-bold text-muted-fg mb-1">Last Name *</label>
              <input type="text" required value={deceasedLastName} onChange={(e) => setDeceasedLastName(e.target.value)} placeholder="Last name" className="w-full bg-muted border border-border rounded-md px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-muted-fg mb-1">First Name *</label>
              <input type="text" required value={deceasedFirstName} onChange={(e) => setDeceasedFirstName(e.target.value)} placeholder="First name" className="w-full bg-muted border border-border rounded-md px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-muted-fg mb-1">Middle Name</label>
              <input type="text" value={deceasedMiddleInitial} onChange={(e) => setDeceasedMiddleInitial(e.target.value)} placeholder="Santos" maxLength={100} className="w-full bg-muted border border-border rounded-md px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-muted-fg mb-1">Gender</label>
              <select value={deceasedGender} onChange={(e) => setDeceasedGender(e.target.value)} className="w-full bg-muted border border-border rounded-md px-3 py-2.5 focus:outline-none">
                <option value="">Select</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-muted-fg mb-1">Date of Birth</label>
              <input type="date" value={bornOnNew} onChange={(e) => setBornOnNew(e.target.value)} className="w-full bg-muted border border-border rounded-md px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-muted-fg mb-1">Date Died *</label>
              <input type="date" required value={diedOnNew} onChange={(e) => setDiedOnNew(e.target.value)} className="w-full bg-muted border border-border rounded-md px-3 py-2.5 focus:outline-none" />
            </div>
          </div>
        </ContractFormSection>

        {/* ── SECTION 3: Cemetery Admin Details ── */}
        <ContractFormSection title="Cemetery Admin Details" description="Preparer and collection information">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold text-muted-fg mb-1">Preparer - Staff</label>
              <select value={preparerChoice} onChange={(e) => { setPreparerChoice(e.target.value); if (e.target.value !== '__manual__') { const staff = cemeteryAdminStaff.find((s) => s.id === e.target.value); setPreparerName(staff?.name ?? ''); setPreparerTitle(staff?.title ?? ''); } else { setPreparerName(''); setPreparerTitle(''); } }} className="w-full bg-card border border-border rounded-md px-3 py-2 text-xs text-foreground cursor-pointer focus:outline-none">
                <option value="__manual__">Other (type manually)</option>
                {cemeteryAdminStaff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-muted-fg mb-1">Preparer Name</label>
              <input type="text" value={preparerChoice === '__manual__' ? preparerName : (cemeteryAdminStaff.find((s) => s.id === preparerChoice)?.name ?? preparerName)} onChange={(e) => setPreparerName(e.target.value)} placeholder="Cashier / Cemetery Admin name" className="w-full bg-card border border-border rounded-md px-3 py-2 text-xs focus:outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div>
              <label className="block text-[10px] font-bold text-muted-fg mb-1">Title</label>
              <input type="text" value={preparerChoice === '__manual__' ? preparerTitle : (cemeteryAdminStaff.find((s) => s.id === preparerChoice)?.title ?? preparerTitle)} onChange={(e) => setPreparerTitle(e.target.value)} placeholder="Position / Title" className="w-full bg-card border border-border rounded-md px-3 py-2 text-xs focus:outline-none" />
            </div>
          </div>
        </ContractFormSection>

        <div className="flex gap-2.5 pt-2">
          <button type="button" onClick={() => router.visit('/cemetery-admin/contracts')} className="w-1/3 bg-muted hover:bg-border text-foreground font-bold py-2.5 rounded-md text-center cursor-pointer">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="flex-1 bg-primary hover:bg-primary text-white font-bold py-2.5 rounded-md shadow-sm disabled:opacity-50">
            {submitting ? 'Creating...' : 'Create Draft'}
          </button>
        </div>
      </form>
    </>
  );
}
