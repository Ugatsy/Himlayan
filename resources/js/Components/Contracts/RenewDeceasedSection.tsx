import React from 'react';

export interface RenewDeceasedFields {
  firstName: string;
  lastName: string;
  middleInitial: string;
  gender: string;
  dob: string;
  dod: string;
}

interface RenewDeceasedSectionProps {
  value: RenewDeceasedFields;
  onChange: (next: RenewDeceasedFields) => void;
}

const inputCls = 'w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600';
const labelCls = 'block text-[10px] font-semibold text-slate-600 mb-1';

/**
 * New Deceased section of the renew modal — field set, order (Last, First,
 * Middle Name, Gender, then DOB/DOD), and styling copied from the public
 * Inquirer Form's Deceased Person Information section. Middle Name stores
 * the full value; display always reduces it to an initial (M.).
 */
export default function RenewDeceasedSection({ value, onChange }: RenewDeceasedSectionProps) {
  const set = (patch: Partial<RenewDeceasedFields>) => onChange({ ...value, ...patch });

  return (
    <div>
      <label className="block text-xs font-bold text-rose-600 mb-2 uppercase tracking-wider">
        New Deceased Person *
      </label>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className={labelCls}>Last Name *</label>
          <input type="text" required value={value.lastName} onChange={(e) => set({ lastName: e.target.value })} placeholder="Dela Cruz" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>First Name *</label>
          <input type="text" required value={value.firstName} onChange={(e) => set({ firstName: e.target.value })} placeholder="Maria" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Middle Name</label>
          <input type="text" value={value.middleInitial} onChange={(e) => set({ middleInitial: e.target.value })} placeholder="Santos" maxLength={100} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Gender</label>
          <select value={value.gender} onChange={(e) => set({ gender: e.target.value })} className={inputCls}>
            <option value="">Select</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 mt-3">
        <div>
          <label className={labelCls}>Date of Birth</label>
          <input type="date" value={value.dob} onChange={(e) => set({ dob: e.target.value })} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Date of Death *</label>
          <input type="date" required value={value.dod} onChange={(e) => set({ dod: e.target.value })} className={inputCls} />
        </div>
      </div>
    </div>
  );
}
