import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  ChevronDown,
  ChevronRight,
  Layers,
  RotateCcw,
  Lock,
  Unlock,
  Square,
  Box,
  Route,
  MapPin,
  Tag,
  Hash,
  Circle,
  Hexagon,
  ToggleLeft,
  Image,
  Wrench,
} from 'lucide-react';
import type { LayerVisibility, PolygonSubLayer, PlotSubLayer, PathSubLayer, ToolVisibility, PlacementTool } from '../../types/workspace';

interface LayerVisibilityPanelProps {
  visibility: LayerVisibility;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  onTogglePolygonSub: (key: PolygonSubLayer) => void;
  onTogglePlotSub: (key: PlotSubLayer) => void;
  onTogglePathSub: (key: PathSubLayer) => void;
  toolVisibility: ToolVisibility;
  onToggleTool: (tool: PlacementTool) => void;
  onShowAll: () => void;
  onHideAll: () => void;
  onReset: () => void;
}

const ToggleRow: React.FC<{
  label: string;
  checked: boolean;
  onChange: () => void;
  indent?: boolean;
  disabled?: boolean;
}> = ({ label, checked, onChange, indent, disabled }) => (
  <label
    className={`flex items-center gap-2 text-xs text-slate-300 hover:text-white cursor-pointer py-0.5 transition-colors ${indent ? 'pl-4' : ''} ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
  >
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      disabled={disabled}
      className="w-3 h-3 rounded border-slate-500 bg-slate-700 text-blue-500 focus:ring-blue-500 focus:ring-offset-0"
    />
    {label}
  </label>
);

const ToolToggleRow: React.FC<{
  label: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}> = ({ label, checked, onChange, disabled }) => (
  <label
    className={`flex items-center gap-2 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer py-0.5 transition-colors pl-4 ${disabled ? 'opacity-30 cursor-not-allowed' : ''}`}
  >
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      disabled={disabled}
      className="w-2.5 h-2.5 rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500 focus:ring-offset-0"
    />
    <Wrench size={9} className={disabled ? 'text-slate-600' : 'text-amber-500/70'} />
    {label}
  </label>
);

const LayerVisibilityPanel: React.FC<LayerVisibilityPanelProps> = ({
  visibility,
  onToggleLayer,
  onTogglePolygonSub,
  onTogglePlotSub,
  onTogglePathSub,
  toolVisibility,
  onToggleTool,
  onShowAll,
  onHideAll,
  onReset,
}) => {
  const [polygonOpen, setPolygonOpen] = useState(false);
  const [plotsOpen, setPlotsOpen] = useState(false);
  const [pathOpen, setPathOpen] = useState(false);

  return (
    <div className="bg-slate-900/95 backdrop-blur-md rounded-xl p-3 shadow-2xl border border-slate-700/50 w-52">
      <div className="flex items-center gap-1.5 mb-2">
        <Layers size={13} className="text-blue-400" />
        <span className="text-xs font-bold text-white uppercase tracking-wider">Layers</span>
      </div>

      {/* Quick controls */}
      <div className="flex gap-1 mb-2">
        <button
          onClick={onShowAll}
          title="Show All"
          className="flex-1 text-[10px] py-1 rounded bg-slate-700/60 text-slate-300 hover:bg-slate-600 hover:text-white transition-colors"
        >
          All
        </button>
        <button
          onClick={onHideAll}
          title="Hide All"
          className="flex-1 text-[10px] py-1 rounded bg-slate-700/60 text-slate-300 hover:bg-slate-600 hover:text-white transition-colors"
        >
          None
        </button>
        <button
          onClick={onReset}
          title="Reset Defaults"
          className="flex-1 text-[10px] py-1 rounded bg-slate-700/60 text-slate-300 hover:bg-slate-600 hover:text-white transition-colors"
        >
          Reset
        </button>
      </div>

      <div className="space-y-1">
        {/* Polygon Layer */}
        <div>
          <div className="flex items-center gap-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 hover:text-white cursor-pointer py-0.5 flex-1 transition-colors">
              <input
                type="checkbox"
                checked={visibility.polygon}
                onChange={() => onToggleLayer('polygon')}
                className="w-3 h-3 rounded border-slate-500 bg-slate-700 text-blue-500 focus:ring-blue-500 focus:ring-offset-0"
              />
              <Hexagon size={12} className="text-emerald-400" />
              Polygon
            </label>
            <button onClick={() => setPolygonOpen(!polygonOpen)} className="text-slate-500 hover:text-slate-300 transition-colors">
              {polygonOpen ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
            </button>
          </div>
          {polygonOpen && (
            <div className="ml-2 space-y-0.5">
              <ToggleRow label="Block" checked={visibility.polygonSub.block} onChange={() => onTogglePolygonSub('block')} indent disabled={!visibility.polygon} />
              <ToggleRow label="Border Nodes" checked={visibility.polygonSub.borderNodes} onChange={() => onTogglePolygonSub('borderNodes')} indent disabled={!visibility.polygon} />
              <ToggleRow label="Polygon Fill" checked={visibility.polygonSub.polygonFill} onChange={() => onTogglePolygonSub('polygonFill')} indent disabled={!visibility.polygon} />
              <ToggleRow label="Polygon Outline" checked={visibility.polygonSub.polygonOutline} onChange={() => onTogglePolygonSub('polygonOutline')} indent disabled={!visibility.polygon} />
              <div className="border-t border-slate-800/50 my-0.5" />
              <ToolToggleRow label="Block Tool" checked={toolVisibility.block} onChange={() => onToggleTool('block')} disabled={!visibility.polygon} />
              <ToolToggleRow label="Border Tool" checked={toolVisibility.border} onChange={() => onToggleTool('border')} disabled={!visibility.polygon} />
            </div>
          )}
        </div>

        {/* Plots Layer */}
        <div>
          <div className="flex items-center gap-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 hover:text-white cursor-pointer py-0.5 flex-1 transition-colors">
              <input
                type="checkbox"
                checked={visibility.plots}
                onChange={() => onToggleLayer('plots')}
                className="w-3 h-3 rounded border-slate-500 bg-slate-700 text-blue-500 focus:ring-blue-500 focus:ring-offset-0"
              />
              <Square size={12} className="text-blue-400" />
              Plots
            </label>
            <button onClick={() => setPlotsOpen(!plotsOpen)} className="text-slate-500 hover:text-slate-300 transition-colors">
              {plotsOpen ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
            </button>
          </div>
          {plotsOpen && (
            <div className="ml-2 space-y-0.5">
              <ToggleRow label="Single" checked={visibility.plotSub.single} onChange={() => onTogglePlotSub('single')} indent disabled={!visibility.plots} />
              <ToggleRow label="Apartment" checked={visibility.plotSub.apartment} onChange={() => onTogglePlotSub('apartment')} indent disabled={!visibility.plots} />
              <ToggleRow label="Ground" checked={visibility.plotSub.ground} onChange={() => onTogglePlotSub('ground')} indent disabled={!visibility.plots} />
              <ToggleRow label="Labels" checked={visibility.plotSub.labels} onChange={() => onTogglePlotSub('labels')} indent disabled={!visibility.plots} />
              <ToggleRow label="Numbers" checked={visibility.plotSub.numbers} onChange={() => onTogglePlotSub('numbers')} indent disabled={!visibility.plots} />
              <div className="border-t border-slate-800/50 my-0.5" />
              <ToolToggleRow label="Standard Tool" checked={toolVisibility.standard} onChange={() => onToggleTool('standard')} disabled={!visibility.plots} />
              <ToolToggleRow label="Apartment Tool" checked={toolVisibility.apartment} onChange={() => onToggleTool('apartment')} disabled={!visibility.plots} />
              <ToolToggleRow label="Ground Tool" checked={toolVisibility.ground} onChange={() => onToggleTool('ground')} disabled={!visibility.plots} />
            </div>
          )}
        </div>

        {/* Pathing Layer */}
        <div>
          <div className="flex items-center gap-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 hover:text-white cursor-pointer py-0.5 flex-1 transition-colors">
              <input
                type="checkbox"
                checked={visibility.pathing}
                onChange={() => onToggleLayer('pathing')}
                className="w-3 h-3 rounded border-slate-500 bg-slate-700 text-blue-500 focus:ring-blue-500 focus:ring-offset-0"
              />
              <Route size={12} className="text-teal-400" />
              Pathing
            </label>
            <button onClick={() => setPathOpen(!pathOpen)} className="text-slate-500 hover:text-slate-300 transition-colors">
              {pathOpen ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
            </button>
          </div>
          {pathOpen && (
            <div className="ml-2 space-y-0.5">
              <ToggleRow label="Nodes" checked={visibility.pathSub.nodes} onChange={() => onTogglePathSub('nodes')} indent disabled={!visibility.pathing} />
              <ToggleRow label="Connections" checked={visibility.pathSub.connections} onChange={() => onTogglePathSub('connections')} indent disabled={!visibility.pathing} />
              <div className="border-t border-slate-800/50 my-0.5" />
              <ToolToggleRow label="Entrance Tool" checked={toolVisibility.entrance} onChange={() => onToggleTool('entrance')} disabled={!visibility.pathing} />
              <ToolToggleRow label="Point Tool" checked={toolVisibility.point} onChange={() => onToggleTool('point')} disabled={!visibility.pathing} />
            </div>
          )}
        </div>

        <div className="border-t border-slate-700/50 my-1" />

        {/* Other toggles */}
        <ToggleRow
          label="Selection Overlay"
          checked={visibility.selectionOverlay}
          onChange={() => onToggleLayer('selectionOverlay')}
        />
        <ToggleRow
          label="CAD Preview"
          checked={visibility.cadPreview}
          onChange={() => onToggleLayer('cadPreview')}
        />
      </div>
    </div>
  );
};

export default LayerVisibilityPanel;
