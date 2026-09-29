import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { X, User, Plus, RefreshCw, CreditCard } from 'lucide-react';
import type { Contract } from '@/types';
import type { DocumentEmailResult } from '@/types/workspace-state';
import { getApiErrorMessage } from '@/lib/apiError';
import RenewInformantFields, { emptyInformant } from './RenewInformantFields';
import type { InformantRow } from './RenewInformantFields';
import RenewExistingClientCard from './RenewExistingClientCard';
import RenewDeceasedSection from './RenewDeceasedSection';
import type { RenewDeceasedFields } from './RenewDeceasedSection';
import { clientEditPayload, seedClientRow, yearOf } from './renewClientMapping';

interface RenewContractModalProps {
  contract: Contract;
  onClose: () => void;
  onRenewed: (message: string, documentEmail?: DocumentEmailResult) => Promise<void> | void;
  onError: (message: string) => void;
}

/**
 * Renewal modal: term preview, Renew Only / Renew + New Deceased,
 * previous-contract client (read-only by default; Edit/Done toggles a local
 * editable grid — submitted only with Confirm Renew, discarded on close),
 * optional extra informants with multi contact/email, renewal payment,
 * optional new deceased (Inquirer-Form layout), submission. Workspace owns
 * open/close and post-renew refresh.
 */
