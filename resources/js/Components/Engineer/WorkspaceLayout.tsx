import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  Database,
  Image as ImageIcon,
  Layers,
  Map as MapIcon,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { MD_BREAKPOINT_PX } from '@/constants/geo';

/**
 * Responsive shell for the Engineer workspace.
 *
 * Every floating surface used to be its own `absolute` div with a hard-coded
 * offset, so six banners, the inspector and the export/import stack all
 * claimed the same corner of the map and collided. This component owns the
 * geometry instead: the page fills named slots and the shell decides where each
 * one lands at each width.
 *
 * The regions, and why they are where they are:
 *
 * - **Map** — full bleed, `absolute inset-0`, and never resized by a panel.
 *   Nothing in this file changes the map container's size, so the existing
 *   `MapResizer` / `invalidateSize` logic stays correct.
 * - **Top left (dock)** — Cemeteries / Layers / Images as a tabbed column at
 *   `lg` and up, opened by a "Panels" button and drawn as a modal drawer with a
 *   scrim below it. All three panel bodies stay mounted (hidden with CSS) so
 *   `ReferenceImagesPanel` keeps its local state across tab and layout changes.
 * - **Top right** — the "Data" disclosure (Export/Import) with the selection
 *   inspector stacked directly under it in the same flex column, so the two can
 *   never overlap. Below `md` the inspector detaches into a bottom sheet that
 *   sits above the tool palette, and the map controls get out of its way.
 * - **Top centre (HUD)** — one stack for every banner and toast. The strip is
 *   `pointer-events-none` so the map is still draggable behind it; each banner
 *   re-enables pointer events on its own root.
 * - **Bottom centre** — the tool palette. It scrolls sideways on a phone rather
 *   than wrapping or clipping.
 * - **Bottom right / bottom left** — basemap + legend, and the Leaflet zoom
 *   control (offset upward on phones so it clears the palette).
 *
 * Everything that is window-positioned — the right-click plot menu and every
 * modal — arrives as `children` and is rendered last, untouched.
 */
interface WorkspaceLayoutProps {
  /**
   * Drag-and-drop surface for the palette. Spread on the area root so a drop
   * over an overlay still resolves against the map container rectangle, exactly
   * as it did when the page owned this element.
   */
  areaProps?: React.HTMLAttributes<HTMLDivElement>;
  map: React.ReactNode;
  cemeteries: React.ReactNode;
  layers: React.ReactNode;
  images: React.ReactNode;
  /** Drives the count badge on the Images tab. */
  imageCount: number;
  inspector: React.ReactNode;
  dataMenu: React.ReactNode;
  hud: React.ReactNode;
  toolbar: React.ReactNode;
  mapControls: React.ReactNode;
  children?: React.ReactNode;
}

type DockTabId = 'cemeteries' | 'layers' | 'images';

const DOCK_TABS: { id: DockTabId; label: string; Icon: LucideIcon }[] = [
  { id: 'cemeteries', label: 'Cemeteries', Icon: MapIcon },
  { id: 'layers', label: 'Layers', Icon: Layers },
  { id: 'images', label: 'Images', Icon: ImageIcon },
];

