import React from 'react';
import { MapPin, AlertTriangle, Edit3, ExternalLink } from 'lucide-react';
import type { Contract } from '@/types';
import type { StageState } from '@/types/workspace-state';
import WorkspaceSectionCard from './WorkspaceSectionCard';
import PlotMinimap from './PlotMinimap';

interface PlotSectionProps {
  contract: Contract;
  stageState: StageState;
  onChangePlot: () => void;
  onEditPlot: () => void;
}

function formatCurrency(amount: number): string {
  return '₱' + amount.toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

export default function PlotSection({
  contract,
  stageState,
  onChangePlot,
  onEditPlot,
}: PlotSectionProps) {
  const plot = contract.plot;
  const hasPlot = !!plot;

  const action = (
    <div className="flex items-center gap-1.5">
      <button
        onClick={onChangePlot}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider bg-success/10 text-success hover:bg-primary/10 "
      >
        <MapPin className="w-3 h-3" />
        {hasPlot ? 'Change Plot' : 'Assign Plot'}
      </button>
      {hasPlot && (
        <button
          onClick={onEditPlot}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider bg-muted text-muted-fg hover:bg-muted "
        >
          <ExternalLink className="w-3 h-3" />
          Full Edit
        </button>
      )}
    </div>
  );

  return (
    <WorkspaceSectionCard
      title="Plot Assignment"
      description="Memorial lot details and occupancy"
      stageState={stageState}
      action={action}
    >
      {!hasPlot ? (
        <div className="bg-secondary/10 p-3.5 rounded-md border border-secondary/40 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-secondary-fg mt-0.5 shrink-0" />
          <div>
            <p className="text-[11px] font-bold text-secondary-fg">No plot assigned</p>
            <p className="text-[10px] text-secondary-fg mt-0.5">
              Assign a memorial lot to proceed with this contract.
            </p>
            <button
              onClick={onChangePlot}
              className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-secondary text-secondary-fg hover:bg-secondary/85 "
            >
              <MapPin className="w-3 h-3" />
              Assign Plot
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="bg-success/5 p-3.5 rounded-md border border-success/25">
            <div className="flex items-center gap-2 mb-3">
              <MapPin className="w-4 h-4 text-primary" />
              <span className="text-[13px] font-display font-bold text-primary italic">
                Lot {plot.plot_number}, Section {plot.section}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2.5">
              <div>
                <span className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">Lot Type</span>
                <p className="text-[11px] font-bold text-foreground mt-0.5 capitalize">
                  {plot.lot_kind || plot.lot_type || '—'}
                </p>
              </div>
              <div>
                <span className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">Lot View</span>
                <p className="text-[11px] font-bold text-foreground mt-0.5 capitalize">
                  {plot.lot_view || '—'}
                </p>
              </div>
              <div>
                <span className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">Dimensions</span>
                <p className="text-[11px] font-bold text-foreground mt-0.5">
                  {plot.actual_width_m && plot.actual_length_m
                    ? `${plot.actual_width_m}m × ${plot.actual_length_m}m`
                    : '—'}
                </p>
              </div>
              <div>
                <span className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">Capacity</span>
                <p className="text-[11px] font-bold text-foreground mt-0.5">
                  {plot.occupant_count ?? 0}/{plot.capacity}
                </p>
              </div>
              <div>
                <span className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">Ordinance Period</span>
                <p className="text-[11px] font-bold text-foreground mt-0.5">
                  {contract.ordinance_period || '—'}
                </p>
              </div>
              <div>
                <span className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">Rental Amount</span>
                <p className="text-[11px] font-bold text-foreground mt-0.5">
                  {/* Imported rows can lack plot pricing — show unknown, not a false ₱0. */}
                  {(contract.total_amount ?? 0) <= 0 && (contract.amount_paid ?? 0) > 0
                    ? '—'
                    : formatCurrency(contract.total_amount ?? 0)}
                </p>
                {(contract.total_amount ?? 0) <= 0 && (contract.amount_paid ?? 0) > 0 && (
                  <p className="text-[9px] text-secondary-fg mt-0.5">Not recorded</p>
                )}
              </div>
            </div>
          </div>
          {plot.lat && plot.lng && (
            <div className="mt-3">
              <span className="text-[9px] uppercase tracking-wider font-bold text-muted-fg block mb-1.5">Location</span>
              <PlotMinimap plot={plot} height="160px" />
            </div>
          )}
        </div>
      )}
    </WorkspaceSectionCard>
  );
}
