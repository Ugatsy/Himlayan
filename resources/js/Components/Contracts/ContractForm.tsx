import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import { MapPin, Phone, Mail, X, Search } from 'lucide-react';
import type { Inquiry, Plot } from '@/types';
import { ContractFormSection } from '@/Components/Admin/ContractFormSection';
import type { PlotStack } from '@/Components/Admin/MiniCemeteryMap';

const MiniCemeteryMap = React.lazy(() => import('@/Components/Admin/MiniCemeteryMap'));

interface OrdinanceRateRow {
  max_year: number | null;
  start_year?: number | null;
  annual: number;
  decade?: number | null;
  label?: string;
}

const rateRowForPeriod = (rows: OrdinanceRateRow[], period: string): OrdinanceRateRow | undefined => {
  const targetMax = period === 'pre_2002' ? 2001 : period === '2002_2013' ? 2013 : null;
  return rows.find((r) => r.max_year === targetMax) ?? rows.find((r) => r.max_year === null);
};

const periodKeyForRate = (row: OrdinanceRateRow): string => {
  if (row.max_year === null) return '2013_present';
  if (row.max_year <= 2001) return 'pre_2002';
  return '2002_2013';
};

const periodLabelForKey = (key: string): string => {
  if (key === 'pre_2002') return 'Before 2002';
  if (key === '2002_2013') return '2002 - 2013';
  if (key === '2013_present') return '2013 - Present';
  return key;
};

interface ContractFormProps {
  defaults: Record<string, unknown>;
  origin: 'walkin' | 'inquiry';
  inquiry?: Inquiry | null;
  inquiries?: Inquiry[];
  onSelectInquiry?: (inq: Inquiry | null) => void;
  rccStaff: { id: string; name: string; title: string | null }[];
  ordinanceFees: {
    individual_rates?: OrdinanceRateRow[];
    family_rates?: OrdinanceRateRow[];
    family_lot_rate?: number;
    new_lot_fee?: number;
  };
  plots: Plot[];
  cemeteryMaps: { id: string; name: string; cemetery_id: string | null }[];
  onFormChange?: (snapshot: ContractFormSnapshot) => void;
}

export interface ContractFormSnapshot {
  clientFullName: string;
  clientContact: string;
  clientEmail: string;
  clientAddress: string;
  plotLabel: string;
  lotType: string;
  lotView: string;
  totalAmount: number;
  amountPaid: number;
  balance: number;
  commencementDate: string;
  expirationDate: string;
  termYears: number;
  preparerName: string;
  preparerTitle: string;
}

