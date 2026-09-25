import { useRef, useEffect } from 'react';
import { Search, ArrowRight, MapPin, User, FileText } from 'lucide-react';
import type { Plot } from '@/types';

export interface MapBlockRow {
  id: string;
  label?: string | null;
  section?: string | null;
  lat?: number | null;
  lng?: number | null;
  polygon_vertices?: Array<[number, number]> | null;
  color?: string | null;
  cemetery_id?: string | null;
  border_id?: string | null;
  capacity?: number | null;
}

interface EmbedMapToolbarProps {
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  searchResults: Plot[];
  onSelectPlot: (plot: Plot) => void;
}

function primaryDeceasedName(plot: Plot): string | null {
  for (const c of plot.occupying_contracts ?? []) {
    if (c.deceased?.full_name) return c.deceased.full_name;
  }
  return null;
}

function primaryContractNumber(plot: Plot): string | null {
  for (const c of plot.occupying_contracts ?? []) {
    if (c.contract_number) return c.contract_number;
  }
  return null;
}

/**
 * RCC embed toolbar: plot / deceased / contract search
 * (replaces the public "Find a loved one" search). Navigation between
 * cemeteries, blocks, and the map lives in the cemetery list itself.
 */
export default function EmbedMapToolbar({
  searchQuery,
  onSearchQueryChange,
  searchResults,
  onSelectPlot,
}: EmbedMapToolbarProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const open = searchQuery.trim().length > 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        onSearchQueryChange('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, onSearchQueryChange]);

  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      <div ref={wrapRef} className="relative min-w-[200px] sm:min-w-[260px] flex-1 max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const first = searchResults[0];
            if (first) onSelectPlot(first);
          }}
          className="w-full bg-white border border-slate-200 rounded-full px-2 py-1.5 flex items-center gap-2 shadow-sm"
        >
          <Search className="w-4 h-4 text-emerald-800 ml-2 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search plot, deceased, or contract..."
            className="w-full bg-transparent text-slate-900 placeholder-slate-500 text-xs font-body focus:outline-none px-1 font-medium border-none"
            aria-label="Search plot, deceased, or contract"
          />
          {searchResults.length > 0 && (
            <button
              type="submit"
              className="bg-emerald-700 hover:bg-emerald-800 text-white rounded-full p-2 shrink-0 cursor-pointer"
              aria-label="Open first search result"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </form>

        {open && (
          <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 overflow-y-auto max-h-64 divide-y divide-slate-100 text-left">
            {searchResults.length > 0 ? (
              searchResults.map((plot) => {
                const deceased = primaryDeceasedName(plot);
                const contractNo = primaryContractNumber(plot);
                return (
                  <button
                    key={plot.id}
                    type="button"
                    onClick={() => {
                      onSelectPlot(plot);
                      onSearchQueryChange('');
                    }}
                    className="w-full px-4 py-3 hover:bg-emerald-50/70 flex items-center justify-between transition-colors group cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 group-hover:text-emerald-800 flex items-center gap-2">
                        <span className="truncate">Plot #{plot.plot_number}</span>
                        <span className="text-[9px] bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.2 rounded font-semibold uppercase shrink-0">
                          Plot
                        </span>
                      </div>
                      {deceased && (
                        <div className="text-[11px] text-emerald-800 mt-0.5 font-semibold flex items-center gap-1 truncate">
                          <User className="w-3 h-3 text-emerald-600 inline shrink-0" />
                          <span className="truncate">{deceased}</span>
                        </div>
                      )}
                      <div className="text-[11px] text-slate-500 mt-0.5 font-medium flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-emerald-600 inline shrink-0" />
                        <span>Block/Section {plot.section}</span>
                        {contractNo && (
                          <span className="inline-flex items-center gap-0.5 text-slate-400">
                            · <FileText className="w-3 h-3" />
                            <span className="truncate">{contractNo}</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-xs font-semibold text-emerald-700 group-hover:text-emerald-800 shrink-0">
                      <span>Open</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="p-4 text-center text-xs text-slate-500 italic">
                No match for &quot;{searchQuery}&quot;. Try a plot number, deceased name, or contract #.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
