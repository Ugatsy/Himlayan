import { MapPinned, Crosshair, Layers, ChevronDown, ChevronRight } from 'lucide-react';
import type { CemeteryMap, Plot } from '@/types';
import { DEFAULT_CEMETERY_ID } from '@/constants/geo';
import type { MapBlockRow } from './EmbedMapToolbar';

interface CemeteriesNavigatorProps {
  cemeteries: CemeteryMap[];
  plots: Plot[];
  blocks: MapBlockRow[];
  selectedCemeteryKey: string | null;
  selectedBlockId: string | null;
  onSelectCemetery: (cemeteryKey: string | null) => void;
  onSelectBlock: (blockId: string | null) => void;
}

function cemeteryPlotCount(cem: CemeteryMap, plots: Plot[]): number {
  const key = cem.cemetery_id || cem.id;
  return plots.filter((p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === key).length;
}

function blockPlotCount(block: MapBlockRow, plots: Plot[]): number {
  const label = (block.label || block.section || '').toLowerCase();
  return plots.filter(
    (p) =>
      p.block_id === block.id ||
      (label && (p.section || '').toLowerCase() === label) ||
      (label && (p.plot_number || '').toLowerCase().startsWith(`${label}-`)),
  ).length;
}

/**
 * Floating cemetery list for the RCC map "Cemetery Map" tab — click to fly to
 * the border; the selected cemetery expands a nested sub-list of its blocks.
 */
export default function CemeteriesNavigator({
  cemeteries,
  plots,
  blocks,
  selectedCemeteryKey,
  selectedBlockId,
  onSelectCemetery,
  onSelectBlock,
}: CemeteriesNavigatorProps) {
  return (
    <div className="bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-xl w-56 sm:w-60 overflow-hidden text-slate-900">
      <div className="px-4 py-3 flex items-center justify-between border-b border-slate-200/80">
        <span className="font-heading text-base font-semibold tracking-tight flex items-center gap-1.5">
          <MapPinned className="w-4 h-4 text-emerald-700" />
          Cemeteries
        </span>
        <span className="text-[10px] font-bold text-slate-400 uppercase">{cemeteries.length}</span>
      </div>

      <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto text-xs">
        <button
          type="button"
          onClick={() => {
            onSelectCemetery(null);
            onSelectBlock(null);
          }}
          className={`w-full px-4 py-2.5 flex items-center justify-between text-left transition-colors cursor-pointer ${
            selectedCemeteryKey === null ? 'bg-emerald-50 text-emerald-900 font-bold' : 'hover:bg-slate-50'
          }`}
        >
          <span className="flex items-center gap-2">
            <Crosshair className="w-3.5 h-3.5 text-emerald-600" />
            All cemeteries
          </span>
          <span className="text-[10px] text-slate-400 font-semibold">{plots.length} plots</span>
        </button>

        {cemeteries.length === 0 ? (
          <div className="px-4 py-4 text-[11px] text-slate-400 italic text-center">
            No cemetery boundaries saved yet.
          </div>
        ) : (
          cemeteries.map((cem) => {
            const key = cem.cemetery_id || cem.id;
            const active = selectedCemeteryKey === key;
            const count = cemeteryPlotCount(cem, plots);
            const cemeteryBlocks = blocks.filter(
              (b) => (b.cemetery_id || DEFAULT_CEMETERY_ID) === key,
            );
            return (
              <div key={cem.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelectBlock(null);
                    onSelectCemetery(active ? null : key);
                  }}
                  className={`w-full px-4 py-2.5 flex items-center justify-between text-left transition-colors cursor-pointer ${
                    active ? 'bg-emerald-50 text-emerald-900 font-bold' : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {active ? (
                      <ChevronDown className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <MapPinned className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">{cem.name || 'Untitled cemetery'}</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-semibold shrink-0">{count} plots</span>
                </button>

                {active && (
                  <div className="bg-slate-50/80 border-t border-slate-100 divide-y divide-slate-100">
                    <div className="px-4 py-1.5 flex items-center justify-between bg-slate-100/70">
                      <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <Layers className="w-3 h-3 text-emerald-600" />
                        Blocks
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">{cemeteryBlocks.length}</span>
                    </div>
                    {cemeteryBlocks.length === 0 ? (
                      <div className="px-4 py-2.5 text-[11px] text-slate-400 italic">
                        No blocks in this cemetery yet.
                      </div>
                    ) : (
                      cemeteryBlocks.map((b) => {
                        const blockActive = selectedBlockId === b.id;
                        const label = b.label || b.section || b.id;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => onSelectBlock(blockActive ? null : b.id)}
                            className={`w-full pl-8 pr-4 py-2 flex items-center justify-between text-left transition-colors cursor-pointer ${
                              blockActive
                                ? 'bg-emerald-100 text-emerald-900 font-bold'
                                : 'hover:bg-white'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-3 h-3 rounded-sm border border-slate-300 shrink-0"
                                style={{ backgroundColor: b.color || '#facc15' }}
                                aria-hidden
                              />
                              <span className="truncate">{label}</span>
                            </span>
                            <span className="text-[10px] text-slate-400 font-semibold shrink-0">
                              {blockPlotCount(b, plots)} plots
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {selectedCemeteryKey && (
        <div className="px-4 py-2 border-t border-slate-100 text-[10px] text-slate-500">
          {selectedBlockId
            ? 'Filtered to selected block — click a plot to open its records.'
            : 'Border focused — pick a block below to zoom in.'}
        </div>
      )}
    </div>
  );
}
