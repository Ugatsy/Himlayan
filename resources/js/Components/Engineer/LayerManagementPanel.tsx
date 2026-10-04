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
  plots: ['standard', 'apartment', 'ground'],
  polygon: ['block', 'border'],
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
      className="bg-primary/95 backdrop-blur-md rounded-xl p-3 shadow-xl border border-primary-dark w-full"
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center gap-1.5 mb-2">
        <Layers size={13} className="text-secondary" />
        <span className="text-xs font-bold text-primary-fg uppercase tracking-wider">Layers</span>
      </div>

      {/* Bulk actions */}
      <div className="flex gap-1 mb-2">
        <button
          onClick={onShowAll}
          title="Show All"
          className="flex-1 text-[10px] py-1 rounded bg-primary-fg/10 text-primary-fg/80 hover:bg-primary-fg/20 hover:text-primary-fg transition-colors"
        >
          All
        </button>
        <button
          onClick={onHideAll}
          title="Hide All"
          className="flex-1 text-[10px] py-1 rounded bg-primary-fg/10 text-primary-fg/80 hover:bg-primary-fg/20 hover:text-primary-fg transition-colors"
        >
          None
        </button>
        <button
          onClick={onReset}
          title="Reset Defaults"
          className="flex-1 text-[10px] py-1 rounded bg-primary-fg/10 text-primary-fg/80 hover:bg-primary-fg/20 hover:text-primary-fg transition-colors"
        >
          Reset
        </button>
      </div>

      {/* Column headers */}
      <div className="flex items-center px-2 py-1 text-[9px] text-primary-fg/50 uppercase tracking-wider">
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
                  ? `border-l-2 border-l-${color}-500/40 bg-primary-fg/5 opacity-70`
                  : 'border-l-2 border-l-transparent'
                }
              `}
            >
              {/* Layer label */}
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                {icon}
                <span className={`text-xs font-semibold truncate ${locked || !layerVisible ? 'text-primary-fg/50' : 'text-primary-fg'}`}>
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
                    ? 'text-secondary hover:bg-secondary/10'
                    : 'text-primary-fg/40 hover:bg-primary-fg/10 hover:text-primary-fg/70'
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
                    w-3.5 h-3.5 rounded border-primary-fg/30 bg-primary-dark
                    focus:ring-offset-0 cursor-pointer
                    ${toolsDisabled
                      ? 'opacity-40 cursor-not-allowed border-primary-fg/15'
                      : toolsOn
                        ? 'text-secondary focus:ring-secondary'
                        : 'text-primary-fg/40 focus:ring-primary-fg/40'
                    }
                  `}
                />
                {toolsDisabled && (
                  <Lock size={8} className="absolute -bottom-0.5 -right-0.5 text-primary-fg/40" />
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
                    : 'text-primary-fg/40 hover:bg-primary-fg/10 hover:text-primary-fg/70'
                  }
                `}
              >
                {!locked ? <Unlock size={14} /> : <Lock size={14} />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default LayerManagementPanel;
