import React from 'react';
import { Lock, Unlock, Shield, Pencil, Box, Route, Hexagon } from 'lucide-react';
import type { EditableLayer } from '../../types/workspace';

interface EditableLayerPanelProps {
  editableLayer: EditableLayer;
  onSetEditableLayer: (layer: EditableLayer) => void;
}

const layers: { key: EditableLayer; label: string; icon: React.ReactNode; color: string }[] = [
  { key: 'polygon', label: 'Polygon', icon: <Hexagon size={12} className="text-emerald-400" />, color: 'emerald' },
  { key: 'plots', label: 'Plots', icon: <Box size={12} className="text-blue-400" />, color: 'blue' },
  { key: 'pathing', label: 'Pathing', icon: <Route size={12} className="text-teal-400" />, color: 'teal' },
];

const EditableLayerPanel: React.FC<EditableLayerPanelProps> = ({ editableLayer, onSetEditableLayer }) => {
  return (
    <div className="bg-slate-900/95 backdrop-blur-md rounded-xl p-3 shadow-2xl border border-slate-700/50 w-52">
      <div className="flex items-center gap-1.5 mb-2">
        <Pencil size={13} className="text-amber-400" />
        <span className="text-xs font-bold text-white uppercase tracking-wider">Editable</span>
      </div>

      <div className="space-y-1">
        {layers.map((layer) => {
          const isActive = editableLayer === layer.key;
          return (
            <button
              key={layer.key}
              onClick={() => onSetEditableLayer(layer.key)}
              className={`flex items-center gap-2 w-full px-2 py-1.5 rounded-lg text-xs transition-all ${
                isActive
                  ? 'bg-slate-700/80 text-white ring-1 ring-slate-500/50'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
              }`}
            >
              {layer.icon}
              <span className="flex-1 text-left">{layer.label}</span>
              {isActive ? (
                <Unlock size={11} className="text-green-400" />
              ) : (
                <Lock size={11} className="text-slate-600" />
              )}
            </button>
          );
        })}
      </div>

      <p className="text-[10px] text-slate-500 mt-2 leading-tight">
        Only the unlocked layer can be edited. Selection works on all layers.
      </p>
    </div>
  );
};

export default EditableLayerPanel;
