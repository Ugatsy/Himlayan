import React from 'react';
import { Pencil, Check } from 'lucide-react';
import type { Contract } from '@/types';
import { formatClientAddress, formatClientName } from '@/lib/clientFormat';
import { composeAddress, composeFullName } from './renewClientMapping';
import RenewInformantFields from './RenewInformantFields';
import type { InformantRow } from './RenewInformantFields';

interface RenewExistingClientCardProps {
  contract: Contract;
  value: InformantRow;
  editing: boolean;
  dirty: boolean;
  onToggleEditing: () => void;
  onChange: (field: keyof InformantRow, value: string | string[]) => void;
  municipalities: string[];
  barangays: string[];
  onMunicipalityChange: (municipality: string) => void;
}

const labelCls = 'text-[10px] font-bold text-slate-500 uppercase';
const valueCls = 'mt-0.5 text-xs font-medium text-slate-800 break-words';

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className={labelCls}>{label}</div>
      <div className={valueCls}>{value.trim() || '—'}</div>
    </div>
  );
}

/**
 * Previous contract's client card. Read-only by default (name, address,
 * contact/email). Edit/Done toggles a local RenewInformantFields grid —
 * values live only in modal state until Confirm Renew; Cancel discards them.
 * Name/address use the shared client formatters (legacy fields win,
 * normalized columns are the fallback) until the row is edited.
 */
export default function RenewExistingClientCard({
  contract,
  value,
  editing,
  dirty,
  onToggleEditing,
  onChange,
  municipalities,
  barangays,
  onMunicipalityChange,
}: RenewExistingClientCardProps) {
  const client = contract.client;
  const name = dirty ? composeFullName(value) : formatClientName(client) || composeFullName(value);
  const address = dirty ? composeAddress(value) : formatClientAddress(client) || composeAddress(value);
  const contacts = value.contact_numbers.filter((c) => c.trim()).join(', ');
  const emails = value.emails.filter((e) => e.trim()).join(', ');

  return (
    <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[9px] uppercase tracking-wider font-bold text-slate-400">
          Previous contract client
        </div>
        <button
          type="button"
          onClick={onToggleEditing}
          className="flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors shrink-0"
        >
          {editing ? (
            <>
              <Check className="w-3 h-3" /> Done
            </>
          ) : (
            <>
              <Pencil className="w-3 h-3" /> Edit
            </>
          )}
        </button>
      </div>

      {editing ? (
        <RenewInformantFields
          value={value}
          onChange={onChange}
          municipalities={municipalities}
          barangays={barangays}
          onMunicipalityChange={onMunicipalityChange}
        />
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <ReadOnlyField label="Name" value={name} />
          <ReadOnlyField label="Address" value={address} />
          <ReadOnlyField label="Contact" value={contacts} />
          <ReadOnlyField label="Email" value={emails} />
        </div>
      )}
    </div>
  );
}
