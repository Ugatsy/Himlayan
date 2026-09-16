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
  substeps?: StepperSubstep[];
}

interface ContractStepperProps {
  currentStatus: string;
  approvedByTreasurer?: string | null;
  approvedByMayor?: string | null;
  plotAssigned?: boolean;
  hasContractDetails?: boolean;
  className?: string;
}

export function computeStepperSteps(
  status: string,
  approvedByTreasurer?: string | null,
  approvedByMayor?: string | null,
  plotAssigned?: boolean,
  hasContractDetails?: boolean,
): StepperStep[] {
  const isReleased = status === 'released';
  const isApproved = status === 'approved' || isReleased;
  const isPendingApproval = status === 'pending_approval';
  const isPaid = status === 'paid';
  const isRentalComputed = status === 'rental_computed';
  const isDraft = status === 'draft';
  const isForPlot = status === 'for_plot_assignment';
  const isPermitIssued = status === 'permit_issued';

  const treasurerDone = Boolean(approvedByTreasurer);
  const mayorDone = Boolean(approvedByMayor);

  const contractDone = hasContractDetails || isRentalComputed || isPermitIssued || isPaid || isPendingApproval || isApproved || isReleased;
  const plotDone = Boolean(plotAssigned) && !isForPlot;

  const steps: StepperStep[] = [
    {
      key: 'contract',
      label: 'Contract',
      icon: FileText,
      completed: contractDone,
      active: !contractDone,
      disabled: false,
    },
    {
      key: 'plot',
      label: 'Plot',
      icon: MapPin,
      completed: plotDone,
      active: isForPlot || (isDraft && !plotDone),
      disabled: false,
    },
    {
      key: 'payment',
      label: 'Payment',
      icon: CreditCard,
      completed: isPaid || isPendingApproval || isApproved || isReleased,
      active: (isRentalComputed || isPermitIssued) && !isPaid && !isPendingApproval && !isApproved,
      disabled: !isRentalComputed && !isPermitIssued && !isPaid,
    },
    {
      key: 'print',
      label: 'Print',
      icon: Printer,
      completed: isPendingApproval || isApproved || isReleased,
      active: isPaid && !isPendingApproval && !isApproved,
      disabled: !isPaid,
    },
    {
      key: 'approval',
      label: 'Approval',
      icon: BadgeCheck,
      completed: isApproved,
      active: isPendingApproval,
      disabled: !isPendingApproval && !isApproved,
      substeps: isPendingApproval ? [
        { label: 'Treasurer', completed: treasurerDone },
        { label: 'Mayor', completed: mayorDone },
      ] : undefined,
    },
    {
      key: 'release',
      label: 'Release',
      icon: CheckCircle2,
      completed: isReleased,
      active: isApproved && !isReleased,
      disabled: !isApproved,
    },
  ];

  return steps;
}

export default function ContractStepper({
  currentStatus,
  approvedByTreasurer,
  approvedByMayor,
  plotAssigned,
  hasContractDetails,
  className = '',
}: ContractStepperProps) {
  const steps = computeStepperSteps(currentStatus, approvedByTreasurer, approvedByMayor, plotAssigned, hasContractDetails);

  return (
    <div className={`flex items-center gap-0 ${className}`}>
      {steps.map((step, i) => {
        const Icon = step.icon;
        const isLast = i === steps.length - 1;
        return (
          <React.Fragment key={step.key}>
            <div className="flex items-center gap-1.5">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border-2 transition-all shrink-0 ${
                  step.completed
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : step.active
                      ? 'bg-amber-50 border-amber-400 text-amber-700'
                      : 'bg-slate-50 border-slate-200 text-slate-400'
                }`}
                title={step.label}
              >
                {step.completed ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Icon className="w-3 h-3" />
                )}
              </div>
              <span
                className={`text-[10px] font-bold tracking-wide hidden sm:inline ${
                  step.completed
                    ? 'text-emerald-700'
                    : step.active
                      ? 'text-amber-700'
                      : 'text-slate-400'
                }`}
              >
                {step.label}
              </span>
              {/* Substep indicators for approval */}
              {step.substeps && step.active && (
                <div className="hidden md:flex items-center gap-1 ml-1">
                  {step.substeps.map((sub) => (
                    <span
                      key={sub.label}
                      className={`text-[8px] font-bold px-1.5 py-0.5 rounded-full border ${
                        sub.completed
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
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
                  step.completed ? 'bg-emerald-400' : 'bg-slate-200'
                }`}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
