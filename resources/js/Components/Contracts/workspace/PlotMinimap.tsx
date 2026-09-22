import React, { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, Polygon, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import type { Plot, ReferenceImage } from '@/types';
import { FALLBACK_PLOT_LAT, FALLBACK_PLOT_LNG } from '@/constants/geo';

const defaultMeterSize = (lotType: Plot['lot_type']): { w: number; h: number } => {
  if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') return { w: 2, h: 2 };
  if (lotType === 'block') return { w: 30, h: 20 };
  return { w: 2.5, h: 3 };
};

const plotPolygonPositions = (plot: Plot): [number, number][] => {
  const lat = plot.lat || FALLBACK_PLOT_LAT;
  const lng = plot.lng || FALLBACK_PLOT_LNG;
  const w = plot.width || defaultMeterSize(plot.lot_type).w;
  const h = plot.height || defaultMeterSize(plot.lot_type).h;
  const rot = ((plot.rotation || 0) * Math.PI) / 180;
  const halfLat = h / 2 / 111320;
  const halfLng = w / 2 / (111320 * Math.cos((lat * Math.PI) / 180));
  return (
    [[-halfLng, -halfLat], [halfLng, -halfLat], [halfLng, halfLat], [-halfLng, halfLat]] as [number, number][]
  ).map(([dx, dy]) => [
    lat + dy * Math.cos(rot) - dx * Math.sin(rot),
    lng + dx * Math.cos(rot) + dy * Math.sin(rot),
  ]);
};

const statusColor = (status: Plot['status']): string => {
  if (status === 'occupied') return '#ef4444';
  if (status === 'full') return '#f59e0b';
  return '#10b981';
};

const createPlotIcon = (plot: Plot, color: string): L.DivIcon => {
  const lotView = plot.lot_view ?? plot.lot_type;
  const w = Math.max(plot.width || defaultMeterSize(plot.lot_type).w, 2);
  const h = Math.max(plot.height || defaultMeterSize(plot.lot_type).h, 2);
  const size: [number, number] = [w, h];
  let inner = '';
  if (lotView === 'apartment') {
    const stackLabel = plot.stacks_count != null ? String(plot.stacks_count) : '';
    inner = `<div style="background-color:${color};border:2px solid white;border-radius:3px;display:flex;align-items:center;justify-content:center;font-weight:bold;font-size:10px;color:white;box-shadow:0 0 8px ${color};width:100%;height:100%;">${stackLabel}</div>`;
  } else if (lotView === 'ground') {
    inner = `<div style="background-color:${color};border:2px solid white;border-radius:3px;display:flex;align-items:center;justify-content:center;box-shadow:0 0 8px ${color};width:100%;height:100%;"><div style="width:6px;height:6px;border:1.5px solid white;transform:rotate(45deg);"></div></div>`;
  } else {
    inner = `<div style="background-color:${color};border:2px solid white;border-radius:2px;display:flex;align-items:center;justify-content:center;box-shadow:0 0 8px ${color};width:100%;height:100%;"></div>`;
  }
  return L.divIcon({ className: 'plot-minimap-marker', html: inner, iconSize: size, iconAnchor: [w / 2, h / 2] });
};

/** Read-only reference image overlay. */
function RefImageOverlay({ image }: { image: ReferenceImage }) {
  const map = useMap();
  useEffect(() => {
    if (!image.visible) return;
    const lat = image.center_lat;
    const lng = image.center_lng;
    const halfW = (image.width_m || 100) / 2;
    const halfH = (image.height_m || 100) / 2;
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos((lat * Math.PI) / 180);
    const dLat = halfH / metersPerDegLat;
    const dLng = halfW / metersPerDegLng;
    const rotation = image.rotation || 0;
    const corners: [number, number][] = [
      [-dLng, -dLat], [dLng, -dLat], [dLng, dLat], [-dLng, dLat],
    ];
    const rad = (rotation * Math.PI) / 180;
    const rotated = corners.map(([dx, dy]) => [
      lat + dx * Math.sin(rad) + dy * Math.cos(rad),
      lng + dx * Math.cos(rad) - dy * Math.sin(rad),
    ] as [number, number]);
    const bounds = L.latLngBounds(rotated);
    const url = image.image_path.startsWith('http') ? image.image_path : `/storage/${image.image_path}`;
    const overlay = L.imageOverlay(url, bounds, {
      opacity: (image.opacity ?? 50) / 100,
      interactive: false,
    });
    overlay.addTo(map);
    return () => { overlay.remove(); };
  }, [map, image]);
  return null;
}

interface FitBoundsProps {
  plots: Plot[];
}

function FitBounds({ plots }: FitBoundsProps) {
  const map = useMap();
  useEffect(() => {
    if (plots.length === 0) return;
    const bounds = L.latLngBounds(plots.map(p => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number]));
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 19 });
  }, [map, plots]);
  return null;
}

