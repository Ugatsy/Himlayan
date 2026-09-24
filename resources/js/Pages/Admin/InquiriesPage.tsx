import React, { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { router } from '@inertiajs/react';
import {
  Search,
  Plus,
  Filter,
  Check,
  X,
  FileText,
  User,
  Phone,
  Mail,
  Eye,
  Edit,
  Trash2,
  RefreshCw,
  AlertTriangle,
  MapPin,
  Calendar,
  MessageSquare
} from 'lucide-react';
import { Inquiry, Plot } from '@/types';
import RccLayout from '@/Layouts/RccLayout';

export default function InquiriesPage() {
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [plots, setPlots] = useState<Plot[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [selectedInquiry, setSelectedInquiry] = useState<Inquiry | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingInquiry, setEditingInquiry] = useState<Inquiry | null>(null);
  const [deletingInquiryId, setDeletingInquiryId] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [inquirerFirstName, setInquirerFirstName] = useState('');
  const [inquirerLastName, setInquirerLastName] = useState('');
  const [inquirerMiddleInitial, setInquirerMiddleInitial] = useState('');
  const [inquirerGender, setInquirerGender] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [email, setEmail] = useState('');
  const [plotId, setPlotId] = useState('');
  const [deceasedFirstName, setDeceasedFirstName] = useState('');
  const [deceasedLastName, setDeceasedLastName] = useState('');
  const [deceasedMiddleInitial, setDeceasedMiddleInitial] = useState('');
  const [deceasedGender, setDeceasedGender] = useState('');
  const [requestedBurialDate, setRequestedBurialDate] = useState('');
  const [message, setMessage] = useState('');

  const [addTown, setAddTown] = useState('');
  const [addBarangay, setAddBarangay] = useState('');

  const [editFullName, setEditFullName] = useState('');
  const [editInquirerFirstName, setEditInquirerFirstName] = useState('');
  const [editInquirerLastName, setEditInquirerLastName] = useState('');
  const [editInquirerMiddleInitial, setEditInquirerMiddleInitial] = useState('');
  const [editInquirerGender, setEditInquirerGender] = useState('');
  const [editContactNumber, setEditContactNumber] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPlotId, setEditPlotId] = useState('');
  const [editDeceasedFirstName, setEditDeceasedFirstName] = useState('');
  const [editDeceasedLastName, setEditDeceasedLastName] = useState('');
  const [editDeceasedMiddleInitial, setEditDeceasedMiddleInitial] = useState('');
  const [editDeceasedGender, setEditDeceasedGender] = useState('');
  const [editRequestedBurialDate, setEditRequestedBurialDate] = useState('');
  const [editMessage, setEditMessage] = useState('');
  const [editStatus, setEditStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');

  const [editTown, setEditTown] = useState('');
  const [editBarangay, setEditBarangay] = useState('');
  const [editTownLegacy, setEditTownLegacy] = useState('');
  const [editBarangayLegacy, setEditBarangayLegacy] = useState('');

  const [municipalities, setMunicipalities] = useState<string[]>([]);
  const [addBarangays, setAddBarangays] = useState<string[]>([]);
  const [editBarangays, setEditBarangays] = useState<string[]>([]);
  const [addressLoading, setAddressLoading] = useState(true);

  const fetchInquiries = async () => {
    setLoading(true);
    try {
      const res = await window.axios.get('/api/inquiries');
      if (res.data?.success) {
        setInquiries(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching inquiries:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchPlots = async () => {
    try {
      const res = await window.axios.get('/api/plots');
      if (res.data?.success) {
        setPlots(res.data.data);
        if (res.data.data.length > 0) {
          setPlotId(res.data.data[0].id);
        }
      }
    } catch (err) {
      console.error('Error fetching plots:', err);
    }
  };

  useEffect(() => {
    fetchInquiries();
    fetchPlots();
  }, []);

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
    if (!addTown) { setAddBarangays([]); setAddBarangay(''); return; }
    let cancelled = false;
    const fetch = async () => {
      try {
        const res = await window.axios.get('/api/inquirer/barangays', { params: { municipality: addTown } });
        if (!cancelled && res.data?.success && Array.isArray(res.data.data)) {
          setAddBarangays(res.data.data);
        }
      } catch { if (!cancelled) setAddBarangays([]); }
    };
    fetch();
    return () => { cancelled = true; };
  }, [addTown]);

  useEffect(() => {
    if (!editTown) { setEditBarangays([]); setEditBarangayLegacy(''); return; }
    let cancelled = false;
    const fetch = async () => {
      try {
        const res = await window.axios.get('/api/inquirer/barangays', { params: { municipality: editTown } });
        if (!cancelled && res.data?.success && Array.isArray(res.data.data)) {
          setEditBarangays(res.data.data);
          const existingBrgy = editingInquiry?.informant_address_brgy || '';
          if (existingBrgy && !res.data.data.includes(existingBrgy)) {
            setEditBarangayLegacy(existingBrgy);
            setEditBarangay('');
          } else {
            setEditBarangayLegacy('');
            setEditBarangay(existingBrgy);
          }
        }
      } catch { if (!cancelled) { setEditBarangays([]); setEditBarangayLegacy(''); } }
    };
    fetch();
    return () => { cancelled = true; };
  }, [editTown]);

  const handleStatusChange = async (id: string, status: string) => {
    try {
      const res = await window.axios.patch(`/api/inquiries/${id}`, { status });
      if (res.data?.success) {
        window.dispatchEvent(new CustomEvent('himlayan_plots_updated'));
        localStorage.setItem('himlayan_plots_updated_at', Date.now().toString());
        fetchInquiries();
      }
    } catch (err) {
      console.error('Error updating inquiry status:', err);
    }
  };

  const handleAddInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await window.axios.post('/api/inquiries', {
        inquirer_first_name: inquirerFirstName,
        inquirer_last_name: inquirerLastName,
        inquirer_middle_initial: inquirerMiddleInitial || undefined,
        inquirer_gender: inquirerGender || undefined,
        contact_number: contactNumber,
        email,
        plot_id: plotId || undefined,
        message,
        requested_burial_date: requestedBurialDate || undefined,
        deceased_first_name: deceasedFirstName,
        deceased_last_name: deceasedLastName,
        deceased_middle_initial: deceasedMiddleInitial || undefined,
        deceased_gender: deceasedGender || undefined,
        informant_address_town: addTown || undefined,
        informant_address_brgy: addBarangay || undefined,
      });

      if (res.data?.success) {
        setShowAddModal(false);
        setInquirerFirstName('');
        setInquirerLastName('');
        setInquirerMiddleInitial('');
        setInquirerGender('');
        setContactNumber('');
        setEmail('');
        setMessage('');
        setDeceasedFirstName('');
        setDeceasedLastName('');
        setDeceasedMiddleInitial('');
        setDeceasedGender('');
        setRequestedBurialDate('');
        setAddTown('');
        setAddBarangay('');
        fetchInquiries();
      }
    } catch (err) {
      console.error('Error adding inquiry:', err);
    }
  };

  const handleOpenEdit = (inq: Inquiry) => {
    setEditingInquiry(inq);
    setEditFullName(inq.full_name || '');
    setEditInquirerFirstName(inq.inquirer_first_name || '');
    setEditInquirerLastName(inq.inquirer_last_name || '');
    setEditInquirerMiddleInitial(inq.inquirer_middle_initial || '');
    setEditInquirerGender(inq.inquirer_gender || '');
    setEditContactNumber(inq.contact_number || '');
    setEditEmail(inq.email || '');
    setEditPlotId(inq.plot_id || '');
    setEditDeceasedFirstName(inq.deceased_first_name || '');
    setEditDeceasedLastName(inq.deceased_last_name || '');
    setEditDeceasedMiddleInitial(inq.deceased_middle_initial || '');
    setEditDeceasedGender(inq.deceased_gender || '');
    setEditRequestedBurialDate(inq.requested_burial_date || '');
    setEditMessage(inq.message || '');
    setEditStatus(inq.status as 'pending' | 'approved' | 'rejected');

    const existingTown = inq.informant_address_town || '';
    const existingBrgy = inq.informant_address_brgy || '';
    const townIsValid = municipalities.includes(existingTown);
    setEditTownLegacy(townIsValid ? '' : existingTown);
    setEditTown(townIsValid ? existingTown : '');
    setEditBarangayLegacy('');
    setEditBarangay(existingBrgy);
  };

  const handleEditInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInquiry) return;
    try {
      const res = await window.axios.put(`/api/inquiries/${editingInquiry.id}`, {
        inquirer_first_name: editInquirerFirstName || undefined,
        inquirer_last_name: editInquirerLastName || undefined,
        inquirer_middle_initial: editInquirerMiddleInitial || undefined,
        inquirer_gender: editInquirerGender || undefined,
        contact_number: editContactNumber,
        email: editEmail || undefined,
        plot_id: editPlotId || undefined,
        deceased_first_name: editDeceasedFirstName || undefined,
        deceased_last_name: editDeceasedLastName || undefined,
        deceased_middle_initial: editDeceasedMiddleInitial || undefined,
        deceased_gender: editDeceasedGender || undefined,
        requested_burial_date: editRequestedBurialDate || undefined,
        message: editMessage || undefined,
        status: editStatus,
        informant_address_town: editTown || editTownLegacy || undefined,
        informant_address_brgy: editBarangay || editBarangayLegacy || undefined,
      });

      if (res.data?.success) {
        setEditingInquiry(null);
        fetchInquiries();
      }
    } catch (err) {
      console.error('Error updating inquiry:', err);
    }
  };

  const handleDeleteInquiry = async (id: string) => {
    try {
      const res = await window.axios.delete(`/api/inquiries/${id}`);
      if (res.data?.success) {
        setDeletingInquiryId(null);
        fetchInquiries();
      }
    } catch (err) {
      console.error('Error deleting inquiry:', err);
    }
  };

  // Deed button: ensure a draft lot rental contract exists for the inquiry,
  // then open the Edit Contract Deed form prefilled from the inquiry.
  const handleDeedClick = async (inq: Inquiry) => {
    if (inq.contract) {
      router.visit(`/rcc/contracts?contract=${inq.contract.id}&open=edit`);
      return;
    }
    try {
      const res = await window.axios.post(`/api/inquiries/${inq.id}/create-contract`);
      if (res.data?.success && res.data.data?.id) {
        router.visit(`/rcc/contracts?contract=${res.data.data.id}&open=edit`);
      } else {
        router.visit('/rcc/contracts?open=create');
      }
    } catch (err) {
      router.visit('/rcc/contracts?open=create');
    }
  };

  const filtered = inquiries.filter((inq) => {
    const matchesSearch =
      (inq.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (inq.email || '').toLowerCase().includes(search.toLowerCase()) ||
      (inq.contact_number || '').includes(search) ||
      (inq.message || '').toLowerCase().includes(search.toLowerCase());

    const matchesStatus = statusFilter === 'all' || inq.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6">
      {/* Header section */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 border border-slate-200/80 rounded-3xl shadow-xs">
        {/* Header */}
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Public Service Desk</span>
          <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Plot Reservation Inquiries</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Process inquiries from portal reservations, update clients, and coordinate plot reservations.
          </p>
        </div>
      </div>

      {/* Filter / Search Bar */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs flex flex-col lg:flex-row items-center justify-between gap-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3 w-full">
          <div className="relative w-full md:max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search inquirer name, email, phone..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/10 transition-all font-medium"
            />
          </div>

          <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent border-none text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0 justify-end">
          <button
            onClick={fetchInquiries}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
          >
            <RefreshCw className="w-3.5 h-3.5 text-emerald-700" />
            <span>Refresh</span>
          </button>

          <button
            onClick={() => setShowAddModal(true)}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Inquiry</span>
          </button>
        </div>
      </div>

      {/* Table Section */}
      <div className="bg-white border border-slate-200/80 rounded-3xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-slate-500 text-xs">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="font-semibold text-slate-400">Loading reservation inquiries...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-16 text-center text-slate-400 text-xs space-y-2">
            <MessageSquare className="w-10 h-10 text-slate-200 mx-auto" />
            <p className="font-bold text-slate-500">No inquiries match the active criteria.</p>
          </div>
        ) : (
          <>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                <tr>
                  <th className="p-4 pl-6">Client Name</th>
                  <th className="p-4">Contact Information</th>
                  <th className="p-4">Requested Lot / Deceased</th>
                  <th className="p-4">Inquiry Message</th>
                  <th className="p-4">Status</th>
                  <th className="p-4 text-right pr-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-semibold">
                {filtered.map((inq) => (
                  <tr key={inq.id} className="hover:bg-slate-50/50 transition-colors">
                    {/* Name */}
                    <td className="p-4 pl-6 font-bold text-slate-900 text-sm">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center font-bold text-[11px] text-slate-700 uppercase shrink-0">
                          {(inq.full_name || '').substring(0, 2)}
                        </div>
                        <div>
                          <span>{inq.full_name || ''}</span>
                          {inq.created_at && (
                            <span className="block text-[10px] text-slate-400 font-medium mt-0.5">
                              Submitted {new Date(inq.created_at).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Contact Info */}
                    <td className="p-4 text-slate-600 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>{inq.contact_number || ''}</span>
                      </div>
                      {inq.email && (
                        <div className="flex items-center gap-1.5 text-slate-400">
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span>{inq.email}</span>
                        </div>
                      )}
                    </td>

                    {/* Requested Plot / Deceased */}
                    <td className="p-4 space-y-1 text-slate-600">
                      {inq.cemetery_name ? (
                        <div className="flex items-center gap-1 text-emerald-700 font-bold">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>{inq.cemetery_name}</span>
                        </div>
                      ) : inq.plot_id ? (
                        <div className="flex items-center gap-1 text-emerald-700 font-bold">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Lot #{inq.plot?.plot_number || inq.plot_id}</span>
                        </div>
                      ) : (
                        <div className="text-slate-400 italic">No Plot Selected</div>
                      )}

                      {inq.lot_type && (
                        <div className="text-[10px] font-bold text-slate-600">
                          {inq.lot_type === 'family'
                            ? `Family Lot × ${inq.lot_count ?? 1} (${(inq.lot_count ?? 1) * 2} sq m)`
                            : 'Individual Lot (2 sq m)'}
                          {inq.quoted_price != null && (
                            <span className="text-emerald-700"> · ₱{inq.quoted_price.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                          )}
                        </div>
                      )}

                      {inq.deceased_name && (
                        <div className="text-[10px] text-slate-500 font-medium">
                          Deceased: <span className="font-bold text-slate-700">{inq.deceased_name}</span>
                        </div>
                      )}

                      {inq.certificate_of_death && (
                        <a
                          href={`/storage/${inq.certificate_of_death}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 hover:text-emerald-900 underline"
                        >
                          <FileText className="w-3 h-3" />
                          View Certificate of Death
                        </a>
                      )}
                    </td>

                    {/* Message Details */}
                    <td className="p-4 max-w-xs text-slate-500 font-medium truncate italic" title={inq.message}>
                      "{inq.message || 'No remarks provided.'}"
                    </td>

                    {/* Status badge */}
                    <td className="p-4">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider ${
                          inq.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : inq.status === 'rejected'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-amber-100 text-amber-850 border border-amber-350'
                        }`}
                      >
                        {inq.status}
                      </span>
                    </td>

                    {/* Action Columns */}
                    <td className="p-4 text-right pr-6 space-x-1.5 whitespace-nowrap shrink-0">
                      {inq.status === 'pending' && (
                        <>
                          <button
                            onClick={() => handleStatusChange(inq.id, 'approved')}
                            className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg transition-colors cursor-pointer inline-flex"
                            title="Approve & Reserve Lot"
                          >
                            <Check className="w-3.5 h-3.5 font-bold" />
                          </button>

                          <button
                            onClick={() => handleStatusChange(inq.id, 'rejected')}
                            className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg transition-colors cursor-pointer inline-flex"
                            title="Reject Inquiry"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      <button
                        onClick={() => setSelectedInquiry(inq)}
                        className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="View Full Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => handleOpenEdit(inq)}
                        className="p-1.5 bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-800 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="Edit Details"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => setDeletingInquiryId(inq.id)}
                        className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="Delete Inquiry"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      {inq.status === 'approved' && (
                        <button
                          onClick={() => handleDeedClick(inq)}
                          className="p-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer inline-flex shadow-sm"
                          title={inq.contract ? 'Open Linked Contract' : 'Create Contract'}
                        >
                          <FileText className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {filtered.map((inq) => (
              <div key={inq.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center font-bold text-[11px] text-slate-700 uppercase shrink-0">
                      {(inq.full_name || '').substring(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900 text-sm block truncate">{inq.full_name || ''}</span>
                      {inq.created_at && (
                        <span className="block text-[10px] text-slate-400 font-medium">
                          Submitted {new Date(inq.created_at).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider shrink-0 ${
                      inq.status === 'approved'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : inq.status === 'rejected'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : 'bg-amber-100 text-amber-850 border border-amber-350'
                    }`}
                  >
                    {inq.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                  <span className="flex items-center gap-1">
                    <Phone className="w-3 h-3 text-emerald-700 shrink-0" />
                    {inq.contact_number || ''}
                  </span>
                  {inq.email && (
                    <span className="flex items-center gap-1 text-slate-400 truncate max-w-full">
                      <Mail className="w-3 h-3 shrink-0" />
                      <span className="truncate">{inq.email}</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {inq.cemetery_name ? (
                    <span className="flex items-center gap-1 text-emerald-700 font-bold">
                      <MapPin className="w-3 h-3" />
                      {inq.cemetery_name}
                    </span>
                  ) : inq.plot_id ? (
                    <span className="flex items-center gap-1 text-emerald-700 font-bold">
                      <MapPin className="w-3 h-3" />
                      Lot #{inq.plot?.plot_number || inq.plot_id}
                    </span>
                  ) : (
                    <span className="text-slate-400 italic">No Plot Selected</span>
                  )}
                  {inq.deceased_name && (
                    <span className="text-slate-500 font-medium">
                      Deceased: <span className="font-bold text-slate-700">{inq.deceased_name}</span>
                    </span>
                  )}
                </div>

                {inq.certificate_of_death && (
                  <a
                    href={`/storage/${inq.certificate_of_death}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 hover:text-emerald-900 underline"
                  >
                    <FileText className="w-3 h-3" />
                    View Certificate of Death
                  </a>
                )}

                {inq.message && (
                  <p className="text-[11px] text-slate-500 italic leading-snug">"{inq.message}"</p>
                )}

                <div className="flex items-center gap-1.5 pt-0.5">
                  {inq.status === 'pending' && (
                    <>
                      <button
                        onClick={() => handleStatusChange(inq.id, 'approved')}
                        className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg transition-colors cursor-pointer inline-flex"
                        title="Approve & Reserve Lot"
                      >
                        <Check className="w-3.5 h-3.5 font-bold" />
                      </button>
                      <button
                        onClick={() => handleStatusChange(inq.id, 'rejected')}
                        className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg transition-colors cursor-pointer inline-flex"
                        title="Reject Inquiry"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => setSelectedInquiry(inq)}
                    className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="View Full Details"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleOpenEdit(inq)}
                    className="p-1.5 bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-800 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="Edit Details"
                  >
                    <Edit className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setDeletingInquiryId(inq.id)}
                    className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="Delete Inquiry"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  {inq.status === 'approved' && (
                    <button
                      onClick={() => handleDeedClick(inq)}
                      className="p-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer inline-flex shadow-sm"
                      title={inq.contract ? 'Open Linked Contract' : 'Create Contract'}
                    >
                      <FileText className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          </>
        )}
      </div>

      {/* --- MODAL 1: VIEW DETAILS --- */}
      {selectedInquiry && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`bg-white border border-slate-200 rounded-3xl w-full p-6 text-slate-900 shadow-2xl relative overflow-hidden ${selectedInquiry.certificate_of_death ? 'max-w-4xl' : 'max-w-md'}`}>
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-emerald-600" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Inquiry Specifications</h3>
              <button onClick={() => setSelectedInquiry(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className={`mt-4 text-xs font-semibold ${selectedInquiry.certificate_of_death ? 'flex gap-5' : 'space-y-4'}`}>
              {/* Left: Inquiry Details */}
              <div className={`space-y-4 ${selectedInquiry.certificate_of_death ? 'flex-1 min-w-0' : ''}`}>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150 space-y-1">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Prospect Client</span>
                  <div className="text-sm font-extrabold text-slate-900">{selectedInquiry.full_name || ''}</div>
                  <div className="text-slate-500 text-[11px] font-mono mt-1">📞 {selectedInquiry.contact_number || ''}</div>
                  {Array.isArray(selectedInquiry.additional_contact_numbers) &&
                    selectedInquiry.additional_contact_numbers.length > 0 &&
                    selectedInquiry.additional_contact_numbers.map((num, i) => (
                      <div key={`p-${i}`} className="text-slate-500 text-[11px] font-mono">📞 {num}</div>
                    ))}
                  {selectedInquiry.email && <div className="text-slate-500 text-[11px] font-mono">✉️ {selectedInquiry.email}</div>}
                  {Array.isArray(selectedInquiry.additional_emails) &&
                    selectedInquiry.additional_emails.length > 0 &&
                    selectedInquiry.additional_emails.map((em, i) => (
                      <div key={`e-${i}`} className="text-slate-500 text-[11px] font-mono">✉️ {em}</div>
                    ))}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                    <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Assigned Plot</span>
                    <span className="font-bold text-emerald-700 block mt-1">
                      {selectedInquiry.cemetery_name
                        ? selectedInquiry.cemetery_name
                        : selectedInquiry.plot_id
                          ? `Lot #${selectedInquiry.plot?.plot_number || selectedInquiry.plot_id}`
                          : 'Unassigned'}
                    </span>
                  </div>

                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                    <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Inquiry Status</span>
                    <span className="font-extrabold text-amber-800 block uppercase mt-1 text-[10px]">
                      {selectedInquiry.status}
                    </span>
                  </div>
                </div>

                {selectedInquiry.contract && (
                  <div className="bg-emerald-50 p-3 rounded-2xl border border-emerald-200 flex items-center justify-between">
                    <div>
                      <span className="text-emerald-700 text-[10px] uppercase tracking-wider block font-bold">
                        Linked Contract
                      </span>
                      <span className="font-bold text-emerald-900 block mt-1">
                        {selectedInquiry.contract.contract_number || selectedInquiry.contract.id}
                      </span>
                    </div>
                    <button
                      onClick={() => router.visit(`/rcc/contracts?contract=${selectedInquiry.contract?.id}`)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition-colors cursor-pointer"
                    >
                      Open Deed
                    </button>
                  </div>
                )}

                {selectedInquiry.deceased_name && (
                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                    <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Deceased Individual</span>
                    <span className="font-bold text-slate-800 block mt-1">{selectedInquiry.deceased_name}</span>
                    {selectedInquiry.requested_burial_date && (
                      <span className="text-[10px] text-slate-400 block mt-1">
                        Requested Date: {selectedInquiry.requested_burial_date}
                      </span>
                    )}
                  </div>
                )}

                <div className="bg-amber-50/40 p-3.5 rounded-2xl border border-amber-100">
                  <span className="text-amber-700 text-[10px] uppercase tracking-wider block font-bold">Client Comments</span>
                  <p className="text-slate-600 font-medium italic mt-1 font-sans">
                    "{selectedInquiry.message || 'No comments attached.'}"
                  </p>
                </div>
              </div>

              {/* Right: Death Certificate Full View */}
              {selectedInquiry.certificate_of_death && (
                <div className="flex-1 min-w-0 flex flex-col">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block font-bold mb-2">
                    Certificate of Death
                  </span>
                  <div className="flex-1 rounded-2xl border border-slate-200 overflow-hidden bg-slate-50 flex items-center justify-center">
                    <img
                      src={`/storage/${selectedInquiry.certificate_of_death}`}
                      alt="Certificate of Death"
                      className="w-full h-full object-contain cursor-pointer hover:opacity-90 transition-opacity"
                      onClick={() => window.open(`/storage/${selectedInquiry.certificate_of_death}`, '_blank')}
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={() => setSelectedInquiry(null)}
              className="w-full bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer mt-4"
            >
              Close Inquiry Card
            </button>
          </div>
        </div>
      )}

      {/* --- MODAL 2: ADD INQUIRY --- */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 space-y-4 text-slate-900 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Add Reservation Inquiry</h3>
              <button onClick={() => setShowAddModal(false)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleAddInquiry} className="space-y-4 text-xs font-semibold">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1 uppercase tracking-wider">Inquirer Name</label>
                <div className="grid grid-cols-4 gap-2">
                  <input type="text" required value={inquirerLastName} onChange={(e) => setInquirerLastName(e.target.value)} placeholder="Last Name" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <input type="text" required value={inquirerFirstName} onChange={(e) => setInquirerFirstName(e.target.value)} placeholder="First Name" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <input type="text" value={inquirerMiddleInitial} onChange={(e) => setInquirerMiddleInitial(e.target.value)} placeholder="Middle Name" maxLength={100} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <select value={inquirerGender} onChange={(e) => setInquirerGender(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none cursor-pointer">
                    <option value="">Gender</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Contact Number *</label>
                  <input type="text" required value={contactNumber} onChange={(e) => setContactNumber(e.target.value)} placeholder="0917-000-0000" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Email Address</label>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@domain.com" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Municipality</label>
                  <select
                    value={addTown}
                    onChange={(e) => { setAddTown(e.target.value); setAddBarangay(''); }}
                    disabled={addressLoading}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 cursor-pointer focus:outline-none disabled:opacity-60"
                  >
                    <option value="">{addressLoading ? 'Loading...' : 'Select Municipality'}</option>
                    {municipalities.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Barangay</label>
                  <select
                    value={addBarangay}
                    onChange={(e) => setAddBarangay(e.target.value)}
                    disabled={!addTown}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 cursor-pointer focus:outline-none disabled:opacity-60"
                  >
                    <option value="">{!addTown ? 'Select municipality first' : 'Select Barangay'}</option>
                    {addBarangays.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Target Lot Designation</label>
                <select value={plotId} onChange={(e) => setPlotId(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 cursor-pointer focus:outline-none">
                  <option value="">-- No Specific Lot --</option>
                  {plots.map((p) => (
                    <option key={p.id} value={p.id}>Lot #{p.plot_number} (Section {p.section}) — {p.lot_type.replace('_', ' ')}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1 uppercase tracking-wider">Deceased Name</label>
                <div className="grid grid-cols-4 gap-2">
                  <input type="text" value={deceasedLastName} onChange={(e) => setDeceasedLastName(e.target.value)} placeholder="Last Name" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <input type="text" value={deceasedFirstName} onChange={(e) => setDeceasedFirstName(e.target.value)} placeholder="First Name" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <input type="text" value={deceasedMiddleInitial} onChange={(e) => setDeceasedMiddleInitial(e.target.value)} placeholder="Middle Name" maxLength={100} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <select value={deceasedGender} onChange={(e) => setDeceasedGender(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none cursor-pointer">
                    <option value="">Gender</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Proposed Burial Date</label>
                <input type="date" value={requestedBurialDate} onChange={(e) => setRequestedBurialDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Inquiry Specifications & Message</label>
                <textarea rows={2} required value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Enter details of what lot specifications the prospect client is looking for..." className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none" />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button type="button" onClick={() => setShowAddModal(false)} className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer text-center">Cancel</button>
                <button type="submit" className="flex-1 bg-emerald-700 hover:bg-emerald-600 text-white font-bold py-2.5 rounded-xl text-xs shadow-sm">Save Inquiry</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 3: EDIT INQUIRY --- */}
      {editingInquiry && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 space-y-4 text-slate-900 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Edit Inquiry Information</h3>
              <button onClick={() => setEditingInquiry(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleEditInquirySubmit} className="space-y-4 text-xs font-semibold">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1 uppercase tracking-wider">Inquirer Name</label>
                <div className="grid grid-cols-4 gap-2">
                  <input type="text" value={editInquirerLastName} onChange={(e) => setEditInquirerLastName(e.target.value)} placeholder="Last Name" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <input type="text" value={editInquirerFirstName} onChange={(e) => setEditInquirerFirstName(e.target.value)} placeholder="First Name" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <input type="text" value={editInquirerMiddleInitial} onChange={(e) => setEditInquirerMiddleInitial(e.target.value)} placeholder="Middle Name" maxLength={100} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <select value={editInquirerGender} onChange={(e) => setEditInquirerGender(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none cursor-pointer">
                    <option value="">Gender</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Contact Number *</label>
                  <input type="text" required value={editContactNumber} onChange={(e) => setEditContactNumber(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Email Address</label>
                  <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Municipality</label>
                  <select
                    value={editTown}
                    onChange={(e) => { setEditTown(e.target.value); setEditBarangay(''); setEditBarangayLegacy(''); }}
                    disabled={addressLoading}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 cursor-pointer focus:outline-none disabled:opacity-60"
                  >
                    <option value="">{addressLoading ? 'Loading...' : 'Select Municipality'}</option>
                    {editTownLegacy && (
                      <option value="" disabled>— Current: {editTownLegacy} —</option>
                    )}
                    {municipalities.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Barangay</label>
                  <select
                    value={editBarangay}
                    onChange={(e) => setEditBarangay(e.target.value)}
                    disabled={!editTown}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 cursor-pointer focus:outline-none disabled:opacity-60"
                  >
                    <option value="">{!editTown ? 'Select municipality first' : 'Select Barangay'}</option>
                    {editBarangayLegacy && (
                      <option value="" disabled>— Current: {editBarangayLegacy} —</option>
                    )}
                    {editBarangays.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Target Lot</label>
                  <select value={editPlotId} onChange={(e) => setEditPlotId(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none">
                    <option value="">None</option>
                    {plots.map((p) => (
                      <option key={p.id} value={p.id}>Lot #{p.plot_number} (Section {p.section})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Process Status</label>
                  <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as any)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none">
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1 uppercase tracking-wider">Deceased Name</label>
                <div className="grid grid-cols-4 gap-2">
                  <input type="text" value={editDeceasedLastName} onChange={(e) => setEditDeceasedLastName(e.target.value)} placeholder="Last Name" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <input type="text" value={editDeceasedFirstName} onChange={(e) => setEditDeceasedFirstName(e.target.value)} placeholder="First Name" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <input type="text" value={editDeceasedMiddleInitial} onChange={(e) => setEditDeceasedMiddleInitial(e.target.value)} placeholder="Middle Name" maxLength={100} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none" />
                  <select value={editDeceasedGender} onChange={(e) => setEditDeceasedGender(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none cursor-pointer">
                    <option value="">Gender</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Burial Date</label>
                <input type="date" value={editRequestedBurialDate} onChange={(e) => setEditRequestedBurialDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs" />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Inquiry Remarks</label>
                <textarea rows={2} value={editMessage} onChange={(e) => setEditMessage(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none" />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button type="button" onClick={() => setEditingInquiry(null)} className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer text-center">Cancel</button>
                <button type="submit" className="flex-1 bg-amber-600 hover:bg-amber-500 text-white font-bold py-2.5 rounded-xl text-xs shadow-sm">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 4: DELETE CONFIRM --- */}
      {deletingInquiryId && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-sm w-full p-6 space-y-4 text-slate-900 shadow-2xl relative text-center">
            <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-600">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">Are you sure?</h3>
              <p className="text-xs text-slate-500 font-medium">
                This will delete the reservation inquiry permanently. This cannot be reverted.
              </p>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                onClick={() => setDeletingInquiryId(null)}
                className="w-1/2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2 rounded-xl text-xs transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => deletingInquiryId && handleDeleteInquiry(deletingInquiryId)}
                className="w-1/2 bg-rose-600 hover:bg-rose-500 text-white font-bold py-2 rounded-xl text-xs transition-all active:scale-95"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

InquiriesPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;
