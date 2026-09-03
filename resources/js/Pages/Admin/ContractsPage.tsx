import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Plus,
  Printer,
  CreditCard,
  Eye,
  CheckCircle2,
  Search,
  Edit,
  Trash2,
  Download,
  Upload,
  FileSpreadsheet,
  AlertTriangle,
  X,
  User,
  MapPin,
  Calendar,
  Layers,
  ChevronDown,
  Check,
  BadgeCheck,
  Phone,
  Mail,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { usePage } from '@inertiajs/react';
import { Client, Contract, Inquiry, Payment, Plot } from '@/types';
import AdminLayout from '@/Layouts/AdminLayout';
import CemeteryLotRentalContract from '@/Components/Admin/CemeteryLotRentalContract';
import type { PlotStack } from '@/Components/Admin/MiniCemeteryMap';
import PlotPickerModal from '@/Components/Admin/PlotPickerModal';

const MiniCemeteryMap = React.lazy(() => import('@/Components/Admin/MiniCemeteryMap'));
import { ContractFormSection } from '@/Components/Admin/ContractFormSection';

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

const TERM_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  expiring_soon: { label: 'Expiring Soon', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
  expired: { label: 'Expired', className: 'bg-rose-50 text-rose-700 border border-rose-200' },
  renewed: { label: 'Renewed', className: 'bg-blue-50 text-blue-700 border border-blue-200' },
};

interface OrdinanceRateRow {
    max_year: number | null;
    start_year?: number | null;
    annual: number;
    decade?: number | null;
    label?: string;
}

/** Rate row for a contract's ordinance period (pre_2002/2002_2013/2013_present). */
const rateRowForPeriod = (rows: OrdinanceRateRow[], period: string): OrdinanceRateRow | undefined => {
    const targetMax = period === 'pre_2002' ? 2001 : period === '2002_2013' ? 2013 : null;
    return rows.find((r) => r.max_year === targetMax) ?? rows.find((r) => r.max_year === null);
};

