import React from 'react';
import {
  Eye,
  EyeOff,
  Layers,
  Lock,
  Unlock,
  Square,
  Hexagon,
  Route,
  Image as ImageIcon,
} from 'lucide-react';
import type { LayerVisibility, ToolVisibility, PlacementTool, EditableLayer } from '../../types/workspace';

interface LayerManagementPanelProps {
  visibility: LayerVisibility;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  toolVisibility: ToolVisibility;
  onToggleTool: (tool: PlacementTool) => void;
  layerLockState: Record<EditableLayer, boolean>;
  onLockLayer: (layer: EditableLayer) => void;
  onUnlockLayer: (layer: EditableLayer) => void;
  onShowAll: () => void;
  onHideAll: () => void;
  onReset: () => void;
}

const LAYER_TOOLS: Record<EditableLayer, PlacementTool[]> = {
  plots: ['standard', 'apartment', 'ground', 'block'],
  polygon: ['border'],
  pathing: ['entrance', 'point'],
};

const LayerManagementPanel: React.FC<LayerManagementPanelProps> = ({
  visibility,
  onToggleLayer,
  toolVisibility,
  onToggleTool,
  layerLockState,
  onLockLayer,
  onUnlockLayer,
  onShowAll,
  onHideAll,
  onReset,
}) => {
  const isLayerLocked = (layer: EditableLayer) => layerLockState[layer];

  // Tools disabled when layer is locked OR hidden
  const areToolsDisabled = (layer: EditableLayer) => {
    return isLayerLocked(layer) || !visibility[layer];
  };

  const handleToolToggle = (layer: EditableLayer) => {
    if (areToolsDisabled(layer)) return;
    const tools = LAYER_TOOLS[layer];
    const allOn = tools.every((t) => toolVisibility[t]);
    tools.forEach((t) => {
      if (allOn && toolVisibility[t]) onToggleTool(t);
      if (!allOn && !toolVisibility[t]) onToggleTool(t);
    });
  };

  const handleLockToggle = (layer: EditableLayer) => {
    if (isLayerLocked(layer)) {
      onUnlockLayer(layer);
    } else {
      onLockLayer(layer);
    }
  };

  const layers: { key: EditableLayer; label: string; icon: React.ReactNode; color: string }[] = [
    { key: 'plots', label: 'Plots', icon: <Square size={12} className="text-blue-400 shrink-0" />, color: 'blue' },
    { key: 'polygon', label: 'Polygon', icon: <Hexagon size={12} className="text-emerald-400 shrink-0" />, color: 'emerald' },
    { key: 'pathing', label: 'Pathing', icon: <Route size={12} className="text-teal-400 shrink-0" />, color: 'teal' },
  ];

  return (
    <div
      className="bg-slate-900/95 backdrop-blur-md rounded-xl p-3 shadow-2xl border border-slate-700/50 w-full"
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center gap-1.5 mb-2">
        <Layers size={13} className="text-blue-400" />
        <span className="text-xs font-bold text-white uppercase tracking-wider">Layers</span>
      </div>

      {/* Bulk actions */}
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

      {/* Column headers */}
      <div className="flex items-center px-2 py-1 text-[9px] text-slate-500 uppercase tracking-wider">
        <span className="flex-1" />
        <span className="w-8 text-center" title="Component Visibility">vis</span>
        <span className="w-8 text-center" title="Tool Visibility">tool</span>
        <span className="w-8 text-center" title="Layer Lock">lock</span>
      </div>

      {/* Layer rows */}
      <div className="space-y-1">
        {layers.map(({ key, label, icon, color }) => {
          const locked = isLayerLocked(key);
          const layerVisible = visibility[key];
          const toolsDisabled = areToolsDisabled(key);
          const toolsOn = LAYER_TOOLS[key].every((t) => toolVisibility[t]);
          const forceOffByLock = locked && !toolsOn;
          const forceOffByHide = !layerVisible && !toolsOn;

          return (
            <div
              key={key}
              className={`
                flex items-center gap-1 px-2 py-1.5 rounded-lg transition-all
                ${locked || !layerVisible
                  ? `border-l-2 border-l-${color}-500/40 bg-slate-800/30 opacity-70`
                  : 'border-l-2 border-l-transparent bg-slate-800/20'
                }
              `}
            >
              {/* Layer label */}
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                {icon}
                <span className={`text-xs font-semibold truncate ${locked || !layerVisible ? 'text-slate-400' : 'text-white'}`}>
                  {label}
                </span>
              </div>

              {/* 👁 Component visibility toggle */}
              <button
                onClick={() => onToggleLayer(key)}
                title={layerVisible ? `Hide ${label} layer` : `Show ${label} layer`}
                className={`
                  w-8 h-8 flex items-center justify-center rounded transition-colors
                  ${layerVisible
                    ? 'text-blue-400 hover:bg-blue-400/10'
                    : 'text-slate-600 hover:bg-slate-700/40 hover:text-slate-400'
                  }
                `}
              >
                {layerVisible ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>

              {/* 🔧 Tool visibility toggle */}
              <div
                className="w-8 h-8 flex items-center justify-center relative"
                title={
                  toolsDisabled
                    ? locked
                      ? `Locked — unlock ${label} to enable tools`
                      : `Hidden — show ${label} to enable tools`
                    : toolsOn
                      ? `Hide ${label} tools`
                      : `Show ${label} tools`
                }
              >
                <input
                  type="checkbox"
                  checked={toolsOn}
                  onChange={() => handleToolToggle(key)}
                  disabled={toolsDisabled}
                  className={`
                    w-3.5 h-3.5 rounded border-slate-600 bg-slate-800
                    focus:ring-offset-0 cursor-pointer
                    ${toolsDisabled
                      ? 'opacity-40 cursor-not-allowed border-slate-700'
                      : toolsOn
                        ? 'text-amber-500 focus:ring-amber-500'
                        : 'text-slate-600 focus:ring-slate-500'
                    }
                  `}
                />
                {toolsDisabled && (
                  <Lock size={8} className="absolute -bottom-0.5 -right-0.5 text-slate-600" />
                )}
              </div>

              {/* 🔓 Lock toggle */}
              <button
                onClick={() => handleLockToggle(key)}
                title={locked ? `Unlock ${label} (allow edits)` : `Lock ${label} (prevent edits)`}
                className={`
                  w-8 h-8 flex items-center justify-center rounded transition-colors
                  ${!locked
                    ? 'text-green-400 hover:bg-green-400/10'
                    : 'text-slate-600 hover:bg-slate-700/40 hover:text-slate-400'
                  }
                `}
              >
                {!locked ? <Unlock size={14} /> : <Lock size={14} />}
              </button>
            </div>
          );
        })}
      </div>

      {/* Divider */}
      <div className="border-t border-slate-700/50 my-2" />

      {/* Other toggles */}
      <div className="space-y-0.5">
        {[
          { key: 'selectionOverlay' as const, label: 'Selection Overlay' },
          { key: 'cadPreview' as const, label: 'CAD Preview' },
          { key: 'referenceImages' as const, label: 'Reference Images', icon: <ImageIcon size={11} className="text-violet-400" /> },
        ].map(({ key, label, icon }) => (
          <label
            key={key}
            className="flex items-center gap-2 text-xs text-slate-300 hover:text-white cursor-pointer py-1 px-1 rounded hover:bg-slate-800/40 transition-colors"
          >
            <input
              type="checkbox"
              checked={visibility[key]}
              onChange={() => onToggleLayer(key)}
              className="w-3 h-3 rounded border-slate-500 bg-slate-700 text-blue-500 focus:ring-blue-500 focus:ring-offset-0"
            />
            {icon}
            {label}
          </label>
        ))}
      </div>
    </div>
  );
};

export default LayerManagementPanel;
