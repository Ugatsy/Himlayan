import React from 'react';
import { Info, MapPin, Ruler, RotateCw, Circle, Hash, DollarSign, Users, Layers } from 'lucide-react';
import type { Plot } from '../../types';

interface PropertyInspectorProps {
  selectedPlot: Plot | null;
  selectedPlots: Plot[];
  polygonArea?: number | null;
  polygonPerimeter?: number | null;
  vertexCount?: number;
}

const fmt = (n: number | undefined | null, decimals = 5) => (n != null ? n.toFixed(decimals) : '—');
const fmtInt = (n: number | undefined | null) => (n != null ? n.toString() : '—');
const fmtCur = (n: number | undefined | null) => (n != null ? `₱${n.toLocaleString()}` : '—');

const PropRow: React.FC<{ icon: React.ReactNode; label: string; value: string }> = ({ icon, label, value }) => (
  <div className="flex items-center gap-2 py-0.5">
    <span className="text-slate-500">{icon}</span>
    <span className="text-[11px] text-slate-400 w-16">{label}</span>
    <span className="text-[11px] text-white font-medium truncate flex-1">{value}</span>
  </div>
);

const PropertyInspector: React.FC<PropertyInspectorProps> = ({
  selectedPlot,
  selectedPlots,
  polygonArea,
  polygonPerimeter,
  vertexCount,
}) => {
  const isMulti = selectedPlots.length > 1;
  const plot = selectedPlot;

  if (!plot && !isMulti) {
    return (
      <div className="bg-slate-900/95 backdrop-blur-md rounded-xl p-3 shadow-2xl border border-slate-700/50 w-52">
        <div className="flex items-center gap-1.5 mb-2">
          <Info size={13} className="text-slate-400" />
          <span className="text-xs font-bold text-white uppercase tracking-wider">Properties</span>
        </div>
        <p className="text-[10px] text-slate-500">Select an object to view properties.</p>
      </div>
    );
  }

  if (isMulti) {
    return (
      <div className="bg-slate-900/95 backdrop-blur-md rounded-xl p-3 shadow-2xl border border-slate-700/50 w-52">
        <div className="flex items-center gap-1.5 mb-2">
          <Layers size={13} className="text-purple-400" />
          <span className="text-xs font-bold text-white uppercase tracking-wider">Properties</span>
        </div>
        <div className="space-y-0.5">
          <PropRow icon={<Hash size={10} />} label="Selected" value={`${selectedPlots.length} items`} />
          {selectedPlots.length <= 5 && selectedPlots.map((p) => (
            <div key={p.id} className="text-[10px] text-slate-400 truncate">
              • {p.plot_number}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-slate-900/95 backdrop-blur-md rounded-xl p-3 shadow-2xl border border-slate-700/50 w-52">
      <div className="flex items-center gap-1.5 mb-2">
        <Info size={13} className="text-blue-400" />
        <span className="text-xs font-bold text-white uppercase tracking-wider">Properties</span>
      </div>

      <div className="space-y-0.5">
        <PropRow icon={<Hash size={10} />} label="Lot #" value={plot!.plot_number} />
        {plot!.name && <PropRow icon={<Info size={10} />} label="Name" value={plot!.name} />}
        <PropRow icon={<Layers size={10} />} label="Section" value={plot!.section} />
        <PropRow icon={<Circle size={10} />} label="Type" value={plot!.lot_type} />
        <PropRow icon={<MapPin size={10} />} label="Lat" value={fmt(plot!.lat)} />
        <PropRow icon={<MapPin size={10} />} label="Lng" value={fmt(plot!.lng)} />
        {plot!.width != null && <PropRow icon={<Ruler size={10} />} label="Width" value={fmtInt(plot!.width)} />}
        {plot!.height != null && <PropRow icon={<Ruler size={10} />} label="Height" value={fmtInt(plot!.height)} />}
        {plot!.rotation != null && plot!.rotation !== 0 && (
          <PropRow icon={<RotateCw size={10} />} label="Rotation" value={`${plot!.rotation}\u00B0`} />
        )}
        <PropRow icon={<Circle size={10} />} label="Status" value={plot!.status} />
        <PropRow icon={<Users size={10} />} label="Capacity" value={fmtInt(plot!.capacity)} />
        <PropRow icon={<DollarSign size={10} />} label="Price" value={fmtCur(plot!.price)} />
      </div>
    </div>
  );
};

export default PropertyInspector;
