import React, { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Mail, MailCheck, MailX, Search, Wallet } from 'lucide-react';
import { formatPeso } from '@/lib/money';
import { formatDateOnly } from '@/lib/dateFormat';
import { getApiErrorMessage } from '@/lib/apiError';
import PaginationRow from '@/Components/Reports/PaginationRow';

type BalanceFilter = 'all' | 'balance' | 'renewal' | 'cleanup' | 'noemail';

interface BalanceContractLine {
  id: string;
  contract_number: string | null;
  deceased_name: string | null;
  plot_number: string | null;
  expiration_date: string | null;
  balance: number;
  renewal_fee: number;
  total_owed: number;
  is_historical: boolean;
  needs_cleanup: boolean;
}

interface BalanceRow {
  client: { id: string; full_name: string; email: string | null; contact_number: string | null };
  contracts: BalanceContractLine[];
  balance_total: number;
  renewal_total: number;
  total_owed: number;
  needs_cleanup: boolean;
  last_reminder: { status: 'sent' | 'failed'; sent_at: string } | null;
}

type BalanceStats = Record<BalanceFilter, number> & { total_owed: number };

interface RemindResult {
  message?: string;
  sent?: Array<{ client_id: string }>;
  skipped?: Array<{ client_id: string; name: string; reason: string }>;
}

const PAGE_SIZE = 25;
const EMPTY_STATS: BalanceStats = { all: 0, balance: 0, renewal: 0, cleanup: 0, noemail: 0, total_owed: 0 };

const FILTERS: { key: BalanceFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'balance', label: 'Unpaid Balance' },
  { key: 'renewal', label: 'Renewal Due' },
  { key: 'cleanup', label: 'Needs Data Cleanup' },
  { key: 'noemail', label: 'No Email on File' },
];

const canRemind = (row: BalanceRow): boolean => row.client.email !== null && row.total_owed > 0;

