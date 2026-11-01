import React, { useEffect, useState } from 'react';
import { FileText, MapPin, User, X } from 'lucide-react';
import { firstErrorMessage, jsonRequest } from '@/lib/jsonRequest';
import { formatClientName, formatMiddleName } from '@/lib/clientFormat';
import Modal from '@/Components/Modal';

export interface DeceasedRecordContract {
  id: string;
  contract_number: string | null;
  client?: { id: string; full_name: string; contact_number: string | null } | null;
  plot?: { id: string; plot_number: string; section: string; lot_type: string } | null;
}

export interface DeceasedRecordInquiry {
  id: string;
  full_name: string | null;
}

export interface DeceasedRecord {
  id: string;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  middle_initial: string | null;
  gender: string | null;
  date_of_birth: string | null;
  date_of_death: string | null;
  contract_id: string | null;
  plot_id?: string | null;
  legacy_plot_location?: string | null;
  plot?: DeceasedRecordContract['plot'];
  inquiry_id: string | null;
  data_status?: string | null;
  is_verified?: boolean;
  notes?: string | null;
  created_at: string;
  updated_at?: string;
  contract?: DeceasedRecordContract | null;
  inquiry?: DeceasedRecordInquiry | null;
}

/** Server rows carry a full name when one exists; compose from parts otherwise. */
export function composeDeceasedName(r: DeceasedRecord): string {
  if (r.full_name) return r.full_name;
  const parts = [r.last_name, r.first_name].filter(Boolean);
  if (parts.length === 0) return '—';
  let name = parts.join(', ');
  const middle = formatMiddleName(r.middle_initial);
  if (middle) name += ` ${middle}`;
  return name;
}

