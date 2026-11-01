import React, { useEffect, useRef, useState } from 'react';
import { Globe, Info } from 'lucide-react';

export type TileProvider = 'osm' | 'satellite' | 'topo';

const TILE_PROVIDERS: TileProvider[] = ['osm', 'satellite', 'topo'];

interface MapStatusBarProps {
  showAvailable: boolean;
  showOccupied: boolean;
  activeTile: TileProvider;
  onTileChange: (tile: TileProvider) => void;
}

const LegendItem: React.FC<{ label: string; swatch: React.ReactNode }> = ({ label, swatch }) => (
  <div className="flex items-center gap-2.5 text-[12px] font-semibold text-foreground">
    <span className="flex h-4 w-4 shrink-0 items-center justify-center">{swatch}</span>
    <span>{label}</span>
  </div>
);

/**
 * Bottom control strip: a single Legend chip that discloses both the basemap
 * switcher and the legend swatches together.
 *
 * The switcher used to sit in the bar at all times, next to the chip — two
 * controls competing for the same corner. Tucking it into the popover means
 * one tap opens both and one tap (or Escape, or an outside click) closes both.
 *
 * The swatches are the map's real marker/status colours — nothing here invents
 * a new status. Occupancy rows honour the same available/occupied feature
 * visibility the plot icons use.
 *
 * The popover is presentation-only state (a disclosure), so it lives here
 * rather than in the page; `showAvailable`/`showOccupied` still come from the
 * page.
 */
const MapStatusBar: React.FC<MapStatusBarProps> = ({
  showAvailable,
  showOccupied,
  activeTile,
  onTileChange,
}) => {
  const [legendOpen, setLegendOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Presentation-only dismissal. Escape anywhere, or a click outside the bar.
  useEffect(() => {
    if (!legendOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLegendOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setLegendOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [legendOpen]);

  return (
    // Single root: the popover is absolutely positioned against it, so opening the
    // legend cannot reflow the bar. As a flex sibling it used to sit at the right
    // edge and shove the bar sideways.
    <div
      ref={rootRef}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto relative"
    >
      <div
        className="flex items-center justify-end gap-2 rounded-2xl border border-border bg-card/90 px-2 py-1.5 shadow-[0_8px_28px_rgba(4,17,38,0.18)] backdrop-blur-md max-md:gap-1.5 max-md:px-1.5"
        aria-label="Basemap and legend"
      >
        <button
          id="legendChip"
          onClick={() => setLegendOpen((prev) => !prev)}
          aria-expanded={legendOpen}
          aria-controls="legendPopover"
          aria-label="Toggle basemap and legend"
          className="flex h-[34px] cursor-pointer items-center gap-1.5 rounded-xl bg-primary/10 px-3 text-[11px] font-bold text-foreground transition-colors duration-150 hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Globe size={15} className="text-primary" aria-hidden="true" />
          <span>Legend</span>
          <Info size={13} className="text-primary/70" aria-hidden="true" />
        </button>
      </div>

      {/* Popover — anchored above the strip, so it never covers the map centre
          and opening it cannot move the bar. */}
      {legendOpen && (
        <div
          id="legendPopover"
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-full right-0 z-10 mb-2 flex max-h-[min(60vh,26rem)] w-max max-w-[calc(100vw-1.5rem)] origin-bottom-right flex-col gap-2 overflow-y-auto rounded-2xl border border-border bg-card/90 p-3.5 shadow-[0_8px_28px_rgba(4,17,38,0.18)] backdrop-blur-md animate-[fadeIn_0.15s_ease-out] motion-reduce:animate-none"
          aria-label="Map legend"
        >
          <div
            className="flex items-center gap-0.5 self-start rounded-[11px] bg-muted p-[3px]"
            role="group"
            aria-label="Basemap"
          >
            {TILE_PROVIDERS.map((layer) => (
              <button
                key={layer}
                onClick={() => onTileChange(layer)}
                aria-pressed={activeTile === layer}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary sm:px-3 ${
                  activeTile === layer
                    ? 'bg-secondary text-secondary-fg shadow-sm'
                    : 'text-foreground hover:bg-primary/10'
                }`}
              >
                {layer}
              </button>
            ))}
          </div>

          <div className="h-px bg-border" />

          {showAvailable && (
            <LegendItem
              label="Available"
              swatch={<span className="h-3 w-4 rounded-[3px] bg-[#00c853] shadow-2xs" />}
            />
          )}
          {showOccupied && (
            <LegendItem
              label="Occupied"
              swatch={<span className="h-3 w-4 rounded-[3px] bg-[#ff1744] shadow-2xs" />}
            />
          )}
          <LegendItem
            label="Apartment"
            swatch={
              <span className="flex h-4 w-4 items-center justify-center rounded-[3px] border-2 border-foreground/70 text-[9px] font-extrabold leading-none text-foreground">
                2
              </span>
            }
          />
          <LegendItem
            label="Ground"
            swatch={
              <span className="flex h-4 w-4 items-center justify-center rounded-[3px] border-2 border-foreground/70">
                <span className="h-2.5 w-2.5 rotate-45 border-[1.5px] border-foreground/70" />
              </span>
            }
          />
          <LegendItem
            label="Entrance"
            swatch={
              <span className="flex h-4 w-4 items-center justify-center rounded-full border-2 border-amber-500 bg-teal-600 shadow-2xs">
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
            swatch={<span className="h-3 w-4 rounded-[3px] bg-teal-500 shadow-2xs" />}
          />
          <LegendItem
            label="Border"
            swatch={
              <span className="h-3 w-4 rounded-[3px] border-2 border-dashed border-emerald-600" />
            }
          />
        </div>
      )}
    </div>
  );
};

export default MapStatusBar;