interface BalancesContentProps {
  onOpenContract: (contractId: string) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

/**
 * Contracts → Balances tab: every informant who still owes money (unpaid
 * balance incl. additional fees, plus the ordinance renewal fee for expired
 * or expiring leases), with the reminder email. All amounts are computed by
 * the server (`GET /api/balances`); the UI never derives money.
 */
export default function BalancesContent({ onOpenContract, onToast }: BalancesContentProps) {
  const [rows, setRows] = useState<BalanceRow[]>([]);
  const [stats, setStats] = useState<BalanceStats>(EMPTY_STATS);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<BalanceFilter>('all');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [skipped, setSkipped] = useState<RemindResult['skipped']>([]);
  const requestSeq = useRef(0);

  const fetchRows = useCallback(async () => {
    const seq = ++requestSeq.current;
    const params = new URLSearchParams({ page: String(page), per_page: String(PAGE_SIZE) });
    if (filter !== 'all') params.set('filter', filter);
    if (deferredSearch.trim()) params.set('q', deferredSearch.trim());
    setLoading(true);
    try {
      const res = await window.axios.get(`/api/balances?${params.toString()}`);
      if (seq !== requestSeq.current || !res.data?.success) return;
      setRows(res.data.data);
      setTotal(res.data.meta?.total ?? 0);
      setStats(res.data.stats ?? EMPTY_STATS);
    } catch (err) {
      if (seq === requestSeq.current) onToast('error', getApiErrorMessage(err, 'Failed to load balances.'));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [page, filter, deferredSearch, onToast]);

  useEffect(() => { void fetchRows(); }, [fetchRows]);

  const handleFilterChange = (key: BalanceFilter) => { setFilter(key); setPage(1); setSelected(new Set()); };
  const handleSearchChange = (value: string) => { setSearch(value); setPage(1); };

  const handleToggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const remindable = rows.filter(canRemind);
  const allSelected = remindable.length > 0 && remindable.every((r) => selected.has(r.client.id));
  const handleToggleAll = () => setSelected(allSelected ? new Set() : new Set(remindable.map((r) => r.client.id)));

  const handleRemind = async (clientIds: string[]) => {
    if (clientIds.length === 0) return;
    setSending(true);
    try {
      // 422 = nobody could be emailed; its body still carries the per-informant reasons.
      const res = await window.axios.post<RemindResult>(
        '/api/balances/remind',
        { client_ids: clientIds },
        { validateStatus: (s) => s === 200 || s === 422 },
      );
      const sentCount = res.data.sent?.length ?? 0;
      setSkipped(res.data.skipped ?? []);
      onToast(sentCount > 0 ? 'success' : 'error', res.data.message ?? `${sentCount} reminder(s) sent.`);
      setSelected(new Set());
      void fetchRows();
    } catch (err) {
      onToast('error', getApiErrorMessage(err, 'Failed to send reminders.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-4">
      <div className="space-y-3 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-fg absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search informant, deceased, contract no. or lot..."
              aria-label="Search balances"
              className="w-full pl-9 pr-3 py-2 rounded-md border border-border bg-card text-xs"
            />
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <p className="text-xs text-muted-fg">
              Total owed: <span className="font-bold text-foreground">{formatPeso(stats.total_owed)}</span>
            </p>
            <button
              onClick={() => { void handleRemind([...selected]); }}
              disabled={selected.size === 0 || sending}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-primary text-white text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              Email selected ({selected.size})
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => handleFilterChange(key)}
              className={`px-3 py-1.5 rounded-md text-[11px] font-bold border cursor-pointer ${
                filter === key ? 'bg-primary text-white border-primary' : 'bg-card text-muted-fg border-border'
              }`}
            >
              {label} <span className="opacity-70">({stats[key]})</span>
            </button>
          ))}
        </div>
        {skipped && skipped.length > 0 && (
          <div className="rounded-md border border-secondary/40 bg-secondary/10 p-3 text-[11px] text-secondary-fg space-y-1">
            <p className="font-bold">Not emailed:</p>
            {skipped.map((s) => <p key={s.client_id}>{s.name} — {s.reason}</p>)}
            <button onClick={() => setSkipped([])} className="underline cursor-pointer">Dismiss</button>
          </div>
        )}
      </div>

      <div className={`bg-card border border-border/80 rounded-md shadow-sm overflow-hidden flex flex-col flex-1 min-h-0 ${loading && rows.length > 0 ? 'opacity-60 pointer-events-none' : ''}`}>
        {loading && rows.length === 0 ? (
          <p className="p-16 text-center text-muted-fg text-xs font-semibold">Loading balances...</p>
        ) : rows.length === 0 ? (
          <div className="p-16 text-center text-muted-fg text-xs space-y-2">
            <Wallet className="w-10 h-10 text-muted-fg/40 mx-auto" />
            <p className="font-bold">No informants match the active filter or search.</p>
          </div>
        ) : (
          <>
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-left text-xs text-muted-fg">
                <thead className="bg-muted uppercase text-[10px] tracking-wider font-bold">
                  <tr>
                    <th className="p-3 pl-4 sticky top-0 bg-muted border-b border-border w-8">
                      <input type="checkbox" checked={allSelected} onChange={handleToggleAll} aria-label="Select all remindable informants" />
                    </th>
                    <th className="p-3 sticky top-0 bg-muted border-b border-border">Informant</th>
                    <th className="p-3 sticky top-0 bg-muted border-b border-border">Contracts</th>
                    <th className="p-3 sticky top-0 bg-muted border-b border-border text-right">Amount Owed</th>
                    <th className="p-3 pr-4 sticky top-0 bg-muted border-b border-border">Reminder</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border align-top">
                  {rows.map((row) => (
                    <BalanceTableRow
                      key={row.client.id}
                      row={row}
                      checked={selected.has(row.client.id)}
                      sending={sending}
                      onToggle={() => handleToggle(row.client.id)}
                      onRemind={() => { void handleRemind([row.client.id]); }}
                      onOpenContract={onOpenContract}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationRow page={page} pageSize={PAGE_SIZE} total={total} unit="informants" onPageChange={setPage} />
          </>
        )}
      </div>
    </div>
  );
}

interface BalanceTableRowProps {
  row: BalanceRow;
  checked: boolean;
  sending: boolean;
  onToggle: () => void;
  onRemind: () => void;
  onOpenContract: (contractId: string) => void;
}

function BalanceTableRow({ row, checked, sending, onToggle, onRemind, onOpenContract }: BalanceTableRowProps) {
  const remindable = canRemind(row);

  return (
    <tr className="hover:bg-muted/40">
      <td className="p-3 pl-4">
        <input type="checkbox" checked={checked} disabled={!remindable} onChange={onToggle} aria-label={`Select ${row.client.full_name}`} />
      </td>
      <td className="p-3">
        <p className="font-bold text-foreground">{row.client.full_name}</p>
        <p className="text-[10px]">{row.client.contact_number || 'No contact number'}</p>
        <p className="text-[10px]">{row.client.email ?? <span className="text-destructive">No email on file</span>}</p>
      </td>
      <td className="p-3 space-y-1.5">
        {row.contracts.map((c) => (
          <div key={c.id}>
            <button onClick={() => onOpenContract(c.id)} className="font-bold text-primary hover:underline cursor-pointer">
              {c.contract_number ?? 'No contract no.'}
            </button>
            <span> — {c.deceased_name ?? 'Unknown deceased'}{c.plot_number ? `, Lot ${c.plot_number}` : ''}</span>
            <p className="text-[10px]">
              {c.balance > 0 && <>Unpaid {formatPeso(c.balance)}. </>}
              {c.renewal_fee > 0 && <>Renewal fee {formatPeso(c.renewal_fee)}{c.expiration_date ? ` (lease ends ${formatDateOnly(c.expiration_date)})` : ''}. </>}
              {c.needs_cleanup && (
                <span className="inline-flex items-center gap-1 text-secondary-fg font-bold">
                  <AlertTriangle className="w-3 h-3" /> Historical record has no price on file
                </span>
              )}
            </p>
          </div>
        ))}
      </td>
      <td className="p-3 text-right whitespace-nowrap">
        <p className="font-bold text-foreground">{formatPeso(row.total_owed)}</p>
        {row.balance_total > 0 && <p className="text-[10px]">Balance {formatPeso(row.balance_total)}</p>}
        {row.renewal_total > 0 && <p className="text-[10px]">Renewal {formatPeso(row.renewal_total)}</p>}
      </td>
      <td className="p-3 pr-4 space-y-1.5">
        <ReminderChip reminder={row.last_reminder} />
        <button
          onClick={onRemind}
          disabled={!remindable || sending}
          title={remindable ? 'Email this informant a payment reminder' : 'Needs an email address and an amount owed'}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-muted hover:bg-border text-[11px] font-medium text-foreground disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <Mail className="w-3 h-3" /> Send reminder
        </button>
      </td>
    </tr>
  );
}

function ReminderChip({ reminder }: { reminder: BalanceRow['last_reminder'] }) {
  const base = 'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border';
  if (!reminder) return <span className={`${base} bg-muted text-muted-fg border-border`}><Mail className="w-2.5 h-2.5" />Not reminded</span>;
  const date = new Date(reminder.sent_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
  return reminder.status === 'failed'
    ? <span className={`${base} bg-destructive/10 text-destructive border-destructive/25`}><MailX className="w-2.5 h-2.5" />Failed {date}</span>
    : <span className={`${base} bg-success/10 text-success border-success/25`}><MailCheck className="w-2.5 h-2.5" />Sent {date}</span>;
}