export default function ContractForm({
  defaults,
  origin,
  inquiry,
  inquiries = [],
  onSelectInquiry,
  rccStaff,
  ordinanceFees,
  plots,
  cemeteryMaps,
  onFormChange,
}: ContractFormProps) {

  const familyRates = useMemo(() => ordinanceFees.family_rates ?? [], [ordinanceFees]);
  const individualRates = useMemo(() => ordinanceFees.individual_rates ?? [], [ordinanceFees]);
  const familyLotRate = ordinanceFees.family_lot_rate ?? 80;
  const newLotFee = ordinanceFees.new_lot_fee ?? 2000;

  const defaultOrdinancePeriod = useMemo(() => {
    const activeRate = individualRates.find((r) => r.max_year === null);
    return activeRate ? periodKeyForRate(activeRate) : '2013_present';
  }, [individualRates]);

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

  // ── Plot State ──
  const [selectedMapId, setSelectedMapId] = useState('');
  const [plotSearch, setPlotSearch] = useState('');
  const [selectingPlot, setSelectingPlot] = useState(false);
  const [stagedPlot, setStagedPlot] = useState<Plot | null>(null);
  const [selectedPlotStacks, setSelectedPlotStacks] = useState<PlotStack[]>([]);
  const [selectedSpaceNumber, setSelectedSpaceNumber] = useState('');

  // ── Contract State ──
  const [contractType, setContractType] = useState('new');
  const [ordinancePeriod, setOrdinancePeriod] = useState(defaultOrdinancePeriod);
  const [lotType, setLotType] = useState('');
  const [lotView, setLotView] = useState<'single' | 'apartment' | 'ground' | ''>('');
  const [lotCount, setLotCount] = useState(1);
  const [lotArea, setLotArea] = useState('');
  const [dimension, setDimension] = useState('');
  const [plotWidthM, setPlotWidthM] = useState('');
  const [plotHeightM, setPlotHeightM] = useState('');
  const [totalAmount, setTotalAmount] = useState(String(newLotFee));
  const [amountPaid, setAmountPaid] = useState('0');
  const [paymentType, setPaymentType] = useState('cash');
  const [installments, setInstallments] = useState(12);

  // ── Deceased State ──
  const [deceasedFirstName, setDeceasedFirstName] = useState('');
  const [deceasedLastName, setDeceasedLastName] = useState('');
  const [deceasedMiddleInitial, setDeceasedMiddleInitial] = useState('');
  const [deceasedGender, setDeceasedGender] = useState('');
  const [bornOnNew, setBornOnNew] = useState('');
  const [diedOnNew, setDiedOnNew] = useState('');
  const [deathCertificateNumber, setDeathCertificateNumber] = useState('');

  // ── Term State ──
  const [commencementDate, setCommencementDate] = useState('');
  const [expirationDate, setExpirationDate] = useState('');
  const [orNumber, setOrNumber] = useState('');
  const [datePaid, setDatePaid] = useState('');
  const [collectedBy, setCollectedBy] = useState('');

  // ── RCC State ──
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
    if (inq.plot_id) {
      const matchedPlot = plots.find((p) => p.id === inq.plot_id);
      if (matchedPlot) {
        setStagedPlot(matchedPlot);
        const kind = matchedPlot.lot_kind === 'family' || matchedPlot.lot_type === 'family' ? 'family' : 'individual';
        setLotType(kind);
        setLotView((matchedPlot.lot_view as 'single' | 'apartment' | 'ground' | undefined) ?? '');
        if (matchedPlot.cemetery_id) setSelectedMapId(matchedPlot.cemetery_id);
        const snappedPrice = Number(matchedPlot.ordinance_price ?? matchedPlot.price ?? 0);
        if (snappedPrice > 0) setTotalAmount(String(snappedPrice));
        setLotArea(matchedPlot.actual_area_sqm != null ? String(matchedPlot.actual_area_sqm) : '');
        if (matchedPlot.actual_width_m != null && matchedPlot.actual_length_m != null) {
          setDimension(`${matchedPlot.actual_width_m} m x ${matchedPlot.actual_length_m} m`);
          setPlotWidthM(String(matchedPlot.actual_width_m));
          setPlotHeightM(String(matchedPlot.actual_length_m));
        }
      }
    }
    if (inq.lot_type) setLotType(inq.lot_type === 'family' ? 'family' : 'individual');
    onSelectInquiry?.(inq);
  };

  // ── Pre-fill from defaults (inquiry or empty) ──
  useEffect(() => {
    if (!defaults) return;
    const g = (k: string) => (defaults[k] as string) ?? '';
    if (g('deceased_first_name')) setDeceasedFirstName(g('deceased_first_name'));
    if (g('deceased_last_name')) setDeceasedLastName(g('deceased_last_name'));
    if (g('deceased_middle_initial')) setDeceasedMiddleInitial(g('deceased_middle_initial'));
    if (g('deceased_gender')) setDeceasedGender(g('deceased_gender'));
    if (g('born_on_new')) setBornOnNew(g('born_on_new'));
    if (g('died_on_new')) setDiedOnNew(g('died_on_new'));
    if (g('location')) setClientTown(g('location'));
    if (g('lot_type')) setLotType(g('lot_type'));
    if (g('lot_count')) setLotCount(Number(g('lot_count')) || 1);
    if (g('total_amount')) setTotalAmount(String(g('total_amount')));
    if (g('contract_type')) setContractType(g('contract_type'));
    if (g('commencement_date')) setCommencementDate(g('commencement_date'));
    if (g('expiration_date')) setExpirationDate(g('expiration_date'));
    if (g('payment_type')) setPaymentType(g('payment_type'));
  }, [defaults]);

  // ── Auto-fill from pre-selected inquiry (e.g. via ?inquiry_id=... URL param) ──
  useEffect(() => {
    if (inquiry && origin === 'inquiry') {
      handlePickInquiry(inquiry);
    }
    // Only run on mount — handlePickInquiry is stable enough for this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // ── Emit form snapshot to parent for live preview ──
  useEffect(() => {
    if (!onFormChange) return;
    const fullName = [clientLastName, clientFirstName].filter(Boolean).join(', ');
    const address = [clientAddressNo, clientStreet, clientBarangay ? `Brgy. ${clientBarangay}` : '', clientTown].filter(Boolean).join(', ');
    const total = parseFloat(totalAmount) || 0;
    const paid = parseFloat(amountPaid) || 0;
    const start = commencementDate ? new Date(commencementDate) : null;
    const end = expirationDate ? new Date(expirationDate) : null;
    const years = start && end ? Math.round((end.getTime() - start.getTime()) / (365.25 * 86400000)) : 0;
    const staff = preparerChoice !== '__manual__' ? rccStaff.find((s) => s.id === preparerChoice) : null;
    onFormChange({
      clientFullName: fullName,
      clientContact: clientContactNumbers[0] ?? '',
      clientEmail: clientEmails[0] ?? '',
      clientAddress: address,
      plotLabel: stagedPlot ? `Block ${stagedPlot.section}, Lot ${stagedPlot.plot_number}` : '—',
      lotType: lotType || '—',
      lotView: lotView || '—',
      totalAmount: total,
      amountPaid: paid,
      balance: Math.max(0, total - paid),
      commencementDate,
      expirationDate,
      termYears: years,
      preparerName: staff?.name ?? preparerName,
      preparerTitle: staff?.title ?? preparerTitle,
    });
  }, [
    clientLastName, clientFirstName, clientContactNumbers, clientEmails,
    clientAddressNo, clientStreet, clientBarangay, clientTown,
    stagedPlot, lotType, lotView, totalAmount, amountPaid,
    commencementDate, expirationDate, preparerChoice, preparerName, preparerTitle,
    rccStaff, onFormChange,
  ]);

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

  // ── Plot helpers ──
  const mapSelectablePlots = useMemo(() => {
    if (!plots) return [];
    let filtered = plots.filter((p) => p.computed_status !== 'full');
    if (selectedMapId) filtered = filtered.filter((p) => p.cemetery_id === selectedMapId);
    if (plotSearch.trim()) {
      const q = plotSearch.toLowerCase();
      filtered = filtered.filter((p) =>
        String(p.plot_number).toLowerCase().includes(q) ||
        (p.occupants?.filter(o => o.label !== 'Available').some(o => o.label.toLowerCase().includes(q)) ?? false)
      );
    }
    return filtered;
  }, [plots, selectedMapId, plotSearch]);

  const mapContextPlots = useMemo(() => {
    if (!plots) return [];
    let filtered = plots;
    if (selectedMapId) filtered = filtered.filter((p) => p.cemetery_id === selectedMapId);
    return filtered;
  }, [plots, selectedMapId]);

  const computeRentalAmount = (kind: string, period: string, widthM: number, heightM: number): number => {
    if (kind === 'family') {
      const rate = rateRowForPeriod(familyRates, period)?.annual ?? familyLotRate;
      return Math.round(widthM * heightM * 10 * rate);
    }
    const row = rateRowForPeriod(individualRates, period);
    const decade = row?.decade ?? (row ? row.annual * 10 : newLotFee);
    return Math.round(decade || newLotFee);
  };

  const recalcRental = (kind: string, period: string, widthStr: string, heightStr: string, staged: Plot | null): void => {
    const w = parseFloat(widthStr) || 0;
    const h = parseFloat(heightStr) || 0;
    if (kind === 'family' && w > 0 && h > 0) {
      setTotalAmount(String(computeRentalAmount('family', period, w, h)));
      setLotArea(String(w * h));
      setDimension(`${w} m x ${h} m`);
      return;
    }
    const snapped = Number(staged?.ordinance_price ?? staged?.price ?? 0);
    setTotalAmount(String(snapped > 0 ? snapped : computeRentalAmount('individual', period, 0, 0)));
  };

  const handleConfirmPlotSelection = (plot: Plot) => {
    setStagedPlot(plot);
    setSelectingPlot(false);

    const kind = plot.lot_kind === 'family' || plot.lot_type === 'family' ? 'family' : 'individual';
    setLotType(kind);
    setLotView((plot.lot_view as 'single' | 'apartment' | 'ground' | undefined) ?? '');

    if (plot.cemetery_id) setSelectedMapId(plot.cemetery_id);

    if (kind === 'family') {
      const w = plot.actual_width_m != null ? String(plot.actual_width_m) : '';
      const h = plot.actual_length_m != null ? String(plot.actual_length_m) : '';
      setPlotWidthM(w);
      setPlotHeightM(h);
      const area = (parseFloat(w) || 0) * (parseFloat(h) || 0);
      if (area > 0) {
        setTotalAmount(String(computeRentalAmount('family', ordinancePeriod, parseFloat(w) || 0, parseFloat(h) || 0)));
        setLotArea(String(area));
        setDimension(`${w} m x ${h} m`);
      } else {
        const snappedPrice = Number(plot.ordinance_price ?? plot.price ?? 0);
        if (snappedPrice > 0) {
          setTotalAmount(String(snappedPrice));
          setLotArea(plot.actual_area_sqm != null ? String(plot.actual_area_sqm) : '');
        }
      }
    } else {
      setLotCount(1);
      setPlotWidthM('');
      setPlotHeightM('');
      const snappedPrice = Number(plot.ordinance_price ?? plot.price ?? 0);
      setTotalAmount(String(snappedPrice > 0 ? snappedPrice : computeRentalAmount('individual', ordinancePeriod, 0, 0)));
      setLotArea(plot.actual_area_sqm != null ? String(plot.actual_area_sqm) : '');
      setDimension(
        plot.actual_width_m != null && plot.actual_length_m != null
          ? `${plot.actual_width_m} m x ${plot.actual_length_m} m`
          : '',
      );
    }
  };

  const DEFAULT_CONTRACT_YEARS = 10;

  const computeExpiration = (commence: string, paid: string, total: string): string => {
    const totalNum = parseFloat(total) || 0;
    const paidNum = parseFloat(paid) || 0;
    if (!commence || totalNum <= 0 || paidNum <= 0) return '';
    const ratio = Math.min(1, paidNum / totalNum);
    const termYears = Math.round(DEFAULT_CONTRACT_YEARS * ratio);
    if (termYears <= 0) return '';
    const d = new Date(commence);
    d.setFullYear(d.getFullYear() + termYears);
    return d.toISOString().slice(0, 10);
  };

  const computeTermStatusFromDates = (expiration: string): string => {
    if (!expiration) return '';
    const now = new Date();
    const exp = new Date(expiration);
    const sixMonths = new Date(now);
    sixMonths.setMonth(sixMonths.getMonth() + 6);
    if (exp < now) return 'Expired';
    if (exp <= sixMonths) return 'Expiring Soon';
    return 'Active';
  };

  // ── Submission ──
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const primaryContact = clientContactNumbers[0]?.trim() ?? '';
      const primaryEmail = clientEmails[0]?.trim() ?? '';
      const fullName = `${clientLastName}, ${clientFirstName}${clientMiddleInitial ? ` ${clientMiddleInitial}.` : ''}`;
      const address = [clientAddressNo, clientStreet, clientBarangay ? `Brgy. ${clientBarangay}` : '', clientTown].filter(Boolean).join(', ');

      const clientRes = await window.axios.post('/api/clients', {
        full_name: fullName,
        contact_number: primaryContact,
        email: primaryEmail || undefined,
        address: address || undefined,
      });
      const newClientId = clientRes.data.data.id;

      const res = await window.axios.post('/api/contracts', {
        client_id: newClientId,
        plot_id: stagedPlot?.id || null,
        space_number: selectedSpaceNumber || null,
        inquiry_id: inquiry?.id || null,
        contract_type: contractType,
        ordinance_period: ordinancePeriod || null,
        lot_type: lotType || null,
        lot_view: lotView || null,
        lot_area: lotArea ? parseFloat(lotArea) : null,
        dimension: dimension || null,
        lot_count: lotCount,
        location: (defaults.location as string) || null,
        deceased_first_name: deceasedFirstName || null,
        deceased_last_name: deceasedLastName || null,
        deceased_middle_initial: deceasedMiddleInitial || null,
        deceased_gender: deceasedGender || null,
        died_on_new: diedOnNew || null,
        born_on_new: bornOnNew || null,
        death_certificate_number: deathCertificateNumber || undefined,
        or_number: orNumber || null,
        date_paid: datePaid || null,
        commencement_date: commencementDate || null,
        expiration_date: expirationDate || null,
        total_amount: parseFloat(totalAmount),
        amount_paid: parseFloat(amountPaid) || 0,
        prepared_by: preparerChoice !== '__manual__' ? preparerChoice : null,
        prepared_by_name: preparerName.trim() || null,
        prepared_by_title: preparerTitle || null,
        payment_type: paymentType,
        installments: paymentType === 'installment' ? installments : undefined,
        collected_by: collectedBy || null,
      });

      if (res.data?.success) {
        window.dispatchEvent(new CustomEvent('himlayan_plots_updated'));
        localStorage.setItem('himlayan_plots_updated_at', Date.now().toString());
        showToast('success', 'Contract created successfully.');
        router.visit('/rcc/contracts');
      }
    } catch (err) {
      const axiosErr = err as { response?: { status?: number; data?: { error?: string; code?: string } } };
      if (axiosErr.response?.data?.code === 'PLOT_UNAVAILABLE') {
        showToast('error', axiosErr.response.data.error ?? 'That plot is no longer available.');
        setStagedPlot(null);
      } else if (axiosErr.response?.data?.error) {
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
        <div className={`fixed top-4 right-4 z-[100] px-4 py-3 rounded-xl shadow-lg text-xs font-bold transition-all ${toast.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}>
          {toast.message}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 text-xs font-semibold">

        {/* ── SECTION 1: Informant / Lessee ── */}
        <ContractFormSection title="Informant / Lessee" description="Client details and contact information">
          {origin === 'inquiry' && (
            <div ref={inquiryContainerRef} className="mb-3">
              {inquiry ? (
                <div className="bg-blue-50 border border-blue-200 rounded-xl px-3 py-2.5 flex items-center justify-between">
                  <div className="text-[11px]">
                    <span className="text-blue-500 font-bold">Selected Inquiry:</span>{' '}
                    <span className="font-bold text-blue-800">
                      {inquiry.full_name || [inquiry.inquirer_first_name, inquiry.inquirer_middle_initial, inquiry.inquirer_last_name].filter(Boolean).join(' ')}
                    </span>
                    <span className="text-blue-500 ml-2"></span>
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
                      setStagedPlot(null);
                      setLotType('');
                      setLotView('');
                      setTotalAmount(String(newLotFee));
                    }}
                    className="text-[10px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={inquirySearch}
                    onChange={(e) => { setInquirySearch(e.target.value); setInquiryDropdownOpen(true); }}
                    onFocus={() => setInquiryDropdownOpen(true)}
                    placeholder="Search inquiry to auto-fill (name, contact, or #)..."
                    className="w-full pl-9 pr-4 py-2 bg-blue-50 border border-blue-200 rounded-xl text-xs focus:outline-none focus:border-emerald-600"
                  />
                  {inquiryDropdownOpen && filteredInquiries.length > 0 && (
                    <div className="absolute z-50 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg max-h-48 overflow-y-auto">
                      {filteredInquiries.slice(0, 15).map((inq) => (
                        <button
                          key={inq.id}
                          type="button"
                          onMouseDown={(e) => { e.preventDefault(); handlePickInquiry(inq); }}
                          className="w-full text-left px-3 py-2 text-[11px] hover:bg-emerald-50 border-b border-slate-100 last:border-0 cursor-pointer"
                        >
                          <span className="font-bold">#{inq.id.slice(-5)}</span>{' '}
                          <span className="font-semibold">
                            {inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ')}
                          </span>
                          <span className="text-slate-400 ml-2">{inq.contact_number || ''}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {inquiryDropdownOpen && inquirySearch.trim() !== '' && filteredInquiries.length === 0 && (
                    <div className="absolute z-50 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg px-3 py-2 text-[10px] text-slate-400 italic">
                      No inquiries found.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Last Name *</label>
                <input type="text" required value={clientLastName} onChange={(e) => setClientLastName(e.target.value)} placeholder="Reyes" className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">First Name *</label>
                <input type="text" required value={clientFirstName} onChange={(e) => setClientFirstName(e.target.value)} placeholder="Juanita" className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Middle Initial</label>
                <input type="text" value={clientMiddleInitial} onChange={(e) => setClientMiddleInitial(e.target.value)} placeholder="C" maxLength={5} className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Gender *</label>
                <select required value={clientGender} onChange={(e) => setClientGender(e.target.value)} className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none">
                  <option value="">Select</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Address No.</label>
                <input type="text" value={clientAddressNo} onChange={(e) => setClientAddressNo(e.target.value)} placeholder="123" className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Street</label>
                <input type="text" value={clientStreet} onChange={(e) => setClientStreet(e.target.value)} placeholder="Rizal St." className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none" />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Municipality *</label>
                <select
                  required
                  value={clientTown}
                  onChange={(e) => { setClientTown(e.target.value); setClientBarangay(''); }}
                  disabled={addressLoading}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none disabled:opacity-60"
                >
                  <option value="">{addressLoading ? 'Loading...' : 'Select'}</option>
                  {municipalities.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Barangay *</label>
                <select
                  required
                  value={clientBarangay}
                  onChange={(e) => setClientBarangay(e.target.value)}
                  disabled={!clientTown}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none disabled:opacity-60"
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
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Contact Phone Number *</label>
                <div className="space-y-2">
                  {clientContactNumbers.map((num, index) => (
                    <div className="relative" key={index}>
                      <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                      <input type="tel" inputMode="numeric" maxLength={11} pattern="[0-9]{11}" required={index === 0} value={num} onChange={(e) => updateClientContactNumber(index, e.target.value)} placeholder={index === 0 ? '09171234567' : 'Additional 11-digit number...'} className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-8 py-1.5 text-xs focus:outline-none" />
                      {index !== clientContactNumbers.length - 1 || clientContactNumbers.length >= 3 ? (
                        <button type="button" onClick={() => removeClientContactNumber(index)} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-rose-500 hover:bg-rose-600 text-white text-[10px] font-bold cursor-pointer">&times;</button>
                      ) : (
                        <button type="button" onClick={addClientContactNumber} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer">+</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Email Address (Optional)</label>
                <div className="space-y-2">
                  {clientEmails.map((em, index) => (
                    <div className="relative" key={index}>
                      <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                      <input type="email" value={em} onChange={(e) => updateClientEmail(index, e.target.value)} placeholder={index === 0 ? 'you@example.com' : 'Additional email...'} className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-8 py-1.5 text-xs focus:outline-none" />
                      {index !== clientEmails.length - 1 || clientEmails.length >= 3 ? (
                        <button type="button" onClick={() => removeClientEmail(index)} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-rose-500 hover:bg-rose-600 text-white text-[10px] font-bold cursor-pointer">&times;</button>
                      ) : (
                        <button type="button" onClick={addClientEmail} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer">+</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </ContractFormSection>

        {/* ── SECTION 2: Deceased Record ── */}
        <ContractFormSection title="Deceased Record" description="Details of the deceased interred or previously on the lot">
          <div className="grid grid-cols-4 gap-3 mb-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Last Name</label>
              <input type="text" value={deceasedLastName} onChange={(e) => setDeceasedLastName(e.target.value)} placeholder="Last name" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">First Name</label>
              <input type="text" value={deceasedFirstName} onChange={(e) => setDeceasedFirstName(e.target.value)} placeholder="First name" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Middle Initial</label>
              <input type="text" value={deceasedMiddleInitial} onChange={(e) => setDeceasedMiddleInitial(e.target.value)} placeholder="M.I." className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Gender</label>
              <select value={deceasedGender} onChange={(e) => setDeceasedGender(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none">
                <option value="">Select</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Date of Birth</label>
              <input type="date" value={bornOnNew} onChange={(e) => setBornOnNew(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Died</label>
              <input type="date" value={diedOnNew} onChange={(e) => setDiedOnNew(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
            </div>
          </div>
        </ContractFormSection>

        {/* ── SECTION 3: Plots ── */}
        <ContractFormSection title="Plots" description="Location, plot selection, lot type, ordinance, and auto-computed price">
          <div className="flex flex-col lg:flex-row gap-4">
            {/* ── Left: Fields ── */}
            <div className="flex-1 min-w-0 space-y-3">
              {/* Selected plot info */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 space-y-1 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">
                    Plot:{' '}
                    {stagedPlot ? (
                      <span className="font-bold text-emerald-800">
                        #{stagedPlot.plot_number} (Sec {stagedPlot.section})
                        {Number(stagedPlot.ordinance_price ?? stagedPlot.price ?? 0) > 0 && (
                          <> · ₱{Number(stagedPlot.ordinance_price ?? stagedPlot.price).toLocaleString()}</>
                        )}
                      </span>
                    ) : (
                      <span className="italic text-slate-400">No plot assigned</span>
                    )}
                  </span>
                </div>
              </div>

              {/* Cemetery Map Selection */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Cemetery Map</label>
                <select value={selectedMapId} onChange={(e) => setSelectedMapId(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 cursor-pointer focus:outline-none focus:border-emerald-600">
                  {(!cemeteryMaps || cemeteryMaps.length === 0) && <option value="">No cemetery maps available</option>}
                  {cemeteryMaps?.map((m) => (
                    <option key={m.id} value={m.cemetery_id || m.id}>{m.name}</option>
                  ))}
                </select>
              </div>

              {/* Plot search */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Search Plot</label>
                <input type="text" value={plotSearch} onChange={(e) => setPlotSearch(e.target.value)} placeholder="Search plot no., informant, or deceased name..." className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-emerald-600" />
                {plotSearch.trim() !== '' && (
                  <p className="mt-1 text-[9px] text-slate-400 font-medium">
                    {mapSelectablePlots.length} available / {mapContextPlots.length} other lot(s) match &quot;{plotSearch.trim()}&quot;.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Plot Type</label>
                  <select value={lotView} onChange={(e) => setLotView(e.target.value as 'single' | 'apartment' | 'ground' | '')} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 cursor-pointer focus:outline-none">
                    <option value="">Not Set</option>
                    <option value="single">Single</option>
                    <option value="apartment">Apartment</option>
                    <option value="ground">Ground</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Ordinance Selection</label>
                  <select value={ordinancePeriod} onChange={(e) => { const period = e.target.value; setOrdinancePeriod(period); recalcRental(lotType || 'individual', period, plotWidthM, plotHeightM, stagedPlot); }} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 cursor-pointer focus:outline-none">
                    {individualRates.map((r) => {
                      const key = periodKeyForRate(r);
                      return <option key={key} value={key}>{periodLabelForKey(key)}</option>;
                    })}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Lot Type</label>
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" onClick={() => { setLotType('individual'); setLotCount(1); recalcRental('individual', ordinancePeriod, '', '', stagedPlot); }} className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${lotType !== 'family' ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm' : 'bg-slate-50 border border-slate-200 text-slate-600 hover:border-emerald-600'}`}>
                    [ {lotType !== 'family' ? 'X' : '  '} ] Individual
                  </button>
                  <button type="button" onClick={() => setLotType('family')} className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${lotType === 'family' ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm' : 'bg-slate-50 border border-slate-200 text-slate-600 hover:border-emerald-600'}`}>
                    [ {lotType === 'family' ? 'X' : '  '} ] Family
                  </button>
                </div>
                {lotType === 'family' && (
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Width (m)</label>
                      <input type="number" min={0} step={0.01} value={plotWidthM} onChange={(e) => { setPlotWidthM(e.target.value); recalcRental('family', ordinancePeriod, e.target.value, plotHeightM, stagedPlot); }} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" placeholder="0.00" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Height (m)</label>
                      <input type="number" min={0} step={0.01} value={plotHeightM} onChange={(e) => { setPlotHeightM(e.target.value); recalcRental('family', ordinancePeriod, plotWidthM, e.target.value, stagedPlot); }} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" placeholder="0.00" />
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Lot Count</label>
                  <input type="number" min={1} max={5} value={lotCount} onChange={(e) => setLotCount(parseInt(e.target.value) || 1)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Total Amount (₱)</label>
                  <input type="number" min={0} value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
                </div>
              </div>
            </div>

            {/* ── Right: Mini Map ── */}
            <div className="flex-1 min-w-0 space-y-2">
              {plots && plots.length > 0 ? (
                <Suspense fallback={<div className="bg-slate-100 rounded-xl h-[380px] animate-pulse" />}>
                  <MiniCemeteryMap
                    plots={mapSelectablePlots}
                    contextPlots={mapContextPlots}
                    selectedPlotId={stagedPlot?.id ?? undefined}
                    onSelectPlot={selectingPlot ? (id) => {
                      const picked = mapSelectablePlots.find((p) => p.id === id);
                      if (picked) handleConfirmPlotSelection(picked);
                    } : undefined}
                    infoPopup
                    fitTrigger={selectedMapId}
                    height="380px"
                    selectedPlotStacks={selectedPlotStacks}
                    onSelectStack={(st) => setSelectedSpaceNumber(st.space_number)}
                    selectedSpaceNumber={selectedSpaceNumber}
                    cemeteryId={selectedMapId || plots[0]?.cemetery_id}
                  />
                </Suspense>
              ) : (
                <div className="bg-slate-100 rounded-xl h-[380px] flex items-center justify-center text-[11px] text-slate-400">
                  No map data available
                </div>
              )}

              <button type="button" onClick={() => setSelectingPlot((v) => !v)} className={`w-full flex items-center justify-center gap-1.5 text-white font-bold px-3 py-2 rounded-xl text-[11px] transition-colors cursor-pointer ${selectingPlot ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-700 hover:bg-emerald-800'}`}>
                <MapPin className="w-3.5 h-3.5" />
                {selectingPlot ? 'Done Selecting' : stagedPlot ? 'Change Plot' : 'Select Plot'}
              </button>
            </div>
          </div>
        </ContractFormSection>

        {/* ── SECTION 4: Payment ── */}
        <ContractFormSection title="Payment" description="Payment details and contract term">
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">OR No.</label>
              <input type="text" value={orNumber} onChange={(e) => setOrNumber(e.target.value)} placeholder="e.g. OR-2026-00001" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 font-mono focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Paid</label>
              <input type="date" value={datePaid} onChange={(e) => setDatePaid(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Commence Date</label>
              <input type="date" value={commencementDate} onChange={(e) => { const v = e.target.value; setCommencementDate(v); setExpirationDate(computeExpiration(v, amountPaid, totalAmount)); }} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Due Date (auto)</label>
              <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                {expirationDate
                  ? new Date(expirationDate).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
                  : <span className="text-slate-400 font-normal">-</span>}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 mb-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Payment Made (₱)</label>
              <input type="number" min={0} value={amountPaid} onChange={(e) => { setAmountPaid(e.target.value); setExpirationDate(computeExpiration(commencementDate, e.target.value, totalAmount)); }} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Balance (₱)</label>
              <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                ₱{Math.max(0, (parseFloat(totalAmount) || 0) - (parseFloat(amountPaid) || 0)).toLocaleString()}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Term Status</label>
              <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold min-h-[42px] flex items-center">
                {(() => {
                  const s = computeTermStatusFromDates(expirationDate);
                  if (!s) return <span className="text-slate-400 font-normal">-</span>;
                  const colors: Record<string, string> = { Active: 'text-emerald-700', 'Expiring Soon': 'text-amber-600', Expired: 'text-rose-600' };
                  return <span className={colors[s] ?? ''}>{s}</span>;
                })()}
              </div>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Collected By</label>
            <input type="text" value={collectedBy} onChange={(e) => setCollectedBy(e.target.value)} placeholder="Name of collector" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none" />
          </div>
        </ContractFormSection>

        {/* ── SECTION 5: RCC Details ── */}
        <ContractFormSection title="RCC Details" description="Preparer and collection information">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1">Preparer - Staff</label>
              <select value={preparerChoice} onChange={(e) => { setPreparerChoice(e.target.value); if (e.target.value !== '__manual__') { const staff = rccStaff.find((s) => s.id === e.target.value); setPreparerName(staff?.name ?? ''); setPreparerTitle(staff?.title ?? ''); } else { setPreparerName(''); setPreparerTitle(''); } }} className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 cursor-pointer focus:outline-none">
                <option value="__manual__">Other (type manually)</option>
                {rccStaff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1">Preparer Name</label>
              <input type="text" value={preparerChoice === '__manual__' ? preparerName : (rccStaff.find((s) => s.id === preparerChoice)?.name ?? preparerName)} onChange={(e) => setPreparerName(e.target.value)} placeholder="Cashier / RCC name" className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1">Title</label>
              <input type="text" value={preparerChoice === '__manual__' ? preparerTitle : (rccStaff.find((s) => s.id === preparerChoice)?.title ?? preparerTitle)} onChange={(e) => setPreparerTitle(e.target.value)} placeholder="Position / Title" className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none" />
            </div>
          </div>
        </ContractFormSection>

        <div className="flex gap-2.5 pt-2">
          <button type="button" onClick={() => router.visit('/rcc/contracts')} className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-center cursor-pointer">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="flex-1 bg-emerald-700 hover:bg-emerald-600 text-white font-bold py-2.5 rounded-xl shadow-sm disabled:opacity-50">
            {submitting ? 'Creating...' : 'Create Draft'}
          </button>
        </div>
      </form>
    </>
  );
}
