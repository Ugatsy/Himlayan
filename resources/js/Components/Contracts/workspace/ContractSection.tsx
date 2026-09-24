import { useState } from 'react';
import { User, Phone, Calendar, Edit3, Save, X, ExternalLink } from 'lucide-react';
import type { Contract } from '@/types';
import type { StageState } from '@/types/workspace-state';
import { formatClientAddress, formatClientName } from '@/lib/clientFormat';
import WorkspaceSectionCard from './WorkspaceSectionCard';
import WorkspaceField from './WorkspaceField';

interface ContractSectionProps {
  contract: Contract;
  stageState: StageState;
  isImported: boolean;
  onSave: (data: Record<string, unknown>) => Promise<void>;
  onFullEdit: () => void;
}

function fmt(v?: string | null): string {
  if (!v) return 'Not Available';
  return new Date(v).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function defaultForm(c: Contract) {
  return {
    client_full_name: c.client?.full_name ?? '',
    client_contact: c.client?.contact_number ?? '',
    client_address: c.client?.address ?? '',
    deceased_name: c.deceased_record?.full_name ?? c.deceased_name_new ?? '',
    dob: c.deceased_record?.date_of_birth ?? c.born_on_new ?? '',
    dod: c.deceased_record?.date_of_death ?? c.died_on_new ?? '',
  };
}

type Form = ReturnType<typeof defaultForm>;
const inputCls = 'w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500';

export default function ContractSection({
  contract,
  stageState,
  isImported,
  onSave,
  onFullEdit,
}: ContractSectionProps) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Form>(() => defaultForm(contract));

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleSave = async () => {
    setSaving(true);
    try { await onSave(form); setEditing(false); } finally { setSaving(false); }
  };

  const headerAction = editing ? (
    <div className="flex items-center gap-1.5">
      <button onClick={handleSave} disabled={saving}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 disabled:opacity-50 transition-colors">
        <Save className="w-3 h-3" />{saving ? 'Saving…' : 'Save'}
      </button>
      <button onClick={() => { setForm(defaultForm(contract)); setEditing(false); }}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200 transition-colors">
        <X className="w-3 h-3" />Cancel
      </button>
    </div>
  ) : (
    <div className="flex items-center gap-1.5">
      <button onClick={() => setEditing(true)}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200 transition-colors">
        <Edit3 className="w-3 h-3" />Edit
      </button>
      <button onClick={onFullEdit}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-[11px] font-bold hover:bg-blue-100 transition-colors">
        <ExternalLink className="w-3 h-3" />Full Edit
      </button>
    </div>
  );

  return (
    <WorkspaceSectionCard title="Contract" description={isImported ? 'Imported record' : undefined}
      stageState={stageState} action={headerAction}>
      <div className="space-y-4">
        <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
          <span className="text-[9px] uppercase tracking-wider font-bold text-slate-400 block mb-2">Informant / Lessee</span>
          {editing ? (
            <div className="space-y-2">
              <input value={form.client_full_name} onChange={set('client_full_name')} placeholder="Full name" className={inputCls} />
              <input value={form.client_contact} onChange={set('client_contact')} placeholder="Contact number" className={inputCls} />
              <input value={form.client_address} onChange={set('client_address')} placeholder="Address" className={inputCls} />
            </div>
          ) : (
            <div className="space-y-1.5">
              <WorkspaceField label="Full Name" value={formatClientName(contract.client) || undefined} icon={User} />
              <WorkspaceField label="Contact" value={contract.client?.contact_number} icon={Phone} />
              <WorkspaceField label="Address" value={formatClientAddress(contract.client) || undefined} />
            </div>
          )}
        </div>

        <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
          <span className="text-[9px] uppercase tracking-wider font-bold text-slate-400 block mb-2">Deceased Record</span>
          {editing ? (
            <div className="space-y-2">
              <input value={form.deceased_name} onChange={set('deceased_name')} placeholder="Deceased name" className={inputCls} />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[9px] uppercase tracking-wider font-bold text-slate-400 block mb-0.5">Date of Birth</span>
                  <input type="date" value={form.dob} onChange={set('dob')} className={inputCls} />
                </div>
                <div>
                  <span className="text-[9px] uppercase tracking-wider font-bold text-slate-400 block mb-0.5">Date of Death</span>
                  <input type="date" value={form.dod} onChange={set('dod')} className={inputCls} />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <WorkspaceField label="Name" value={contract.deceased_record?.full_name || contract.deceased_name_new} icon={User} />
              <WorkspaceField label="Date of Birth" value={fmt(contract.deceased_record?.date_of_birth || contract.born_on_new)} icon={Calendar} />
              <WorkspaceField label="Date of Death" value={fmt(contract.deceased_record?.date_of_death || contract.died_on_new)} icon={Calendar} />
            </div>
          )}
        </div>

        {contract.deceased_name_old && (
          <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
            <span className="text-[9px] uppercase tracking-wider font-bold text-slate-400 block mb-2">Previously Interred</span>
            <WorkspaceField label="Name" value={contract.deceased_name_old} icon={User} />
          </div>
        )}

        <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
          <span className="text-[9px] uppercase tracking-wider font-bold text-slate-400 block mb-2">RCC Details</span>
          <div className="space-y-1.5">
            <WorkspaceField label="Prepared By" value={contract.preparedBy?.full_name || contract.prepared_by_name} icon={User} />
            <WorkspaceField label="Title" value={contract.prepared_by_title} />
          </div>
        </div>
      </div>
    </WorkspaceSectionCard>
  );
}