interface PlotMinimapProps {
  plot: Plot;
  height?: string;
}

export default function PlotMinimap({ plot, height = '180px' }: PlotMinimapProps) {
  const [contextPlots, setContextPlots] = useState<Plot[]>([]);
  const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([]);

  useEffect(() => {
    if (!plot.lat || !plot.lng) return;
    let cancelled = false;
    window.axios.get('/api/plots', { params: { limit: 200 } })
      .then(res => {
        if (cancelled || !res.data?.success) return;
        const all: Plot[] = res.data.data;
        const nearby = all.filter(p =>
          p.id !== plot.id &&
          p.lat && p.lng &&
          Math.abs(p.lat - plot.lat!) < 0.002 &&
          Math.abs(p.lng - plot.lng!) < 0.002 &&
          !['path', 'border', 'entrance', 'block'].includes(p.lot_type)
        );
        setContextPlots(nearby.slice(0, 50));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [plot.id, plot.lat, plot.lng]);

  useEffect(() => {
    const cemeteryId = plot.cemetery_id;
    if (!cemeteryId) { setReferenceImages([]); return; }
    let cancelled = false;
    window.axios.get('/api/reference-images', { params: { cemetery_id: cemeteryId } })
      .then(res => { if (!cancelled) setReferenceImages(res.data?.data ?? []); })
      .catch(() => { if (!cancelled) setReferenceImages([]); });
    return () => { cancelled = true; };
  }, [plot.cemetery_id]);

  const allPlots = useMemo(() => [plot, ...contextPlots], [plot, contextPlots]);
  const center: [number, number] = [plot.lat || FALLBACK_PLOT_LAT, plot.lng || FALLBACK_PLOT_LNG];

  if (!plot.lat || !plot.lng) {
    return (
      <div className="bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-center" style={{ height }}>
        <p className="text-[10px] text-slate-400 font-medium">No coordinates available</p>
      </div>
    );
  }

  return (
    <div className="rounded-xl overflow-hidden border border-slate-200" style={{ height }}>
      <MapContainer
        center={center}
        zoom={19}
        minZoom={16}
        maxZoom={22}
        scrollWheelZoom={true}
        zoomControl={true}
        attributionControl={false}
        className="h-full w-full"
        style={{ background: '#e5e7eb' }}
      >
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={24}
          maxNativeZoom={19}
        />
        <FitBounds plots={allPlots} />
        {referenceImages.map(img => (
          <RefImageOverlay key={img.id} image={img} />
        ))}
        {contextPlots.map(cp => {
          const color = statusColor(cp.computed_status || cp.status);
          const positions = plotPolygonPositions(cp);
          return (
            <Polygon
              key={cp.id}
              positions={positions}
              pathOptions={{ color: '#94a3b8', weight: 1, fillColor: color, fillOpacity: 0.4 }}
            />
          );
        })}
        <Polygon
          positions={plotPolygonPositions(plot)}
          pathOptions={{ color: '#065f46', weight: 3, fillColor: statusColor(plot.computed_status || plot.status), fillOpacity: 0.7 }}
        />
        <Marker
          position={center}
          icon={createPlotIcon(plot, statusColor(plot.computed_status || plot.status))}
        >
          <Popup>
            <div className="text-[10px]">
              <p className="font-bold">Lot {plot.plot_number}</p>
              <p>Section {plot.section}</p>
            </div>
          </Popup>
        </Marker>
      </MapContainer>
    </div>
  );
}