export function formatDeceasedDate(d?: string | null): string {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function capDeceasedGender(g?: string | null): string {
  if (!g) return '—';
  return g.charAt(0).toUpperCase() + g.slice(1).toLowerCase();
}

/*
  MODAL: VIEW DETAILS

  Built on the shared <Modal>, not a hand-rolled `fixed inset-0` div. The
  hand-rolled version worked on a desktop and broke on a phone for four
  separate reasons, all of which the shared component already handles:

    1. No scroll. The card is ~500px tall before the contract block, which
       fits a laptop and overflows a phone. Without `overflow-y-auto`
       anywhere in the chain, the bottom of the card (the Close button,
       and the contract and plot rows that matter most) was simply
       unreachable, and because the panel was centred, both the top and the
       bottom were clipped at once.
    2. No Escape, no click-outside, no focus trap. The only way out was
       the two buttons inside the card, so on a phone, where the card fills
       the screen, "get me out" depended on hitting a 28px target.
    3. No body scroll lock. The page behind scrolled under the overlay
       while the card stayed put, which reads as the card being stuck.
    4. `max-w-lg` with `w-full` and no height cap. On a narrow phone the
       two-column detail grid collapsed to ~150px per cell and wrapped
       names mid-word.

  `motion="static"` is deliberate: the authenticated dashboards are
  motion-free by design (see `.dashboard-scope` in app.css), and an
  animated dialog is the one place that reads as a website rather than a
  records system.
*/
export default function DeceasedRecordModal({ record, onClose, mode = 'view', contractId = null, plotId = null, onSaved }: { record: DeceasedRecord | null; onClose: () => void; mode?: 'view' | 'edit'; contractId?: string | null; plotId?: string | null; onSaved?: (record: DeceasedRecord) => void }) {
  const editMode = mode === 'edit';
  if (!editMode && !record) return null;
  const [fullName, setFullName] = useState(record?.full_name ?? '');
  const [firstName, setFirstName] = useState(record?.first_name ?? '');
  const [lastName, setLastName] = useState(record?.last_name ?? '');
  const [middleInitial, setMiddleInitial] = useState(record?.middle_initial ?? '');
  const [gender, setGender] = useState(record?.gender ?? '');
  const [dateOfBirth, setDateOfBirth] = useState(record?.date_of_birth ?? '');
  const [dateOfDeath, setDateOfDeath] = useState(record?.date_of_death ?? '');
  const [notes, setNotes] = useState(record?.notes ?? '');
  const [lotReference, setLotReference] = useState(record?.legacy_plot_location ?? record?.plot?.plot_number ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFullName(record?.full_name ?? '');
    setFirstName(record?.first_name ?? '');
    setLastName(record?.last_name ?? '');
    setMiddleInitial(record?.middle_initial ?? '');
    setGender(record?.gender ?? '');
    setDateOfBirth(record?.date_of_birth ?? '');
    setDateOfDeath(record?.date_of_death ?? '');
    setNotes(record?.notes ?? '');
    setLotReference(record?.legacy_plot_location ?? record?.plot?.plot_number ?? '');
  }, [record]);

  const hasName =
    fullName.trim() !== '' ||
    firstName.trim() !== '' ||
    lastName.trim() !== '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        full_name: fullName || null,
        first_name: firstName || null,
        last_name: lastName || null,
        middle_initial: middleInitial || null,
        gender: gender || null,
        date_of_birth: dateOfBirth || null,
        date_of_death: dateOfDeath || null,
        notes: notes || null,
      };
      if (!record?.id) {
        payload.contract_id = contractId ?? record?.contract_id ?? null;
        payload.plot_id = contractId ? null : (plotId ?? null);
      }
      if (record?.id && !record.contract_id && lotReference.trim() !== (record.legacy_plot_location ?? record.plot?.plot_number ?? '').trim()) {
        payload.legacy_plot_location = lotReference.trim() || null;
      }
      const url = record?.id ? `/api/deceased-records/${record.id}` : '/api/deceased-records';
      const method = record?.id ? 'PUT' : 'POST';
      const res = await jsonRequest(url, method, payload);
      if (!res.ok) {
        const bag = res.body.errors as Record<string, unknown> | undefined;
        throw new Error(firstErrorMessage(bag, 'full_name') ?? (typeof res.body.message === 'string' ? res.body.message : 'Failed to save deceased record.'));
      }
      const saved = (res.body.data as DeceasedRecord) ?? (res.body as unknown as DeceasedRecord);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save deceased record.');
    } finally {
      setSaving(false);
    }
  };


  if (editMode) {
    return (
      <Modal show={true} onClose={onClose} maxWidth="lg" motion="static">
        <div className="relative max-h-[85dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4 text-foreground">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-primary" aria-hidden="true" />
          <div className="flex items-center justify-between gap-3 border-b border-border pb-2">
            <h3 className="text-base sm:text-lg font-display italic font-bold text-foreground">{record?.id ? 'Edit Deceased Record' : 'Add Deceased Record'}</h3>
            <button type="button" onClick={onClose} aria-label="Close" className="p-2 -m-1 hover:bg-muted rounded-md cursor-pointer shrink-0"><X className="w-4 h-4 text-muted-fg" aria-hidden="true" /></button>
          </div>
          <p className="text-[11px] text-muted-fg">Name is required. Born and died are optional — you can update them later.</p>
          {error && <div className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-md p-2">{error}</div>}
          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            <div><label className="block text-[10px] uppercase tracking-wider text-muted-fg mb-1">Full Name</label><input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full border border-border rounded-md px-2 py-1.5 text-xs" /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="block text-[10px] uppercase tracking-wider text-muted-fg mb-1">First Name</label><input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="w-full border border-border rounded-md px-2 py-1.5 text-xs" /></div>
              <div><label className="block text-[10px] uppercase tracking-wider text-muted-fg mb-1">Last Name</label><input type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className="w-full border border-border rounded-md px-2 py-1.5 text-xs" /></div>
            </div>
            {!hasName && (
              <p className="text-[10px] text-rose-600 mt-1">
                Enter at least one name field. Use a temporary label like
                "Unknown male, body #47" if the name is unknown.
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="block text-[10px] uppercase tracking-wider text-muted-fg mb-1">Middle Initial</label><input type="text" value={middleInitial} onChange={(e) => setMiddleInitial(e.target.value)} className="w-full border border-border rounded-md px-2 py-1.5 text-xs" /></div>
              <div><label className="block text-[10px] uppercase tracking-wider text-muted-fg mb-1">Gender</label><input type="text" value={gender} onChange={(e) => setGender(e.target.value)} className="w-full border border-border rounded-md px-2 py-1.5 text-xs" /></div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="block text-[10px] uppercase tracking-wider text-muted-fg mb-1">Date of Birth</label><input type="date" value={dateOfBirth ? dateOfBirth.slice(0, 10) : ''} onChange={(e) => setDateOfBirth(e.target.value)} className="w-full border border-border rounded-md px-2 py-1.5 text-xs" /></div>
              <div><label className="block text-[10px] uppercase tracking-wider text-muted-fg mb-1">Date of Death</label><input type="date" value={dateOfDeath ? dateOfDeath.slice(0, 10) : ''} onChange={(e) => setDateOfDeath(e.target.value)} className="w-full border border-border rounded-md px-2 py-1.5 text-xs" /></div>
            </div>
            <div><label className="block text-[10px] uppercase tracking-wider text-muted-fg mb-1">Notes</label><textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full border border-border rounded-md px-2 py-1.5 text-xs" rows={3} /></div>
            {record?.id && !record.contract_id && (
              <div>
                <label htmlFor="deceasedLotReference" className="block text-[10px] uppercase tracking-wider text-muted-fg mb-1">Tomb/Lot No.</label>
                <input id="deceasedLotReference" type="text" maxLength={255} value={lotReference} onChange={(e) => setLotReference(e.target.value)} className="w-full border border-border rounded-md px-2 py-1.5 text-xs" />
                <p className="mt-1 text-[11px] text-muted-fg">Matches the Engineer plot number. A missing, ambiguous or full plot leaves this record unassigned.</p>
              </div>
            )}
            <div className="flex gap-2 pt-2">
              <button type="button" onClick={onClose} className="flex-1 min-h-[40px] bg-muted hover:bg-border text-foreground font-bold py-2 rounded-md text-xs cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving || !hasName} className="flex-1 min-h-[40px] bg-primary hover:bg-primary/90 text-white font-bold py-2 rounded-md text-xs cursor-pointer disabled:opacity-60">{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </div>
      </Modal>
    );
  }

  if (!record) return null;



  return (
    <Modal show={record !== null} onClose={onClose} maxWidth="lg" motion="static">
      <div className="relative max-h-[85dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4 text-foreground">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-primary" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3 border-b border-border pb-2">
          <h3 className="text-base sm:text-lg font-display italic font-bold text-foreground">
            Deceased Record Card
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close record detail"
            className="p-2 -m-1 hover:bg-muted rounded-md cursor-pointer shrink-0"
          >
            <X className="w-4 h-4 text-muted-fg" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 text-xs font-semibold">
          {!record.contract_id && (
            <div className="bg-muted p-3 rounded-md border border-border">
              <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Tomb/Lot No.</span>
              <span className="block mt-1">{record.legacy_plot_location || record.plot?.plot_number || 'Unassigned'}</span>
              <span className="block text-[11px] text-muted-fg">{record.plot ? `Linked to ${record.plot.plot_number}` : 'Awaiting a matching plot'}</span>
            </div>
          )}
          <div className="flex items-center gap-3 bg-muted p-3 rounded-md border border-border">
            <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center text-primary font-extrabold text-sm uppercase">
              {composeDeceasedName(record).substring(0, 2)}
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-muted-fg">Deceased Full Name</div>
              <div className="font-extrabold text-foreground text-sm mt-0.5">{composeDeceasedName(record)}</div>
            </div>
          </div>

          {/* One column on a phone: two 150px cells truncated dates and names
              at exactly the width a visitor most needs to read them. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-muted p-3 rounded-md border border-border">
              <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Gender</span>
              <span className="text-foreground block font-bold mt-1">{capDeceasedGender(record.gender)}</span>
            </div>
            <div className="bg-muted p-3 rounded-md border border-border">
              <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Date of Birth</span>
              <span className="text-foreground block font-bold mt-1">{formatDeceasedDate(record.date_of_birth)}</span>
            </div>
            <div className="bg-muted p-3 rounded-md border border-border">
              <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Date of Death</span>
              <span className="text-foreground block font-bold mt-1">{formatDeceasedDate(record.date_of_death)}</span>
            </div>
            <div className="bg-muted p-3 rounded-md border border-border">
              <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Data Status</span>
              <span className="text-foreground block font-bold mt-1">{record.data_status || 'partial'}</span>
            </div>
            <div className="bg-muted p-3 rounded-md border border-border">
              <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Verified</span>
              <span className="text-foreground block font-bold mt-1">{record.is_verified ? 'Yes' : 'No'}</span>
            </div>
            <div className="bg-muted p-3 rounded-md border border-border">
              <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Record Created</span>
              <span className="text-foreground block font-bold mt-1">{formatDeceasedDate(record.created_at)}</span>
            </div>
          </div>

          {record.contract && (
            <div className="bg-success/5 p-3.5 rounded-md border border-success/25 space-y-2">
              <span className="text-primary text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1"><FileText className="w-3 h-3" /> Contract Information</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Contract #</span>
                  <span className="font-bold text-foreground block mt-0.5">{record.contract.contract_number || 'N/A'}</span>
                </div>
                {record.contract.client && (
                  <div>
                    <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Client</span>
                    <span className="font-bold text-foreground block mt-0.5">{formatClientName(record.contract.client)}</span>
                    {record.contract.client.contact_number && (
                      <span className="text-muted-fg text-[10px] block mt-0.5">{record.contract.client.contact_number}</span>
                    )}
                  </div>
                )}
              </div>
              {record.contract.plot && (
                <div className="pt-2 border-t border-primary/25">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block flex items-center gap-1"><MapPin className="w-3 h-3" /> Plot Information</span>
                  {/* Wraps on a phone: three inline bits at 10px do not fit
                      a 320px screen without the lot number clipping. */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                    <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[10px] font-extrabold">
                      Lot #{record.contract.plot.plot_number}
                    </span>
                    <span className="text-muted-fg font-medium">Section {record.contract.plot.section}</span>
                    <span className="text-muted-fg text-[10px]">
                      ({String(record.contract.plot.lot_type ?? '').replace('_', ' ')})
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {record.inquiry && (
            <div className="bg-sky-50/50 p-3 rounded-md border border-sky-100">
              <span className="text-sky-700 text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1"><User className="w-3 h-3" /> Inquiry</span>
              <span className="text-foreground font-bold block mt-1">{record.inquiry.full_name || 'N/A'}</span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] bg-muted hover:bg-border text-foreground font-bold py-2.5 rounded-md text-xs cursor-pointer"
        >
          Close Record Detail
        </button>
      </div>
    </Modal>
  );
}
