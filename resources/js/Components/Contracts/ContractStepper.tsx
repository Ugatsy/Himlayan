import React from 'react';
import {
  FileText,
  MapPin,
  CreditCard,
  BadgeCheck,
  CheckCircle2,
  Printer,
  RefreshCw,
  Clock,
} from 'lucide-react';
import type { StageState, WorkspaceStages } from '@/types/workspace-state';

export interface StepperSubstep {
  label: string;
  completed: boolean;
}

export interface StepperStep {
  key: string;
  label: string;
  icon: React.ElementType;
  completed: boolean;
  active: boolean;
  disabled: boolean;
  historical: boolean;
  substeps?: StepperSubstep[];
}

interface ContractStepperProps {
  stages: WorkspaceStages;
  approvedByTreasurer?: string | null;
  approvedByMayor?: string | null;
  /** Where the historical (imported) steps came from; shown with the H marker. */
  historicalDetail?: string;
  className?: string;
}

function isComplete(state: StageState): boolean {
  return state === 'complete' || state === 'historical';
}

export function computeStepperSteps(
  stages: WorkspaceStages,
  approvedByTreasurer?: string | null,
  approvedByMayor?: string | null,
): StepperStep[] {
  const treasurerDone = Boolean(approvedByTreasurer);
  const mayorDone = Boolean(approvedByMayor);

  const steps: StepperStep[] = [
    {
      key: 'contract',
      label: 'Contract',
      icon: FileText,
      completed: isComplete(stages.contract),
      active: stages.contract === 'needs_action',
      disabled: stages.contract === 'not_started' || stages.contract === 'waiting',
      historical: stages.contract === 'historical',
    },
    {
      key: 'plot',
      label: 'Plot',
      icon: MapPin,
      completed: isComplete(stages.plot),
      active: stages.plot === 'needs_action',
      disabled: stages.plot === 'not_started' || stages.plot === 'waiting',
      historical: stages.plot === 'historical',
    },
    {
      key: 'payment',
      label: 'Payment',
      icon: CreditCard,
      completed: isComplete(stages.payment),
      active: stages.payment === 'needs_action',
      disabled: stages.payment === 'not_started' || stages.payment === 'waiting',
      historical: stages.payment === 'historical',
    },
    {
      key: 'print',
      label: 'Print',
      icon: Printer,
      completed: isComplete(stages.print),
      active: stages.print === 'needs_action',
      disabled: stages.print === 'not_started' || stages.print === 'waiting',
      historical: stages.print === 'historical',
    },
    {
      key: 'approval',
      label: 'Approval',
      icon: BadgeCheck,
      completed: isComplete(stages.approval),
      active: stages.approval === 'needs_action',
      disabled: stages.approval === 'not_started' || stages.approval === 'waiting',
      historical: stages.approval === 'historical',
      substeps: stages.approval === 'needs_action' ? [
        { label: 'Treasurer', completed: treasurerDone },
        { label: 'Mayor', completed: mayorDone },
      ] : undefined,
    },
    {
      key: 'release',
      label: 'Release',
      icon: CheckCircle2,
      completed: isComplete(stages.release),
      active: stages.release === 'needs_action',
      disabled: stages.release === 'not_started' || stages.release === 'waiting',
      historical: stages.release === 'historical',
    },
  ];

  return steps;
}

export default function ContractStepper({
  stages,
  approvedByTreasurer,
  approvedByMayor,
  historicalDetail = 'Details unavailable',
  className = '',
}: ContractStepperProps) {
  const steps = computeStepperSteps(stages, approvedByTreasurer, approvedByMayor);

  return (
    <div className={`flex items-center gap-0 ${className}`}>
      {steps.map((step, i) => {
        const Icon = step.icon;
        const isLast = i === steps.length - 1;
        return (
          <React.Fragment key={step.key}>
            <div className="flex items-center gap-1.5">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border-2 shrink-0 ${
                  step.historical
                    ? 'bg-muted border-muted-fg text-muted-fg'
                    : step.completed
                      ? 'bg-primary border-primary text-white'
                      : step.active
                        ? 'bg-secondary/10 border-secondary text-secondary-fg'
                        : 'bg-muted border-border text-muted-fg'
                }`}
                title={step.historical ? `${step.label}: Historical — ${historicalDetail}` : step.label}
              >
                {step.completed || step.historical ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Icon className="w-3 h-3" />
                )}
              </div>
              <span
                className={`text-[10px] font-bold tracking-wide hidden sm:inline ${
                  step.historical
                    ? 'text-muted-fg'
                    : step.completed
                      ? 'text-primary'
                      : step.active
                        ? 'text-secondary-fg'
                        : 'text-muted-fg'
                }`}
              >
                {step.label}
                {step.historical && (
                  <abbr
                    title={`Historical — ${historicalDetail}`}
                    aria-label={`Historical — ${historicalDetail}`}
                    className="text-[8px] ml-0.5 opacity-60 no-underline cursor-help"
                  >
                    H
                  </abbr>
                )}
              </span>
              {step.substeps && step.active && (
                <div className="hidden md:flex items-center gap-1 ml-1">
                  {step.substeps.map((sub) => (
                    <span
                      key={sub.label}
                      className={`text-[8px] font-bold px-1.5 py-0.5 rounded-full border ${
                        sub.completed
                          ? 'bg-success/10 text-success border-success/25'
                          : 'bg-muted text-muted-fg border-border'
                      }`}
                    >
                      {sub.completed ? '✓' : ''} {sub.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {!isLast && (
              <div
                className={`flex-1 h-0.5 mx-1 min-w-[12px] rounded ${
                  step.completed || step.historical ? 'bg-primary' : 'bg-border'
                }`}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
