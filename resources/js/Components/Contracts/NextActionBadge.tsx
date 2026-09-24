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

interface NextActionBadgeProps {
  nextAction: WorkspaceNextAction | null;
  className?: string;
}

/**
 * Renders the authoritative server-computed next action.
 * Does not derive workflow state from raw contract status.
 */
export default function NextActionBadge({ nextAction, className = '' }: NextActionBadgeProps) {
  if (!nextAction) return null;

  const Icon = iconMap[nextAction.icon] || Clock;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${colorMap[nextAction.color] || colorMap.slate} ${className}`}
    >
      <Icon className="w-3 h-3" />
      {nextAction.label}
    </span>
  );
}