const WorkspaceLayout: React.FC<WorkspaceLayoutProps> = ({
  areaProps,
  map,
  cemeteries,
  layers,
  images,
  imageCount,
  inspector,
  dataMenu,
  hud,
  toolbar,
  mapControls,
  children,
}) => {
  const isDesktop = useIsDesktop();
  const isWide = useMediaQuery(`(min-width: ${MD_BREAKPOINT_PX}px)`);

  // Below `lg` the dock is a drawer that is closed by default; at `lg` and up it
  // is a docked column that is open by default. Crossing up into the docked
  // layout therefore has to open it, or the panels become unreachable with no
  // button on screen.
  const [dockOpen, setDockOpen] = useState<boolean>(isDesktop);
  const [dockTab, setDockTab] = useState<DockTabId>('cemeteries');
  const [dataOpen, setDataOpen] = useState(false);

  useEffect(() => {
    if (isDesktop) setDockOpen(true);
  }, [isDesktop]);

  // The page passes `false` when nothing is selected, so truthiness is the
  // whole signal here.
  const hasInspector = Boolean(inspector);
  const inspectorAsSheet = hasInspector && !isWide;
  const drawerOpen = dockOpen && !isDesktop;

  return (
    <div {...areaProps} className="relative flex-1 w-full mt-16 overflow-hidden">
      {/* Map. The arbitrary variant lifts Leaflet's bottom-left zoom control
          clear of the palette on a phone; at `md` and up it sits in the corner. */}
      <div className="absolute inset-0 z-0 [&_.leaflet-bottom-left]:mb-[4.75rem] md:[&_.leaflet-bottom-left]:mb-0">
        {map}
      </div>

      {/* One HUD column for every banner. The strip ignores pointer events so it
          cannot swallow map drags in the empty parts of the row. From `md` up the
          right inset keeps the stack clear of the inspector column; from `lg` up
          the left inset does the same for the dock. */}
      <div className="pointer-events-none absolute inset-x-0 top-[3.75rem] z-40 flex flex-col items-center gap-2 px-3 md:pr-[20rem] lg:top-3 lg:pl-[20rem]">
        {hud}
      </div>

      {/* Drawer scrim. Only the drawer is modal; the docked column is not. */}
      {drawerOpen && (
        <div
          onClick={() => setDockOpen(false)}
          className="absolute inset-0 z-[55] bg-foreground/40 lg:hidden"
          aria-hidden="true"
        />
      )}

      {/* Panels opener — doubles as the desktop collapse target. */}
      {!dockOpen && (
        <button
          type="button"
          onClick={() => setDockOpen(true)}
          title="Show panels"
          className="absolute left-3 sm:left-8 top-3 z-[60] flex min-h-[40px] items-center gap-2 rounded-xl border border-primary-dark bg-primary/95 px-3 py-2.5 text-xs font-bold text-primary-fg shadow-xl backdrop-blur-md transition-colors hover:bg-primary-dark cursor-pointer"
        >
          <Layers size={15} className="text-secondary" />
          <span>Panels</span>
        </button>
      )}

      {/* Dock: a modal drawer below `lg`, a docked `w-72` column above it. */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className={`${
          dockOpen ? 'flex' : 'hidden'
        } no-scrollbar absolute left-3 right-3 top-[3.75rem] z-[60] flex-col gap-2 overflow-x-hidden overflow-y-auto overscroll-contain pb-1 lg:left-8 lg:right-auto lg:top-3 lg:z-40 lg:w-72 lg:max-h-[calc(100%-7rem)] max-h-[calc(100%-9rem)]`}
      >
        <div className="flex items-center gap-1 rounded-xl border border-primary-dark bg-primary/95 p-1 shadow-xl backdrop-blur-md">
          {DOCK_TABS.map(({ id, label, Icon }) => {
            const isActive = dockTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setDockTab(id)}
                aria-pressed={isActive}
                title={label}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-bold transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-secondary text-secondary-fg'
                    : 'text-primary-fg/80 hover:bg-primary-fg/10'
                }`}
              >
                <Icon size={13} className="shrink-0" />
                <span className="truncate">{label}</span>
                {id === 'images' && imageCount > 0 && (
                  <span className="rounded-full bg-primary-fg/15 px-1.5 text-[9px] font-mono leading-tight">
                    {imageCount}
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setDockOpen(false)}
            title="Hide panels"
            className="ml-0.5 shrink-0 rounded-lg p-2 text-primary-fg/70 transition-colors hover:bg-primary-fg/10 cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <div className={dockTab === 'cemeteries' ? 'block' : 'hidden'}>{cemeteries}</div>
          <div className={dockTab === 'layers' ? 'block' : 'hidden'}>{layers}</div>
          <div className={dockTab === 'images' ? 'block' : 'hidden'}>{images}</div>
        </div>
      </div>

      {/* Top right: Data disclosure with the inspector stacked beneath it in the
          same column, so the two can never land on the same pixels. */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute right-3 sm:right-8 top-3 z-50 flex flex-col items-end gap-2"
      >
        <button
          type="button"
          onClick={() => setDataOpen((prev) => !prev)}
          aria-expanded={dataOpen}
          aria-controls="workspaceDataMenu"
          title="Export or import workspace data"
          className="flex min-h-[40px] items-center gap-2 rounded-xl border border-primary-dark bg-primary/95 px-3 py-2.5 text-xs font-bold text-primary-fg shadow-xl backdrop-blur-md transition-colors hover:bg-primary-dark cursor-pointer md:min-h-0"
        >
          <Database size={15} className="text-secondary" />
          <span>Data</span>
          <ChevronDown size={14} className={`transition-transform ${dataOpen ? 'rotate-180' : ''}`} />
        </button>

        {/* Hidden with CSS, never unmounted: the import <input> has to stay
            mounted for the button to be able to click it. */}
        <div
          id="workspaceDataMenu"
          className={`${
            dataOpen ? 'flex' : 'hidden'
          } no-scrollbar w-72 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-12rem)] flex-col items-stretch gap-1.5 overflow-x-hidden overflow-y-auto overscroll-contain rounded-lg border border-primary-dark bg-primary/95 p-3 text-primary-fg shadow-xl backdrop-blur-md`}
        >
          {dataMenu}
        </div>

        {hasInspector && isWide && (
          <div className="w-72 max-w-[calc(100vw-1.5rem)]">{inspector}</div>
        )}
      </div>

      {/* Below `md` the inspector is a bottom sheet above the tool palette. */}
      {inspectorAsSheet && (
        <div className="absolute left-3 right-3 bottom-20 z-40 flex flex-col items-stretch">
          <span
            aria-hidden="true"
            className="mx-auto mb-1.5 mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-fg/40"
          />
          <div className="pointer-events-auto flex max-h-[55dvh] flex-col overflow-y-auto overscroll-contain">
            {inspector}
          </div>
        </div>
      )}

      {/* Tool palette, centred. It scrolls sideways instead of wrapping so a
          narrow phone never clips a tool. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-2">
        <div className="pointer-events-auto flex max-w-full items-center gap-4 overflow-x-auto rounded-full border border-border bg-card/95 px-6 py-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.16)] backdrop-blur-md transition-all group/toolbar max-md:gap-2.5 max-md:px-3 max-md:rounded-2xl">
          {toolbar}
        </div>
      </div>

      {/* Basemap + legend. Hidden while the bottom sheet is up so the sheet owns
          the bottom of the screen on a phone. */}
      <div
        className={`${
          inspectorAsSheet ? 'hidden' : 'flex'
        } absolute right-3 sm:right-8 bottom-20 md:bottom-[4.75rem] z-30 flex-col items-end gap-3`}
      >
        {mapControls}
      </div>

      {children}
    </div>
  );
};

export default WorkspaceLayout;
