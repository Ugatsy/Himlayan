import React from 'react';
import { CheckCircle2, AlertCircle, Clock, Circle, History } from 'lucide-react';
import type { StageState } from '@/types/workspace-state';

interface WorkspaceSectionCardProps {
  title: string;
  description?: string;
  stageState?: StageState;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const stageConfig: Record<StageState, { icon: React.ElementType; label: string; color: string; bg: string }> = {
  complete: { icon: CheckCircle2, label: 'Complete', color: 'text-primary', bg: 'bg-success/10' },
  needs_action: { icon: AlertCircle, label: 'Needs Action', color: 'text-secondary-fg', bg: 'bg-secondary/10' },
  not_started: { icon: Circle, label: 'Not Started', color: 'text-muted-fg', bg: 'bg-muted' },
  waiting: { icon: Clock, label: 'Waiting', color: 'text-primary', bg: 'bg-primary/10' },
  historical: { icon: History, label: 'Historical', color: 'text-primary', bg: 'bg-primary/10' },
};

export default function WorkspaceSectionCard({
  title,
  description,
  stageState,
  action,
  children,
  className = '',
}: WorkspaceSectionCardProps) {
  const stage = stageState ? stageConfig[stageState] : null;

  return (
    <div className={`bg-card border border-border rounded-md overflow-hidden ${className}`}>
      <div className="px-5 py-3.5 border-b border-border">
        <div className="flex items-center justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2.5">
              <h3 className="text-sm font-display font-bold text-foreground italic">{title}</h3>
              {stage && (
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${stage.bg} ${stage.color}`}>
                  <stage.icon className="w-2.5 h-2.5" />
                  {stage.label}
                </span>
              )}
            </div>
            {description && <p className="text-[10px] text-muted-fg mt-0.5">{description}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}
