import React, { useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Polygon, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Plot } from '@/types';
import { DEFAULT_MAP_CENTER, FALLBACK_PLOT_LAT, FALLBACK_PLOT_LNG, DEFAULT_MAP_ZOOM, pixelsPerMeter } from '@/constants/geo';

const INFRA_TYPES = new Set(['path', 'border', 'entrance', 'block']);

// Default real-world footprint (meters) per lot type, mirroring the engineer workspace.
const defaultMeterSize = (lotType: Plot['lot_type']): { w: number; h: number } => {
  if (lotType === 'single') return { w: 2.5, h: 3 };
  if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') return { w: 2, h: 2 };
  if (lotType === 'block') return { w: 30, h: 20 };
  if (lotType === 'apartment') return { w: 6, h: 10 };
  return { w: 4, h: 5 };
};

// The mini overview does not track user zoom; use a fixed reference scale
// against the stored meter dimensions.
const REFERENCE_PPM = pixelsPerMeter(FALLBACK_PLOT_LAT, DEFAULT_MAP_ZOOM);

const createPlotIcon = (plot: Plot, selected: boolean) => {
  const { status, lot_type: lotType, width, height, rotation } = plot;
  let color = '#00c853';
  if (status === 'reserved') color = '#f59e0b';
  if (status === 'occupied' || status === 'full') color = '#ff1744';

  const baseW = width || defaultMeterSize(lotType).w;
  const baseH = height || defaultMeterSize(lotType).h;
  const r = rotation || 0;
  const w = Math.max(8, baseW * REFERENCE_PPM);
  const h = Math.max(8, baseH * REFERENCE_PPM);

  const borderStyle = selected
    ? `border: 3px solid #ffffff; box-shadow: 0 0 0 3px ${color}, 0 0 16px ${color};`
    : `border: 2px solid white; box-shadow: 0 0 6px ${color};`;

  const labelHtml = selected
    ? `<span style="position:absolute;top:-16px;left:50%;transform:translateX(-50%);font-size:9px;font-weight:700;color:${color};white-space:nowrap;text-shadow:0 0 3px white,0 0 3px white;">${plot.plot_number || ''}</span>`
    : '';

  if (lotType === 'family') {
    return L.divIcon({
      className: 'custom-plot-marker',
      html: `<div style="position:relative;background-color:${color};border-radius:3px;display:flex;align-items:center;justify-content:center;width:${w}px;height:${h}px;transform:rotate(${r}deg);${borderStyle}">${labelHtml}<div style="width:6px;height:6px;border:1.5px solid white;transform:rotate(45deg);"></div></div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  }

  return L.divIcon({
    className: 'custom-plot-marker',
    html: `<div style="position:relative;background-color:${color};border-radius:2px;width:${w}px;height:${h}px;transform:rotate(${r}deg);${borderStyle}">${labelHtml}</div>`,
    iconSize: [w, h],
    iconAnchor: [w / 2, h / 2],
  });
};

const SelectedPlotIcon = (plot: Plot) => {
  const { width, height, rotation, lot_type: lotType } = plot;
  const baseW = width || defaultMeterSize(lotType).w;
  const baseH = height || defaultMeterSize(lotType).h;
  const r = rotation || 0;
  const w = Math.max(8, baseW * REFERENCE_PPM);
  const h = Math.max(8, baseH * REFERENCE_PPM);

  return L.divIcon({
    className: 'custom-plot-marker',
    html: `<div style="position:relative;width:${w}px;height:${h}px;transform:rotate(${r}deg);">
      <div style="position:absolute;inset:-6px;border:3px solid #10b981;border-radius:50%;animation:pulse-ring 1.5s ease-out infinite;"></div>
      <div style="width:100%;height:100%;background:#10b981;border:2px solid white;border-radius:2px;box-shadow:0 0 12px #10b981;"></div>
      <span style="position:absolute;top:-18px;left:50%;transform:translateX(-50%);font-size:10px;font-weight:700;color:#059669;white-space:nowrap;text-shadow:0 0 3px white,0 0 3px white;">${plot.plot_number || ''}</span>
    </div>`,
    iconSize: [w, h],
    iconAnchor: [w / 2, h / 2],
  });
};

const FitBounds = ({ plots }: { plots: Plot[] }) => {
  const map = useMap();
  useEffect(() => {
    if (plots.length === 0) return;
    const bounds = L.latLngBounds(
      plots.map((p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number]),
    );
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 20 });
  }, [plots, map]);
  return null;
};

interface MiniCemeteryMapProps {
  plots: Plot[];
  selectedPlotId?: string;
  onSelectPlot?: (plotId: string) => void;
  height?: string;
}

export default function MiniCemeteryMap({ plots, selectedPlotId, onSelectPlot, height = '280px' }: MiniCemeteryMapProps) {
  const mapPlots = useMemo(() => plots.filter((p) => !INFRA_TYPES.has(p.lot_type || '')), [plots]);

  const borderPlots = useMemo(() => plots.filter((p) => p.lot_type === 'border'), [plots]);

  const borderGroups = useMemo(() => {
    const groups: { [key: string]: Plot[] } = {};
    borderPlots.forEach((p) => {
      const cid = p.cemetery_id || 'default';
      if (!groups[cid]) groups[cid] = [];
      groups[cid].push(p);
    });
    return groups;
  }, [borderPlots]);

  const selectedPlot = useMemo(() => mapPlots.find((p) => p.id === selectedPlotId), [mapPlots, selectedPlotId]);

  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden relative" style={{ height }}>
      <style>{`
        @keyframes pulse-ring {
          0% { transform: scale(1); opacity: 1; }
          100% { transform: scale(1.8); opacity: 0; }
        }
      `}</style>
      <div className="absolute top-1.5 left-1.5 z-[1000] bg-white/90 backdrop-blur rounded-lg px-2 py-1 text-[9px] font-bold text-slate-600 flex items-center gap-2 shadow-sm">
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: '#00c853' }} /> Available</span>
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: '#f59e0b' }} /> Reserved</span>
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: '#ff1744' }} /> Occupied</span>
      </div>
      <MapContainer
        center={selectedPlot ? [selectedPlot.lat || FALLBACK_PLOT_LAT, selectedPlot.lng || FALLBACK_PLOT_LNG] : DEFAULT_MAP_CENTER}
        zoom={selectedPlotId ? 21 : DEFAULT_MAP_ZOOM}
        maxZoom={24}
        scrollWheelZoom={true}
        zoomControl={false}
        className="h-full w-full"
        attributionControl={false}
      >
        <TileLayer
          url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
          maxZoom={24}
          maxNativeZoom={20}
        />

        {!selectedPlotId && mapPlots.length > 0 && <FitBounds plots={mapPlots} />}

        {Object.entries(borderGroups).map(([cid, group]) => {
          if (group.length < 3) return null;
          const coords = group.map(
            (p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number],
          );
          return (
            <Polygon
              key={`border-${cid}`}
              positions={coords}
              pathOptions={{
                color: '#0d9488',
                weight: 2,
                fillColor: '#14b8a6',
                fillOpacity: 0.08,
                dashArray: '5, 5',
              }}
            />
          );
        })}

        {mapPlots.map((plot) => {
          const isSelected = plot.id === selectedPlotId;
          return (
            <Marker
              key={plot.id}
              position={[plot.lat || FALLBACK_PLOT_LAT, plot.lng || FALLBACK_PLOT_LNG]}
              icon={isSelected ? SelectedPlotIcon(plot) : createPlotIcon(plot, false)}
              eventHandlers={
                onSelectPlot
                  ? {
                      click: () => onSelectPlot(plot.id),
                    }
                  : undefined
              }
            />
          );
        })}
      </MapContainer>
    </div>
  );
}
