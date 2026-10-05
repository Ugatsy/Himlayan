import React, { useRef } from 'react';
import {
  DoorOpen,
  Download,
  Hand,
  MousePointer2,
  RotateCcw,
  RotateCw,
  Upload,
} from 'lucide-react';
import type { PlacementTool, WorkspaceMode } from '@/types/workspace';
import type { EngineerToolKey } from '@/types';

interface EditingToolRailProps {
  mode: WorkspaceMode;
  activePlacementTool: PlacementTool;
  /** Per-tool feature flag (Engineer tool settings). */
  isToolEnabled: (tool: EngineerToolKey) => boolean;
  /** Per-tool visibility derived from layer + tool toggles. */
  isToolVisible: (tool: PlacementTool) => boolean;
  onSelectMode: () => void;
  onPanMode: () => void;
  onPlaceMode: () => void;
  onActivateTool: (tool: PlacementTool) => void;
  onDragStart: (e: React.DragEvent<HTMLButtonElement>, tool: PlacementTool) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  isTransferring: boolean;
  onImportChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onExport: () => void;
}

interface ToolButtonSpec {
  tool: PlacementTool;
  label: string;
  title: string;
  /**
   * Path and Block are click-to-draw gestures rather than drag-and-drop
   * placements, so selecting them also arms place mode. Standard / Apartment /
   * Ground / Entrance / Border keep their original click behaviour (activate the
   * tool only) — drag-and-drop or the 1-7 shortcuts are what arm place mode.
   */
  placeOnActivate?: boolean;
}

const TOOL_BUTTONS: ToolButtonSpec[] = [
  {
    tool: 'standard',
    label: 'Standard',
    title: 'Standard Plot Tool (Shortcut: Key [1])',
  },
  {
    tool: 'apartment',
    label: 'Apartment',
    title: 'Apartment Type Plot Tool (Shortcut: Key [2])',
  },
  {
    tool: 'ground',
    label: 'Ground',
    title: 'Ground Type Plot Tool (Shortcut: Key [3])',
  },
  {
    tool: 'entrance',
    label: 'Entrance',
    title: 'Entrance Node Tool (Shortcut: Key [4])',
  },
  {
    tool: 'point',
    label: 'Path',
    title: 'Path Tool — click the map to add points, Enter to finish (Shortcut: Key [5])',
    placeOnActivate: true,
  },
  {
    tool: 'block',
    label: 'Block',
    title: 'Block Border Tool — click map to place polygon vertices (Shortcut: Key [6])',
    placeOnActivate: true,
  },
  {
    tool: 'border',
    label: 'Border',
    title: 'Border Tool (Shortcut: Key [7])',
  },
];

// Drag-and-drop is only meaningful for the single-marker tools. A drop of Path or
// Block would produce a lone vertex with no routing edges / polygon vertices, so
// those two stay click-only (same as before this rail existed).
const DRAGGABLE_TOOLS = new Set<PlacementTool>([
  'standard',
  'apartment',
  'ground',
  'entrance',
  'border',
]);

// The plot glyphs encode the on-map lot semantics, so the marks are carried over
// verbatim from the previous toolbar rather than swapped for generic icons.
const TOOL_GLYPHS: Record<PlacementTool, React.ReactNode> = {
  standard: (
    <div className="w-[18px] h-[22px] border-[1.5px] border-current rounded-[1.5px]" />
  ),
  apartment: (
    <div className="w-[18px] h-[22px] border-[1.5px] border-current rounded-[1.5px] p-[1.5px] flex items-center justify-center">
      <div className="w-full h-full border border-current rounded-[1px] flex items-center justify-center">
        <span className="font-sans font-extrabold text-[11px] leading-none">2</span>
      </div>
    </div>
  ),
  ground: (
    <div className="w-[18px] h-[22px] border-[1.5px] border-current rounded-[1.5px] flex items-center justify-center">
      <div className="w-2.5 h-2.5 border-[1.5px] border-current rotate-45" />
    </div>
  ),
  entrance: (
    <div className="w-[22px] h-[22px] border-2 border-[#0d9488] rounded-full flex items-center justify-center shadow-[0_0_6px_rgba(13,148,136,0.6)]">
      <div className="w-3 h-3 rounded-full bg-[#0d9488] flex items-center justify-center">
        <DoorOpen className="w-2 h-2 text-white" />
      </div>
    </div>
  ),
  point: (
    <div className="w-[18px] h-[18px] border-[1.5px] border-current rounded-full flex items-center justify-center">
      <div className="w-3 h-3 rounded-full bg-[#009bb4]" />
    </div>
  ),
  block: (
    <div className="w-[26px] h-[20px] border-2 border-dashed border-amber-500 rounded-[3px] bg-amber-500/20 flex items-center justify-center font-mono font-black text-[9px] text-amber-700">
      A-1
    </div>
  ),
  border: (
    <div className="w-[18px] h-[18px] border-[1.5px] border-current rounded-full flex items-center justify-center">
      <div className="w-3 h-3 rounded-full bg-[#10b981]" />
    </div>
  ),
};

const Divider: React.FC = () => (
  <div className="w-7 h-px bg-primary-fg/20 my-1 shrink-0" aria-hidden="true" />
);

const GroupLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="select-none pt-0.5 text-[8px] font-bold uppercase leading-none tracking-[0.14em] text-primary-fg/45">
    {children}
  </div>
);

