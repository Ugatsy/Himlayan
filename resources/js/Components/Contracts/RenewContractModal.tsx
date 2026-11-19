import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, User, Plus, RefreshCw, CreditCard } from 'lucide-react';
import type { Contract } from '@/types';
import type { DocumentEmailResult, RenewalQuote } from '@/types/workspace-state';
import { getApiErrorMessage } from '@/lib/apiError';
import { formatDateOnly } from '@/lib/dateFormat';
import RenewInformantFields, { emptyInformant } from './RenewInformantFields';
import type { InformantRow } from './RenewInformantFields';
import RenewExistingClientCard from './RenewExistingClientCard';
import RenewDeceasedSection from './RenewDeceasedSection';
import type { RenewDeceasedFields } from './RenewDeceasedSection';
import RenewQuoteSection from './RenewQuoteSection';
import type { RenewFeeDraft } from './RenewQuoteSection';
import { clientEditPayload, seedClientRow } from './renewClientMapping';

interface RenewContractModalProps {
  contract: Contract;
  onClose: () => void;
  /** The renewal is a NEW contract — `newContractId` is the cycle to open. */
  onRenewed: (message: string, documentEmail: DocumentEmailResult | undefined, newContractId: string) => Promise<void> | void;
  onError: (message: string) => void;
}

const TERM_YEAR_OPTIONS = [10, 20, 30, 40, 50];
const today = (): string => new Date().toISOString().slice(0, 10);
const inputCls = 'w-full mt-1 px-3 py-2 bg-card border border-border rounded-md text-xs focus:outline-none focus:border-primary';
const labelCls = 'text-[10px] font-bold text-muted-fg uppercase';

/** The refreshed quote the server sends back when it refuses a confirmation. */
function rejectedQuote(err: unknown): { code?: string; quote?: RenewalQuote } {
  const data = (err as { response?: { data?: { code?: string; quote?: RenewalQuote } } })?.response?.data;
  return { code: data?.code, quote: data?.quote };
}

/**
 * Renewal modal. Renew Only / Renew + New Deceased, the term (10-year
 * blocks), the previous client (read-only until Edit), optional extra
 * informants, the new deceased with a separate interment date, then a
 * server-calculated breakdown and the payment. Term dates, credit and Total
 * Due all come from the server; confirming creates a new linked contract.
 */