export default function ContractsPage() {
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [plots, setPlots] = useState<Plot[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter State
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Modals
  const [selectedContract, setSelectedContract] = useState<Contract | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingContract, setEditingContract] = useState<Contract | null>(null);
  const [deletingContractId, setDeletingContractId] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [viewingInquiry, setViewingInquiry] = useState<Inquiry | null>(null);
  const [viewingContract, setViewingContract] = useState<Contract | null>(null);

  // Normalize API ISO date strings (e.g. "2026-10-02T00:00:00.000000Z") to
  // the YYYY-MM-DD format required by <input type="date">.
  const toDateInput = (value?: string): string => (value ? String(value).split('T')[0] : '');

  // Add Form State
  const [contractNumber, setContractNumber] = useState('');
  const [plotId, setPlotId] = useState('');
  const [stagedPlot, setStagedPlot] = useState<Plot | null>(null);
  const [showPlotPicker, setShowPlotPicker] = useState(false);
  const [contractType, setContractType] = useState('new');
  const [totalAmount, setTotalAmount] = useState('2000');
  const [amountPaid, setAmountPaid] = useState('0');
  const [paymentType, setPaymentType] = useState('cash');
  const [deathCertificateNumber, setDeathCertificateNumber] = useState('');
  const [lotCount, setLotCount] = useState(1);
  const [location, setLocation] = useState('');
  const [deceasedNameNew, setDeceasedNameNew] = useState('');
  const [deceasedFirstName, setDeceasedFirstName] = useState('');
  const [deceasedLastName, setDeceasedLastName] = useState('');
  const [deceasedMiddleInitial, setDeceasedMiddleInitial] = useState('');
  const [deceasedGender, setDeceasedGender] = useState('');
  const [deceasedNameOld, setDeceasedNameOld] = useState('');
  const [diedOnNew, setDiedOnNew] = useState('');
  const [diedOnOld, setDiedOnOld] = useState('');
  const [bornOnNew, setBornOnNew] = useState('');
  const [oldDeceasedRecords, setOldDeceasedRecords] = useState<{ name: string; date_of_birth: string; date_died: string }[]>([]);
  const [commencementDate, setCommencementDate] = useState('');
  const [expirationDate, setExpirationDate] = useState('');
  const [orNumber, setOrNumber] = useState('');
  const [datePaid, setDatePaid] = useState('');
  const [collectedBy, setCollectedBy] = useState('');
  const [newLotFee, setNewLotFee] = useState(2000);

  // Informant / Lessee State (matching public inquiry fields)
  const [newClientLastName, setNewClientLastName] = useState('');
  const [newClientFirstName, setNewClientFirstName] = useState('');
  const [newClientMiddleInitial, setNewClientMiddleInitial] = useState('');
  const [newClientGender, setNewClientGender] = useState('');
  const [newClientContactNumbers, setNewClientContactNumbers] = useState<string[]>(['']);
  const [newClientEmails, setNewClientEmails] = useState<string[]>(['']);
  const [newClientAddressNo, setNewClientAddressNo] = useState('');
  const [newClientStreet, setNewClientStreet] = useState('');
  const [newClientBarangay, setNewClientBarangay] = useState('');
  const [newClientTown, setNewClientTown] = useState('Solano');

  const addClientContactNumber = () => {
    if (newClientContactNumbers.length >= 3) return;
    setNewClientContactNumbers((prev) => [...prev, '']);
  };
  const removeClientContactNumber = (index: number) => {
    setNewClientContactNumbers((prev) => prev.filter((_, i) => i !== index));
  };
  const updateClientContactNumber = (index: number, value: string) => {
    setNewClientContactNumbers((prev) => prev.map((c, i) => (i === index ? value : c)));
  };
  const addClientEmail = () => {
    if (newClientEmails.length >= 3) return;
    setNewClientEmails((prev) => [...prev, '']);
  };
  const removeClientEmail = (index: number) => {
    setNewClientEmails((prev) => prev.filter((_, i) => i !== index));
  };
  const updateClientEmail = (index: number, value: string) => {
    setNewClientEmails((prev) => prev.map((e, i) => (i === index ? value : e)));
  };

  // Edit Form State
  const [editContractType, setEditContractType] = useState('new');
  const [editTotalAmount, setEditTotalAmount] = useState('');
  const [editAmountPaid, setEditAmountPaid] = useState('');
  const [editOrNumber, setEditOrNumber] = useState('');
  const [editDatePaid, setEditDatePaid] = useState('');
  const [editPlotWidthM, setEditPlotWidthM] = useState('');
  const [editPlotHeightM, setEditPlotHeightM] = useState('');
  const [familyLotRate, setFamilyLotRate] = useState(80);
  const [individualRates, setIndividualRates] = useState<OrdinanceRateRow[]>([]);
  const [familyRates, setFamilyRates] = useState<OrdinanceRateRow[]>([]);
  const [cemeteryMaps, setCemeteryMaps] = useState<{ id: string; name: string }[]>([]);
  const [selectedMapId, setSelectedMapId] = useState('');
  const [editLotView, setEditLotView] = useState<'single' | 'apartment' | 'ground' | ''>('');
  const [latestDeathOnPlot, setLatestDeathOnPlot] = useState('');
  const [rccStaff, setRccStaff] = useState<{ id: string; name: string; title: string | null }[]>([]);
  const [editPreparerChoice, setEditPreparerChoice] = useState('__manual__');
  const [editPreparerName, setEditPreparerName] = useState('');
  const [editPreparerTitle, setEditPreparerTitle] = useState('');
  const [editLotCount, setEditLotCount] = useState(1);
  const [editLocation, setEditLocation] = useState('');
  const [editDeceasedNameNew, setEditDeceasedNameNew] = useState('');
  const [editDeceasedFirstName, setEditDeceasedFirstName] = useState('');
  const [editDeceasedLastName, setEditDeceasedLastName] = useState('');
  const [editDeceasedMiddleInitial, setEditDeceasedMiddleInitial] = useState('');
  const [editDeceasedGender, setEditDeceasedGender] = useState('');
  const [editDeceasedNameOld, setEditDeceasedNameOld] = useState('');
  const [editDiedOnNew, setEditDiedOnNew] = useState('');
  const [editDiedOnOld, setEditDiedOnOld] = useState('');
  const [editBornOnNew, setEditBornOnNew] = useState('');
  const [editOldDeceasedRecords, setEditOldDeceasedRecords] = useState<{ name: string; date_of_birth: string; date_died: string }[]>([]);
  const [editCommencementDate, setEditCommencementDate] = useState('');
  const [editExpirationDate, setEditExpirationDate] = useState('');
  const [editStagedPlot, setEditStagedPlot] = useState<Plot | null>(null);
  const [selectingPlot, setSelectingPlot] = useState(false);
  const [plotSearch, setPlotSearch] = useState('');
  const [contractPayments, setContractPayments] = useState<Payment[]>([]);

  // Import State
  const [importPreview, setImportPreview] = useState<any[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [importLoading, setImportLoading] = useState(false);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const [showRccDetails, setShowRccDetails] = useState(false);

  const [ordinancePeriod, setOrdinancePeriod] = useState('');
  const [lotType, setLotType] = useState('');
  const [lotView, setLotView] = useState<'single' | 'apartment' | 'ground' | ''>('');
  const [plotHeightM, setPlotHeightM] = useState('');
  const [plotWidthM, setPlotWidthM] = useState('');
  const [lotArea, setLotArea] = useState('');
  const [dimension, setDimension] = useState('');
  const [af51Number, setAf51Number] = useState('');
  const [af51Date, setAf51Date] = useState('');
  const [installments, setInstallments] = useState(12);
  const [preparerChoice, setPreparerChoice] = useState('__manual__');
  const [preparerName, setPreparerName] = useState('');
  const [preparerTitle, setPreparerTitle] = useState('');

  // Apartment stacks for the selected plot in the walk-in modal
  const [selectedPlotStacks, setSelectedPlotStacks] = useState<PlotStack[]>([]);
  const [selectedSpaceNumber, setSelectedSpaceNumber] = useState<string>('');
  const [editPlotStacks, setEditPlotStacks] = useState<PlotStack[]>([]);
  const [editSelectedSpaceNumber, setEditSelectedSpaceNumber] = useState<string>('');

  const [editOrdinancePeriod, setEditOrdinancePeriod] = useState('');
  const [editLotType, setEditLotType] = useState('');
  const [editLotArea, setEditLotArea] = useState('');
  const [editDimension, setEditDimension] = useState('');
  const [editAf51Number, setEditAf51Number] = useState('');
  const [editAf51Date, setEditAf51Date] = useState('');

  // Read-only payment context for the edit form: OR number / date paid are
  // populated from validated payments (ETRACS flow), never typed by RCC here.
  const latestContractPayment = (contractId: string): Payment | undefined => {
    return contractPayments
      .filter((p) => p.contract_id === contractId)
      .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0];
  };

  const fetchRccStaff = async () => {
    try {
      const res = await window.axios.get('/api/users/rcc-staff');
      if (res.data?.success && Array.isArray(res.data.data)) {
        setRccStaff(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching RCC staff:', err);
    }
  };

  const fetchContractPayments = async (contractId: string) => {
    try {
      const res = await window.axios.get('/api/payments');
      if (res.data?.success && Array.isArray(res.data.data)) {
        setContractPayments(res.data.data.filter((p: Payment) => p.contract_id === contractId));
      }
    } catch (err) {
      console.error('Error fetching contract payments:', err);
      setContractPayments([]);
    }
  };

  // Latest recorded death date on file for a plot (renewals surface it as
  // "Died On — Old").
  const fetchPlotDeathDate = async (plotId?: string | null) => {
    if (!plotId) {
      setLatestDeathOnPlot('');
      return;
    }
    try {
      const res = await window.axios.get(`/api/inquiries/by-plot/${plotId}`);
      if (res.data?.success && Array.isArray(res.data.data)) {
        const dates = (res.data.data as Array<{ deceased_date_of_death?: string }>)
          .map((inq) => inq.deceased_date_of_death)
          .filter(Boolean)
          .sort();
        setLatestDeathOnPlot(dates[dates.length - 1] ?? '');
        return;
      }
      setLatestDeathOnPlot('');
    } catch (err) {
      console.error('Error fetching inquiry death dates:', err);
      setLatestDeathOnPlot('');
    }
  };

  const fetchContracts = async () => {
    setLoading(true);
    try {
      const res = await window.axios.get('/api/contracts');
      if (res.data?.success) {
        setContracts(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching contracts:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchInquiries = async () => {
    try {
      const res = await window.axios.get('/api/inquiries');
      if (res.data?.success) {
        setInquiries(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching inquiries:', err);
    }
  };

  const fetchClientsAndPlots = async () => {
    try {
      const [clientsRes, plotsRes] = await Promise.all([
        window.axios.get('/api/clients'),
        window.axios.get('/api/plots'),
      ]);

      if (clientsRes.data?.success) {
        setClients(clientsRes.data.data);
      }

      if (plotsRes.data?.success) {
        // Reference list (edit-modal map highlight). New contracts pick a plot
        // through the PlotPickerModal — no implicit default selection.
        setPlots(plotsRes.data.data);
      }
    } catch (err) {
      console.error('Error fetching auxiliary data:', err);
    }
  };

  const fetchOrdinanceFee = async () => {
    try {
      const res = await window.axios.get('/api/ordinance');
      if (res.data?.success) {
        if (res.data.data?.new_lot_fee != null) {
          setNewLotFee(Number(res.data.data.new_lot_fee));
        }
        if (res.data.data?.family_lot_rate_per_sqm != null) {
          setFamilyLotRate(Number(res.data.data.family_lot_rate_per_sqm));
        }
        if (Array.isArray(res.data.data?.individual_rates)) {
          setIndividualRates(res.data.data.individual_rates);
        }
        if (Array.isArray(res.data.data?.family_rates)) {
          setFamilyRates(res.data.data.family_rates);
        }
      }
    } catch (err) {
      console.error('Error fetching ordinance fee:', err);
    }
  };

  const fetchCemeteryMaps = async () => {
    try {
      const res = await window.axios.get('/api/inquirer/cemeteries');
      if (res.data?.success && Array.isArray(res.data.data)) {
        setCemeteryMaps(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching cemetery maps:', err);
    }
  };

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    fetchContracts();
    fetchInquiries();
    fetchClientsAndPlots();
    fetchOrdinanceFee();
    fetchRccStaff();
    fetchCemeteryMaps();
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  // Update contract number suggestion on modal trigger
  useEffect(() => {
    if (showAddModal) {
      setContractNumber(`HMC-2026-${Math.floor(1000 + Math.random() * 9000)}`);
    }
  }, [showAddModal]);

  // Deep-link support: /admin/contracts?contract=<id> auto-opens that deed preview,
  // ?contract=<id>&open=edit opens the Edit Contract Deed form, ?open=create opens Create.
  const { url } = usePage();

  useEffect(() => {
    const params = new URL(url, window.location.origin).searchParams;
    const targetId = params.get('contract');
    const openMode = params.get('open');

    if (!targetId && openMode !== 'create') return;

    const search = new URLSearchParams(window.location.search);
    search.delete('contract');
    search.delete('open');
    const qs = search.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);

    if (openMode === 'create') {
      setShowAddModal(true);
      return;
    }

    if (!targetId) return;

    const target = contracts.find((c) => c.id === targetId);
    if (!target) return;

    if (openMode === 'edit') {
      handleOpenEdit(target);
    } else {
      setSelectedContract(target);
    }
  }, [url, contracts]);

  // Once cemetery maps finish loading, sync selectedMapId for the edit form
  // so the dropdown auto-selects and the map zooms to the plot.
  useEffect(() => {
    if (editingContract && cemeteryMaps.length > 0 && editingContract.plot?.cemetery_id) {
      setSelectedMapId(editingContract.plot.cemetery_id);
    }
  }, [cemeteryMaps, editingContract?.plot?.cemetery_id]);

  // Fetch apartment stacks when a staged plot is an apartment
  useEffect(() => {
    setSelectedSpaceNumber('');
    if (!stagedPlot || stagedPlot.lot_view !== 'apartment') {
      setSelectedPlotStacks([]);
      return;
    }
    let cancelled = false;
    window.axios
      .get(`/api/plots/${stagedPlot.id}/stacks`)
      .then((res) => {
        if (cancelled) return;
        const rows: PlotStack[] = res.data?.data ?? [];
        setSelectedPlotStacks(rows);
      })
      .catch(() => {
        if (!cancelled) setSelectedPlotStacks([]);
      });
    return () => { cancelled = true; };
  }, [stagedPlot?.id, stagedPlot?.lot_view, stagedPlot?.lot_type]);

  // Fetch apartment stacks when an edit-form staged plot is an apartment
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

  // Fetch old deceased records from inquiries API when a plot is selected (Add modal)
  useEffect(() => {
    if (!stagedPlot) { setOldDeceasedRecords([]); return; }
    let cancelled = false;
    window.axios
      .get(`/api/inquiries/by-plot/${stagedPlot.id}`)
      .then((res) => {
        if (cancelled) return;
        const inquiries: Array<{ deceased_name?: string; deceased_date_of_birth?: string; deceased_date_of_death?: string }> = res.data?.data ?? [];
        const matched = inquiries
          .filter((inq) => inq.deceased_name?.trim())
          .map((inq) => ({
            name: inq.deceased_name?.trim() ?? '',
            date_of_birth: inq.deceased_date_of_birth ?? '',
            date_died: inq.deceased_date_of_death ?? '',
          }));
        setOldDeceasedRecords(matched);
      })
      .catch(() => { if (!cancelled) setOldDeceasedRecords([]); });
    return () => { cancelled = true; };
  }, [stagedPlot?.id]);

  // Fetch old deceased records from inquiries API when a plot is selected (Edit modal)
  useEffect(() => {
    if (!editStagedPlot) { setEditOldDeceasedRecords([]); return; }
    let cancelled = false;
    window.axios
      .get(`/api/inquiries/by-plot/${editStagedPlot.id}`)
      .then((res) => {
        if (cancelled) return;
        const inquiries: Array<{ deceased_name?: string; deceased_date_of_birth?: string; deceased_date_of_death?: string }> = res.data?.data ?? [];
        const matched = inquiries
          .filter((inq) => inq.deceased_name?.trim())
          .map((inq) => ({
            name: inq.deceased_name?.trim() ?? '',
            date_of_birth: inq.deceased_date_of_birth ?? '',
            date_died: inq.deceased_date_of_death ?? '',
          }));
        setEditOldDeceasedRecords(matched);
      })
      .catch(() => { if (!cancelled) setEditOldDeceasedRecords([]); });
    return () => { cancelled = true; };
  }, [editStagedPlot?.id]);

  // Stage a plot picked in the PlotPickerModal. Nothing is persisted here —
  // the plot flips to "occupied" server-side only when the contract is saved.
  const handleConfirmPlotSelection = (plot: Plot) => {
    setStagedPlot(plot);
    setPlotId(plot.id);
    setSelectingPlot(false);

    const kind = plot.lot_kind === 'family' || plot.lot_type === 'family' ? 'family' : 'individual';
    setLotType(kind);
    setLotView((plot.lot_view as 'single' | 'apartment' | 'ground' | undefined) ?? '');

    if (plot.cemetery_id) {
      setSelectedMapId(plot.cemetery_id);
    }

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

    showToast('success', `Lot #${plot.plot_number} staged — rental auto-filled from the lot price.`);
  };

  const DEFAULT_CONTRACT_YEARS = 10;

  /** Auto-compute expiration from commencement + paid ratio (capped at 10 yrs). */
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

  /** Auto-compute term status from expiration date (mirrors Contract::computeTermStatus). */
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

  const recalcRental = (
    kind: string,
    period: string,
    widthStr: string,
    heightStr: string,
    staged: Plot | null,
  ): void => {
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

  // Add Contract Form Action
  const handleAddContract = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const primaryContact = newClientContactNumbers[0]?.trim() ?? '';
      const primaryEmail = newClientEmails[0]?.trim() ?? '';
      const fullName = `${newClientLastName}, ${newClientFirstName}${newClientMiddleInitial ? ` ${newClientMiddleInitial}.` : ''}`;
      const address = [newClientAddressNo, newClientStreet, newClientBarangay ? `Brgy. ${newClientBarangay}` : '', newClientTown].filter(Boolean).join(', ');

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
        contract_type: contractType,
        ordinance_period: ordinancePeriod || null,
        lot_type: lotType || null,
        lot_view: lotView || null,
        lot_area: lotArea ? parseFloat(lotArea) : null,
        dimension: dimension || null,
        plot_height_m: plotHeightM ? parseFloat(plotHeightM) : null,
        plot_width_m: plotWidthM ? parseFloat(plotWidthM) : null,
        lot_count: lotCount,
        location: location || null,
        deceased_name_new: deceasedLastName || deceasedFirstName ? null : deceasedNameNew || null,
        deceased_first_name: deceasedFirstName || null,
        deceased_last_name: deceasedLastName || null,
        deceased_middle_initial: deceasedMiddleInitial || null,
        deceased_gender: deceasedGender || null,
        deceased_name_old: deceasedNameOld || null,
        died_on_new: diedOnNew || null,
        died_on_old: diedOnOld || null,
        born_on_new: bornOnNew || null,
        death_certificate_number: deathCertificateNumber || undefined,
        or_number: orNumber || null,
        date_paid: datePaid || null,
        commencement_date: commencementDate || null,
        expiration_date: expirationDate || null,
        total_amount: parseFloat(totalAmount),
        amount_paid: parseFloat(amountPaid) || 0,
        preparer_name: preparerChoice === '__manual__' ? preparerName || null : null,
        prepared_by: preparerChoice !== '__manual__' ? preparerChoice : null,
        prepared_by_title: preparerTitle || null,
        payment_type: paymentType,
        installments: paymentType === 'installment' ? installments : undefined,
        collected_by: collectedBy || null,
        af_51_number: af51Number || null,
        af_51_date: af51Date || null,
      });

      if (res.data?.success) {
        const addedContract = res.data.data;

        const parsedPaid = parseFloat(amountPaid);
        if (parsedPaid > 0 && addedContract.status !== 'draft') {
          await window.axios.post('/api/payments', {
            contract_id: addedContract.id,
            amount: parsedPaid,
            payment_method: paymentType,
            receipt_number: `OR-2026-${Math.floor(10000 + Math.random() * 90000)}`,
            notes: 'Initial deposit logged during deed registration.',
          });
        }

        window.dispatchEvent(new CustomEvent('himlayan_plots_updated'));
        localStorage.setItem('himlayan_plots_updated_at', Date.now().toString());

        setShowAddModal(false);
        setTotalAmount(String(newLotFee));
        setStagedPlot(null);
        setPlotId('');
        setSelectedPlotStacks([]);
        setSelectedSpaceNumber('');
        setAmountPaid('0');
        setDeathCertificateNumber('');
        setOrdinancePeriod('');
        setLotType('');
        setLotView('');
        setPlotHeightM('');
        setPlotWidthM('');
        setLotArea('');
        setDimension('');
        setBornOnNew('');
        setOldDeceasedRecords([]);
        setAf51Number('');
        setAf51Date('');
        setInstallments(12);
        setLotCount(1);
        setLocation('');
        setDeceasedNameNew('');
        setDeceasedNameOld('');
        setDiedOnNew('');
        setDiedOnOld('');
        setCommencementDate('');
        setExpirationDate('');
        setOrNumber('');
        setDatePaid('');
        setCollectedBy('');
        setPreparerChoice('__manual__');
        setPreparerName('');
        setPreparerTitle('');
        setNewClientLastName('');
        setNewClientFirstName('');
        setNewClientMiddleInitial('');
        setNewClientGender('');
        setNewClientContactNumbers(['']);
        setNewClientEmails(['']);
        setNewClientAddressNo('');
        setNewClientStreet('');
        setNewClientBarangay('');
        setNewClientTown('Solano');
        setSelectingPlot(false);
        setPlotSearch('');
        fetchContracts();
      }
    } catch (err) {
      console.error('Error creating contract:', err);
      const axiosErr = err as { response?: { status?: number; data?: { error?: string; code?: string } } };
      if (axiosErr.response?.data?.code === 'PLOT_UNAVAILABLE') {
        showToast('error', axiosErr.response.data.error ?? 'That plot is no longer available. Please select another plot.');
        setStagedPlot(null);
        setPlotId('');
      } else if (axiosErr.response?.data?.error) {
        showToast('error', axiosErr.response.data.error);
      } else {
        showToast('error', 'Failed to create the contract. Please try again.');
      }
    }
  };

  // Open Edit Dialog
  const handleOpenEdit = (ctr: Contract) => {
    setEditingContract(ctr);
    setEditContractType(ctr.contract_type);
    setEditTotalAmount(String(ctr.total_amount || 2000));
    setEditAmountPaid(String(ctr.amount_paid ?? 0));
    setEditOrNumber(ctr.or_number || '');
    // Date Paid defaults to today; the RCC can override it.
    setEditDatePaid(toDateInput(ctr.date_paid) || new Date().toISOString().slice(0, 10));
    setEditOrdinancePeriod(ctr.ordinance_period || '');
    setEditLotType(ctr.lot_type || '');
    setEditLotArea(ctr.lot_area != null ? String(ctr.lot_area) : '');
    setEditDimension(ctr.dimension || '');
    setEditAf51Number(ctr.af_51_number || '');
    setEditAf51Date(toDateInput(ctr.af_51_date));
    setEditLotCount(ctr.lot_count || 1);
    setEditLocation(ctr.location || '');
    setEditDeceasedNameNew(ctr.deceased_record?.full_name || ctr.deceased_name_new || '');
    setEditDeceasedFirstName(ctr.deceased_record?.first_name || '');
    setEditDeceasedLastName(ctr.deceased_record?.last_name || '');
    setEditDeceasedMiddleInitial(ctr.deceased_record?.middle_initial || '');
    setEditDeceasedGender(ctr.deceased_record?.gender || '');
    setEditDeceasedNameOld(ctr.deceased_name_old || '');
    setEditDiedOnNew(toDateInput(ctr.deceased_record?.date_of_death || ctr.died_on_new));
    setEditDiedOnOld(toDateInput(ctr.died_on_old));
    setEditBornOnNew(toDateInput(ctr.deceased_record?.date_of_birth || ctr.born_on_new));
    setEditCommencementDate(toDateInput(ctr.commencement_date));
    setEditExpirationDate(toDateInput(ctr.expiration_date));
    setEditStagedPlot(ctr.plot ?? null);
    // Family dimension basis defaults to the plot's stored business size.
    setEditPlotWidthM(ctr.plot?.actual_width_m != null ? String(ctr.plot.actual_width_m) : '');
    setEditPlotHeightM(ctr.plot?.actual_length_m != null ? String(ctr.plot.actual_length_m) : '');
    setEditLotView(ctr.lot_view ?? (ctr.plot?.lot_view as 'single' | 'apartment' | 'ground' | undefined) ?? '');
    setSelectedMapId(ctr.plot?.cemetery_id ?? cemeteryMaps[0]?.id ?? '');
    void fetchPlotDeathDate((ctr.plot?.id) ?? null);
    setEditPreparerChoice(typeof ctr.prepared_by === 'string' && ctr.prepared_by ? ctr.prepared_by : '__manual__');
    setEditPreparerName(ctr.prepared_by_name || (typeof ctr.preparedBy === 'object' && ctr.preparedBy ? ctr.preparedBy.full_name : ''));
    setEditPreparerTitle(ctr.prepared_by_title || (typeof ctr.preparedBy === 'object' && ctr.preparedBy ? ctr.preparedBy.title || '' : ''));
    void fetchContractPayments(ctr.id);
  };

  // Edit Submit Form Action
  const handleEditContractSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingContract) return;

    try {
      const res = await window.axios.put(`/api/contracts/${editingContract.id}`, {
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
        deceased_name_new: editDeceasedLastName || editDeceasedFirstName ? null : editDeceasedNameNew || null,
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
        prepared_by_name:
          editPreparerChoice === '__manual__' && editPreparerName.trim() ? editPreparerName.trim() : null,
        prepared_by_title: editPreparerTitle || null,
        or_number: editOrNumber || null,
        date_paid: editDatePaid || null,
      });

      if (res.data?.success) {
        const updated = res.data.data as Contract;
        setContracts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        setEditingContract(null);
        setEditStagedPlot(null);
        setEditPlotStacks([]);
        setEditSelectedSpaceNumber('');
        setShowPlotPicker(false);
        setSelectingPlot(false);
        setPlotSearch('');
        fetchContracts();
      }
    } catch (err) {
      console.error('Error updating contract:', err);
      const axiosErr = err as { response?: { data?: { error?: string; code?: string } } };
      if (axiosErr.response?.data?.code === 'PLOT_UNAVAILABLE') {
        showToast('error', axiosErr.response.data.error ?? 'That plot is no longer available. Please select another plot.');
        setEditStagedPlot(null);
      } else if (axiosErr.response?.data?.error) {
        showToast('error', axiosErr.response.data.error);
      } else {
        showToast('error', 'Failed to update the contract. Please try again.');
      }
    }
  };

  // Ordinance-aware rental computation for the deed form. Family lots price
  // as area × 10 yrs × the selected period's per-sqm/yr rate; individual lots
  // take the period's fixed new-lot (decade) fee on 1 slot.
  const computeRentalAmount = (
    kind: string,
    period: string,
    widthM: number,
    heightM: number,
  ): number => {
    if (kind === 'family') {
      const rate = rateRowForPeriod(familyRates, period)?.annual ?? familyLotRate;
      return Math.round(widthM * heightM * 10 * rate);
    }
    const row = rateRowForPeriod(individualRates, period);
    const decade = row?.decade ?? (row ? row.annual * 10 : newLotFee);
    return Math.round(decade || newLotFee);
  };

  const recalcEditRental = (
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
    setEditTotalAmount(String(snapped > 0 ? snapped : computeRentalAmount('individual', period, 0, 0)));
  };

  // Auto-fill deed fields from the staged plot's stored data. Lot type stays
  // user-editable afterwards: individual is fixed at 1 slot; family reveals a
  // H × W size basis whose rental follows the ordinance per-sqm/yr rate.
  const applyPlotToEditForm = (plot: Plot) => {
    const kind = plot.lot_kind === 'family' || plot.lot_type === 'family' ? 'family' : 'individual';
    setEditLotType(kind);

    if (kind === 'family') {
      const w = plot.actual_width_m != null ? String(plot.actual_width_m) : '';
      const h = plot.actual_length_m != null ? String(plot.actual_length_m) : '';
      setEditPlotWidthM(w);
      setEditPlotHeightM(h);
      const area = (parseFloat(w) || 0) * (parseFloat(h) || 0);
      if (area > 0) {
        setEditTotalAmount(String(computeRentalAmount('family', editOrdinancePeriod, parseFloat(w) || 0, parseFloat(h) || 0)));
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
      setEditTotalAmount(String(snappedPrice > 0 ? snappedPrice : computeRentalAmount('individual', editOrdinancePeriod, 0, 0)));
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
  };

  const handleConfirmEditPlotSelection = (plot: Plot) => {
    setEditStagedPlot(plot);
    applyPlotToEditForm(plot);
    setSelectingPlot(false);
    showToast('success', `Lot #${plot.plot_number} staged — deed fields auto-filled from the lot.`);
  };

  // Renewal gathers the deceased already recorded on the selected plot; a New
  // contract starts with an empty plot (manual entry only).
  const plotHasDeceasedRecord = Boolean(
    (editStagedPlot?.deceased_names ?? []).some((n) => n && n.trim()) ||
      editStagedPlot?.deceased_name ||
      latestDeathOnPlot,
  );

  // Plots scoped to the selected cemetery map + the RCC's search (plot number,
  // informant, or deceased name): available ones clickable when plot-select
  // mode is active, everything else dimmed for spatial context.
  const plotMatchesSearch = (p: Plot, q: string): boolean => {
    if (!q) return true;
    const haystack = [
      p.plot_number,
      p.inquirer_name,
      p.deceased_name,
      ...(p.deceased_names ?? []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  };

  const mapPlots = useMemo(
    () => plots.filter((p) => (!selectedMapId || p.cemetery_id === selectedMapId)),
    [plots, selectedMapId],
  );
  const searchedMapPlots = useMemo(
    () => mapPlots.filter((p) => plotMatchesSearch(p, plotSearch.trim().toLowerCase())),
    [mapPlots, plotSearch],
  );
  const mapSelectablePlots = useMemo(
    () => searchedMapPlots.filter((p) => p.status === 'available' && (p.lot_type === 'single' || p.lot_type === 'family' || p.lot_type === 'apartment')),
    [searchedMapPlots],
  );
  const mapSelectableIds = useMemo(() => new Set(mapSelectablePlots.map((p) => p.id)), [mapSelectablePlots]);
  const mapContextPlots = useMemo(
    () => searchedMapPlots.filter((p) => !mapSelectableIds.has(p.id)),
    [searchedMapPlots, mapSelectableIds],
  );

  useEffect(() => {
    if (!editingContract) return;
    if (editContractType === 'renewal') {
      const names = (editStagedPlot?.deceased_names ?? []).filter((n): n is string => Boolean(n && n.trim()));
      if (names.length > 0) {
        setEditDeceasedNameOld(names.join(', '));
      } else if (editStagedPlot?.deceased_name) {
        setEditDeceasedNameOld(editStagedPlot.deceased_name);
      }
      if (latestDeathOnPlot) {
        setEditDiedOnOld(latestDeathOnPlot);
      }
    } else {
      setEditDeceasedNameOld('');
      setEditDiedOnOld('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on toggle/staged-plot changes only
  }, [editingContract, editContractType, editStagedPlot, latestDeathOnPlot]);

  // Delete Action
  const handleDeleteContract = async (id: string) => {
    try {
      const res = await window.axios.delete(`/api/contracts/${id}`);
      if (res.data?.success) {
        setDeletingContractId(null);
        fetchContracts();
      }
    } catch (err) {
      console.error('Error deleting contract:', err);
    }
  };

  const handleConvertToContract = async (inquiry: Inquiry) => {
    try {
      const res = await window.axios.post(`/api/inquiries/${inquiry.id}/create-contract`);
      if (res.data?.success) {
        showToast('success', 'Contract created from inquiry.');
        fetchContracts();
        fetchInquiries();
      }
    } catch (err) {
      console.error('Error converting inquiry to contract:', err);
      showToast('error', 'Failed to create contract from inquiry.');
    }
  };

  const handleApproveTreasurer = async (contract: Contract) => {
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/approve-treasurer`);
      if (res.data?.success) {
        const updated = res.data.data;
        setContracts((prev) => prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)));
        setSelectedContract((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
        showToast('success', 'Treasurer verification recorded.');
      }
    } catch (err) {
      console.error('Error approving treasurer:', err);
      showToast('error', 'Failed to record treasurer verification.');
    }
  };

  const handleApproveMayor = async (contract: Contract) => {
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/approve-mayor`);
      if (res.data?.success) {
        const updated = res.data.data;
        setContracts((prev) => prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)));
        setSelectedContract((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
        showToast('success', 'Mayor verification recorded.');
      }
    } catch (err) {
      console.error('Error approving mayor:', err);
      showToast('error', 'Failed to record mayor verification.');
    }
  };

  const handleFinalize = async (contract: Contract) => {
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/finalize`);
      if (res.data?.success) {
        fetchContracts();
        showToast('success', res.data.message || 'Contract finalized. Burial record created.');
      }
    } catch (err: any) {
      console.error('Error finalizing contract:', err);
      showToast('error', err.response?.data?.error || 'Failed to finalize contract.');
    }
  };

  const handleGenerateContract = async () => {
    if (!selectedContract) return;
    try {
      const res = await window.axios.post(`/api/contracts/${selectedContract.id}/generate`);
      if (res.data?.success) {
        setSelectedContract({ ...selectedContract, ...res.data.data });
        fetchContracts();
        showToast('success', 'Contract generated from payment and submitted for approval.');
      }
    } catch (err) {
      console.error('Error generating contract:', err);
      showToast('error', 'Failed to generate contract from payment.');
    }
  };

  const handleReleaseContract = async () => {
    if (!selectedContract) return;
    try {
      const res = await window.axios.post(`/api/contracts/${selectedContract.id}/release`);
      if (res.data?.success) {
        setSelectedContract({ ...selectedContract, ...res.data.data });
        fetchContracts();
        showToast('success', 'Contract released to client.');
      }
    } catch (err) {
      console.error('Error releasing contract:', err);
      showToast('error', 'Failed to release contract.');
    }
  };

  // Import CSV Parser
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;

      try {
        const lines = text.split('\n');
        if (lines.length < 2) {
          setImportError('Empty CSV file or missing headers');
          return;
        }

        const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, '').toLowerCase());
        const parsedRows: any[] = [];

        for (let i = 1; i < lines.length; i++) {
          const line = lines[i]?.trim();
          if (!line) continue;

          const matches = line.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || line.split(',');
          const values = matches.map(v => v.trim().replace(/^"|"$/g, ''));

          const item: any = {};
          headers.forEach((header, index) => {
            const val = values[index] || '';
            if (header.includes('contract') || header.includes('number')) {
              item.contract_number = val;
            } else if (header.includes('client') || header.includes('name')) {
              item.client_name = val;
            } else if (header.includes('phone') || header.includes('contact')) {
              item.client_phone = val;
            } else if (header.includes('plot') || header.includes('lot')) {
              item.plot_number = val;
            } else if (header.includes('type') || header.includes('contract_type')) {
              item.contract_type = val.toLowerCase();
            } else if (header.includes('amount') || header.includes('total')) {
              item.total_amount = parseFloat(val);
            } else if (header.includes('payment') || header.includes('method')) {
              item.payment_type = val.toLowerCase();
            }
          });

          if (!item.contract_number) item.contract_number = `HMC-2026-${Math.floor(1000 + Math.random() * 9000)}`;
          if (!item.client_name) item.client_name = `Client Prospect #${i}`;
          if (!item.client_phone) item.client_phone = '0917-111-2222';
          if (!item.contract_type || !['new', 'renewal'].includes(item.contract_type)) item.contract_type = 'new';
          if (isNaN(item.total_amount)) item.total_amount = 15000;
          if (!item.payment_type) item.payment_type = 'cash';

          // Match plot_number
          const matchedPlot = plots.find(p => p.plot_number.toLowerCase() === (item.plot_number || '').toLowerCase());
          item.plot_id = matchedPlot ? matchedPlot.id : (plots[0]?.id || 'plot-01');
          item.plot_number_display = matchedPlot ? matchedPlot.plot_number : (item.plot_number || 'Default');

          parsedRows.push(item);
        }

        setImportPreview(parsedRows);
        setImportError(null);
      } catch (err) {
        setImportError('Failed to parse CSV spreadsheet file.');
      }
    };

    reader.readAsText(file);
  };

  const handleConfirmImport = async () => {
    setImportLoading(true);
    try {
      for (const item of importPreview) {
        // Register Client first
        let client = clients.find(c => c.full_name.toLowerCase() === item.client_name.toLowerCase() || c.contact_number === item.client_phone);
        if (!client) {
          const clientRes = await window.axios.post('/api/clients', {
            full_name: item.client_name,
            contact_number: item.client_phone,
          });
          if (clientRes.data?.success) {
            client = clientRes.data.data;
          }
        }

        const cid = client ? client.id : (clients[0]?.id || 'client-01');

        // Register contract deed
        await window.axios.post('/api/contracts', {
          client_id: cid,
          plot_id: item.plot_id,
          contract_type: item.contract_type,
          total_amount: item.total_amount,
          payment_type: item.payment_type,
        });
      }

      setShowImportModal(false);
      setImportPreview([]);
      fetchContracts();
    } catch (err) {
      setImportError('Failed to complete import process.');
    } finally {
      setImportLoading(false);
    }
  };

  const handleDownloadTemplate = () => {
    const csvContent = "data:text/csv;charset=utf-8,Contract Number,Client Name,Contact Number,Plot Number,Contract Type,Total Amount,Payment Type\n"
      + "HMC-2026-9011,Cassandra Webb,0915-098-7654,A-04,new,15000,cash\n"
      + "HMC-2026-9012,Peter Parker,0917-234-5678,A-05,renewal,35000,installment";
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "Contracts_Import_Template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportToExcel = () => {
    const headers = ['Deed ID', 'Contract Number', 'Client Name', 'Contact Number', 'Plot Ref', 'Section', 'Contract Type', 'Total Price', 'Paid Balance', 'Remaining Balance', 'Payment Option', 'Deed Status', 'Issue Date'];
    const rows = contracts.map(c => [
      c.id,
      c.contract_number,
      c.client?.full_name || 'N/A',
      c.client?.contact_number || '',
      c.plot?.plot_number || '',
      c.plot?.section || '',
      c.contract_type,
      c.total_amount || 0,
      c.amount_paid || 0,
      c.balance_remaining || 0,
      c.payment_type,
      c.status,
      c.contract_date ? new Date(c.contract_date).toLocaleDateString() : ''
    ]);

    const csvContent = "data:text/csv;charset=utf-8," 
      + [headers.join(','), ...rows.map(e => e.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n');
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "Memorial_Deed_Contracts_Export.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filter & Search Matcher
  // Unified row type for table
  type UnifiedRow =
    | { source: 'contract'; data: Contract }
    | { source: 'inquiry'; data: Inquiry };

  const filtered = useMemo<UnifiedRow[]>(() => {
    const rows: UnifiedRow[] = [];

    // Inquiries → inquiry tab
    if (statusFilter === 'all' || statusFilter === 'inquiry') {
      inquiries.forEach((inq) => {
        const personName = inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A';
        const matchesSearch =
          personName.toLowerCase().includes(search.toLowerCase()) ||
          (inq.contact_number || '').includes(search) ||
          (inq.plot?.plot_number || '').toLowerCase().includes(search.toLowerCase());
        if (matchesSearch) rows.push({ source: 'inquiry', data: inq });
      });
    }

    // Contracts → processing / approved tabs
    contracts.forEach((c) => {
      // Skip contracts entirely when viewing the inquiry-only tab
      if (statusFilter === 'inquiry') return;

      const groupedStatus = (c.status === 'approved' || c.status === 'released' || c.status === 'active' || c.status === 'completed') ? 'approved' : 'processing';
      if (statusFilter !== 'all' && groupedStatus !== statusFilter) return;

      const matchesSearch =
        (c.contract_number || '').toLowerCase().includes(search.toLowerCase()) ||
        (c.client?.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
        (c.client?.contact_number || '').includes(search) ||
        (c.plot?.plot_number || '').toLowerCase().includes(search.toLowerCase());
      if (matchesSearch) rows.push({ source: 'contract', data: c });
    });

    return rows;
  }, [contracts, inquiries, search, statusFilter]);

  const statusCounts = useMemo(() => {
    const c = { all: contracts.length + inquiries.length, inquiry: 0, processing: 0, approved: 0 };
    inquiries.forEach(() => { c.inquiry++; });
    contracts.forEach((row) => {
      if (row.status === 'approved' || row.status === 'released' || row.status === 'active' || row.status === 'completed') c.approved++;
      else c.processing++;
    });
    return c;
  }, [contracts, inquiries]);

  const STATUS_TAB_CONFIG: Record<string, { label: string; color: string; bg: string; border: string }> = {
    all: { label: 'All', color: 'text-slate-700', bg: 'bg-slate-100', border: 'border-slate-300' },
    inquiry: { label: 'Inquiry', color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' },
    processing: { label: 'Processing', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' },
    approved: { label: 'Approved', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200' },
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 border border-slate-200/80 rounded-3xl shadow-xs">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Deed Administration</span>
          <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Memorial Deed Contracts</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Register deed of sales, assign owners to reserved plots, track billing balances, and print luxury paper deeds.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <button
            onClick={() => setShowImportModal(true)}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-700" />
            <span>Import</span>
          </button>

          <button
            onClick={handleExportToExcel}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            <span>Export to Excel</span>
          </button>

          <button
            onClick={() => setShowAddModal(true)}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Walk in</span>
          </button>
        </div>
      </div>

      {/* Search + Status filter tabs */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs flex flex-col lg:flex-row items-center justify-between gap-4">
        <div className="relative flex-1 md:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contract #, owner, phone, or plot..."
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-600"
          />
        </div>
      </div>

      <div className="flex gap-2 flex-wrap">
        {(['all', 'inquiry', 'processing', 'approved'] as const).map((key) => {
          const cfg = STATUS_TAB_CONFIG[key];
          const isActive = statusFilter === key;
          return (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                isActive
                  ? `${cfg.bg} ${cfg.color} ${cfg.border} shadow-sm`
                  : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
              }`}
            >
              {cfg.label}
              <span className="ml-1.5 text-[10px] opacity-70">({statusCounts[key]})</span>
            </button>
          );
        })}
      </div>

      {/* Main Table section */}
      <div className="bg-white border border-slate-200/80 rounded-3xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-slate-500 text-xs">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="font-semibold text-slate-400">Loading contracts list...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-16 text-center text-slate-400 text-xs space-y-2">
            <FileText className="w-10 h-10 text-slate-200 mx-auto" />
            <p className="font-bold text-slate-500">No contracts match the active criteria.</p>
          </div>
        ) : (
          <>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600 font-semibold">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                <tr>
                  <th className="p-4 pl-6">Status</th>
                  <th className="p-4">Person / Client</th>
                  <th className="p-4">Plot</th>
                  <th className="p-4">Cemetery</th>
                  <th className="p-4">Financial</th>
                  <th className="p-4">Term</th>
                  <th className="p-4">Approvals</th>
                  <th className="p-4 text-right pr-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => {
                  if (row.source === 'inquiry') {
                    const inq = row.data;
                    const personName = inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A';
                    const deceasedName = [inq.deceased_last_name, inq.deceased_first_name].filter(Boolean).join(', ') || '—';
                    return (
                      <tr key={`inq-${inq.id}`} className="hover:bg-slate-50/50 transition-colors">
                        {/* Status badge */}
                        <td className="p-4 pl-6">
                          <span className="px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-blue-50 text-blue-700 border-blue-200">
                            Inquiry
                          </span>
                        </td>

                        {/* Person / Client */}
                        <td className="p-4">
                          <div className="font-bold text-slate-900 text-sm">{personName}</div>
                          <span className="text-[10px] text-slate-400 font-medium">{inq.contact_number}</span>
                          {deceasedName !== '—' && (
                            <span className="block text-[10px] text-slate-500 font-medium mt-0.5">Deceased: {deceasedName}</span>
                          )}
                        </td>

                        {/* Plot */}
                        <td className="p-4">
                          <div className="flex items-center gap-1.5 text-emerald-800">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span className="font-bold">Lot #{inq.plot?.plot_number || '—'} (Sec {inq.plot?.section || '—'})</span>
                          </div>
                        </td>

                        {/* Cemetery */}
                        <td className="p-4 text-slate-800 font-bold text-sm">
                          {inq.cemetery_name || cemeteryMaps.find(m => m.id === inq.cemetery_id)?.name || '—'}
                        </td>

                        {/* Financial */}
                        <td className="p-4 space-y-0.5">
                          <div className="text-slate-900 font-bold">₱{(inq.quoted_price ?? 0).toLocaleString()}</div>
                          <div className="text-[10px] font-medium text-slate-500">
                            {inq.lot_type || '—'} · {inq.lot_count || 1} lot(s)
                          </div>
                        </td>

                        {/* Term */}
                        <td className="p-4 text-slate-800 text-xs">
                          {inq.inquiry_date
                            ? new Date(inq.inquiry_date).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' })
                            : '—'}
                        </td>

                        {/* Approvals — blank for inquiries */}
                        <td className="p-4" />

                        {/* Actions */}
                        <td className="p-4 text-right pr-6 space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => setViewingInquiry(inq)}
                            className="p-1.5 bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                            title="View Inquiry Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          {inq.status === 'approved' && (
                            <button
                              onClick={() => handleConvertToContract(inq)}
                              className="p-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer inline-flex shadow-sm"
                              title="Proceed to Contract"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            onClick={async () => {
                              if (!confirm('Delete this inquiry?')) return;
                              try {
                                await window.axios.delete(`/api/inquiries/${inq.id}`);
                                showToast('success', 'Inquiry deleted.');
                                fetchInquiries();
                              } catch { showToast('error', 'Failed to delete inquiry.'); }
                            }}
                            className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                            title="Delete Inquiry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  }

                  // Contract row
                  const c = row.data;
                  const groupedStatus = (c.status === 'approved' || c.status === 'released' || c.status === 'active' || c.status === 'completed') ? 'approved' : 'processing';
                  const st = STATUS_TAB_CONFIG[groupedStatus];
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/50 transition-colors cursor-pointer" onClick={() => setViewingContract(c)}>
                      {/* Status badge */}
                      <td className="p-4 pl-6">
                        <span className={`px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${st.bg} ${st.color} ${st.border}`}>
                          {st.label}
                        </span>
                        <span className="block text-[9px] font-mono text-slate-400 mt-0.5">{c.contract_number}</span>
                      </td>

                      {/* Person / Client */}
                      <td className="p-4">
                        <div className="font-bold text-slate-900 text-sm">{c.client?.full_name || 'N/A'}</div>
                        <span className="text-[10px] text-slate-400 font-medium">{c.client?.contact_number}</span>
                      </td>

                      {/* Plot */}
                      <td className="p-4">
                        <div className="flex items-center gap-1.5 text-emerald-800">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          <span className="font-bold">Lot #{c.plot?.plot_number} (Sec {c.plot?.section})</span>
                        </div>
                      </td>

                      {/* Cemetery */}
                      <td className="p-4 text-slate-800 font-bold text-sm">
                        {cemeteryMaps.find(m => m.id === c.plot?.cemetery_id)?.name || c.plot?.cemetery_id || '—'}
                      </td>

                      {/* Financial */}
                      <td className="p-4 space-y-0.5">
                        <div className="text-slate-900 font-bold">₱{c.total_amount?.toLocaleString()}</div>
                        <div className="flex gap-2 text-[10px] font-medium text-slate-500">
                          <span>Paid: <span className="font-bold text-emerald-700">₱{c.amount_paid?.toLocaleString()}</span></span>
                          <span>Bal: <span className="font-bold text-amber-700">₱{c.balance_remaining?.toLocaleString()}</span></span>
                        </div>
                      </td>

                      {/* Term */}
                      <td className="p-4 space-y-0.5">
                        {c.term_status && (
                          <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border ${TERM_STATUS_CONFIG[c.term_status]?.className || 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                            {TERM_STATUS_CONFIG[c.term_status]?.label ?? c.term_status}
                          </span>
                        )}
                        <div className="text-[10px] text-slate-500 font-medium">
                          {c.commencement_date
                            ? new Date(c.commencement_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
                            : '—'}
                          {' → '}
                          {c.expiration_date
                            ? new Date(c.expiration_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
                            : '—'}
                        </div>
                      </td>

                      {/* Approvals */}
                      <td className="p-4">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-1.5">
                            <span className={`inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${c.approved_by_treasurer_at ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                              Treasurer {c.approved_by_treasurer_at ? '✓' : '—'}
                            </span>
                            {!c.approved_by_treasurer_at && (
                              <button
                                onClick={(e) => { e.stopPropagation(); handleApproveTreasurer(c); }}
                                title="Check once the Treasurer has signed the printed contract"
                                className="w-5 h-5 inline-flex items-center justify-center rounded-full border-2 border-slate-300 bg-white text-slate-500 hover:border-emerald-500 hover:bg-emerald-500 hover:text-white transition-colors cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className={`inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${c.approved_by_mayor_at ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                              Mayor {c.approved_by_mayor_at ? '✓' : '—'}
                            </span>
                            {!c.approved_by_mayor_at && (
                              <button
                                onClick={(e) => { e.stopPropagation(); handleApproveMayor(c); }}
                                disabled={!c.approved_by_treasurer_at}
                                title={c.approved_by_treasurer_at ? 'Check once the Mayor has signed the printed contract' : 'Check the Treasurer first'}
                                className="w-5 h-5 inline-flex items-center justify-center rounded-full border-2 border-slate-300 bg-white text-slate-500 hover:border-emerald-500 hover:bg-emerald-500 hover:text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default disabled:hover:border-slate-300 disabled:hover:bg-white disabled:hover:text-slate-400"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="p-4 text-right pr-6 space-x-1.5 whitespace-nowrap">
                        {c.approved_by_treasurer_at && c.approved_by_mayor_at && c.status !== 'released' && (
                          <button
                            onClick={(e) => { e.stopPropagation(); handleFinalize(c); }}
                            className="p-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer inline-flex shadow-sm"
                            title="Finalize — Create Burial Record & Lot Ledger Entry"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          onClick={(e) => { e.stopPropagation(); window.open(`/api/contracts/${c.id}/preview`, '_blank'); }}
                          className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-950 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                          title="Print Preview"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={(e) => { e.stopPropagation(); setDeletingContractId(c.id); }}
                          className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                          title="Delete Deed Record"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {/* --- MODAL 1: WALK-IN CONTRACT --- */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full p-6 space-y-4 text-slate-900 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Walk-in Contract</h3>
              <button onClick={() => { setShowAddModal(false); setSelectedPlotStacks([]); setSelectedSpaceNumber(''); }} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleAddContract} className="space-y-4 text-xs font-semibold">

              {/* ── SECTION 1: Informant / Lessee ── */}
              <ContractFormSection title="Informant / Lessee" description="Client details and plot assignment">
                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Last Name *</label>
                      <input
                        type="text"
                        required
                        value={newClientLastName}
                        onChange={(e) => setNewClientLastName(e.target.value)}
                        placeholder="Reyes"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">First Name *</label>
                      <input
                        type="text"
                        required
                        value={newClientFirstName}
                        onChange={(e) => setNewClientFirstName(e.target.value)}
                        placeholder="Juanita"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Middle Initial</label>
                      <input
                        type="text"
                        value={newClientMiddleInitial}
                        onChange={(e) => setNewClientMiddleInitial(e.target.value)}
                        placeholder="C"
                        maxLength={5}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Gender *</label>
                      <select
                        required
                        value={newClientGender}
                        onChange={(e) => setNewClientGender(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      >
                        <option value="">Select</option>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Address No.</label>
                      <input
                        type="text"
                        value={newClientAddressNo}
                        onChange={(e) => setNewClientAddressNo(e.target.value)}
                        placeholder="123"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Street</label>
                      <input
                        type="text"
                        value={newClientStreet}
                        onChange={(e) => setNewClientStreet(e.target.value)}
                        placeholder="Rizal St."
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Barangay</label>
                      <input
                        type="text"
                        value={newClientBarangay}
                        onChange={(e) => setNewClientBarangay(e.target.value)}
                        placeholder="San Luis"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Town</label>
                      <input
                        type="text"
                        required
                        value={newClientTown}
                        onChange={(e) => setNewClientTown(e.target.value)}
                        placeholder="Solano"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Contact Phone Number *</label>
                      <div className="space-y-2">
                        {newClientContactNumbers.map((num, index) => (
                          <div className="relative" key={index}>
                            <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                            <input
                              type="tel"
                              inputMode="numeric"
                              maxLength={11}
                              pattern="[0-9]{11}"
                              required={index === 0}
                              value={num}
                              onChange={(e) => updateClientContactNumber(index, e.target.value)}
                              placeholder={index === 0 ? '09171234567' : 'Additional 11-digit number...'}
                              className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-8 py-1.5 text-xs focus:outline-none"
                            />
                            {index !== newClientContactNumbers.length - 1 || newClientContactNumbers.length >= 3 ? (
                              <button type="button" onClick={() => removeClientContactNumber(index)} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-rose-500 hover:bg-rose-600 text-white text-[10px] font-bold cursor-pointer">×</button>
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
                        {newClientEmails.map((em, index) => (
                          <div className="relative" key={index}>
                            <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                            <input
                              type="email"
                              value={em}
                              onChange={(e) => updateClientEmail(index, e.target.value)}
                              placeholder={index === 0 ? 'you@example.com' : 'Additional email...'}
                              className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-8 py-1.5 text-xs focus:outline-none"
                            />
                            {index !== newClientEmails.length - 1 || newClientEmails.length >= 3 ? (
                              <button type="button" onClick={() => removeClientEmail(index)} className="absolute right-1.5 top-1 w-5 h-5 flex items-center justify-center rounded-full bg-rose-500 hover:bg-rose-600 text-white text-[10px] font-bold cursor-pointer">×</button>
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

              {/* ── SECTION 2: Plots ── */}
              <ContractFormSection title="Plots" description="Location, plot selection, lot type, ordinance, and auto-computed price">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Plot Location</label>
                  <select
                    value={selectedMapId}
                    onChange={(e) => setSelectedMapId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 cursor-pointer focus:outline-none focus:border-emerald-600 mb-2"
                  >
                    {cemeteryMaps.length === 0 && <option value="">No cemetery maps available</option>}
                    {cemeteryMaps.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={plotSearch}
                    onChange={(e) => setPlotSearch(e.target.value)}
                    placeholder="Search plot no., informant, or deceased name…"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-emerald-600 mb-2"
                  />

                  {selectingPlot && (
                    <div className="mb-2 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                      <p className="text-[10px] font-bold text-amber-800">
                        Plot selection active — click an available (green) lot on the map.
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
                        selectedPlotId={stagedPlot?.id ?? undefined}
                        onSelectPlot={selectingPlot ? (id) => {
                          const picked = mapSelectablePlots.find((p) => p.id === id);
                          if (picked) handleConfirmPlotSelection(picked);
                        } : undefined}
                        infoPopup
                        fitTrigger={selectedMapId}
                        height="260px"
                        selectedPlotStacks={selectedPlotStacks}
                        onSelectStack={(st) => setSelectedSpaceNumber((prev) => prev === st.space_number ? '' : st.space_number)}
                        selectedSpaceNumber={selectedSpaceNumber}
                      />
                    </Suspense>
                  )}
                  {plotSearch.trim() !== '' && (
                    <p className="mt-1.5 text-[9px] text-slate-400 font-medium">
                      {mapSelectablePlots.length} available / {mapContextPlots.length} other lot(s) match "{plotSearch.trim()}".
                    </p>
                  )}
                </div>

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
                    <button
                      type="button"
                      onClick={() => setSelectingPlot((v) => !v)}
                      className={`shrink-0 flex items-center gap-1 text-white font-bold px-2.5 py-1 rounded-lg text-[10px] transition-colors cursor-pointer ${
                        selectingPlot ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-700 hover:bg-emerald-800'
                      }`}
                    >
                      <MapPin className="w-3 h-3" />
                      {selectingPlot ? 'Done Selecting' : stagedPlot ? 'Change Plot' : 'Select Plot'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Plot Type</label>
                    <select
                      value={lotView}
                      onChange={(e) => setLotView(e.target.value as 'single' | 'apartment' | 'ground' | '')}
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
                      value={ordinancePeriod}
                      onChange={(e) => {
                        const period = e.target.value;
                        setOrdinancePeriod(period);
                        recalcRental(lotType || 'individual', period, plotWidthM, plotHeightM, stagedPlot);
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 cursor-pointer focus:outline-none"
                    >
                      <option value="">Active ordinance (default)</option>
                      <option value="pre_2002">Before 2002</option>
                      <option value="2002_2013">2002 – 2013</option>
                      <option value="2013_present">2013 – Present</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Lot Type</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setLotType('individual');
                        setLotCount(1);
                        recalcRental('individual', ordinancePeriod, '', '', stagedPlot);
                      }}
                      className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${
                        lotType !== 'family'
                          ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-600'
                      }`}
                    >
                      [ {lotType !== 'family' ? 'X' : '  '} ] Individual (fixed 1 slot)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLotType('family');
                        recalcRental('family', ordinancePeriod, plotWidthM, plotHeightM, stagedPlot);
                      }}
                      className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${
                        lotType === 'family'
                          ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-600'
                      }`}
                    >
                      [ {lotType === 'family' ? 'X' : '  '} ] Family
                    </button>
                  </div>

                  {lotType === 'family' && (
                    <div className="mt-2 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                        Plot Size — Height × Width (m)
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={plotHeightM}
                          onChange={(e) => {
                            setPlotHeightM(e.target.value);
                            recalcRental('family', ordinancePeriod, plotWidthM, e.target.value, stagedPlot);
                          }}
                          placeholder="Height (m)"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none"
                        />
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={plotWidthM}
                          onChange={(e) => {
                            setPlotWidthM(e.target.value);
                            recalcRental('family', ordinancePeriod, e.target.value, plotHeightM, stagedPlot);
                          }}
                          placeholder="Width (m)"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none"
                        />
                      </div>
                      {(parseFloat(plotHeightM) || 0) > 0 && (parseFloat(plotWidthM) || 0) > 0 && (
                        <p className="text-[9px] text-slate-400 font-medium">
                          {((parseFloat(plotHeightM) || 0) * (parseFloat(plotWidthM) || 0)).toFixed(2)} sq m ×
                          10 yrs × ₱{(rateRowForPeriod(familyRates, ordinancePeriod)?.annual ?? familyLotRate).toLocaleString()}/sq m/yr (ordinance)
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-bold text-slate-600">Total Price (auto-computed)</span>
                  <span className="text-base font-heading font-bold text-emerald-800">
                    ₱{(parseFloat(totalAmount) || 0).toLocaleString()}
                  </span>
                </div>
              </ContractFormSection>

              {/* ── SECTION 3: Contract Type ── */}
              <ContractFormSection title="Contract Type" description="New or renewal designation">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setContractType('new')}
                    className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${
                      contractType === 'new'
                        ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-600'
                    }`}
                  >
                    [ {contractType === 'new' ? 'X' : '  '} ] New
                  </button>
                  <button
                    type="button"
                    onClick={() => setContractType('renewal')}
                    className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer text-left ${
                      contractType === 'renewal'
                        ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-600'
                    }`}
                  >
                    [ {contractType === 'renewal' ? 'X' : '  '} ] Renewal
                  </button>
                </div>
                {contractType === 'new' && (
                  <p className="text-[9px] text-slate-400 font-medium">
                    New contract — fill in the new deceased details below. Previous records on the lot are shown read-only.
                  </p>
                )}
                {contractType === 'renewal' && (
                  <p className="text-[9px] text-slate-400 font-medium">
                    Renewal — update the new deceased details below. Previous records on the lot are shown read-only.
                  </p>
                )}
              </ContractFormSection>

              {/* ── SECTION 4: Deceased Record ── */}
              <ContractFormSection title="Deceased Record" description="Details of the deceased interred or previously on the lot">
                {/* NEW DECEASED — always visible, editable */}
                <p className="text-[9px] font-bold text-emerald-700 uppercase tracking-wider mb-1.5">New Deceased</p>
                <div className="grid grid-cols-4 gap-3 mb-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Last Name</label>
                    <input
                      type="text"
                      value={deceasedLastName}
                      onChange={(e) => setDeceasedLastName(e.target.value)}
                      placeholder="Last name"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">First Name</label>
                    <input
                      type="text"
                      value={deceasedFirstName}
                      onChange={(e) => setDeceasedFirstName(e.target.value)}
                      placeholder="First name"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Middle Initial</label>
                    <input
                      type="text"
                      value={deceasedMiddleInitial}
                      onChange={(e) => setDeceasedMiddleInitial(e.target.value)}
                      placeholder="M.I."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Gender</label>
                    <select
                      value={deceasedGender}
                      onChange={(e) => setDeceasedGender(e.target.value)}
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
                      value={bornOnNew}
                      onChange={(e) => setBornOnNew(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Died</label>
                    <input
                      type="date"
                      value={diedOnNew}
                      onChange={(e) => setDiedOnNew(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                </div>

                {/* OLD DECEASED — always visible, read-only from plot records */}
                <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Previously Interred on This Plot</p>
                {oldDeceasedRecords.length > 0 ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden mb-4">
                    <div className="grid grid-cols-3 gap-3 px-3 py-1.5 bg-slate-100 text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                      <span>Name</span>
                      <span>Date of Birth</span>
                      <span>Date Died</span>
                    </div>
                    {oldDeceasedRecords.map((rec, i) => (
                      <div key={i} className="grid grid-cols-3 gap-3 px-3 py-2 border-t border-slate-100 text-[11px] text-slate-700">
                        <span className="font-semibold">{rec.name || '—'}</span>
                        <span>{rec.date_of_birth ? new Date(rec.date_of_birth).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>
                        <span>{rec.date_died ? new Date(rec.date_died).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-400 italic mb-4">No previous deceased records found for this plot.</p>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Death Certificate Number (For At-Need)</label>
                  <input
                    type="text"
                    value={deathCertificateNumber}
                    onChange={(e) => setDeathCertificateNumber(e.target.value)}
                    placeholder="e.g. 10291-C8"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none"
                  />
                </div>
              </ContractFormSection>

              {/* ── SECTION 5: Term of Contract ── */}
              <ContractFormSection title="Term of Contract" description="OR reference, rental period, and payment">
                {/* Row 1: OR + Date Paid */}
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">OR No.</label>
                    <input
                      type="text"
                      value={orNumber}
                      onChange={(e) => setOrNumber(e.target.value)}
                      placeholder="e.g. OR-2026-00001"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 font-mono focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Paid</label>
                    <input
                      type="date"
                      value={datePaid}
                      onChange={(e) => setDatePaid(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Row 2: Term dates */}
                <div className="grid grid-cols-3 gap-3 mb-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Commence Date</label>
                    <input
                      type="date"
                      value={commencementDate}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCommencementDate(v);
                        setExpirationDate(computeExpiration(v, amountPaid, totalAmount));
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Due Date (auto)</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {expirationDate
                        ? new Date(expirationDate).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
                        : <span className="text-slate-400 font-normal">—</span>}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Term Status</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {(() => {
                        const s = computeTermStatusFromDates(expirationDate);
                        if (!s) return <span className="text-slate-400 font-normal">—</span>;
                        const colors = { Active: 'text-emerald-700', 'Expiring Soon': 'text-amber-600', Expired: 'text-rose-600' };
                        return <span className={colors[s as keyof typeof colors] ?? ''}>{s}</span>;
                      })()}
                    </div>
                  </div>
                </div>

                {/* Row 3: Payment */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Rental Price (₱)</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800">
                      ₱{(parseFloat(totalAmount) || 0).toLocaleString()}
                      <span className="ml-1.5 text-[9px] font-medium text-slate-400">from Total Price</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Amount Paid (₱)</label>
                    <input
                      type="number"
                      min={0}
                      value={amountPaid}
                      onChange={(e) => {
                        const v = e.target.value;
                        setAmountPaid(v);
                        setExpirationDate(computeExpiration(commencementDate, v, totalAmount));
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5"
                    />
                    <p className="text-[9px] text-slate-400 font-medium">
                      Balance ₱{Math.max(0, (parseFloat(totalAmount) || 0) - (parseFloat(amountPaid) || 0)).toLocaleString()}
                    </p>
                  </div>
                </div>
              </ContractFormSection>

              {/* ── SECTION 6: RCC Details ── */}
              <ContractFormSection title="RCC Details" description="Preparer and collection information">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Preparer — Staff</label>
                    <select
                      value={preparerChoice}
                      onChange={(e) => {
                        setPreparerChoice(e.target.value);
                        if (e.target.value !== '__manual__') {
                          const staff = rccStaff.find((s) => s.id === e.target.value);
                          setPreparerName(staff?.name ?? '');
                          setPreparerTitle(staff?.title ?? '');
                        } else {
                          setPreparerName('');
                          setPreparerTitle('');
                        }
                      }}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 cursor-pointer focus:outline-none"
                    >
                      <option value="__manual__">Other (type manually)</option>
                      {rccStaff.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Preparer Name</label>
                    <input
                      type="text"
                      value={preparerChoice === '__manual__' ? preparerName : (rccStaff.find((s) => s.id === preparerChoice)?.name ?? preparerName)}
                      onChange={(e) => setPreparerName(e.target.value)}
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
                      value={preparerChoice === '__manual__' ? preparerTitle : (rccStaff.find((s) => s.id === preparerChoice)?.title ?? preparerTitle)}
                      onChange={(e) => setPreparerTitle(e.target.value)}
                      placeholder="Position / Title"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none"
                    />
                  </div>
                </div>
              </ContractFormSection>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => { setShowAddModal(false); setSelectedPlotStacks([]); setSelectedSpaceNumber(''); }}
                  className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-center cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-emerald-700 hover:bg-emerald-600 text-white font-bold py-2.5 rounded-xl shadow-sm"
                >
                  Create Draft
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 2: EDIT CONTRACT --- */}
      {editingContract && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full p-6 space-y-4 text-slate-900 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Edit Contract Deed</h3>
              <button onClick={() => { setEditingContract(null); setEditPlotStacks([]); setEditSelectedSpaceNumber(''); }} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleEditContractSubmit} className="space-y-4 text-xs font-semibold">

              {/* ── SECTION 1: Informant / Lessee ── */}
              <ContractFormSection title="Informant / Lessee" description="Client details and current plot assignment">
                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-emerald-700">{editingContract.contract_number || editingContract.id}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${CONTRACT_STATUS_BADGE[editingContract.status]?.className ?? 'bg-slate-100 text-slate-600 border-slate-300'}`}>
                      {CONTRACT_STATUS_BADGE[editingContract.status]?.label ?? editingContract.status}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    Lessee: <span className="font-bold text-slate-900">{editingContract.client?.full_name || 'N/A'}</span>
                    {editingContract.client?.address ? ` — ${editingContract.client.address}` : ''}
                  </div>
                  <div className="text-slate-600 flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">
                      Plot:{' '}
                      {editStagedPlot ? (
                        <span className="font-bold text-emerald-800">
                          #{editStagedPlot.plot_number} (Sec {editStagedPlot.section})
                          {Number(editStagedPlot.ordinance_price ?? editStagedPlot.price ?? 0) > 0 && (
                            <> · ₱{Number(editStagedPlot.ordinance_price ?? editStagedPlot.price).toLocaleString()}</>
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
                        selectingPlot ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-700 hover:bg-emerald-800'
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
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={plotSearch}
                    onChange={(e) => setPlotSearch(e.target.value)}
                    placeholder="Search plot no., informant, or deceased name…"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-emerald-600 mb-2"
                  />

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
                        selectedPlotId={editStagedPlot?.id ?? editingContract.plot_id ?? undefined}
                        onSelectPlot={selectingPlot ? (id) => {
                          const picked = mapSelectablePlots.find((p) => p.id === id);
                          if (picked) handleConfirmEditPlotSelection(picked);
                        } : undefined}
                        infoPopup
                        fitTrigger={selectedMapId}
                        height="260px"
                        selectedPlotStacks={editPlotStacks}
                        onSelectStack={(st) => setEditSelectedSpaceNumber((prev) => prev === st.space_number ? '' : st.space_number)}
                        selectedSpaceNumber={editSelectedSpaceNumber}
                      />
                    </Suspense>
                  )}
                  {plotSearch.trim() !== '' && (
                    <p className="mt-1.5 text-[9px] text-slate-400 font-medium">
                      {mapSelectablePlots.length} available / {mapContextPlots.length} other lot(s) match "{plotSearch.trim()}".
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Plot Type</label>
                    <select
                      value={editLotView}
                      onChange={(e) => setEditLotView(e.target.value as 'single' | 'apartment' | 'ground' | '')}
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
                        recalcEditRental(editLotType || 'individual', period, editPlotWidthM, editPlotHeightM, editStagedPlot);
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 cursor-pointer focus:outline-none"
                    >
                      <option value="">Active ordinance (default)</option>
                      <option value="pre_2002">Before 2002</option>
                      <option value="2002_2013">2002 – 2013</option>
                      <option value="2013_present">2013 – Present</option>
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
                        recalcEditRental('family', editOrdinancePeriod, editPlotWidthM, editPlotHeightM, editStagedPlot);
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
                            recalcEditRental('family', editOrdinancePeriod, editPlotWidthM, e.target.value, editStagedPlot);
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
                            recalcEditRental('family', editOrdinancePeriod, e.target.value, editPlotHeightM, editStagedPlot);
                          }}
                          placeholder="Width (m)"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none"
                        />
                      </div>
                      {(parseFloat(editPlotHeightM) || 0) > 0 && (parseFloat(editPlotWidthM) || 0) > 0 && (
                        <p className="text-[9px] text-slate-400 font-medium">
                          {((parseFloat(editPlotHeightM) || 0) * (parseFloat(editPlotWidthM) || 0)).toFixed(2)} sq m ×
                          10 yrs × ₱{(rateRowForPeriod(familyRates, editOrdinancePeriod)?.annual ?? familyLotRate).toLocaleString()}/sq m/yr (ordinance)
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-bold text-slate-600">Total Price (auto-computed)</span>
                  <span className="text-base font-heading font-bold text-emerald-800">
                    ₱{(parseFloat(editTotalAmount) || 0).toLocaleString()}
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
                <p className="text-[9px] font-bold text-emerald-700 uppercase tracking-wider mb-1.5">New Deceased</p>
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
                <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Previously Interred on This Plot</p>
                {editOldDeceasedRecords.length > 0 ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden mb-4">
                    <div className="grid grid-cols-3 gap-3 px-3 py-1.5 bg-slate-100 text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                      <span>Name</span>
                      <span>Date of Birth</span>
                      <span>Date Died</span>
                    </div>
                    {editOldDeceasedRecords.map((rec, i) => (
                      <div key={i} className="grid grid-cols-3 gap-3 px-3 py-2 border-t border-slate-100 text-[11px] text-slate-700">
                        <span className="font-semibold">{rec.name || '—'}</span>
                        <span>{rec.date_of_birth ? new Date(rec.date_of_birth).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>
                        <span>{rec.date_died ? new Date(rec.date_died).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-400 italic mb-4">No previous deceased records found for this plot.</p>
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
                      placeholder={latestContractPayment(editingContract.id)?.receipt_number ?? 'e.g. OR-2026-00001'}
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
                      {editExpirationDate
                        ? new Date(editExpirationDate).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
                        : <span className="text-slate-400 font-normal">—</span>}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Term Status</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {(() => {
                        const s = computeTermStatusFromDates(editExpirationDate);
                        if (!s) return <span className="text-slate-400 font-normal">—</span>;
                        const colors = { Active: 'text-emerald-700', 'Expiring Soon': 'text-amber-600', Expired: 'text-rose-600' };
                        return <span className={colors[s as keyof typeof colors] ?? ''}>{s}</span>;
                      })()}
                    </div>
                  </div>
                </div>

                {/* Row 3: Payment */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Rental Price (₱)</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800">
                      ₱{(parseFloat(editTotalAmount) || 0).toLocaleString()}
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
                      Balance ₱{Math.max(0, (parseFloat(editTotalAmount) || 0) - (parseFloat(editAmountPaid) || 0)).toLocaleString()}
                    </p>
                  </div>
                </div>
              </ContractFormSection>

              {/* ── SECTION 6: RCC Details ── */}
              <ContractFormSection title="RCC Details" description="Preparer and collection information">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Preparer — Staff</label>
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
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Preparer Name</label>
                    <input
                      type="text"
                      value={editPreparerChoice === '__manual__' ? editPreparerName : (rccStaff.find((s) => s.id === editPreparerChoice)?.name ?? editPreparerName)}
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
                      value={editPreparerChoice === '__manual__' ? editPreparerTitle : (rccStaff.find((s) => s.id === editPreparerChoice)?.title ?? editPreparerTitle)}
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
                  onClick={() => { setEditingContract(null); setEditPlotStacks([]); setEditSelectedSpaceNumber(''); }}
                  className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-center"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-amber-600 hover:bg-amber-500 text-white font-bold py-2.5 rounded-xl shadow-sm"
                >
                  Save Deed Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL: VIEW CONTRACT DEED (read-only) --- */}
      {viewingContract && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full p-6 space-y-4 text-slate-900 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Contract Deed Details</h3>
              <button onClick={() => setViewingContract(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="space-y-4 text-xs font-semibold">

              {/* ── SECTION 1: Informant / Lessee ── */}
              <ContractFormSection title="Informant / Lessee" description="Client details and current plot assignment">
                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-emerald-700">{viewingContract.contract_number || viewingContract.id}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${CONTRACT_STATUS_BADGE[viewingContract.status]?.className ?? 'bg-slate-100 text-slate-600 border-slate-300'}`}>
                      {CONTRACT_STATUS_BADGE[viewingContract.status]?.label ?? viewingContract.status}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    Lessee: <span className="font-bold text-slate-900">{viewingContract.client?.full_name || 'N/A'}</span>
                    {viewingContract.client?.address ? ` — ${viewingContract.client.address}` : ''}
                  </div>
                  <div className="text-slate-600">
                    Plot:{' '}
                    {viewingContract.plot ? (
                      <span className="font-bold text-emerald-800">
                        #{viewingContract.plot.plot_number} (Sec {viewingContract.plot.section})
                        {Number(viewingContract.plot.ordinance_price ?? viewingContract.plot.price ?? 0) > 0 && (
                          <> · ₱{Number(viewingContract.plot.ordinance_price ?? viewingContract.plot.price).toLocaleString()}</>
                        )}
                      </span>
                    ) : (
                      <span className="italic text-slate-400">No plot assigned</span>
                    )}
                  </div>
                </div>
              </ContractFormSection>

              {/* ── SECTION 2: Plots ── */}
              <ContractFormSection title="Plots" description="Location, lot type, ordinance, and price">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Lot Type</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center capitalize">
                      {viewingContract.lot_type || '—'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Lot View</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center capitalize">
                      {viewingContract.lot_view || '—'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Ordinance Period</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {viewingContract.ordinance_period || '—'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Total Price</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      ₱{(viewingContract.total_amount || 0).toLocaleString()}
                    </div>
                  </div>
                  {viewingContract.lot_area != null && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Lot Area</label>
                      <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                        {viewingContract.lot_area} m²
                      </div>
                    </div>
                  )}
                  {viewingContract.dimension && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Dimension</label>
                      <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                        {viewingContract.dimension}
                      </div>
                    </div>
                  )}
                </div>
              </ContractFormSection>

              {/* ── SECTION 3: Contract Type ── */}
              <ContractFormSection title="Contract Type" description="New or renewal designation">
                <div className="grid grid-cols-2 gap-3">
                  <div className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold text-left ${
                    viewingContract.contract_type === 'new'
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}>
                    [ {viewingContract.contract_type === 'new' ? 'X' : '  '} ] New
                  </div>
                  <div className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold text-left ${
                    viewingContract.contract_type === 'renewal'
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}>
                    [ {viewingContract.contract_type === 'renewal' ? 'X' : '  '} ] Renewal
                  </div>
                </div>
              </ContractFormSection>

              {/* ── SECTION 4: Deceased Record ── */}
              <ContractFormSection title="Deceased Record" description="Details of the deceased interred on the lot">
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Deceased Name</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {viewingContract.deceased_record?.full_name || viewingContract.deceased_name_new || '—'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Date of Birth</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {(viewingContract.deceased_record?.date_of_birth || viewingContract.born_on_new)
                        ? new Date(viewingContract.deceased_record?.date_of_birth || viewingContract.born_on_new!).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Died</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {(viewingContract.deceased_record?.date_of_death || viewingContract.died_on_new)
                        ? new Date(viewingContract.deceased_record?.date_of_death || viewingContract.died_on_new!).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
                        : '—'}
                    </div>
                  </div>
                </div>
                {viewingContract.deceased_name_old && (
                  <div className="mt-3">
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Previously Interred</label>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px] text-slate-700">
                      {viewingContract.deceased_name_old}
                      {viewingContract.died_on_old && (
                        <> — Died {new Date(viewingContract.died_on_old).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}</>
                      )}
                    </div>
                  </div>
                )}
              </ContractFormSection>

              {/* ── SECTION 5: Term of Contract ── */}
              <ContractFormSection title="Term of Contract" description="OR reference, rental period, and payment">
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">OR No.</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-mono font-bold text-slate-800 min-h-[42px] flex items-center">
                      {viewingContract.or_number || latestContractPayment(viewingContract.id)?.receipt_number || '—'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Paid</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {viewingContract.date_paid ? new Date(viewingContract.date_paid).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3 mb-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Commence Date</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {viewingContract.commencement_date ? new Date(viewingContract.commencement_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Due Date</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {viewingContract.expiration_date ? new Date(viewingContract.expiration_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Term Status</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {(() => {
                        const s = computeTermStatusFromDates(viewingContract.expiration_date || '');
                        if (!s) return <span className="text-slate-400 font-normal">—</span>;
                        const colors = { Active: 'text-emerald-700', 'Expiring Soon': 'text-amber-600', Expired: 'text-rose-600' };
                        return <span className={colors[s as keyof typeof colors] ?? ''}>{s}</span>;
                      })()}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Rental Price (₱)</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      ₱{(viewingContract.total_amount || 0).toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Amount Paid / Balance</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      ₱{(viewingContract.amount_paid ?? 0).toLocaleString()} / ₱{(viewingContract.balance_remaining ?? Math.max(0, (viewingContract.total_amount || 0) - (viewingContract.amount_paid ?? 0))).toLocaleString()}
                    </div>
                  </div>
                </div>
              </ContractFormSection>

              {/* ── SECTION 6: RCC Details ── */}
              <ContractFormSection title="RCC Details" description="Preparer information">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">User's Name</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {viewingContract.preparedBy?.full_name || viewingContract.prepared_by_name || '—'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Title</label>
                    <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 font-bold text-slate-800 min-h-[42px] flex items-center">
                      {viewingContract.prepared_by_title || viewingContract.preparedBy?.title || '—'}
                    </div>
                  </div>
                </div>
              </ContractFormSection>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                onClick={() => setViewingContract(null)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 px-5 rounded-xl text-center"
              >
                Close
              </button>
              <button
                onClick={() => {
                  const ctr = viewingContract;
                  setViewingContract(null);
                  if (ctr) handleOpenEdit(ctr);
                }}
                className="flex-1 bg-amber-600 hover:bg-amber-500 text-white font-bold py-2.5 rounded-xl shadow-sm flex items-center justify-center gap-2"
              >
                <Edit className="w-4 h-4" />
                <span>Edit Deed</span>
              </button>
              <button
                onClick={() => {
                  const url = `/api/contracts/${viewingContract.id}/preview`;
                  setViewingContract(null);
                  window.open(url, '_blank');
                }}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl shadow-sm flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" />
                Print Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL: VIEW INQUIRY DETAILS --- */}
      {viewingInquiry && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 text-slate-900 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Inquiry Details</h3>
              <button onClick={() => setViewingInquiry(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="space-y-3 text-xs font-semibold">
              {/* Inquirer Info */}
              <div className="bg-slate-50 rounded-xl p-4 space-y-2">
                <h4 className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Inquirer</h4>
                <div className="grid grid-cols-2 gap-2">
                  <div><span className="text-slate-500">Name:</span> <span className="font-bold text-slate-900">{viewingInquiry.full_name || [viewingInquiry.inquirer_last_name, viewingInquiry.inquirer_first_name, viewingInquiry.inquirer_middle_initial].filter(Boolean).join(', ') || 'N/A'}</span></div>
                  <div><span className="text-slate-500">Contact:</span> <span className="font-bold text-slate-900">{viewingInquiry.contact_number || '—'}</span></div>
                  <div><span className="text-slate-500">Email:</span> <span className="font-bold text-slate-900">{viewingInquiry.email || '—'}</span></div>
                  <div><span className="text-slate-500">Gender:</span> <span className="font-bold text-slate-900">{viewingInquiry.inquirer_gender || '—'}</span></div>
                </div>
              </div>

              {/* Plot & Cemetery */}
              <div className="bg-slate-50 rounded-xl p-4 space-y-2">
                <h4 className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Lot / Cemetery</h4>
                <div className="grid grid-cols-2 gap-2">
                  <div><span className="text-slate-500">Plot:</span> <span className="font-bold text-slate-900">Lot #{viewingInquiry.plot?.plot_number || '—'} (Sec {viewingInquiry.plot?.section || '—'})</span></div>
                  <div><span className="text-slate-500">Cemetery:</span> <span className="font-bold text-slate-900">{viewingInquiry.cemetery_name || '—'}</span></div>
                  <div><span className="text-slate-500">Lot Type:</span> <span className="font-bold text-slate-900">{viewingInquiry.lot_type || '—'}</span></div>
                  <div><span className="text-slate-500">Quoted Price:</span> <span className="font-bold text-slate-900">₱{(viewingInquiry.quoted_price ?? 0).toLocaleString()}</span></div>
                </div>
              </div>

              {/* Deceased Info */}
              <div className="bg-slate-50 rounded-xl p-4 space-y-2">
                <h4 className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Deceased</h4>
                <div className="grid grid-cols-2 gap-2">
                  <div><span className="text-slate-500">Name:</span> <span className="font-bold text-slate-900">{[viewingInquiry.deceased_last_name, viewingInquiry.deceased_first_name, viewingInquiry.deceased_middle_initial].filter(Boolean).join(', ') || '—'}</span></div>
                  <div><span className="text-slate-500">Gender:</span> <span className="font-bold text-slate-900">{viewingInquiry.deceased_gender || '—'}</span></div>
                  <div><span className="text-slate-500">Date of Birth:</span> <span className="font-bold text-slate-900">{viewingInquiry.deceased_date_of_birth ? new Date(viewingInquiry.deceased_date_of_birth).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' }) : '—'}</span></div>
                  <div><span className="text-slate-500">Date of Death:</span> <span className="font-bold text-slate-900">{viewingInquiry.deceased_date_of_death ? new Date(viewingInquiry.deceased_date_of_death).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' }) : '—'}</span></div>
                </div>
              </div>

              {/* Inquiry Meta */}
              <div className="bg-slate-50 rounded-xl p-4 space-y-2">
                <h4 className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Inquiry Info</h4>
                <div className="grid grid-cols-2 gap-2">
                  <div><span className="text-slate-500">Date:</span> <span className="font-bold text-slate-900">{viewingInquiry.inquiry_date ? new Date(viewingInquiry.inquiry_date).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}</span></div>
                  <div><span className="text-slate-500">Status:</span> <span className="font-bold text-slate-900">{viewingInquiry.status}</span></div>
                  {viewingInquiry.message && (
                    <div className="col-span-2"><span className="text-slate-500">Message:</span> <span className="font-bold text-slate-900">{viewingInquiry.message}</span></div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              {viewingInquiry.status === 'approved' && (
                <button
                  onClick={() => {
                    setViewingInquiry(null);
                    handleConvertToContract(viewingInquiry);
                  }}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Proceed to Contract
                </button>
              )}
              <button onClick={() => setViewingInquiry(null)} className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-4 py-2 rounded-xl text-xs transition-all cursor-pointer">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 3: DELETE CONFIRM --- */}
      {deletingContractId && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-sm w-full p-6 space-y-4 text-slate-900 shadow-2xl relative text-center">
            <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-600">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">Revoke / Delete Deed?</h3>
              <p className="text-xs text-slate-500 font-medium">
                This will delete the Deed contract record from the register database. Linked plots will revert status.
              </p>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                onClick={() => setDeletingContractId(null)}
                className="w-1/2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2 rounded-xl text-xs"
              >
                Cancel
              </button>
              <button
                onClick={() => deletingContractId && handleDeleteContract(deletingContractId)}
                className="w-1/2 bg-rose-600 hover:bg-rose-500 text-white font-bold py-2 rounded-xl text-xs transition-all active:scale-95"
              >
                Yes, Revoke
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 4: DEED PREVIEW / PRINT (Official MTO.F.004 replica) --- */}
      {selectedContract && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative">
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <div>
                <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">MTO.F.004</span>
                <h2 className="text-lg font-heading italic font-bold text-slate-900">Cemetery Lot Rental Contract</h2>
              </div>
              <button onClick={() => setSelectedContract(null)} className="p-1.5 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="p-6">
              <CemeteryLotRentalContract contract={selectedContract} />

              <div className="mt-6 border-t border-slate-200 pt-4 space-y-3">
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <span className="text-slate-500 font-bold block uppercase text-[10px]">Approvals</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                      <div>
                        <span className="text-slate-500 block text-[10px] uppercase font-bold">Treasurer</span>
                        <span className="font-bold text-slate-900 text-xs">{selectedContract.approved_by_treasurer_at ? new Date(selectedContract.approved_by_treasurer_at).toLocaleString() : 'Not yet signed'}</span>
                      </div>
                      <button
                        onClick={() => handleApproveTreasurer(selectedContract)}
                        disabled={!!selectedContract.approved_by_treasurer_at}
                        title={selectedContract.approved_by_treasurer_at ? 'Treasurer signature recorded' : 'Check when the Treasurer has signed the printed contract'}
                        className={`shrink-0 w-7 h-7 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer ${selectedContract.approved_by_treasurer_at ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-slate-400 hover:border-emerald-500 hover:text-emerald-600'}`}
                      >
                        {selectedContract.approved_by_treasurer_at ? <BadgeCheck className="w-4 h-4" /> : <Check className="w-4 h-4" />}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                      <div>
                        <span className="text-slate-500 block text-[10px] uppercase font-bold">Mayor</span>
                        <span className="font-bold text-slate-900 text-xs">{selectedContract.approved_by_mayor_at ? new Date(selectedContract.approved_by_mayor_at).toLocaleString() : 'Not yet signed'}</span>
                      </div>
                      <button
                        onClick={() => handleApproveMayor(selectedContract)}
                        disabled={!!selectedContract.approved_by_mayor_at || !selectedContract.approved_by_treasurer_at}
                        title={!selectedContract.approved_by_treasurer_at ? 'Check the Treasurer first' : selectedContract.approved_by_mayor_at ? 'Mayor signature recorded' : 'Check when the Mayor has signed the printed contract'}
                        className={`shrink-0 w-7 h-7 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer disabled:cursor-default ${selectedContract.approved_by_mayor_at ? 'bg-sky-600 border-sky-600 text-white' : selectedContract.approved_by_treasurer_at ? 'bg-white border-slate-300 text-slate-400 hover:border-sky-500 hover:text-sky-600' : 'bg-white border-slate-200 text-slate-200'}`}
                      >
                        {selectedContract.approved_by_mayor_at ? <BadgeCheck className="w-4 h-4" /> : <Check className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-400 font-medium">
                    Tick the box once you have seen the signature on the printed contract at the Treasurer&apos;s / Mayor&apos;s office.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 mt-4">
                {selectedContract.status === 'paid' && (
                  <button
                    onClick={handleGenerateContract}
                    className="flex-1 min-w-[140px] bg-violet-600 hover:bg-violet-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <FileText className="w-4 h-4" />
                    <span>Generate Contract</span>
                  </button>
                )}

                {selectedContract.status === 'approved' && (
                  <button
                    onClick={handleReleaseContract}
                    className="flex-1 min-w-[140px] bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Release Contract</span>
                  </button>
                )}

                <button
                  onClick={() => selectedContract && window.open(`/api/contracts/${selectedContract.id}/preview`, '_blank')}
                  className="flex-1 min-w-[140px] bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Preview</span>
                </button>
                <button
                  onClick={() => setSelectedContract(null)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold px-6 py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 5: IMPORT --- */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 text-slate-900 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Import Deed Contracts</h3>
              <button onClick={() => { setShowImportModal(false); setImportPreview([]); }} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <p className="text-xs text-slate-500 font-medium leading-relaxed">
              Upload a comma-separated values (.csv) layout matching columns: 
              <span className="font-bold text-slate-800"> Contract Number, Client Name, Contact Number, Plot Number, Contract Type, Total Amount, Payment Type</span>.
            </p>

            <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Starter Layout:</span>
              <button
                onClick={handleDownloadTemplate}
                className="bg-white hover:bg-slate-100 border border-slate-200 px-3 py-1 rounded-lg text-[10px] font-bold text-emerald-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Starter CSV</span>
              </button>
            </div>

            <div className="border-2 border-dashed border-slate-200 hover:border-emerald-600 bg-slate-50 hover:bg-emerald-50/5 rounded-2xl p-6 text-center cursor-pointer relative transition-all group">
              <input
                type="file"
                accept=".csv"
                onChange={handleFileChange}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
              <FileSpreadsheet className="w-8 h-8 text-slate-300 group-hover:text-emerald-600 mx-auto mb-2 transition-colors" />
              <span className="text-xs font-bold text-slate-700 block">Click or Drag & Drop Excel CSV</span>
              <span className="text-[10px] text-slate-400 font-medium block mt-1">Accepts CSV files up to 5MB</span>
            </div>

            {importError && (
              <div className="p-3.5 bg-rose-50 border border-rose-150 rounded-2xl text-[11px] text-rose-700 font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}

            {importPreview.length > 0 && (
              <div className="space-y-2">
                <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider bg-emerald-50 px-2 py-0.5 rounded-md">
                  Parsed {importPreview.length} deed contracts successfully
                </span>
                <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-xl bg-slate-50/50 p-1">
                  <table className="w-full text-left text-[10px] text-slate-500">
                    <thead className="bg-slate-100 text-slate-500 uppercase text-[8px] tracking-wider font-bold">
                      <tr>
                        <th className="p-2">Contract #</th>
                        <th className="p-2">Client Name</th>
                        <th className="p-2">Assigned Plot</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-medium">
                      {importPreview.slice(0, 4).map((row, index) => (
                        <tr key={index}>
                          <td className="p-2 text-slate-800 font-bold">{row.contract_number}</td>
                          <td className="p-2">{row.client_name}</td>
                          <td className="p-2 text-emerald-700 font-bold">{row.plot_number_display}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => { setShowImportModal(false); setImportPreview([]); }}
                className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-center cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={importPreview.length === 0 || importLoading}
                onClick={handleConfirmImport}
                className="flex-1 bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-100 text-white disabled:text-slate-400 font-bold py-2.5 rounded-xl text-xs text-center shadow-sm"
              >
                {importLoading ? 'Importing Deeds...' : 'Confirm & Import Records'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed top-5 right-5 z-[60] flex items-center gap-2.5 bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-2xl text-xs font-bold text-slate-800">
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

ContractsPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
