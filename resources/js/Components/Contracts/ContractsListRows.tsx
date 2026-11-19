import React from 'react';
import { Trash2, MapPin, CheckCircle2 } from 'lucide-react';
import { router } from '@inertiajs/react';
import type { Contract, Inquiry } from '@/types';
import { formatClientName } from '@/lib/clientFormat';
import { formatPeso } from '@/lib/money';
import NextActionBadge from '@/Components/Contracts/NextActionBadge';

export type UnifiedRow =
  | { source: 'contract'; data: Contract }
  | { source: 'inquiry'; data: Inquiry };

const CONTRACT_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  draft: { label: 'Draft', className: 'bg-muted text-muted-fg border border-border' },
  permit_issued: { label: 'Permit Issued', className: 'bg-primary/10 text-primary border border-primary/25' },
  rental_computed: { label: 'Rental Computed', className: 'bg-primary/10 text-primary-dark border border-primary/25' },
  paid: { label: 'Paid', className: 'bg-success/10 text-success border-success/25' },
  pending_approval: { label: 'Pending Approval', className: 'bg-secondary/10 text-secondary-fg border border-secondary/40' },
  approved: { label: 'Approved', className: 'bg-primary/10 text-primary border border-primary/25' },
  released: { label: 'Released', className: 'bg-success/10 text-success border-success/25' },
  cancelled: { label: 'Cancelled', className: 'bg-destructive/10 text-destructive border-destructive/25' },
  for_plot_assignment: { label: 'For Plot Assignment', className: 'bg-secondary/10 text-secondary-fg border border-secondary/40' },
};

const TERM_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-success/10 text-success border-success/25' },
  expiring_soon: { label: 'Expiring Soon', className: 'bg-secondary/10 text-secondary-fg border border-secondary/40' },
  expired: { label: 'Expired', className: 'bg-destructive/10 text-destructive border-destructive/25' },
  renewed: { label: 'Renewed', className: 'bg-primary/10 text-primary border border-primary/25' },
};

const inquiryPersonName = (inq: Inquiry): string =>
  inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A';

const inquiryDeceasedName = (inq: Inquiry): string =>
  [inq.deceased_last_name, inq.deceased_first_name].filter(Boolean).join(', ') || inq.deceased_name || '—';

const contractDeceasedName = (c: Contract): string =>
  c.deceased_record?.full_name || c.deceased_name_new || c.deceased_name_old || c.burials?.[0]?.deceased_name || '—';

interface RowsProps {
  rows: UnifiedRow[];
  onOpenContract: (contract: Contract) => void;
  onDeleteInquiry: (id: string) => void;
}

