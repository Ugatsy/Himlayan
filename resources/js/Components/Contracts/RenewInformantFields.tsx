import React from 'react';
import RenewContactEmailFields from './RenewContactEmailFields';

export interface InformantRow {
  last_name: string;
  first_name: string;
  middle_initial: string;
  gender: string;
  contact_numbers: string[];
  emails: string[];
  address_no: string;
  street: string;
  municipality: string;
  barangay: string;
}

export const emptyInformant = (): InformantRow => ({
  last_name: '', first_name: '', middle_initial: '', gender: '',
  contact_numbers: [''], emails: [''], address_no: '', street: '',
  municipality: '', barangay: '',
});

interface RenewInformantFieldsProps {
  value: InformantRow;
  onChange: (field: keyof InformantRow, value: string | string[]) => void;
  municipalities: string[];
  barangays: string[];
  onMunicipalityChange: (municipality: string) => void;
  showRemove?: boolean;
  onRemove?: () => void;
  removeDisabled?: boolean;
}

/**
 * Shared Inquiry-structure field grid used for additional informant rows and
 * for the Existing Client card while in Edit mode. Contact/email use the
 * multi-value Inquirer-Form pattern.
 */
export default function RenewInformantFields({
  value,
  onChange,
  municipalities,
  barangays,
  onMunicipalityChange,
  showRemove,
  onRemove,
  removeDisabled,
}: RenewInformantFieldsProps) {
  const inputCls = 'bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-blue-500 w-full';
  const labelCls = 'text-[10px] font-bold text-slate-500 uppercase';

  return (
    <div className="space-y-3 relative">
      {showRemove && onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={removeDisabled}
          className="absolute top-0 right-0 p-1 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
          title="Remove informant"
        >
          <span className="sr-only">Remove informant</span>
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>
      )}

      <div>
        <label className={labelCls}>Name</label>
        <div className="grid grid-cols-4 gap-2 mt-1">
          <input type="text" value={value.last_name} onChange={(e) => onChange('last_name', e.target.value)} placeholder="Last Name *" className={inputCls} />
          <input type="text" value={value.first_name} onChange={(e) => onChange('first_name', e.target.value)} placeholder="First Name *" className={inputCls} />
          <input type="text" value={value.middle_initial} onChange={(e) => onChange('middle_initial', e.target.value)} placeholder="Middle Name" maxLength={100} className={inputCls} />
          <select value={value.gender} onChange={(e) => onChange('gender', e.target.value)} className={`${inputCls} cursor-pointer`}>
            <option value="">Gender *</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </div>
      </div>

      <RenewContactEmailFields
        contacts={value.contact_numbers}
        emails={value.emails}
        onContactsChange={(next) => onChange('contact_numbers', next)}
        onEmailsChange={(next) => onChange('emails', next)}
      />

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Address No.</label>
          <input type="text" value={value.address_no} onChange={(e) => onChange('address_no', e.target.value)} placeholder="House No." className={`${inputCls} mt-1`} />
        </div>
        <div>
          <label className={labelCls}>Street</label>
          <input type="text" value={value.street} onChange={(e) => onChange('street', e.target.value)} placeholder="Street" className={`${inputCls} mt-1`} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Municipality *</label>
          <select value={value.municipality} onChange={(e) => onMunicipalityChange(e.target.value)} className={`${inputCls} mt-1 cursor-pointer`}>
            <option value="">Select Municipality</option>
            {value.municipality && !municipalities.includes(value.municipality) && (
              <option value={value.municipality}>{value.municipality}</option>
            )}
            {municipalities.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>Barangay *</label>
          <select
            value={value.barangay}
            onChange={(e) => onChange('barangay', e.target.value)}
            disabled={!value.municipality}
            className={`${inputCls} mt-1 cursor-pointer disabled:opacity-60`}
          >
            <option value="">{!value.municipality ? 'Select municipality first' : 'Select Barangay'}</option>
            {value.barangay && !barangays.includes(value.barangay) && (
              <option value={value.barangay}>{value.barangay}</option>
            )}
            {barangays.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
      </div>
    </div>
  );
}
