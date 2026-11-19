import { useState } from 'react';
import type { Burial, Plot } from '@/types';
import { FileText, User, CalendarDays, Plus, Eye, Pencil } from 'lucide-react';
import DeceasedRecordModal, { type DeceasedRecord } from '@/Components/Admin/DeceasedRecordModal';

function statusLabel(s: string | null | undefined): string {
  if (s === 'missing') return 'Needs verification';
  if (s === 'partial') return 'Partial';
  if (s === 'complete') return 'Complete';
  return s || 'Partial';
}
function statusBadgeClass(status?: string | null): string {
  if (status === 'missing') return 'bg-rose-100 text-rose-800';
  if (status === 'partial') return 'bg-amber-100 text-amber-800';
  if (status === 'complete') return 'bg-emerald-100 text-emerald-800';
  return 'bg-slate-100 text-slate-600';
}
function formatDate(value?: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function contractStatusClass(status?: string): string {
  if (status === 'approved' || status === 'released') return 'bg-blue-100 text-blue-800';
  if (status === 'pending_approval') return 'bg-amber-100 text-amber-800';
  if (status === 'cancelled') return 'bg-slate-100 text-slate-500';
  return 'bg-blue-100 text-blue-800';
}

interface PlotRecordsPanelProps {
  plot: Plot;
  burials?: Burial[];
  onRefresh?: () => void;
}

/**
 * Read-only "records inside this plot" card for the Cemetery Admin memorial map sidebar.
 * Data comes from GET /api/plots (occupying_contracts) + /api/burials joined by plot_id.
 */
export default function PlotRecordsPanel({ plot, burials = [], onRefresh }: PlotRecordsPanelProps) {
  const contracts = plot.occupying_contracts ?? [];
  const directRecords = plot.direct_deceased_records ?? [];
  const occupants = plot.occupants ?? [];
  const plotBurials = burials.filter((b) => b.plot_id === plot.id);
  const contractById = new Map(contracts.map((c) => [c.id, c]));
  const status =
    plot.computed_status === 'full'
      ? 'Full'
      : plot.computed_status === 'occupied'
        ? 'Occupied'
        : 'Available';

  const [modalRecord, setModalRecord] = useState<DeceasedRecord | null>(null);
  const [modalMode, setModalMode] = useState<'view' | 'edit'>('view');
  const [modalContractId, setModalContractId] = useState<string | null>(null);
  const [modalPlotId, setModalPlotId] = useState<string | null>(null);

  const [addContractId, setAddContractId] = useState<string | null>(null);

  const activeWithoutDeceased = contracts.filter((c) => !c.deceased);
  const selectedAddContractId = addContractId ?? activeWithoutDeceased[0]?.id ?? null;

  const directRecordToModal = (r: NonNullable<Plot['direct_deceased_records']>[number]): DeceasedRecord => ({
    id: r.id,
    full_name: r.full_name,
    first_name: r.first_name,
    last_name: r.last_name,
    middle_initial: null,
    gender: null,
    date_of_birth: r.date_of_birth,
    date_of_death: r.date_of_death,
    contract_id: null,
    plot_id: plot.id,
    plot: { id: plot.id, plot_number: plot.plot_number, section: plot.section, lot_type: plot.lot_type },
    inquiry_id: null,
    data_status: r.data_status,
    is_verified: r.is_verified,
    created_at: '',
  });

  const openView = (record: DeceasedRecord) => {
    setModalRecord(record);
    setModalMode('view');
    setModalContractId(null);
    setModalPlotId(null);
  };

  const openEdit = (record: DeceasedRecord | null, contractId: string | null, plotId: string | null = null) => {
    setModalRecord(record);
    setModalMode('edit');
    setModalContractId(contractId);
    setModalPlotId(plotId);
  };

  const closeModal = () => {
    setModalRecord(null);
    setModalMode('view');
    setModalContractId(null);
    setModalPlotId(null);
  };

  return (
    <div className="space-y-3">
      {/* Plot identity */}
      <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-3 text-xs space-y-1.5">
        <div className="flex items-center justify-between font-bold text-slate-800 border-b border-slate-200 pb-1.5">
          <span className="flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Plot Record</span>
          </span>
          <span
            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase ${
              plot.computed_status === 'available'
                ? 'bg-blue-100 text-blue-800'
                : plot.computed_status === 'full'
                  ? 'bg-rose-100 text-rose-800'
                  : 'bg-amber-100 text-amber-800'
            }`}
          >
            {status}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          <div>
            <span className="text-slate-400">Lot #</span>
            <p className="font-bold text-slate-800">{plot.plot_number}</p>
          </div>
          <div>
            <span className="text-slate-400">Section / Block</span>
            <p className="font-bold text-slate-800">{plot.section || '—'}</p>
          </div>
          <div>
            <span className="text-slate-400">Type</span>
            <p className="font-semibold text-slate-700">
              {plot.lot_view || plot.lot_type}
              {plot.lot_kind ? ` · ${plot.lot_kind}` : ''}
            </p>
          </div>
          <div>
            <span className="text-slate-400">Capacity</span>
            <p className="font-semibold text-slate-700">
              {plot.occupant_count ?? 0}/{plot.capacity}
            </p>
          </div>
        </div>
      </div>

      {/* Occupants slots */}
      {occupants.length > 0 && (
        <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between font-bold text-slate-800 border-b border-slate-200 pb-1.5">
            <span className="flex items-center gap-1.5">
              <User className="w-4 h-4 text-blue-600 shrink-0" />
              <span>Occupants</span>
            </span>
            <span className="text-[10px] font-normal text-slate-400">
              {occupants.filter((o) => o.label !== 'Available').length}/{occupants.length} slots
            </span>
          </div>
          <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
            {occupants.map((o, i) => {
              const contract = o.contract_id ? contractById.get(o.contract_id) : undefined;
              return (
                <div key={`${o.label}-${i}`} className="flex items-center gap-1 text-[11px]">
                  <span className="text-slate-600">{i + 1}.</span>
                  <span
                    className={
                      o.label === 'Available'
                        ? 'text-slate-400 italic'
                        : 'font-bold text-blue-800 truncate'
                    }
                  >
                    {o.label}
                  </span>
                  {contract?.status && (
                    <span className="text-[10px] text-slate-500 shrink-0">
                      ({contract.status.replace(/_/g, ' ')})
                    </span>
                  )}
                  {!contract && o.contract_number && (
                    <span className="text-slate-400 truncate">(#{o.contract_number})</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Contracts & Deceased */}
      <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-800 text-[11px] uppercase tracking-wider flex items-center gap-1">
            <FileText className="w-3.5 h-3.5 text-blue-600" />
            <span>Contracts &amp; Deceased</span>
            <span className="text-[9px] font-normal text-slate-400 ml-1">({contracts.length})</span>
          </span>
        <div className="space-y-1.5">
          {activeWithoutDeceased.length > 1 && (
            <div className="flex items-center gap-2">
              <label className="text-[10px] text-slate-500">Which contract?</label>
              <select
                value={selectedAddContractId ?? ''}
                onChange={(e) => setAddContractId(e.target.value)}
                className="border border-slate-200 rounded-md px-2 py-1 text-xs"
              >
                {activeWithoutDeceased.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.contract_number ?? c.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {/* Always show. When a contract is available it is attached via
              contract_id; otherwise the modal attaches the record directly
              to this plot via plot_id. */}
          <button
            type="button"
            onClick={() =>
              openEdit(
                null,
                activeWithoutDeceased.length > 0 ? selectedAddContractId : null,
                plot.id,
              )
            }
            className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-md bg-primary text-white hover:bg-primary/90"
          >
            <Plus className="w-3 h-3" /> Add Deceased Record
          </button>
        </div>
        </div>
        <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
          {contracts.length === 0 && directRecords.length === 0 && (
            <p className="text-[11px] text-slate-400 italic">
              No contract or deceased record yet. Click + to add a deceased record.
            </p>
          )}
          {contracts.map((c) => (
              <div key={c.id} className="bg-white border border-slate-200 rounded-lg p-2 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 font-bold text-[11px] text-slate-700">
                    <FileText className="w-3 h-3 text-slate-400" />
                    {c.contract_number ?? c.id.slice(0, 8)}
                  </span>
                  <span
                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${contractStatusClass(c.status)}`}
                  >
                    {(c.status ?? 'unknown').replace(/_/g, ' ')}
                  </span>
                </div>
                {c.deceased ? (
                  <div className="pl-4 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-blue-800 text-[11px]">{c.deceased.full_name || 'Unknown'}</p>
                      {c.deceased.data_status === 'missing' && (
                        <button
                          type="button"
                          onClick={() =>
                            openEdit(
                              {
                                id: c.deceased?.id ?? '',
                                full_name: c.deceased?.full_name ?? null,
                                first_name: null,
                                last_name: null,
                                middle_initial: null,
                                gender: null,
                                date_of_birth: c.deceased?.date_of_birth ?? null,
                                date_of_death: c.deceased?.date_of_death ?? null,
                                contract_id: c.id,
                                inquiry_id: null,
                                data_status: c.deceased?.data_status ?? null,
                                created_at: '',
                              },
                              c.id,
                            )
                          }
                          className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800"
                        >
                          Needs verification · Add details
                        </button>
                      )}
                      {c.deceased.data_status === 'partial' && (
                        <button
                          type="button"
                          onClick={() =>
                            openEdit(
                              {
                                id: c.deceased?.id ?? '',
                                full_name: c.deceased?.full_name ?? null,
                                first_name: null,
                                last_name: null,
                                middle_initial: null,
                                gender: null,
                                date_of_birth: c.deceased?.date_of_birth ?? null,
                                date_of_death: c.deceased?.date_of_death ?? null,
                                contract_id: c.id,
                                inquiry_id: null,
                                data_status: c.deceased?.data_status ?? null,
                                created_at: '',
                              },
                              c.id,
                            )
                          }
                          className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800"
                        >
                          Partial · Update
                        </button>
                      )}
                    </div>
                    {formatDate(c.deceased.date_of_birth) && (
                      <p className="text-[10px] text-slate-500">
                        Born: {formatDate(c.deceased.date_of_birth)}
                      </p>
                    )}
                    {formatDate(c.deceased.date_of_death) && (
                      <p className="text-[10px] text-slate-500">
                        Died: {formatDate(c.deceased.date_of_death)}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="pl-4 text-[10px] text-slate-400 italic">No deceased record</p>
                )}
              </div>
            ))}
          {directRecords.map((r) => {
            const directName =
              r.full_name || [r.last_name, r.first_name].filter(Boolean).join(', ') || 'Unknown';
            return (
              <div key={`direct-${r.id}`} className="bg-white border border-dashed border-amber-300 rounded-lg p-2 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 font-bold text-[11px] text-slate-700">
                    <User className="w-3 h-3 text-amber-500" />
                    Direct plot record
                  </span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                    No contract
                  </span>
                </div>
                <div className="pl-4 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-blue-800 text-[11px]">{directName}</p>
                    {r.data_status === 'missing' && (
                      <button
                        type="button"
                        onClick={() => openEdit(directRecordToModal(r), null, plot.id)}
                        className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800"
                      >
                        Needs verification · Add details
                      </button>
                    )}
                    {r.data_status === 'partial' && (
                      <button
                        type="button"
                        onClick={() => openEdit(directRecordToModal(r), null, plot.id)}
                        className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800"
                      >
                        Partial · Update
                      </button>
                    )}
                  </div>
                  {formatDate(r.date_of_birth) && (
                    <p className="text-[10px] text-slate-500">
                      Born: {formatDate(r.date_of_birth)}
                    </p>
                  )}
                  {formatDate(r.date_of_death) && (
                    <p className="text-[10px] text-slate-500">
                      Died: {formatDate(r.date_of_death)}
                    </p>
                  )}
                  <p className="text-[10px] text-slate-400 italic">
                    Linked directly to this plot — no contract yet.
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Burial records for this plot */}
      <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between font-bold text-slate-800 border-b border-slate-200 pb-1.5">
          <span className="flex items-center gap-1.5">
            <CalendarDays className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Burial Records</span>
          </span>
          <span className="text-[10px] font-normal text-slate-400">({plotBurials.length})</span>
        </div>
        <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
          {plotBurials.length === 0 ? (
            <p className="text-[11px] text-slate-400 italic">No burial records for this plot.</p>
          ) : (
            plotBurials.map((b) => (
              <div key={b.id} className="bg-white border border-slate-200 rounded-lg p-2 space-y-0.5">
                <p className="font-semibold text-slate-800 text-[11px]">{b.deceased_name}</p>
                <p className="text-[10px] text-slate-500">
                  Burial: {formatDate(b.burial_date) || 'To be scheduled'}
                </p>
                {b.burial_status && (
                  <span className="inline-block text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-800 uppercase">
                    {b.burial_status.replace(/_/g, ' ')}
                  </span>
                )}
                {b.ledger_number && (
                  <p className="text-[10px] text-slate-400">Ledger: {b.ledger_number}</p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    <DeceasedRecordModal
      record={modalRecord}
      mode={modalMode}
      contractId={modalContractId}
      plotId={modalPlotId ?? plot.id}
      onClose={closeModal}
      onSaved={() => {
        closeModal();
        onRefresh?.();
      }}
    />
    </div>
  );
}