export function ContractsDesktopRows({ rows, onOpenContract, onDeleteInquiry }: RowsProps) {
  return (
    <>
      {rows.map((row) => {
        if (row.source === 'inquiry') {
          const inq = row.data;
          return (
            <tr key={`inq-${inq.id}`} className="hover:bg-muted/50 ">
              <td className="p-4 pl-6">
                <span className="px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-primary/10 text-primary border-primary/25">
                  Inquiry
                </span>
              </td>
              <td className="p-4">
                <div className="font-bold text-foreground text-sm">{inquiryDeceasedName(inq) === '—' ? '—' : inquiryDeceasedName(inq)}</div>
              </td>
              <td className="p-4">
                <div className="font-bold text-foreground text-sm">{inquiryPersonName(inq)}</div>
                <span className="text-[10px] text-muted-fg font-medium">{inq.contact_number}</span>
              </td>
              <td className="p-4">
                <div className="flex items-center gap-1.5 text-primary">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-bold">Lot #{inq.plot?.plot_number || '—'} (Sec {inq.plot?.section || '—'})</span>
                </div>
              </td>
              <td className="p-4">
                <div className="text-foreground font-bold">{formatPeso(inq.quoted_price ?? 0)}</div>
                <div className="text-[10px] font-medium text-muted-fg">{inq.lot_type || '—'} · {inq.lot_count || 1} lot(s)</div>
              </td>
              <td className="p-4 text-foreground text-xs">
                {inq.inquiry_date ? new Date(inq.inquiry_date).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
              </td>
              <td className="p-4">
                <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-primary/10 text-primary border-primary/25">
                  Convert to Contract
                </span>
              </td>
              <td className="p-4 text-right pr-6 space-x-1.5 whitespace-nowrap">
                <button
                  onClick={() => router.get('/cemetery-admin/contracts/create', { inquiry_id: inq.id })}
                  className="p-1.5 bg-primary hover:bg-primary text-white rounded-md cursor-pointer inline-flex shadow-sm"
                  title="Create Contract from Inquiry"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onDeleteInquiry(inq.id)}
                  className="p-1.5 bg-muted hover:bg-destructive/10 text-muted-fg hover:text-destructive rounded-md cursor-pointer inline-flex border border-border"
                  title="Delete Inquiry"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </td>
            </tr>
          );
        }

        const c = row.data;
        const plotAssigned = Boolean(c.plot_id || c.plot);
        return (
          <tr
            key={c.id}
            className="hover:bg-muted/50 cursor-pointer"
            onClick={() => onOpenContract(c)}
          >
            <td className="p-4 pl-6">
              <span className={`px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${CONTRACT_STATUS_BADGE[c.status]?.className ?? 'bg-muted text-muted-fg border-border'}`}>
                {CONTRACT_STATUS_BADGE[c.status]?.label ?? c.status}
              </span>
              <span className="block text-[9px] font-mono text-muted-fg mt-0.5">{c.contract_number}</span>
            </td>
            <td className="p-4">
              <div className="font-bold text-foreground text-sm">{contractDeceasedName(c)}</div>
            </td>
            <td className="p-4">
              <div className="font-bold text-foreground text-sm">{formatClientName(c.client) || 'N/A'}</div>
              <span className="text-[10px] text-muted-fg font-medium">{c.client?.contact_number}</span>
            </td>
            <td className="p-4">
              <div className="flex items-center gap-1.5 text-primary">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                {plotAssigned ? (
                  <span className="font-bold">Lot #{c.plot?.plot_number} (Sec {c.plot?.section})</span>
                ) : (
                  <span className="italic text-secondary-fg font-medium">Not Assigned</span>
                )}
              </div>
            </td>
            <td className="p-4 space-y-0.5">
              <div className="text-foreground font-bold">{formatPeso(c.total_amount || 0)}</div>
              <div className="flex gap-2 text-[10px] font-medium text-muted-fg">
                <span>Paid: <span className="font-bold text-primary">{formatPeso(c.amount_paid ?? 0)}</span></span>
                <span>Bal: <span className="font-bold text-secondary-fg">{formatPeso(c.balance_remaining ?? Math.max(0, (c.total_amount || 0) - (c.amount_paid ?? 0)))}</span></span>
              </div>
            </td>
            <td className="p-4 space-y-0.5">
              {c.term_status && (
                <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border ${TERM_STATUS_CONFIG[c.term_status]?.className || 'bg-muted text-muted-fg border-border'}`}>
                  {TERM_STATUS_CONFIG[c.term_status]?.label ?? c.term_status}
                </span>
              )}
              <div className="text-[10px] text-muted-fg font-medium">
                {c.commencement_date ? new Date(c.commencement_date as string).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' }) : '—'}
                {' → '}
                {c.expiration_date ? new Date(c.expiration_date).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' }) : '—'}
              </div>
            </td>
            <td className="p-4">
              <NextActionBadge nextAction={c.next_action ?? null} />
            </td>
            <td className="p-4 text-right pr-6 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => onOpenContract(c)}
                className="bg-primary hover:bg-primary text-white font-bold px-3 py-1.5 rounded-md text-[11px] cursor-pointer shadow-sm"
              >
                Open
              </button>
            </td>
          </tr>
        );
      })}
    </>
  );
}

export function ContractsMobileCards({ rows, onOpenContract }: Omit<RowsProps, 'onDeleteInquiry'>) {
  return (
    <div className="md:hidden divide-y divide-border">
      {rows.map((row) => {
        if (row.source === 'inquiry') {
          const inq = row.data;
          return (
            <div key={`inq-m-${inq.id}`} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-primary/10 text-primary border-primary/25 inline-block mb-1">Inquiry</span>
                  <div className="font-bold text-foreground text-sm">{inquiryDeceasedName(inq)}</div>
                  <div className="text-[10px] text-muted-fg font-medium mt-0.5">{inquiryPersonName(inq)}</div>
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => router.get('/cemetery-admin/contracts/create', { inquiry_id: inq.id })} className="bg-primary hover:bg-primary text-white font-bold px-3 py-1.5 rounded-md text-[11px]">Create Contract</button>
              </div>
            </div>
          );
        }
        const c = row.data;
        return (
          <div key={`c-m-${c.id}`} className="p-4 space-y-2 cursor-pointer" onClick={() => onOpenContract(c)}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${CONTRACT_STATUS_BADGE[c.status]?.className ?? ''}`}>
                  {CONTRACT_STATUS_BADGE[c.status]?.label ?? c.status}
                </span>
                <span className="block text-[9px] font-mono text-muted-fg mt-0.5">{c.contract_number}</span>
                <div className="font-bold text-foreground text-sm mt-1">{contractDeceasedName(c)}</div>
                <div className="text-[10px] text-muted-fg font-medium mt-0.5">{formatClientName(c.client) || 'N/A'}</div>
              </div>
              <NextActionBadge nextAction={c.next_action ?? null} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
