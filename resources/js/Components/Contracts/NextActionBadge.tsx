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
} from 'lucide-react';
import type { WorkspaceNextAction } from '@/types/workspace-state';
import type { ContractStatus } from '@/types';

const iconMap: Record<string, React.ElementType> = {
  MapPin,
  CreditCard,
  FileText,
  BadgeCheck,
  CheckCircle2,
  Printer,
  RefreshCw,
  Clock,
};

const colorMap: Record<string, string> = {
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  sky: 'bg-sky-50 text-sky-700 border-sky-200',
  violet: 'bg-violet-50 text-violet-700 border-violet-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  slate: 'bg-slate-50 text-slate-600 border-slate-200',
};

interface NextActionBadgeWorkspaceProps {
  nextAction: WorkspaceNextAction | null;
  className?: string;
}

interface NextActionBadgeLegacyProps {
  status: ContractStatus;
  plotAssigned: boolean;
  approvedByTreasurer?: string;
  approvedByMayor?: string;
  className?: string;
}

type NextActionBadgeProps = NextActionBadgeWorkspaceProps | NextActionBadgeLegacyProps;

function isWorkspaceProps(props: NextActionBadgeProps): props is NextActionBadgeWorkspaceProps {
  return 'nextAction' in props;
}

function deriveFromLegacy(props: NextActionBadgeLegacyProps): WorkspaceNextAction | null {
  const { status, plotAssigned, approvedByTreasurer, approvedByMayor } = props;

  if (status === 'released') return { key: 'renew', label: 'Renew', description: '', icon: 'RefreshCw', color: 'slate' };
  if (status === 'approved') return { key: 'finalize_release', label: 'Finalize', description: '', icon: 'CheckCircle2', color: 'emerald' };
  if (status === 'pending_approval') {
    if (!approvedByTreasurer) return { key: 'approve_treasurer', label: 'Treasurer', description: '', icon: 'BadgeCheck', color: 'amber' };
    if (!approvedByMayor) return { key: 'approve_mayor', label: 'Mayor', description: '', icon: 'BadgeCheck', color: 'amber' };
  }
  if (status === 'paid') return { key: 'generate', label: 'Generate', description: '', icon: 'FileText', color: 'violet' };
  if (status === 'rental_computed') return { key: 'record_payment', label: 'Payment', description: '', icon: 'CreditCard', color: 'sky' };
  if (!plotAssigned && (status === 'for_plot_assignment' || status === 'draft')) return { key: 'assign_plot', label: 'Plot', description: '', icon: 'MapPin', color: 'amber' };
  if (status === 'draft') return { key: 'pending', label: 'Pending', description: '', icon: 'Clock', color: 'slate' };

  return null;
}

export default function NextActionBadge(props: NextActionBadgeProps) {
  const className = props.className ?? '';
  const workspaceProps = isWorkspaceProps(props) ? props.nextAction : deriveFromLegacy(props);
  if (!workspaceProps) return null;

  const Icon = iconMap[workspaceProps.icon] || Clock;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${colorMap[workspaceProps.color] || colorMap.slate} ${className}`}
    >
      <Icon className="w-3 h-3" />
      {workspaceProps.label}
    </span>
  );
}
