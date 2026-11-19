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

/**
 * Legacy palette — unchanged so pages outside the dashboard scope keep their
 * current appearance.
 */
const legacyColorMap: Record<string, string> = {
  amber: 'bg-secondary/10 text-secondary-fg border-secondary/40',
  sky: 'bg-primary/10 text-primary-dark border-primary/25',
  violet: 'bg-primary/10 text-primary border-primary/25',
  emerald: 'bg-success/10 text-success border-success/25',
  slate: 'bg-muted text-muted-fg border-border',
};

/**
 * Dashboard palette (navy / gold / green), used inside the Admin and Cemetery Admin
 * dashboards. Gold carries attention and pending work, navy carries the
 * primary action, green only for genuine completion.
 */
const dashboardColorMap: Record<string, string> = {
  amber: 'bg-secondary/20 text-secondary-fg border-secondary/40',
  sky: 'bg-primary/10 text-primary border-primary/25',
  violet: 'bg-primary/10 text-primary-dark border-primary/25',
  emerald: 'bg-success/10 text-success border-success/30',
  slate: 'bg-muted text-muted-fg border-border',
};

interface NextActionBadgeProps {
  nextAction: WorkspaceNextAction | null;
  className?: string;
  /** 'legacy' keeps the pre-dashboard colours; 'dashboard' uses navy/gold. */
  theme?: 'legacy' | 'dashboard';
}

/**
 * Renders the authoritative server-computed next action.
 * Does not derive workflow state from raw contract status.
 */
export default function NextActionBadge({
  nextAction,
  className = '',
  theme = 'legacy',
}: NextActionBadgeProps) {
  if (!nextAction) return null;

  const Icon = iconMap[nextAction.icon] || Clock;
  const palette = theme === 'dashboard' ? dashboardColorMap : legacyColorMap;
  const fallback = theme === 'dashboard' ? dashboardColorMap.slate : legacyColorMap.slate;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${palette[nextAction.color] || fallback} ${className}`}
    >
      <Icon className="w-3 h-3" />
      {nextAction.label}
    </span>
  );
}
