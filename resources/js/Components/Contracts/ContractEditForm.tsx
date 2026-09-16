import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import { ArrowLeft, MapPin, Phone, Mail, X, Search, Landmark, Wallet, CalendarDays, Pencil, Eye } from 'lucide-react';
import type { Contract, Payment, Plot } from '@/types';
import type { PlotStack } from '@/Components/Admin/MiniCemeteryMap';
import { ContractFormSection } from '@/Components/Admin/ContractFormSection';

const MiniCemeteryMap = React.lazy(() => import('@/Components/Admin/MiniCemeteryMap'));

interface OrdinanceRateRow {
  max_year: number | null;
  start_year?: number | null;
  annual: number;
  decade?: number | null;
  label?: string;
}

interface ContractEditFormProps {
  contract: Contract;
  plots: Plot[];
  cemeteryMaps: { id: string; name: string; cemetery_id: string | null }[];
  rccStaff: { id: string; name: string; title: string | null }[];
  ordinanceFees: {
    individual_rates?: OrdinanceRateRow[];
    family_rates?: OrdinanceRateRow[];
    family_lot_rate?: number;
    new_lot_fee?: number;
  };
}

const CONTRACT_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  draft: {
    label: 'Draft',
    className: 'bg-slate-100 text-slate-600 border border-slate-300',
  },
  permit_issued: {
    label: 'Permit Issued',
    className: 'bg-violet-50 text-violet-700 border border-violet-200',
  },
  rental_computed: {
    label: 'Rental Computed',
    className: 'bg-sky-50 text-sky-700 border border-sky-200',
  },
  paid: {
    label: 'Paid',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  pending_approval: {
    label: 'Pending Approval',
    className: 'bg-amber-50 text-amber-700 border border-amber-200',
  },
  approved: {
    label: 'Approved',
    className: 'bg-blue-50 text-blue-700 border border-blue-200',
  },
  released: {
    label: 'Released',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
};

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

const toDateInput = (value?: string): string => (value ? String(value).split('T')[0] : '');

const peso = (n: number) =>
  '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ContractEditForm({
  contract: initialContract,
  plots: initialPlots,
  cemeteryMaps: initialCemeteryMaps,
  rccStaff: initialRccStaff,
  ordinanceFees: initialOrdinanceFees,
}: ContractEditFormProps) {
  const toastTimer = useRef<number | null>(null);

  // ── External data (fetched on mount) ──
  const [plots, setPlots] = useState<Plot[]>(initialPlots);
  const [cemeteryMaps, setCemeteryMaps] = useState(initialCemeteryMaps);
  const [rccStaff, setRccStaff] = useState(initialRccStaff);
  const [individualRates, setIndividualRates] = useState<OrdinanceRateRow[]>(initialOrdinanceFees.individual_rates ?? []);
  const [familyRates, setFamilyRates] = useState<OrdinanceRateRow[]>(initialOrdinanceFees.family_rates ?? []);
  const [familyLotRate, setFamilyLotRate] = useState(initialOrdinanceFees.family_lot_rate ?? 80);
  const [newLotFee, setNewLotFee] = useState(initialOrdinanceFees.new_lot_fee ?? 2000);

  // ── Toast ──
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  // ── Read-only / Edit toggle ──
  // Imported records start in read-only mode; regular contracts start editable.
  const [isEditing, setIsEditing] = useState(!initialContract.import_batch_id);

  // ── Edit form state (initialized from contract) ──
  const [editContractType, setEditContractType] = useState(initialContract.contract_type);
  const [editTotalAmount, setEditTotalAmount] = useState(String(initialContract.total_amount || 2000));
  const [editAmountPaid, setEditAmountPaid] = useState(String(initialContract.amount_paid ?? 0));
  const [editOrNumber, setEditOrNumber] = useState(initialContract.or_number || '');
  const [editDatePaid, setEditDatePaid] = useState(
    toDateInput(initialContract.date_paid) || new Date().toISOString().slice(0, 10),
  );
  const [editOrdinancePeriod, setEditOrdinancePeriod] = useState(initialContract.ordinance_period || '');
  const [editLotType, setEditLotType] = useState(initialContract.lot_type || '');
  const [editLotArea, setEditLotArea] = useState(
    initialContract.lot_area != null ? String(initialContract.lot_area) : '',
  );
  const [editDimension, setEditDimension] = useState(initialContract.dimension || '');
  const [editAf51Number, setEditAf51Number] = useState(initialContract.af_51_number || '');
  const [editAf51Date, setEditAf51Date] = useState(toDateInput(initialContract.af_51_date));
  const [editLotCount, setEditLotCount] = useState(initialContract.lot_count || 1);
  const [editLocation, setEditLocation] = useState(initialContract.location || '');
  const [editDeceasedNameNew, setEditDeceasedNameNew] = useState(
    initialContract.deceased_record?.full_name || initialContract.deceased_name_new || '',
  );
  const [editDeceasedFirstName, setEditDeceasedFirstName] = useState(
    initialContract.deceased_record?.first_name || '',
  );
  const [editDeceasedLastName, setEditDeceasedLastName] = useState(
    initialContract.deceased_record?.last_name || '',
  );
  const [editDeceasedMiddleInitial, setEditDeceasedMiddleInitial] = useState(
    initialContract.deceased_record?.middle_initial || '',
  );
  const [editDeceasedGender, setEditDeceasedGender] = useState(
    initialContract.deceased_record?.gender || '',
  );
  const [editDeceasedNameOld, setEditDeceasedNameOld] = useState(initialContract.deceased_name_old || '');
  const [editDiedOnNew, setEditDiedOnNew] = useState(
    toDateInput(initialContract.deceased_record?.date_of_death || initialContract.died_on_new),
  );
  const [editDiedOnOld, setEditDiedOnOld] = useState(toDateInput(initialContract.died_on_old));
  const [editBornOnNew, setEditBornOnNew] = useState(
    toDateInput(initialContract.deceased_record?.date_of_birth || initialContract.born_on_new),
  );
  const [editCommencementDate, setEditCommencementDate] = useState(
    toDateInput(initialContract.commencement_date),
  );
  const [editExpirationDate, setEditExpirationDate] = useState(
    toDateInput(initialContract.expiration_date),
  );
  const [editPreparerChoice, setEditPreparerChoice] = useState(
    typeof initialContract.prepared_by === 'string' && initialContract.prepared_by
      ? initialContract.prepared_by
      : '__manual__',
  );
  const [editPreparerName, setEditPreparerName] = useState(
    initialContract.prepared_by_name ||
      (typeof initialContract.preparedBy === 'object' && initialContract.preparedBy
        ? initialContract.preparedBy.full_name
        : ''),
  );
  const [editPreparerTitle, setEditPreparerTitle] = useState(
    initialContract.prepared_by_title ||
      (typeof initialContract.preparedBy === 'object' && initialContract.preparedBy
        ? initialContract.preparedBy.title || ''
        : ''),
  );

  // ── Plot selection state ──
  const [editStagedPlot, setEditStagedPlot] = useState<Plot | null>(initialContract.plot ?? null);
  const [selectedMapId, setSelectedMapId] = useState(
    initialContract.plot?.cemetery_id ?? initialCemeteryMaps[0]?.cemetery_id ?? '',
  );
  const [editLotView, setEditLotView] = useState<'single' | 'apartment' | 'ground' | ''>(
    (initialContract.lot_view ?? (initialContract.plot?.lot_view as 'single' | 'apartment' | 'ground' | undefined) ?? '') as 'single' | 'apartment' | 'ground' | '',
  );
  const [editPlotWidthM, setEditPlotWidthM] = useState(
    initialContract.plot?.actual_width_m != null ? String(initialContract.plot.actual_width_m) : '',
  );
  const [editPlotHeightM, setEditPlotHeightM] = useState(
    initialContract.plot?.actual_length_m != null ? String(initialContract.plot.actual_length_m) : '',
  );
  const [selectingPlot, setSelectingPlot] = useState(false);
  const [plotSearch, setPlotSearch] = useState('');
  const [editPlotStacks, setEditPlotStacks] = useState<PlotStack[]>([]);
  const [editSelectedSpaceNumber, setEditSelectedSpaceNumber] = useState<string>('');

  // ── Async data ──
  const [contractPayments, setContractPayments] = useState<Payment[]>([]);
  const [latestDeathOnPlot, setLatestDeathOnPlot] = useState('');
  const [editOldDeceasedRecords, setEditOldDeceasedRecords] = useState<
    { name: string; date_of_birth: string; date_died: string }[]
  >([]);

  // ── Helper: computeExpiration ──
  const computeExpiration = useCallback(
    (commence: string, paid: string, total: string): string => {
      const totalNum = parseFloat(total) || 0;
      const paidNum = parseFloat(paid) || 0;
      if (!commence || totalNum <= 0 || paidNum <= 0) return '';
      const ratio = Math.min(1, paidNum / totalNum);
      const termYears = Math.round(10 * ratio);
      if (termYears <= 0) return '';
      const d = new Date(commence);
      d.setFullYear(d.getFullYear() + termYears);
      return d.toISOString().slice(0, 10);
    },
    [],
  );

  // ── Helper: computeTermStatusFromDates ──
  const computeTermStatusFromDates = useCallback((expiration: string): string => {
    if (!expiration) return '';
    const now = new Date();
    const exp = new Date(expiration);
    const sixMonths = new Date(now);
    sixMonths.setMonth(sixMonths.getMonth() + 6);
    if (exp < now) return 'Expired';
    if (exp <= sixMonths) return 'Expiring Soon';
    return 'Active';
  }, []);

  // ── Helper: computeRentalAmount ──
  const computeRentalAmount = useCallback(
    (kind: string, period: string, widthM: number, heightM: number): number => {
      if (kind === 'family') {
        const rate = rateRowForPeriod(familyRates, period)?.annual ?? familyLotRate;
        return Math.round(widthM * heightM * 10 * rate);
      }
      const row = rateRowForPeriod(individualRates, period);
      const decade = row?.decade ?? (row ? row.annual * 10 : newLotFee);
      return Math.round(decade || newLotFee);
    },
    [familyRates, familyLotRate, individualRates, newLotFee],
  );

  // ── Helper: recalcEditRental ──
  const recalcEditRental = useCallback(
    (
      kind: string,
      period: string,
      widthStr: string,
      heightStr: string,
      staged: Plot | null,
    ): void => {
      const w = parseFloat(widthStr) || 0;
      const h = parseFloat(heightStr) || 0;
      if (kind === 'family' && w > 0 && h > 0) {
        setEditTotalAmount(String(computeRentalAmount('family', period, w, h)));
        setEditLotArea(String(w * h));
        setEditDimension(`${w} m x ${h} m`);
        return;
      }
      const snapped = Number(staged?.ordinance_price ?? staged?.price ?? 0);
      setEditTotalAmount(
        String(snapped > 0 ? snapped : computeRentalAmount('individual', period, 0, 0)),
      );
    },
    [computeRentalAmount],
  );

  // ── Helper: applyPlotToEditForm ──
  const applyPlotToEditForm = useCallback(
    (plot: Plot) => {
      const kind = plot.lot_kind === 'family' || plot.lot_type === 'family' ? 'family' : 'individual';
      setEditLotType(kind);

      if (kind === 'family') {
        const w = plot.actual_width_m != null ? String(plot.actual_width_m) : '';
        const h = plot.actual_length_m != null ? String(plot.actual_length_m) : '';
        setEditPlotWidthM(w);
        setEditPlotHeightM(h);
        const area = (parseFloat(w) || 0) * (parseFloat(h) || 0);
        if (area > 0) {
          setEditTotalAmount(
            String(
              computeRentalAmount('family', editOrdinancePeriod, parseFloat(w) || 0, parseFloat(h) || 0),
            ),
          );
          setEditLotArea(String(area));
          setEditDimension(`${w} m x ${h} m`);
        } else {
          const snappedPrice = Number(plot.ordinance_price ?? plot.price ?? 0);
          if (snappedPrice > 0) {
            setEditTotalAmount(String(snappedPrice));
            setEditLotArea(plot.actual_area_sqm != null ? String(plot.actual_area_sqm) : '');
          }
        }
      } else {
        setEditLotCount(1);
        setEditPlotWidthM('');
        setEditPlotHeightM('');
        const snappedPrice = Number(plot.ordinance_price ?? plot.price ?? 0);
        setEditTotalAmount(
          String(
            snappedPrice > 0 ? snappedPrice : computeRentalAmount('individual', editOrdinancePeriod, 0, 0),
          ),
        );
        setEditLotArea(plot.actual_area_sqm != null ? String(plot.actual_area_sqm) : '');
        setEditDimension(
          plot.actual_width_m != null && plot.actual_length_m != null
            ? `${plot.actual_width_m} m x ${plot.actual_length_m} m`
            : '',
        );
      }

      setEditLotView((plot.lot_view as 'single' | 'apartment' | 'ground' | undefined) ?? '');
      if (plot.cemetery_id) {
        setSelectedMapId(plot.cemetery_id);
      }

      if (!editLocation.trim()) {
        setEditLocation(`Lot #${plot.plot_number}, Section ${plot.section}`);
      }
    },
    [computeRentalAmount, editOrdinancePeriod, editLocation],
  );

  // ── Helper: handleConfirmEditPlotSelection ──
  const handleConfirmEditPlotSelection = useCallback(
    (plot: Plot) => {
      setEditStagedPlot(plot);
      applyPlotToEditForm(plot);
      setSelectingPlot(false);
      showToast('success', `Lot #${plot.plot_number} staged — deed fields auto-filled from the lot.`);
    },
    [applyPlotToEditForm, showToast],
  );

  // ── Helper: plotHasDeceasedRecord ──
  const plotHasDeceasedRecord = Boolean(
    (editStagedPlot?.occupants?.filter(o => o.label !== 'Available').length ?? 0) > 0 ||
      latestDeathOnPlot,
  );

  // ── Helper: plotMatchesSearch ──
  const plotMatchesSearch = (p: Plot, q: string): boolean => {
    if (!q) return true;
    const haystack = [
      p.plot_number,
      ...(p.occupants?.filter(o => o.label !== 'Available').map(o => o.label) ?? []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  };

  // ── Latest contract payment ──
  const latestContractPayment = useCallback(
    (contractId: string): Payment | undefined =>
      contractPayments
        .filter((p) => p.contract_id === contractId)
        .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0],
    [contractPayments],
  );

  // ── Memoized plot filtering ──
  const mapPlots = useMemo(
    () => plots.filter((p) => !selectedMapId || p.cemetery_id === selectedMapId),
    [plots, selectedMapId],
  );
  const searchedMapPlots = useMemo(
    () => mapPlots.filter((p) => plotMatchesSearch(p, plotSearch.trim().toLowerCase())),
    [mapPlots, plotSearch],
  );
  const mapSelectablePlots = useMemo(
    () =>
      searchedMapPlots.filter(
        (p) =>
          p.computed_status !== 'full' &&
          (p.lot_type === 'single' || p.lot_type === 'family' || p.lot_type === 'apartment'),
      ),
    [searchedMapPlots],
  );
  const mapSelectableIds = useMemo(() => new Set(mapSelectablePlots.map((p) => p.id)), [mapSelectablePlots]);
  const mapContextPlots = useMemo(
    () => searchedMapPlots.filter((p) => !mapSelectableIds.has(p.id)),
    [searchedMapPlots, mapSelectableIds],
  );

  // ── Dynamic ordinance options from rates ──
  const ordinanceOptions = useMemo(() => {
    const seen = new Set<string>();
    const rows = [...individualRates, ...familyRates];
    const options: { key: string; label: string }[] = [];
    for (const r of rows) {
      const key = periodKeyForRate(r);
      if (!seen.has(key)) {
        seen.add(key);
        options.push({ key, label: periodLabelForKey(key) });
      }
    }
    return options;
  }, [individualRates, familyRates]);

  // ── useEffect: Fetch auxiliary data on mount ──
  useEffect(() => {
    let cancelled = false;

    const fetchData = async () => {
      try {
        const [plotsRes, mapsRes, staffRes, ordRes] = await Promise.all([
          window.axios.get('/api/plots'),
          window.axios.get('/api/inquirer/cemeteries'),
          window.axios.get('/api/users/rcc-staff'),
          window.axios.get('/api/ordinance'),
        ]);

        if (cancelled) return;

        if (plotsRes.data?.success) setPlots(plotsRes.data.data);
        if (mapsRes.data?.success && Array.isArray(mapsRes.data.data)) setCemeteryMaps(mapsRes.data.data);
        if (staffRes.data?.success && Array.isArray(staffRes.data.data)) setRccStaff(staffRes.data.data);
        if (ordRes.data?.success) {
          const d = ordRes.data.data;
          if (d?.new_lot_fee != null) setNewLotFee(Number(d.new_lot_fee));
          if (d?.family_lot_rate_per_sqm != null) setFamilyLotRate(Number(d.family_lot_rate_per_sqm));
          if (Array.isArray(d?.individual_rates)) setIndividualRates(d.individual_rates);
          if (Array.isArray(d?.family_rates)) setFamilyRates(d.family_rates);
        }
      } catch (err) {
        console.error('Error fetching auxiliary data:', err);
      }
    };

    void fetchData();
    return () => { cancelled = true; };
  }, []);

  // ── useEffect: Fetch contract payments ──
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await window.axios.get('/api/payments', {
          params: { contract_id: initialContract.id },
        });
        if (cancelled) return;
        if (res.data?.success && Array.isArray(res.data.data)) {
          setContractPayments(res.data.data);
        }
      } catch (err) {
        console.error('Error fetching contract payments:', err);
        if (!cancelled) setContractPayments([]);
      }
    })();
    return () => { cancelled = true; };
  }, [initialContract.id]);

  // ── useEffect: Fetch plot death date when staged plot changes ──
  useEffect(() => {
    if (!editStagedPlot) {
      setLatestDeathOnPlot('');
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await window.axios.get(`/api/inquiries/by-plot/${editStagedPlot.id}`);
        if (cancelled) return;
        if (res.data?.success && Array.isArray(res.data.data)) {
          const dates = (res.data.data as Array<{ deceased_date_of_death?: string }>)
            .map((inq) => inq.deceased_date_of_death)
            .filter(Boolean)
            .sort();
          setLatestDeathOnPlot(dates[dates.length - 1] ?? '');
        } else {
          setLatestDeathOnPlot('');
        }
      } catch (err) {
        console.error('Error fetching inquiry death dates:', err);
        if (!cancelled) setLatestDeathOnPlot('');
      }
    })();
    return () => { cancelled = true; };
  }, [editStagedPlot?.id]);

  // ── useEffect: Fetch old deceased records when staged plot changes ──
  useEffect(() => {
    if (!editStagedPlot) {
      setEditOldDeceasedRecords([]);
      return;
    }
    let cancelled = false;
    window.axios
      .get(`/api/inquiries/by-plot/${editStagedPlot.id}`)
      .then((res) => {
        if (cancelled) return;
        const inquiries: Array<{
          deceased_name?: string;
          deceased_date_of_birth?: string;
          deceased_date_of_death?: string;
        }> = res.data?.data ?? [];
        const matched = inquiries
          .filter((inq) => inq.deceased_name?.trim())
          .map((inq) => ({
            name: inq.deceased_name?.trim() ?? '',
            date_of_birth: inq.deceased_date_of_birth ?? '',
            date_died: inq.deceased_date_of_death ?? '',
          }));
        setEditOldDeceasedRecords(matched);
      })
      .catch(() => {
        if (!cancelled) setEditOldDeceasedRecords([]);
      });
    return () => { cancelled = true; };
  }, [editStagedPlot?.id]);

  // ── useEffect: Fetch apartment stacks when staged plot changes ──
  useEffect(() => {
    setEditSelectedSpaceNumber('');
    if (!editStagedPlot || editStagedPlot.lot_view !== 'apartment') {
      setEditPlotStacks([]);
      return;
    }
    let cancelled = false;
    window.axios
      .get(`/api/plots/${editStagedPlot.id}/stacks`)
      .then((res) => {
        if (cancelled) return;
        const rows: PlotStack[] = res.data?.data ?? [];
        setEditPlotStacks(rows);
      })
      .catch(() => {
        if (!cancelled) setEditPlotStacks([]);
      });
    return () => { cancelled = true; };
  }, [editStagedPlot?.id, editStagedPlot?.lot_view, editStagedPlot?.lot_type]);

  // ── useEffect: Auto-populate old deceased from plot records for renewal ──
  useEffect(() => {
    if (editContractType === 'renewal') {
      const names = (editStagedPlot?.occupants?.filter(o => o.label !== 'Available').map(o => o.label) ?? []);
      if (names.length > 0) {
        setEditDeceasedNameOld(names.join(', '));
      }
      if (latestDeathOnPlot) {
        setEditDiedOnOld(latestDeathOnPlot);
      }
    } else {
      setEditDeceasedNameOld('');
      setEditDiedOnOld('');
    }
  }, [editContractType, editStagedPlot, latestDeathOnPlot]);

  // ── Submit handler ──
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const res = await window.axios.put(`/api/contracts/${initialContract.id}`, {
        plot_id: editStagedPlot?.id || null,
        space_number: editSelectedSpaceNumber || null,
        contract_type: editContractType,
        ordinance_period: editOrdinancePeriod || null,
        lot_type: editLotType || null,
        lot_view: editLotView || null,
        lot_area: editLotArea ? parseFloat(editLotArea) : null,
        dimension: editDimension || null,
        lot_count: editLotType === 'family' ? editLotCount : 1,
        location: editLocation || null,
        deceased_name_new:
          editDeceasedLastName || editDeceasedFirstName ? null : editDeceasedNameNew || null,
        deceased_first_name: editDeceasedFirstName || null,
        deceased_last_name: editDeceasedLastName || null,
        deceased_middle_initial: editDeceasedMiddleInitial || null,
        deceased_gender: editDeceasedGender || null,
        deceased_name_old:
          editContractType === 'renewal' && plotHasDeceasedRecord ? editDeceasedNameOld || null : null,
        died_on_new: editDiedOnNew || null,
        died_on_old:
          editContractType === 'renewal' && plotHasDeceasedRecord ? editDiedOnOld || null : null,
        born_on_new: editBornOnNew || null,
        commencement_date: editCommencementDate || null,
        expiration_date: editExpirationDate || null,
        total_amount: parseFloat(editTotalAmount),
        amount_paid: parseFloat(editAmountPaid) || 0,
        af_51_number: editAf51Number || null,
        af_51_date: editAf51Date || null,
        prepared_by: editPreparerChoice !== '__manual__' ? editPreparerChoice : null,
        prepared_by_name: editPreparerName.trim() || null,
        prepared_by_title: editPreparerTitle || null,
        or_number: editOrNumber || null,
        date_paid: editDatePaid || null,
      });

      if (res.data?.success) {
        showToast('success', 'Contract updated successfully.');
        router.visit('/rcc/contracts');
      }
    } catch (err) {
      console.error('Error updating contract:', err);
      const axiosErr = err as { response?: { data?: { error?: string; code?: string } } };
      if (axiosErr.response?.data?.code === 'PLOT_UNAVAILABLE') {
        showToast(
          'error',
          axiosErr.response.data.error ?? 'That plot is no longer available. Please select another plot.',
        );
        setEditStagedPlot(null);
      } else if (axiosErr.response?.data?.error) {
        showToast('error', axiosErr.response.data.error);
      } else {
        showToast('error', 'Failed to update the contract. Please try again.');
      }
    }
  };

  return (
    <>
      <div className="w-full px-4 py-6">
        {/* ── Page header ── */}
        <div className="border-b border-slate-200 pb-4 mb-5">
          <a
            href="/rcc/contracts"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-700 mb-3"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Contracts
          </a>
          <div className="flex items-end justify-between gap-4">
            <div>
              <h1 className="font-heading text-xl font-bold tracking-tight text-slate-900 italic sm:text-2xl">
                Edit Contract Deed
              </h1>
              <p className="mt-1 text-[11px] text-slate-400 font-medium">
                {initialContract.contract_number || initialContract.id} — update the deed fields and save changes.
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-[10px] font-bold tracking-widest text-slate-500 uppercase">
              {initialContract.status}
            </span>
            {initialContract.import_batch_id && (
              <button
                type="button"
                onClick={() => setIsEditing(!isEditing)}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase border transition-colors cursor-pointer ${
                  isEditing
                    ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {isEditing ? <Eye className="w-3 h-3" /> : <Pencil className="w-3 h-3" />}
                {isEditing ? 'View Mode' : 'Edit'}
              </button>
            )}
          </div>
        </div>

        {/* ── Two-column layout ── */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* ── Form ── */}
          <div className="min-w-0">
            <form onSubmit={handleSubmit} className={`space-y-4 text-xs font-semibold ${!isEditing ? 'pointer-events-none opacity-70' : ''}`}>
              {/* ── SECTION 1: Informant / Lessee ── */}
              <ContractFormSection title="Informant / Lessee" description="Client details and current plot assignment">
                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-emerald-700">
                      {initialContract.contract_number || initialContract.id}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                        CONTRACT_STATUS_BADGE[initialContract.status]?.className ??
                        'bg-slate-100 text-slate-600 border-slate-300'
                      }`}
                    >
                      {CONTRACT_STATUS_BADGE[initialContract.status]?.label ?? initialContract.status}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    Lessee:{' '}
                    <span className="font-bold text-slate-900">
                      {initialContract.client?.full_name || 'N/A'}
                    </span>
                    {initialContract.client?.address ? ` — ${initialContract.client.address}` : ''}
                  </div>
                  {initialContract.client?.contact_number && (
                    <div className="text-slate-500 flex items-center gap-2">
                      <Phone className="w-3 h-3" />
                      {initialContract.client.contact_number}
                      {initialContract.client?.email && (
                        <>
                          <Mail className="w-3 h-3 ml-2" />
                          {initialContract.client.email}
                        </>
                      )}
                    </div>
                  )}
                  <div className="text-slate-600 flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">
                      Plot:{' '}
                      {editStagedPlot ? (
                        <span className="font-bold text-emerald-800">
                          #{editStagedPlot.plot_number} (Sec {editStagedPlot.section})
                          {Number(editStagedPlot.ordinance_price ?? editStagedPlot.price ?? 0) > 0 && (
                            <> · {peso(Number(editStagedPlot.ordinance_price ?? editStagedPlot.price))}</>
                          )}
                        </span>
                      ) : (
                        <span className="italic text-slate-400">No plot assigned</span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectingPlot((v) => !v)}
                      className={`shrink-0 flex items-center gap-1 text-white font-bold px-2.5 py-1 rounded-lg text-[10px] transition-colors cursor-pointer ${
                        selectingPlot
                          ? 'bg-amber-600 hover:bg-amber-500'
                          : 'bg-emerald-700 hover:bg-emerald-800'
                      }`}
                    >
                      <MapPin className="w-3 h-3" />
                      {selectingPlot ? 'Done Selecting' : editStagedPlot ? 'Change Plot' : 'Select Plot'}
                    </button>
                  </div>
                </div>
              </ContractFormSection>

              {/* ── SECTION 2: Plots ── */}
              <ContractFormSection title="Plots" description="Location, plot selection, lot type, ordinance, and auto-computed price">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Plot Location *</label>
                  <select
                    value={selectedMapId}
                    onChange={(e) => setSelectedMapId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 cursor-pointer focus:outline-none focus:border-emerald-600 mb-2"
                  >
                    {cemeteryMaps.length === 0 && <option value="">No cemetery maps available</option>}
                    {cemeteryMaps.map((m) => (
                      <option key={m.id} value={m.cemetery_id || m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>

                  <div className="relative mb-2">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={plotSearch}
                      onChange={(e) => setPlotSearch(e.target.value)}
                      placeholder="Search plot no., informant, or deceased name…"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3.5 py-2 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  {selectingPlot && (
                    <div className="mb-2 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                      <p className="text-[10px] font-bold text-amber-800">
                        Plot selection active — click an available (green) lot on the map to reassign.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSelectingPlot(false)}
                        className="shrink-0 bg-amber-600 hover:bg-amber-500 text-white font-bold px-2.5 py-1 rounded-lg text-[10px] cursor-pointer"
                      >
                        Done
                      </button>
                    </div>
                  )}

                  {plots.length > 0 && (
                    <Suspense fallback={<div className="bg-slate-100 rounded-xl h-[260px] animate-pulse" />}>
                      <MiniCemeteryMap
                        plots={mapSelectablePlots}
                        contextPlots={mapContextPlots}
                        selectedPlotId={editStagedPlot?.id ?? initialContract.plot_id ?? undefined}
                        onSelectPlot={
                          selectingPlot
                            ? (id) => {
                                const picked = mapSelectablePlots.find((p) => p.id === id);
                                if (picked) handleConfirmEditPlotSelection(picked);
                              }
                            : undefined
                        }
                        infoPopup
                        fitTrigger={selectedMapId}
                        height="260px"
                        selectedPlotStacks={editPlotStacks}
                        onSelectStack={(st) =>
                          setEditSelectedSpaceNumber((prev) =>
                            prev === st.space_number ? '' : st.space_number,
                          )
                        }
                        selectedSpaceNumber={editSelectedSpaceNumber}
                        cemeteryId={selectedMapId || plots[0]?.cemetery_id}
                      />
                    </Suspense>
                  )}
                  {plotSearch.trim() !== '' && (
                    <p className="mt-1.5 text-[9px] text-slate-400 font-medium">
                      {mapSelectablePlots.length} available / {mapContextPlots.length} other lot(s) match &quot;{plotSearch.trim()}&quot;.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Plot Type</label>
                    <select
                      value={editLotView}
                      onChange={(e) =>
                        setEditLotView(e.target.value as 'single' | 'apartment' | 'ground' | '')
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 cursor-pointer focus:outline-none"
                    >
                      <option value="">Not Set</option>
                      <option value="single">Single</option>
                      <option value="apartment">Apartment</option>
                      <option value="ground">Ground</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Ordinance Selection</label>
                    <select
                      value={editOrdinancePeriod}
                      onChange={(e) => {
                        const period = e.target.value;
                        setEditOrdinancePeriod(period);
                        recalcEditRental(
                          editLotType || 'individual',
                          period,
                          editPlotWidthM,
                          editPlotHeightM,
                          editStagedPlot,
                        );
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 cursor-pointer focus:outline-none"
                    >
                      <option value="">Active ordinance (default)</option>
                      {ordinanceOptions.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Lot Type</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setEditLotType('individual');
                        setEditLotCount(1);
                        recalcEditRental('individual', editOrdinancePeriod, '', '', editStagedPlot);
                      }}
                      className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${
                        editLotType !== 'family'
                          ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-600'
                      }`}
                    >
                      [ {editLotType !== 'family' ? 'X' : '  '} ] Individual (fixed 1 slot)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditLotType('family');
                        recalcEditRental(
                          'family',
                          editOrdinancePeriod,
                          editPlotWidthM,
                          editPlotHeightM,
                          editStagedPlot,
                        );
                      }}
                      className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${
                        editLotType === 'family'
                          ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-600'
                      }`}
                    >
                      [ {editLotType === 'family' ? 'X' : '  '} ] Family
                    </button>
                  </div>

                  {editLotType === 'family' && (
                    <div className="mt-2 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                        Plot Size — Height × Width (m)
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={editPlotHeightM}
                          onChange={(e) => {
                            setEditPlotHeightM(e.target.value);
                            recalcEditRental(
                              'family',
                              editOrdinancePeriod,
                              editPlotWidthM,
                              e.target.value,
                              editStagedPlot,
                            );
                          }}
                          placeholder="Height (m)"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none"
                        />
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={editPlotWidthM}
                          onChange={(e) => {
                            setEditPlotWidthM(e.target.value);
                            recalcEditRental(
                              'family',
                              editOrdinancePeriod,
                              e.target.value,
                              editPlotHeightM,
                              editStagedPlot,
                            );
                          }}
                          placeholder="Width (m)"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none"
                        />
                      </div>
                      {(parseFloat(editPlotHeightM) || 0) > 0 && (parseFloat(editPlotWidthM) || 0) > 0 && (
                        <p className="text-[9px] text-slate-400 font-medium">
                          {(
                            (parseFloat(editPlotHeightM) || 0) * (parseFloat(editPlotWidthM) || 0)
                          ).toFixed(2)}{' '}
                          sq m × 10 yrs × {peso(rateRowForPeriod(familyRates, editOrdinancePeriod)?.annual ?? familyLotRate)}/sq m/yr (ordinance)
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-bold text-slate-600">Total Price (auto-computed)</span>
                  <span className="text-base font-heading font-bold text-emerald-800">
                    {peso(parseFloat(editTotalAmount) || 0)}
                  </span>
                </div>
              </ContractFormSection>

              {/* ── SECTION 3: Contract Type ── */}
              <ContractFormSection title="Contract Type" description="New or renewal designation">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setEditContractType('new')}
                    className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${
                      editContractType === 'new'
                        ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-600'
                    }`}
                  >
                    [ {editContractType === 'new' ? 'X' : '  '} ] New
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditContractType('renewal')}
                    className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${
                      editContractType === 'renewal'
                        ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-600'
                    }`}
                  >
                    [ {editContractType === 'renewal' ? 'X' : '  '} ] Renewal
                  </button>
                </div>
                {editContractType === 'new' && (
                  <p className="text-[9px] text-slate-400 font-medium">
                    New contract — update the new deceased details below. Previous records on the lot are shown read-only.
                  </p>
                )}
                {editContractType === 'renewal' && (
                  <p className="text-[9px] text-slate-400 font-medium">
                    {plotHasDeceasedRecord
                      ? 'Renewal — previous deceased records on this lot are shown read-only below.'
                      : 'Renewal — no previous deceased data on record for this plot yet.'}
                  </p>
                )}
              </ContractFormSection>

              {/* ── SECTION 4: Deceased Record ── */}
              <ContractFormSection title="Deceased Record" description="Details of the deceased interred or previously on the lot">
                {/* NEW DECEASED — always visible, editable */}
                <p className="text-[9px] font-bold text-emerald-700 uppercase tracking-wider mb-1.5">
                  New Deceased
                </p>
                <div className="grid grid-cols-4 gap-3 mb-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Last Name</label>
                    <input
                      type="text"
                      value={editDeceasedLastName}
                      onChange={(e) => setEditDeceasedLastName(e.target.value)}
                      placeholder="Last name"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">First Name</label>
                    <input
                      type="text"
                      value={editDeceasedFirstName}
                      onChange={(e) => setEditDeceasedFirstName(e.target.value)}
                      placeholder="First name"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Middle Initial</label>
                    <input
                      type="text"
                      value={editDeceasedMiddleInitial}
                      onChange={(e) => setEditDeceasedMiddleInitial(e.target.value)}
                      placeholder="M.I."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Gender</label>
                    <select
                      value={editDeceasedGender}
                      onChange={(e) => setEditDeceasedGender(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    >
                      <option value="">Select</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 mb-4">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Date of Birth</label>
                    <input
                      type="date"
                      value={editBornOnNew}
                      onChange={(e) => setEditBornOnNew(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Died</label>
                    <input
                      type="date"
                      value={editDiedOnNew}
                      onChange={(e) => setEditDiedOnNew(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                </div>

                {/* OLD DECEASED — always visible, read-only from plot records */}
                <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Previously Interred on This Plot
                </p>
                {editOldDeceasedRecords.length > 0 ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden mb-4">
                    <div className="grid grid-cols-3 gap-3 px-3 py-1.5 bg-slate-100 text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                      <span>Name</span>
                      <span>Date of Birth</span>
                      <span>Date Died</span>
                    </div>
                    {editOldDeceasedRecords.map((rec, i) => (
                      <div
                        key={i}
                        className="grid grid-cols-3 gap-3 px-3 py-2 border-t border-slate-100 text-[11px] text-slate-700"
                      >
                        <span className="font-semibold">{rec.name || '—'}</span>
                        <span>
                          {rec.date_of_birth
                            ? new Date(rec.date_of_birth).toLocaleDateString('en-PH', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })
                            : '—'}
                        </span>
                        <span>
                          {rec.date_died
                            ? new Date(rec.date_died).toLocaleDateString('en-PH', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })
                            : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-400 italic mb-4">
                    No previous deceased records found for this plot.
                  </p>
                )}
              </ContractFormSection>

              {/* ── SECTION 5: Term of Contract ── */}
              <ContractFormSection title="Term of Contract" description="OR reference, rental period, and payment">
                {/* Row 1: OR + Date Paid */}
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">OR No.</label>
                    <input
                      type="text"
                      value={editOrNumber}
                      onChange={(e) => setEditOrNumber(e.target.value)}
                      placeholder={
                        latestContractPayment(initialContract.id)?.receipt_number ?? 'e.g. OR-2026-00001'
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 font-mono focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Paid</label>
                    <input
                      type="date"
                      value={editDatePaid}
                      onChange={(e) => setEditDatePaid(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Row 2: Term dates */}
                <div className="grid grid-cols-3 gap-3 mb-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Commence Date</label>
                    <input
                      type="date"
                      value={editCommencementDate}
                      onChange={(e) => {
                        const v = e.target.value;
                        setEditCommencementDate(v);
                        setEditExpirationDate(computeExpiration(v, editAmountPaid, editTotalAmount));
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Due Date (auto)</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {editExpirationDate ? (
                        new Date(editExpirationDate).toLocaleDateString('en-PH', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      ) : (
                        <span className="text-slate-400 font-normal">—</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Term Status</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {(() => {
                        const s = computeTermStatusFromDates(editExpirationDate);
                        if (!s) return <span className="text-slate-400 font-normal">—</span>;
                        const colors: Record<string, string> = {
                          Active: 'text-emerald-700',
                          'Expiring Soon': 'text-amber-600',
                          Expired: 'text-rose-600',
                        };
                        return <span className={colors[s] ?? ''}>{s}</span>;
                      })()}
                    </div>
                  </div>
                </div>

                {/* Row 3: Payment */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Rental Price (₱)</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800">
                      {peso(parseFloat(editTotalAmount) || 0)}
                      <span className="ml-1.5 text-[9px] font-medium text-slate-400">from Total Price</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Amount Paid (₱)</label>
                    <input
                      type="number"
                      min={0}
                      value={editAmountPaid}
                      onChange={(e) => {
                        const v = e.target.value;
                        setEditAmountPaid(v);
                        setEditExpirationDate(computeExpiration(editCommencementDate, v, editTotalAmount));
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5"
                    />
                    <p className="text-[9px] text-slate-400 font-medium">
                      Balance{' '}
                      {peso(
                        Math.max(
                          0,
                          (parseFloat(editTotalAmount) || 0) - (parseFloat(editAmountPaid) || 0),
                        ),
                      )}
                    </p>
                  </div>
                </div>
              </ContractFormSection>

              {/* ── SECTION 6: RCC Details ── */}
              <ContractFormSection title="RCC Details" description="Preparer and collection information">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      Preparer — Staff
                    </label>
                    <select
                      value={editPreparerChoice}
                      onChange={(e) => {
                        setEditPreparerChoice(e.target.value);
                        if (e.target.value !== '__manual__') {
                          const staff = rccStaff.find((s) => s.id === e.target.value);
                          setEditPreparerName(staff?.name ?? '');
                          setEditPreparerTitle(staff?.title ?? '');
                        } else {
                          setEditPreparerName('');
                          setEditPreparerTitle('');
                        }
                      }}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 cursor-pointer focus:outline-none"
                    >
                      <option value="__manual__">Other (type manually)</option>
                      {rccStaff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Preparer Name</label>
                    <input
                      type="text"
                      value={
                        editPreparerChoice === '__manual__'
                          ? editPreparerName
                          : (rccStaff.find((s) => s.id === editPreparerChoice)?.name ?? editPreparerName)
                      }
                      onChange={(e) => setEditPreparerName(e.target.value)}
                      placeholder="Cashier / RCC name"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 mt-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Title</label>
                    <input
                      type="text"
                      value={
                        editPreparerChoice === '__manual__'
                          ? editPreparerTitle
                          : (rccStaff.find((s) => s.id === editPreparerChoice)?.title ?? editPreparerTitle)
                      }
                      onChange={(e) => setEditPreparerTitle(e.target.value)}
                      placeholder="Position / Title"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none"
                    />
                  </div>
                </div>
              </ContractFormSection>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => router.visit('/rcc/contracts')}
                  className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-center"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!isEditing}
                  className="flex-1 bg-amber-600 hover:bg-amber-500 text-white font-bold py-2.5 rounded-xl shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>

          {/* ── Sticky summary sidebar ── */}
          <aside className="flex flex-col gap-4 lg:sticky lg:top-6">
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
              <header className="border-b border-slate-100 px-5 py-4">
                <h2 className="text-sm font-bold tracking-tight text-slate-900">Contract Summary</h2>
                <p className="mt-0.5 text-[11px] font-medium text-slate-400">
                  {initialContract.contract_number || initialContract.id} · edits live
                </p>
              </header>

              <dl className="flex flex-col gap-3 px-5 py-4 text-xs">
                <SummaryRow
                  icon={<span className="text-slate-400">👤</span>}
                  label="Client"
                  value={initialContract.client?.full_name || '—'}
                />
                <SummaryRow
                  icon={<MapPin className="h-3.5 w-3.5" />}
                  label="Plot"
                  value={
                    editStagedPlot
                      ? `#${editStagedPlot.plot_number} (Sec ${editStagedPlot.section})`
                      : '—'
                  }
                />
                <SummaryRow
                  icon={<CalendarDays className="h-3.5 w-3.5" />}
                  label="Period"
                  value={
                    editCommencementDate && editExpirationDate
                      ? `${editCommencementDate} → ${editExpirationDate}`
                      : '—'
                  }
                />
                <SummaryRow
                  icon={<Wallet className="h-3.5 w-3.5" />}
                  label="Payment"
                  value={`${peso(parseFloat(editAmountPaid) || 0)} paid`}
                />
              </dl>

              {/* ── Fee breakdown ── */}
              <div className="border-t border-slate-100 px-5 py-4">
                <h3 className="mb-2 text-[11px] font-bold tracking-wide text-slate-400 uppercase">
                  <Landmark className="mr-1 inline h-3 w-3" /> Fee Breakdown
                </h3>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-[11px] font-medium">
                    <span className="min-w-0 text-slate-500">Total contract price</span>
                    <span className="shrink-0 font-bold text-slate-900">
                      {peso(parseFloat(editTotalAmount) || 0)}
                    </span>
                  </div>
                  {(initialContract.additional_fees_total ?? 0) > 0 && (
                    <div className="flex items-baseline justify-between gap-3 text-[11px] font-medium">
                      <span className="min-w-0 text-amber-600">Additional fees</span>
                      <span className="shrink-0 font-bold text-amber-700">
                        + {peso(initialContract.additional_fees_total ?? 0)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between gap-3 text-[11px] font-medium">
                    <span className="min-w-0 text-slate-500">Amount paid</span>
                    <span className="shrink-0 font-bold text-emerald-700">
                      {peso(parseFloat(editAmountPaid) || 0)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 text-[11px] font-medium">
                    <span className="min-w-0 text-slate-500">Balance</span>
                    <span className="shrink-0 font-bold text-rose-600">
                      {peso(
                        Math.max(
                          0,
                          (parseFloat(editTotalAmount) || 0) + (initialContract.additional_fees_total || 0) - (parseFloat(editAmountPaid) || 0),
                        ),
                      )}
                    </span>
                  </div>
                </div>
                <div className="mt-3 flex items-baseline justify-between border-t border-dashed border-slate-200 pt-3">
                  <span className="text-xs font-bold text-slate-900">Remaining balance</span>
                  <span className="text-base font-black tracking-tight text-slate-900">
                    {peso(
                      Math.max(
                        0,
                        (parseFloat(editTotalAmount) || 0) + (initialContract.additional_fees_total || 0) - (parseFloat(editAmountPaid) || 0),
                      ),
                    )}
                  </span>
                </div>
              </div>

              {/* ── Preparer ── */}
              {(editPreparerChoice !== '__manual__' ? editPreparerName : editPreparerName) && (
                <div className="border-t border-slate-100 px-5 py-3">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Prepared by</p>
                  <p className="mt-0.5 text-xs font-bold text-slate-800">
                    {editPreparerChoice !== '__manual__'
                      ? (rccStaff.find((s) => s.id === editPreparerChoice)?.name ?? editPreparerName)
                      : editPreparerName}
                  </p>
                  {(editPreparerChoice !== '__manual__'
                    ? (rccStaff.find((s) => s.id === editPreparerChoice)?.title ?? editPreparerTitle)
                    : editPreparerTitle) && (
                    <p className="text-[10px] text-slate-500">
                      {editPreparerChoice !== '__manual__'
                        ? (rccStaff.find((s) => s.id === editPreparerChoice)?.title ?? editPreparerTitle)
                        : editPreparerTitle}
                    </p>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>

      {/* ── Toast ── */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-[100] px-4 py-3 rounded-xl shadow-lg text-xs font-bold text-white ${
            toast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'
          }`}
        >
          <div className="flex items-center gap-2">
            <span>{toast.message}</span>
            <button onClick={() => setToast(null)} className="ml-2 opacity-70 hover:opacity-100 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function SummaryRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="flex shrink-0 items-center gap-1.5 font-bold text-slate-500">
        {icon}
        {label}
      </dt>
      <dd className="min-w-0 text-right">
        <span className="truncate font-bold text-slate-900 block">{value}</span>
      </dd>
    </div>
  );
}
