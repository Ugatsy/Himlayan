import React from 'react';
import {
  MapPin,
  CreditCard,
  FileText,
  BadgeCheck,
  CheckCircle2,
  Printer,
  RefreshCw,
  Clock,
  AlertTriangle,
} from 'lucide-react';

interface NextActionBadgeProps {
  status: string;
  plotAssigned?: boolean;
  approvedByTreasurer?: string | null;
  approvedByMayor?: string | null;
  className?: string;
}

export function getNextAction(
  status: string,
  plotAssigned?: boolean,
  approvedByTreasurer?: string | null,
  approvedByMayor?: string | null,
): { label: string; icon: React.ElementType; color: string; urgent: boolean } | null {
  switch (status) {
    case 'draft':
      if (!plotAssigned) return { label: 'Assign Plot', icon: MapPin, color: 'amber', urgent: true };
      return { label: 'Complete Contract', icon: FileText, color: 'amber', urgent: true };
    case 'for_plot_assignment':
      return { label: 'Assign Plot', icon: MapPin, color: 'amber', urgent: true };
    case 'permit_issued':
      return { label: 'Compute Rental', icon: CreditCard, color: 'sky', urgent: true };
    case 'rental_computed':
      return { label: 'Record Payment', icon: CreditCard, color: 'sky', urgent: true };
    case 'paid':
      return { label: 'Generate Contract', icon: FileText, color: 'violet', urgent: true };
    case 'pending_approval':
      if (!approvedByTreasurer) return { label: 'Treasurer Approval', icon: BadgeCheck, color: 'amber', urgent: true };
      if (!approvedByMayor) return { label: 'Mayor Approval', icon: BadgeCheck, color: 'amber', urgent: true };
      return { label: 'Finalize & Release', icon: CheckCircle2, color: 'emerald', urgent: true };
    case 'approved':
      return { label: 'Finalize & Release', icon: CheckCircle2, color: 'emerald', urgent: true };
    case 'released':
      return { label: 'Monitor / Renew', icon: RefreshCw, color: 'slate', urgent: false };
    default:
      return null;
  }
}

export default function NextActionBadge({
  status,
  plotAssigned,
  approvedByTreasurer,
  approvedByMayor,
  className = '',
}: NextActionBadgeProps) {
  const action = getNextAction(status, plotAssigned, approvedByTreasurer, approvedByMayor);
  if (!action) return null;

  const Icon = action.icon;
  const colorMap: Record<string, string> = {
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    sky: 'bg-sky-50 text-sky-700 border-sky-200',
    violet: 'bg-violet-50 text-violet-700 border-violet-200',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    slate: 'bg-slate-50 text-slate-600 border-slate-200',
  };

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${colorMap[action.color] || colorMap.slate} ${className}`}
    >
      <Icon className="w-3 h-3" />
      {action.label}
    </span>
  );
}