const EditingToolRail: React.FC<EditingToolRailProps> = ({
  mode,
  activePlacementTool,
  isToolEnabled,
  isToolVisible,
  onSelectMode,
  onPanMode,
  onPlaceMode,
  onActivateTool,
  onDragStart,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  isTransferring,
  onImportChange,
  onExport,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const toolButtonClass = (isActive: boolean, draggable: boolean) =>
    [
      'w-11 flex flex-col items-center justify-center gap-0.5 rounded-lg py-0.5 transition-all duration-150',
      draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
      isActive
        ? 'bg-secondary text-secondary-fg shadow-sm'
        : 'text-primary-fg/80 hover:bg-primary-fg/10 hover:text-primary-fg active:scale-[0.97]',
    ].join(' ');

  const actionButtonClass = (enabled = true) =>
    [
      'w-11 flex flex-col items-center justify-center gap-0.5 rounded-lg py-0.5 transition-all duration-150',
      enabled
        ? 'text-primary-fg/80 hover:bg-primary-fg/10 hover:text-primary-fg active:scale-[0.97] cursor-pointer'
        : 'text-primary-fg/30 cursor-not-allowed',
    ].join(' ');

  const activateTool = (spec: ToolButtonSpec) => {
    onActivateTool(spec.tool);
    if (spec.placeOnActivate) onPlaceMode();
  };

  return (
    /* Right rail — editing tools. Fixed independently of the left sidebar. The
       hover hint lives outside the scrollable rail so it is never clipped. */
    <div className="absolute right-3 top-1/2 z-30 -translate-y-1/2">
      {/* Draggable helper text — sibling of the rail so overflow can't clip it */}
      <div
        className="pointer-events-none absolute right-full top-0 mr-2 whitespace-nowrap rounded-full bg-primary px-2.5 py-1 text-[10px] font-semibold text-primary-fg opacity-0 shadow-md transition-opacity duration-200 group-hover/rail:opacity-100"
        aria-hidden="true"
      >
        Drag &amp; drop or press [1-7] to equip tools | A=Select W=Pan
      </div>

      <div
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="group/rail flex w-14 max-h-[calc(100vh-9rem)] flex-col items-center overflow-y-auto overscroll-contain rounded-xl border border-primary-dark bg-primary/95 px-1 py-2 shadow-xl backdrop-blur-md [scrollbar-width:thin]"
        role="toolbar"
        aria-label="Map editing tools"
        aria-orientation="vertical"
      >
        {/* Navigation */}
        <GroupLabel>Nav</GroupLabel>
        <button
          onClick={onSelectMode}
          title="Select (A)"
          aria-pressed={mode === 'select'}
          className={toolButtonClass(mode === 'select', false)}
        >
          <MousePointer2 size={16} className="pointer-events-none" />
          <span className="text-[8px] font-bold uppercase tracking-wide leading-none">Select</span>
        </button>
        <button
          onClick={onPanMode}
          title="Pan (W)"
          aria-pressed={mode === 'pan'}
          className={toolButtonClass(mode === 'pan', false)}
        >
          <Hand size={16} className="pointer-events-none" />
          <span className="text-[8px] font-bold uppercase tracking-wide leading-none">Pan</span>
        </button>

        <Divider />

        {/* Map / object creation */}
        <GroupLabel>Create</GroupLabel>
        {TOOL_BUTTONS.map((spec) => {
          if (!isToolEnabled(spec.tool as EngineerToolKey)) return null;
          if (!isToolVisible(spec.tool)) return null;
          const draggable = DRAGGABLE_TOOLS.has(spec.tool);
          const isActive = activePlacementTool === spec.tool && mode === 'place';
          return (
            <button
              key={spec.tool}
              onClick={() => activateTool(spec)}
              onDragStart={draggable ? (e) => onDragStart(e, spec.tool) : undefined}
              draggable={draggable}
              title={spec.title}
              aria-pressed={isActive}
              className={toolButtonClass(isActive, draggable)}
            >
              {TOOL_GLYPHS[spec.tool]}
              <span className="text-[8px] font-bold uppercase tracking-wide leading-none">
                {spec.label}
              </span>
            </button>
          );
        })}

        <Divider />

        {/* History */}
        <GroupLabel>History</GroupLabel>
        <button
          onClick={onUndo}
          disabled={!canUndo}
          title={canUndo ? 'Undo Action (Ctrl+Z)' : 'Nothing to undo'}
          className={actionButtonClass(canUndo)}
        >
          <RotateCcw size={16} className="pointer-events-none" />
          <span className="text-[8px] font-bold uppercase tracking-wide leading-none">Undo</span>
        </button>
        <button
          onClick={onRedo}
          disabled={!canRedo}
          title={canRedo ? 'Redo Action (Ctrl+Y)' : 'Nothing to redo'}
          className={actionButtonClass(canRedo)}
        >
          <RotateCw size={16} className="pointer-events-none" />
          <span className="text-[8px] font-bold uppercase tracking-wide leading-none">Redo</span>
        </button>

        <Divider />

        {/* Data — the single import / export pair for the whole workspace */}
        <GroupLabel>Data</GroupLabel>
        <button
          onClick={() => importInputRef.current?.click()}
          disabled={isTransferring}
          title="Restore plots, nodes, connections, and boundaries from a JSON backup"
          className={actionButtonClass(!isTransferring)}
        >
          <Upload size={16} className="pointer-events-none" />
          <span className="text-[8px] font-bold uppercase tracking-wide leading-none">Import</span>
        </button>
        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={onImportChange}
        />
        <button
          onClick={onExport}
          disabled={isTransferring}
          title="Download every plot, node, connection, and cemetery boundary as a JSON backup"
          className={actionButtonClass(!isTransferring)}
        >
          <Download size={16} className="pointer-events-none" />
<span className="text-[8px] font-bold uppercase tracking-wide leading-none">
          {isTransferring ? 'Wait' : 'Export'}
        </span>
      </button>
      </div>
    </div>
  );
};

export default EditingToolRail;