export default function RenewContractModal({ contract, onClose, onRenewed, onError }: RenewContractModalProps) {
  const [addDeceased, setAddDeceased] = useState(false);
  const [deceased, setDeceased] = useState<RenewDeceasedFields>({
    firstName: '', lastName: '', middleInitial: '', gender: '', dob: '', dod: '',
  });
  const [client, setClient] = useState<InformantRow>(() => seedClientRow(contract));
  const [clientSeed, setClientSeed] = useState<InformantRow>(() => seedClientRow(contract));
  const [clientEditing, setClientEditing] = useState(false);
  const [informants, setInformants] = useState<InformantRow[]>([]);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [loading, setLoading] = useState(false);
  const [municipalities, setMunicipalities] = useState<string[]>([]);
  const [informantBarangays, setInformantBarangays] = useState<Record<number, string[]>>({});
  const [clientBarangays, setClientBarangays] = useState<string[]>([]);

  const fetchBarangays = useCallback(async (municipality: string): Promise<string[]> => {
    if (!municipality) return [];
    try {
      const res = await window.axios.get('/api/inquirer/barangays', { params: { municipality } });
      if (res.data?.success && Array.isArray(res.data.data)) return res.data.data;
    } catch { /* ignore */ }
    return [];
  }, []);

  const refreshClientBarangays = useCallback((municipality: string, clearBarangay: boolean) => {
    if (clearBarangay) setClient((prev) => ({ ...prev, barangay: '' }));
    setClientBarangays([]);
    if (municipality) {
      void fetchBarangays(municipality).then((list) => setClientBarangays(list));
    }
  }, [fetchBarangays]);

  useEffect(() => {
    setPaymentDate(new Date().toISOString().slice(0, 10));
    if (contract.total_amount) setPaymentAmount(String(contract.total_amount));
    const seeded = seedClientRow(contract);
    setClient(seeded);
    setClientSeed(seeded);
    setClientEditing(false);
    refreshClientBarangays(seeded.municipality, false);
  }, [contract, refreshClientBarangays]);

  useEffect(() => {
    window.axios.get('/api/inquirer/municipalities')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data.data)) setMunicipalities(res.data.data);
      })
      .catch(() => { /* municipalities optional */ });
  }, []);

  const updateClient = (field: keyof InformantRow, value: string | string[]) => {
    setClient((prev) => ({ ...prev, [field]: value }));
    if (field === 'municipality' && typeof value === 'string') refreshClientBarangays(value, true);
  };

  const handleClientMunicipality = useCallback((municipality: string) => {
    setClient((prev) => ({ ...prev, municipality }));
    refreshClientBarangays(municipality, true);
  }, [refreshClientBarangays]);

  const clientDirty = useMemo(() => JSON.stringify(client) !== JSON.stringify(clientSeed), [client, clientSeed]);

  const addInformant = () => setInformants((prev) => [...prev, emptyInformant()]);

  const removeInformant = (index: number) => {
    setInformants((prev) => prev.filter((_, i) => i !== index));
    setInformantBarangays((prev) => {
      const next: Record<number, string[]> = {};
      Object.entries(prev).forEach(([k, v]) => {
        const i = Number(k);
        if (i < index) next[i] = v;
        else if (i > index) next[i - 1] = v;
      });
      return next;
    });
  };

  const updateInformant = (index: number, field: keyof InformantRow, value: string | string[]) => {
    setInformants((prev) => prev.map((inf, i) => (i === index ? { ...inf, [field]: value } : inf)));
    if (field === 'municipality' && typeof value === 'string') {
      setInformantBarangays((prev) => ({ ...prev, [index]: [] }));
      if (value) {
        void fetchBarangays(value).then((list) => {
          setInformantBarangays((prev) => ({ ...prev, [index]: list }));
        });
      }
    }
  };

  const handleInformantMunicipality = useCallback((index: number, municipality: string) => {
    setInformants((prev) => prev.map((inf, i) => (i === index ? { ...inf, municipality, barangay: '' } : inf)));
    setInformantBarangays((prev) => ({ ...prev, [index]: [] }));
    if (municipality) {
      void fetchBarangays(municipality).then((list) => {
        setInformantBarangays((prev) => ({ ...prev, [index]: list }));
      });
    }
  }, [fetchBarangays]);

  const handleClose = () => {
    if (loading) return;
    onClose();
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      const validInformants = informants.filter((inf) => inf.last_name.trim() || inf.first_name.trim());
      const trimmedContacts = client.contact_numbers.map((c) => c.trim()).filter(Boolean);
      const trimmedEmails = client.emails.map((e) => e.trim()).filter(Boolean);
      const payload: Record<string, unknown> = {
        add_deceased: addDeceased,
        payment_amount: parseFloat(paymentAmount) || 0,
        payment_date: paymentDate || new Date().toISOString().slice(0, 10),
        receipt_number: receiptNumber || null,
        payment_method: paymentMethod || 'cash',
      };
      if (trimmedContacts.length > 0) payload.client_contact_numbers = trimmedContacts;
      if (trimmedEmails.length > 0) payload.client_emails = trimmedEmails;
      if (clientDirty) {
        Object.assign(payload, clientEditPayload(client, clientSeed, trimmedContacts, trimmedEmails));
      }
      if (validInformants.length > 0) {
        payload.informants = validInformants.map((inf) => {
          const contacts = inf.contact_numbers.map((c) => c.trim()).filter(Boolean);
          const emails = inf.emails.map((e) => e.trim()).filter(Boolean);
          const row: Record<string, unknown> = {
            first_name: inf.first_name.trim() || null,
            last_name: inf.last_name.trim() || null,
            middle_initial: inf.middle_initial.trim() || null,
            gender: inf.gender || null,
            contact_number: contacts[0] ?? null,
            email: emails[0] ?? null,
            address_no: inf.address_no.trim() || null,
            street: inf.street.trim() || null,
            municipality: inf.municipality || null,
            barangay: inf.barangay || null,
          };
          if (contacts.length > 1) row.additional_contact_numbers = contacts.slice(1);
          if (emails.length > 1) row.additional_emails = emails.slice(1);
          return row;
        });
      }
      if (addDeceased) {
        Object.assign(payload, {
          deceased_first_name: deceased.firstName,
          deceased_last_name: deceased.lastName,
          deceased_middle_initial: deceased.middleInitial || null,
          deceased_gender: deceased.gender || null,
          deceased_date_of_birth: deceased.dob || null,
          deceased_date_of_death: deceased.dod || null,
        });
      }
      const res = await window.axios.post(`/api/contracts/${contract.id}/renew`, payload);
      if (res.data?.success) {
        await onRenewed(res.data.message || 'Contract renewed.', res.data.document_email);
      }
    } catch (err: unknown) {
      onError(getApiErrorMessage(err, 'Failed to renew contract.'));
    } finally {
      setLoading(false);
    }
  };

  const canSubmit = Boolean(
    paymentAmount && paymentDate && receiptNumber
    && (!addDeceased || (deceased.firstName && deceased.lastName && deceased.dod)),
  );

  /**
   * Backend rule: commencement = payment_date; expiration = +10 years from
   * max(payment_date, current expiration) — early renew of 2026→2036 in 2026
   * previews as 2026→2046.
   */
  const newTerm = useMemo(() => {
    const base = paymentDate || new Date().toISOString().slice(0, 10);
    const payment = new Date(`${base}T00:00:00`);
    const currentEnd = contract.expiration_date
      ? new Date(`${String(contract.expiration_date).slice(0, 10)}T00:00:00`)
      : payment;
    const endBase = payment.getTime() > currentEnd.getTime() ? payment : currentEnd;
    const end = new Date(endBase);
    end.setFullYear(end.getFullYear() + 10);
    return { start: yearOf(base), end: yearOf(end.toISOString().slice(0, 10)) };
  }, [paymentDate, contract.expiration_date]);

  // Current cycle term — commencement/expiration only (never original_* mixed with new end).
  const currentTermStart = contract.commencement_date || '';
  const currentTermEnd = contract.expiration_date || '';

  return (
    <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full p-6 space-y-4 text-slate-900 shadow-2xl relative overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-blue-600" />
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <div>
            <h3 className="text-lg font-heading italic font-bold text-slate-900">Renew Contract</h3>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">
              Contract #{contract.contract_number || contract.id.slice(-8)}
            </p>
          </div>
          <button onClick={handleClose} className="p-1 hover:bg-slate-100 rounded-lg" disabled={loading}>
            <X className="w-4 h-4 text-slate-400" />
          </button>
        </div>

        <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-800">
          <p className="font-bold">This starts a new renewal cycle (generate → approve → release).</p>
          <p className="mt-1 text-blue-600">
            Current term: {yearOf(currentTermStart)} → {yearOf(currentTermEnd)}
          </p>
          <p className="mt-1 font-bold">
            New term: {newTerm.start} → {newTerm.end}
          </p>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-700">Renewal Type</label>
          <div className="flex gap-3">
            <label className={`flex-1 p-3 rounded-xl border-2 cursor-pointer transition-all ${!addDeceased ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
              <input type="radio" name="renewalType" checked={!addDeceased} onChange={() => setAddDeceased(false)} className="sr-only" />
              <div className="text-xs font-bold text-slate-900">Renew Only</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Extend term, keep existing deceased</div>
            </label>
            <label className={`flex-1 p-3 rounded-xl border-2 cursor-pointer transition-all ${addDeceased ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
              <input type="radio" name="renewalType" checked={addDeceased} onChange={() => setAddDeceased(true)} className="sr-only" />
              <div className="text-xs font-bold text-slate-900">Renew + New Deceased</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Extend term and add a person</div>
            </label>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <User className="w-3.5 h-3.5" /> Existing Client / Informant
          </label>
          <p className="text-[10px] text-slate-500 -mt-1">
            Read-only by default. Click Edit to update name, gender, contact(s), email(s), and
            address — nothing is saved until you confirm the renewal.
          </p>
          <RenewExistingClientCard
            contract={contract}
            value={client}
            editing={clientEditing}
            dirty={clientDirty}
            onToggleEditing={() => setClientEditing((prev) => !prev)}
            onChange={updateClient}
            municipalities={municipalities}
            barangays={clientBarangays}
            onMunicipalityChange={handleClientMunicipality}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5" /> Additional Informant(s)
              </label>
              <p className="text-[10px] text-slate-500 mt-0.5">
                Optional — add another informant if needed.
              </p>
            </div>
            <button
              onClick={addInformant}
              className="flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors shrink-0"
            >
              <Plus className="w-3 h-3" /> Add Informant
            </button>
          </div>
          {informants.length === 0 && (
            <p className="text-[10px] text-slate-400 italic">No additional informants added.</p>
          )}
          {informants.map((inf, idx) => (
            <div key={idx} className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <RenewInformantFields
                value={inf}
                onChange={(field, value) => updateInformant(idx, field, value)}
                municipalities={municipalities}
                barangays={informantBarangays[idx] || []}
                onMunicipalityChange={(m) => handleInformantMunicipality(idx, m)}
                showRemove
                onRemove={() => removeInformant(idx)}
              />
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5" /> Renewal Payment
          </label>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Amount (₱) *</label>
              <input
                type="number" min="0.01" step="0.01" value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
                placeholder={contract.total_amount ? String(contract.total_amount) : '0.00'}
                className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Payment Date *</label>
              <input
                type="date" value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">OR Number *</label>
              <input
                type="text" value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                placeholder="e.g. OR-2026-00001"
                className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500"
              >
                <option value="cash">Cash</option>
                <option value="check">Check</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="gcash">GCash</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>
        </div>

        {addDeceased && (
          <div className="space-y-2">
            <RenewDeceasedSection value={deceased} onChange={setDeceased} />
          </div>
        )}

        <div className="flex gap-3 pt-2 border-t border-slate-100">
          <button
            onClick={handleClose}
            disabled={loading}
            className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={loading || !canSubmit}
            className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading
              ? <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
              : <RefreshCw className="w-4 h-4" />}
            {loading ? 'Renewing...' : 'Confirm Renewal'}
          </button>
        </div>
      </div>
    </div>
  );
}