export default function RenewContractModal({ contract, onClose, onRenewed, onError }: RenewContractModalProps) {
  const [addDeceased, setAddDeceased] = useState(false);
  const [termYears, setTermYears] = useState(10);
  const [deceased, setDeceased] = useState<RenewDeceasedFields>({
    firstName: '', lastName: '', middleInitial: '', gender: '', dob: '', dod: '',
  });
  const [intermentDate, setIntermentDate] = useState('');
  const [client, setClient] = useState<InformantRow>(() => seedClientRow(contract));
  const [clientSeed, setClientSeed] = useState<InformantRow>(() => seedClientRow(contract));
  const [clientEditing, setClientEditing] = useState(false);
  const [informants, setInformants] = useState<InformantRow[]>([]);
  const [fees, setFees] = useState<RenewFeeDraft[]>([]);
  const [paymentDate, setPaymentDate] = useState(today);
  const [receiptNumber, setReceiptNumber] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [quote, setQuote] = useState<RenewalQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteTick, setQuoteTick] = useState(0);
  const [amountChanged, setAmountChanged] = useState(false);
  const [loading, setLoading] = useState(false);
  const [municipalities, setMunicipalities] = useState<string[]>([]);
  const [informantBarangays, setInformantBarangays] = useState<Record<number, string[]>>({});
  const [clientBarangays, setClientBarangays] = useState<string[]>([]);
  // One key per opened modal: a retried confirmation can never renew twice.
  const idempotencyKey = useRef(`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);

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
    if (municipality) void fetchBarangays(municipality).then((list) => setClientBarangays(list));
  }, [fetchBarangays]);

  useEffect(() => {
    const seeded = seedClientRow(contract);
    setClient(seeded);
    setClientSeed(seeded);
    setClientEditing(false);
    refreshClientBarangays(seeded.municipality, false);
  }, [contract, refreshClientBarangays]);

  useEffect(() => {
    window.axios.get('/api/inquirer/municipalities')
      .then((res) => { if (res.data?.success && Array.isArray(res.data.data)) setMunicipalities(res.data.data); })
      .catch(() => { /* municipalities optional */ });
  }, []);

  // Everything that prices the renewal, in the shape the server validates.
  const quoteInput = useMemo(() => ({
    add_deceased: addDeceased,
    term_years: termYears,
    payment_date: paymentDate || today(),
    interment_date: addDeceased && intermentDate ? intermentDate : null,
    fees: fees
      .filter((fee) => parseFloat(fee.amount) > 0)
      .map((fee) => ({ fee_type: fee.fee_type, amount: parseFloat(fee.amount), description: fee.description.trim() || null })),
  }), [addDeceased, termYears, paymentDate, intermentDate, fees]);

  // Callers pass a fresh onError each render; a ref keeps it out of the
  // quote effect, which would otherwise re-run (and loop) on a failed quote.
  const onErrorRef = useRef(onError);
  useEffect(() => { onErrorRef.current = onError; }, [onError]);

  // Server preview, re-run (debounced) whenever a pricing input changes.
  useEffect(() => {
    let stale = false;
    setQuoteLoading(true);
    const timer = window.setTimeout(() => {
      window.axios.post(`/api/contracts/${contract.id}/renewal-quote`, quoteInput)
        .then((res) => { if (!stale && res.data?.success) setQuote(res.data.data as RenewalQuote); })
        .catch((err: unknown) => { if (!stale) onErrorRef.current(getApiErrorMessage(err, 'Failed to calculate the renewal.')); })
        .finally(() => { if (!stale) setQuoteLoading(false); });
    }, 350);
    return () => { stale = true; window.clearTimeout(timer); };
  }, [contract.id, quoteInput, quoteTick]);

  const updateClient = (field: keyof InformantRow, value: string | string[]) => {
    setClient((prev) => ({ ...prev, [field]: value }));
    if (field === 'municipality' && typeof value === 'string') refreshClientBarangays(value, true);
  };

  const handleClientMunicipality = useCallback((municipality: string) => {
    setClient((prev) => ({ ...prev, municipality }));
    refreshClientBarangays(municipality, true);
  }, [refreshClientBarangays]);

  const clientDirty = useMemo(() => JSON.stringify(client) !== JSON.stringify(clientSeed), [client, clientSeed]);

  const loadInformantBarangays = (index: number, municipality: string) => {
    setInformantBarangays((prev) => ({ ...prev, [index]: [] }));
    if (municipality) {
      void fetchBarangays(municipality).then((list) => setInformantBarangays((prev) => ({ ...prev, [index]: list })));
    }
  };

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
    if (field === 'municipality' && typeof value === 'string') loadInformantBarangays(index, value);
  };

  const handleInformantMunicipality = (index: number, municipality: string) => {
    setInformants((prev) => prev.map((inf, i) => (i === index ? { ...inf, municipality, barangay: '' } : inf)));
    loadInformantBarangays(index, municipality);
  };

  const handleClose = () => { if (!loading) onClose(); };

  const settledByCredit = quote?.ready === true && quote.total_due === 0;

  const handleSubmit = async () => {
    if (!quote?.ready) return;
    setLoading(true);
    try {
      const trimmedContacts = client.contact_numbers.map((c) => c.trim()).filter(Boolean);
      const trimmedEmails = client.emails.map((e) => e.trim()).filter(Boolean);
      const payload: Record<string, unknown> = {
        ...quoteInput,
        idempotency_key: idempotencyKey.current,
        // The Total Due on screen: the server refuses if its own figure differs.
        expected_total_due: quote.total_due,
        receipt_number: settledByCredit ? null : receiptNumber,
        payment_method: paymentMethod || 'cash',
      };
      if (trimmedContacts.length > 0) payload.client_contact_numbers = trimmedContacts;
      if (trimmedEmails.length > 0) payload.client_emails = trimmedEmails;
      if (clientDirty) Object.assign(payload, clientEditPayload(client, clientSeed, trimmedContacts, trimmedEmails));

      const validInformants = informants.filter((inf) => inf.last_name.trim() || inf.first_name.trim());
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
        await onRenewed(res.data.message || 'Contract renewed.', res.data.document_email, res.data.data.id);
      }
    } catch (err: unknown) {
      const rejected = rejectedQuote(err);
      // Show the server's refreshed breakdown rather than a stale one.
      if (rejected.quote) setQuote(rejected.quote);
      setAmountChanged(rejected.code === 'QUOTE_CHANGED');
      onError(getApiErrorMessage(err, 'Failed to renew contract.'));
    } finally {
      setLoading(false);
    }
  };

  const canSubmit = Boolean(
    quote?.ready && !quoteLoading && paymentDate && (receiptNumber.trim() || settledByCredit)
    && (!addDeceased || (deceased.firstName && deceased.lastName && deceased.dod && intermentDate)),
  );

  const typeCard = (selected: boolean) =>
    `flex-1 p-3 rounded-md border-2 cursor-pointer ${selected ? 'border-primary bg-primary/10' : 'border-border bg-card'}`;

  return (
    <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-md max-w-2xl w-full p-6 space-y-4 text-foreground shadow-2xl relative overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-primary" />
        <div className="flex items-center justify-between border-b border-border pb-2">
          <div>
            <h3 className="text-lg font-display italic font-bold text-foreground">Renew Contract</h3>
            <p className="text-[11px] text-muted-fg font-medium mt-0.5">Contract #{contract.contract_number || contract.id.slice(-8)}</p>
          </div>
          <button onClick={handleClose} className="p-1 hover:bg-muted rounded-md" disabled={loading} aria-label="Close">
            <X className="w-4 h-4 text-muted-fg" />
          </button>
        </div>

        <div className="bg-primary/10 border border-primary/25 rounded-md p-3 text-xs text-primary">
          <p className="font-bold">This creates a new renewal contract (generate → approve → release). This contract stays as it is.</p>
          <p className="mt-1">Current term: {formatDateOnly(contract.commencement_date)} → {formatDateOnly(contract.expiration_date)}</p>
          {quote?.paid_through && <p className="mt-1">Verified paid through: {formatDateOnly(quote.paid_through)}</p>}
          <p className="mt-1 font-bold">
            New term: {quote?.term.begin && quote.term.end ? `${formatDateOnly(quote.term.begin)} → ${formatDateOnly(quote.term.end)}` : '—'}
          </p>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-bold text-foreground">Renewal Type</span>
          <div className="flex gap-3">
            <label className={typeCard(!addDeceased)}>
              <input type="radio" name="renewalType" checked={!addDeceased} onChange={() => setAddDeceased(false)} className="sr-only" />
              <div className="text-xs font-bold text-foreground">Renew Only</div>
              <div className="text-[10px] text-muted-fg mt-0.5">Extends the paid coverage. Same deceased, same plot. Allowed anytime.</div>
            </label>
            <label className={typeCard(addDeceased)}>
              <input type="radio" name="renewalType" checked={addDeceased} onChange={() => setAddDeceased(true)} className="sr-only" />
              <div className="text-xs font-bold text-foreground">Renew + New Deceased</div>
              <div className="text-[10px] text-muted-fg mt-0.5">New term from the interment date. Needs 10 years since the last interment.</div>
            </label>
          </div>
        </div>

        <div>
          <label htmlFor="renew-term-years" className="text-xs font-bold text-foreground">Term</label>
          <select id="renew-term-years" value={termYears} onChange={(e) => setTermYears(Number(e.target.value))} className={inputCls}>
            {TERM_YEAR_OPTIONS.map((years) => (
              <option key={years} value={years}>{years} years{years > 10 ? ' (advance payment)' : ''}</option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-bold text-foreground flex items-center gap-1.5"><User className="w-3.5 h-3.5" /> Existing Client / Informant</span>
          <p className="text-[10px] text-muted-fg -mt-1">
            Read-only by default. Click Edit to update name, gender, contact(s), email(s), and address — nothing is saved until you confirm the renewal.
          </p>
          <RenewExistingClientCard
            contract={contract} value={client} editing={clientEditing} dirty={clientDirty}
            onToggleEditing={() => setClientEditing((prev) => !prev)} onChange={updateClient}
            municipalities={municipalities} barangays={clientBarangays} onMunicipalityChange={handleClientMunicipality}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5"><User className="w-3.5 h-3.5" /> Additional Informant(s)</span>
              <p className="text-[10px] text-muted-fg mt-0.5">Optional — add another informant if needed.</p>
            </div>
            <button
              onClick={() => setInformants((prev) => [...prev, emptyInformant()])}
              className="flex items-center gap-1 text-[10px] font-bold text-primary cursor-pointer px-2 py-1 rounded-md hover:bg-primary/10 shrink-0"
            >
              <Plus className="w-3 h-3" /> Add Informant
            </button>
          </div>
          {informants.length === 0 && <p className="text-[10px] text-muted-fg italic">No additional informants added.</p>}
          {informants.map((inf, idx) => (
            <div key={idx} className="bg-muted border border-border rounded-md p-3">
              <RenewInformantFields
                value={inf} onChange={(field, value) => updateInformant(idx, field, value)}
                municipalities={municipalities} barangays={informantBarangays[idx] || []}
                onMunicipalityChange={(m) => handleInformantMunicipality(idx, m)}
                showRemove onRemove={() => removeInformant(idx)}
              />
            </div>
          ))}
        </div>

        {addDeceased && (
          <div className="space-y-3">
            <RenewDeceasedSection value={deceased} onChange={setDeceased} />
            <div>
              <label htmlFor="renew-interment-date" className={labelCls}>Interment Date *</label>
              <input
                id="renew-interment-date" type="date" value={intermentDate}
                min={quote?.earliest_interment ?? undefined}
                onChange={(e) => setIntermentDate(e.target.value)} className={inputCls}
              />
              <p className="text-[10px] text-muted-fg mt-1">
                The day of burial, not the date of death. The new term starts on this date.{' '}
                {quote?.last_interment
                  ? `Last verified interment: ${formatDateOnly(quote.last_interment)}. Earliest eligible date: ${formatDateOnly(quote.earliest_interment)}.`
                  : 'Last verified interment: not on record.'}
              </p>
            </div>
          </div>
        )}

        <RenewQuoteSection
          quote={quote} loading={quoteLoading} fees={fees} onFeesChange={setFees}
          onVerified={() => setQuoteTick((tick) => tick + 1)} onError={onError}
        />

        {amountChanged && (
          <p className="text-[11px] text-secondary-fg bg-secondary/10 border border-secondary/40 rounded-md p-2.5" role="alert">
            The amount due changed since it was first shown. Review the updated breakdown above, then confirm again.
          </p>
        )}

        <div className="space-y-2">
          <span className="text-xs font-bold text-foreground flex items-center gap-1.5"><CreditCard className="w-3.5 h-3.5" /> Renewal Payment</span>
          {settledByCredit && (
            <p className="text-[11px] text-primary">Prepaid credit covers the whole amount — no payment or OR number is needed.</p>
          )}
          <div className="bg-muted border border-border rounded-md p-3 grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="renew-payment-date" className={labelCls}>{settledByCredit ? 'Effective Date *' : 'Payment Date *'}</label>
              <input id="renew-payment-date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className={inputCls} />
            </div>
            {!settledByCredit && (
              <>
                <div>
                  <label htmlFor="renew-or-number" className={labelCls}>OR Number *</label>
                  <input
                    id="renew-or-number" type="text" value={receiptNumber} placeholder="e.g. OR-2026-00001"
                    onChange={(e) => setReceiptNumber(e.target.value)} className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="renew-payment-method" className={labelCls}>Payment Method</label>
                  <select id="renew-payment-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputCls}>
                    <option value="cash">Cash</option>
                    <option value="check">Check</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="gcash">GCash</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex gap-3 pt-2 border-t border-border">
          <button
            onClick={handleClose} disabled={loading}
            className="flex-1 bg-muted hover:bg-border text-foreground font-bold py-2.5 rounded-md text-xs cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit} disabled={loading || !canSubmit}
            className="flex-1 bg-primary hover:bg-primary-dark text-white font-bold py-2.5 rounded-md text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw className="w-4 h-4" />
            {loading ? 'Renewing...' : amountChanged ? 'Confirm Updated Amount' : 'Confirm Renewal'}
          </button>
        </div>
      </div>
    </div>
  );
}
