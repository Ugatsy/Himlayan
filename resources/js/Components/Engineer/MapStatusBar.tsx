import React from 'react';
import { Globe } from 'lucide-react';

export type TileProvider = 'osm' | 'satellite' | 'topo';

const TILE_PROVIDERS: TileProvider[] = ['osm', 'satellite', 'topo'];

interface MapStatusBarProps {
  showAvailable: boolean;
  showOccupied: boolean;
  activeTile: TileProvider;
  onTileChange: (tile: TileProvider) => void;
}

const LegendItem: React.FC<{ label: string; swatch: React.ReactNode }> = ({ label, swatch }) => (
  <span className="flex items-center gap-1.5">
    <span className="flex h-4 w-4 shrink-0 items-center justify-center">{swatch}</span>
    <span className="whitespace-nowrap text-[9px] font-semibold text-primary-fg/85 sm:text-[10px]">
      {label}
    </span>
  </span>
);

/**
 * Permanent horizontal bottom bar: occupancy legend + basemap switcher.
 *
 * Both sets of swatches are the map's actual marker/status colours — nothing
 * here invents a new status. Occupancy rows honour the same
 * available/occupied feature visibility the plot icons use.
 */
const MapStatusBar: React.FC<MapStatusBarProps> = ({
  showAvailable,
  showOccupied,
  activeTile,
  onTileChange,
}) => (
  <div
    onMouseDown={(e) => e.stopPropagation()}
    onMouseUp={(e) => e.stopPropagation()}
    onClick={(e) => e.stopPropagation()}
    className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-xl border border-primary-dark bg-primary/95 px-2.5 py-1.5 shadow-xl backdrop-blur-md sm:gap-x-3 sm:px-3 sm:py-2"
    aria-label="Map legend and basemap"
  >
    {/* Legend — always visible, never collapsible */}
    <span className="text-[9px] font-bold uppercase tracking-[0.12em] text-secondary sm:text-[10px] sm:tracking-[0.14em]">
      Legend
    </span>

    {showAvailable && (
      <LegendItem
        label="Available"
        swatch={<span className="h-4 w-3.5 rounded-[2px] bg-[#00c853] shadow-2xs" />}
      />
    )}
    {showOccupied && (
      <LegendItem
        label="Occupied"
        swatch={<span className="h-4 w-3.5 rounded-[2px] bg-[#ff1744] shadow-2xs" />}
      />
    )}
    <LegendItem
      label="Apartment"
      swatch={
        <span className="h-5 w-4 rounded-[3px] border-2 border-primary-fg/70 text-[9px] font-bold leading-none text-primary-fg">
          2
        </span>
      }
    />
    <LegendItem
      label="Ground"
      swatch={
        <span className="h-5 w-4 rounded-[3px] border-2 border-primary-fg/70 flex items-center justify-center">
          <span className="h-2.5 w-2.5 rotate-45 border-[1.5px] border-primary-fg/70" />
        </span>
      }
    />
    <LegendItem
      label="Entrance"
      swatch={
        <span className="h-4 w-4 rounded-full border-2 border-amber-500 bg-teal-600 shadow-2xs flex items-center justify-center">
          <svg
            width="9"
            height="9"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#ffffff"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14" />
            <path d="M2 20h20" />
          </svg>
        </span>
      }
    />
    <LegendItem
      label="Path"
      swatch={<span className="h-4 w-4 rounded-full border-2 border-teal-700 bg-teal-500 shadow-2xs" />}
    />
    <LegendItem
      label="Border"
      swatch={<span className="h-4 w-4 rounded-full border-2 border-emerald-700 bg-emerald-500 shadow-2xs" />}
    />

    <span className="hidden h-4 w-px bg-primary-fg/20 sm:block" aria-hidden="true" />

    {/* Basemap switcher — stays in the bottom control strip */}
    <span className="flex items-center gap-1.5">
      <Globe size={13} className="text-secondary shrink-0" aria-hidden="true" />
      {TILE_PROVIDERS.map((layer) => (
        <button
          key={layer}
          onClick={() => onTileChange(layer)}
          aria-pressed={activeTile === layer}
          className={`cursor-pointer rounded-lg px-2 py-0.5 text-[9px] font-bold capitalize transition-colors sm:px-2.5 sm:py-1 sm:text-[10px] ${
            activeTile === layer
              ? 'bg-secondary text-secondary-fg shadow-sm'
              : 'bg-primary-fg/10 text-primary-fg/80 hover:bg-primary-fg/20'
          }`}
        >
          {layer}
        </button>
      ))}
    </span>
  </div>
);

export default MapStatusBar;