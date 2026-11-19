import React, { useState } from 'react';
import { AlertTriangle, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { RenewalFact, RenewalQuote, RenewalVerificationNeed } from '@/types/workspace-state';
import { getApiErrorMessage } from '@/lib/apiError';
import { formatDateOnly } from '@/lib/dateFormat';
import { formatPeso } from '@/lib/money';

/** A fee line while it is being typed (amount stays a string until sent). */
export interface RenewFeeDraft {
  fee_type: 'penalty' | 'surcharge' | 'adjustment' | 'permit_to_construct' | 'other';
  amount: string;
  description: string;
}

interface RenewQuoteSectionProps {
  quote: RenewalQuote | null;
  loading: boolean;
  fees: RenewFeeDraft[];
  onFeesChange: (next: RenewFeeDraft[]) => void;
  /** A fact was verified — the caller re-quotes. */
  onVerified: () => void;
  onError: (message: string) => void;
}

const inputCls = 'w-full px-3 py-2 bg-card border border-border rounded-md text-xs focus:outline-none focus:border-primary';
const labelCls = 'text-[10px] font-bold text-muted-fg uppercase';

const FACT_HELP: Record<RenewalFact, string> = {
  paid_through_date: 'The date the rental is actually paid through, from the receipt or ledger — not the imported term.',
  last_interment_date: 'The date the last person was actually interred in this grave. A contract, payment or death date is not enough.',
  annual_rate: 'The yearly rental actually paid for the unused coverage, excluding fees (an imported OR total may include them).',
};

/**
 * One "Needs verification" row: the value, the evidence it rests on, and a
 * save that records who verified it and when. The raw import is not edited.
 */
function VerificationForm({ need, onVerified, onError }: { need: RenewalVerificationNeed; onVerified: () => void; onError: (m: string) => void }) {
  const [value, setValue] = useState('');
  const [evidence, setEvidence] = useState('');
  const [saving, setSaving] = useState(false);
  const isRate = need.fact === 'annual_rate';
  const valueId = `verify-${need.fact}-${need.contract_id}`;

  const handleSave = async () => {
    setSaving(true);
    try {
      await window.axios.put(`/api/contracts/${need.contract_id}/verified-facts`, { fact: need.fact, value, evidence });
      onVerified();
    } catch (err: unknown) {
      onError(getApiErrorMessage(err, 'Failed to save the verification.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-card border border-secondary/40 rounded-md p-3 space-y-2">
      <p className="text-[11px] font-bold text-secondary-fg flex items-center gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5" />
        Needs verification: {need.label}
        {need.contract_number && <span className="font-normal text-muted-fg">({need.contract_number})</span>}
      </p>
      <p className="text-[10px] text-muted-fg">{FACT_HELP[need.fact]}</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={valueId} className={labelCls}>{isRate ? 'Rate per year (₱)' : 'Date'}</label>
          <input
            id={valueId}
            type={isRate ? 'number' : 'date'}
            min={isRate ? '0.01' : undefined}
            step={isRate ? '0.01' : undefined}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={`${inputCls} mt-1`}
          />
        </div>
        <div>
          <label htmlFor={`${valueId}-evidence`} className={labelCls}>Evidence / source</label>
          <input
            id={`${valueId}-evidence`}
            type="text"
            value={evidence}
            onChange={(e) => setEvidence(e.target.value)}
            placeholder="e.g. Ledger book 3, p. 41 / OR 7671494"
            className={`${inputCls} mt-1`}
          />
        </div>
      </div>
      <button
        onClick={handleSave}
        disabled={saving || !value || evidence.trim().length < 3}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-secondary text-secondary-fg hover:bg-secondary/85 text-[11px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        {saving ? 'Saving…' : 'Save verification'}
      </button>
    </div>
  );
}

/**
 * Additional fees + the server-calculated breakdown (gross rental, prepaid
 * credit, fees, read-only Total Due), with any blockers or facts the server
 * needs verified first. Nothing here computes money.
 */
export default function RenewQuoteSection({ quote, loading, fees, onFeesChange, onVerified, onError }: RenewQuoteSectionProps) {
  const setFee = (index: number, patch: Partial<RenewFeeDraft>) =>
    onFeesChange(fees.map((fee, i) => (i === index ? { ...fee, ...patch } : fee)));

  const row = (label: string, value: string, strong = false) => (
    <div className={`flex items-center justify-between gap-3 ${strong ? 'pt-2 border-t border-border' : ''}`}>
      <span className={strong ? 'text-xs font-bold text-foreground' : 'text-[11px] text-muted-fg'}>{label}</span>
      <span className={strong ? 'text-sm font-bold text-foreground' : 'text-[11px] font-semibold text-foreground'}>{value}</span>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-foreground">Additional Fees</span>
          <button
            onClick={() => onFeesChange([...fees, { fee_type: 'other', amount: '', description: '' }])}
            className="flex items-center gap-1 text-[10px] font-bold text-primary cursor-pointer px-2 py-1 rounded-md hover:bg-primary/10"
          >
            <Plus className="w-3 h-3" /> Add Fee
          </button>
        </div>
        {fees.length === 0 && <p className="text-[10px] text-muted-fg italic">No additional fees.</p>}
        {fees.map((fee, index) => (
          <div key={index} className="grid grid-cols-[7rem_6rem_1fr_auto] gap-2 items-center">
            <select
              aria-label="Fee type"
              value={fee.fee_type}
              onChange={(e) => setFee(index, { fee_type: e.target.value as RenewFeeDraft['fee_type'] })}
              className={inputCls}
            >
              <option value="other">Other</option>
              <option value="penalty">Penalty</option>
              <option value="surcharge">Surcharge</option>
              <option value="adjustment">Adjustment</option>
              <option value="permit_to_construct">Permit to Construct</option>
            </select>
            <input
              aria-label="Fee amount"
              type="number" min="0.01" step="0.01" placeholder="0.00"
              value={fee.amount}
              onChange={(e) => setFee(index, { amount: e.target.value })}
              className={inputCls}
            />
            <input
              aria-label="Fee description"
              type="text" placeholder="Description (optional)"
              value={fee.description}
              onChange={(e) => setFee(index, { description: e.target.value })}
              className={inputCls}
            />
            <button
              onClick={() => onFeesChange(fees.filter((_, i) => i !== index))}
              aria-label="Remove fee"
              className="p-1.5 text-muted-fg hover:text-destructive hover:bg-destructive/10 rounded-md cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {quote?.needs_verification.map((need) => (
        <VerificationForm key={`${need.fact}-${need.contract_id}`} need={need} onVerified={onVerified} onError={onError} />
      ))}

      {quote?.blockers.map((blocker) => (
        <p key={blocker.code} className="text-[11px] text-destructive bg-destructive/10 border border-destructive/25 rounded-md p-2.5 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          {blocker.message}
        </p>
      ))}

      <div className={`bg-muted border border-border rounded-md p-3 space-y-1.5 ${loading ? 'opacity-60' : ''}`} aria-live="polite">
        <p className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">Amount Due</p>
        {!quote ? (
          <p className="text-[11px] text-muted-fg">Calculating…</p>
        ) : (
          <>
            {row('Term', quote.term.begin && quote.term.end
              ? `${quote.term_years} years · ${formatDateOnly(quote.term.begin)} → ${formatDateOnly(quote.term.end)}`
              : `${quote.term_years} years · dates pending`)}
            {row(`Gross rental (${quote.term_years} yrs × ${formatPeso(quote.annual_rate)})`, formatPeso(quote.gross_rental))}
            {row(
              `Prepaid credit (${quote.credit_years} ${quote.credit_years === 1 ? 'yr' : 'yrs'})`,
              quote.credit > 0 ? `− ${formatPeso(quote.credit)}` : formatPeso(0),
            )}
            {quote.credit_capped && (
              <p className="text-[10px] text-muted-fg">Credit is capped at the new rental charge.</p>
            )}
            {quote.carried_years > 0 && (
              <p className="text-[10px] text-muted-fg">
                {quote.carried_years} prepaid {quote.carried_years === 1 ? 'year' : 'years'} beyond this term stay on the contract.
              </p>
            )}
            {row('Additional fees', formatPeso(quote.fees_total))}
            {row('Total Due', quote.ready ? formatPeso(quote.total_due) : '—', true)}
          </>
        )}
      </div>
    </div>
  );
}
