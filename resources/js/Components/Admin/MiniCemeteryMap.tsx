import React, { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, Polygon, Marker, Popup, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Plot, ReferenceImage } from '@/types';
import { DEFAULT_MAP_CENTER, FALLBACK_PLOT_LAT, FALLBACK_PLOT_LNG, DEFAULT_MAP_ZOOM } from '@/constants/geo';

const INFRA_TYPES = new Set(['path', 'border', 'entrance', 'block']);

// Default real-world footprint (meters) per lot type, mirroring the engineer workspace.
const defaultMeterSize = (lotType: Plot['lot_type']): { w: number; h: number } => {
  if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') return { w: 2, h: 2 };
  if (lotType === 'block') return { w: 30, h: 20 };
  return { w: 2.5, h: 3 };
};

const statusColor = (status: Plot['status']): string => {
  if (status === 'occupied') return '#ff1744';
  if (status === 'full') return '#f59e0b';
  return '#00c853';
};

/**
 * Create a DivIcon marker matching the Engineer workspace's visual style:
 * - apartment: rounded rect with stack count number
 * - family/ground: rounded rect with rotated diamond
 * - single: plain rounded rect
 */
const createPlotIcon = (plot: Plot, color: string, isSelected: boolean): L.DivIcon => {
  // lot_view is the single source of truth for burial lot visuals.
  const lotView = plot.lot_view ?? plot.lot_type;
  const w = plot.width || defaultMeterSize(plot.lot_type).w;
  const h = plot.height || defaultMeterSize(plot.lot_type).h;
  const size: [number, number] = [w, h];
  const border = isSelected ? `3px solid #065f46` : `2px solid white`;
  const shadow = isSelected ? `0 0 12px ${color}` : `0 0 8px ${color}`;

  let inner = '';
  if (lotView === 'apartment') {
    const stackLabel = plot.stacks_count != null ? String(plot.stacks_count) : '';
    inner = `<div style="background-color: ${color}; border: ${border}; border-radius: 3px; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 10px; color: white; box-shadow: ${shadow}; cursor: pointer; width: 100%; height: 100%;">${stackLabel}</div>`;
  } else if (lotView === 'ground') {
    inner = `<div style="background-color: ${color}; border: ${border}; border-radius: 3px; display: flex; align-items: center; justify-content: center; box-shadow: ${shadow}; cursor: pointer; width: 100%; height: 100%;"><div style="width: 6px; height: 6px; border: 1.5px solid white; transform: rotate(45deg);"></div></div>`;
  } else {
    inner = `<div style="background-color: ${color}; border: ${border}; border-radius: 2px; display: flex; align-items: center; justify-content: center; box-shadow: ${shadow}; cursor: pointer; width: 100%; height: 100%;"></div>`;
  }

  return L.divIcon({
    className: 'mini-cemetery-plot-marker',
    html: inner,
    iconSize: size,
    iconAnchor: [w / 2, h / 2],
  });
};

/**
 * Meter-accurate rotated rectangle for a plot, derived from its stored
 * business dimensions (width × height × rotation) around its lat/lng anchor
 * — matching how the engineer workspace sizes lots on the ground.
 */
const plotPolygonPositions = (plot: Plot): [number, number][] => {
  const lat = plot.lat || FALLBACK_PLOT_LAT;
  const lng = plot.lng || FALLBACK_PLOT_LNG;
  const w = plot.width || defaultMeterSize(plot.lot_type).w;
  const h = plot.height || defaultMeterSize(plot.lot_type).h;
  const rot = ((plot.rotation || 0) * Math.PI) / 180;

  const halfLat = h / 2 / 111320;
  const halfLng = w / 2 / (111320 * Math.cos((lat * Math.PI) / 180));

  return (
    [
      [-halfLng, -halfLat],
      [halfLng, -halfLat],
      [halfLng, halfLat],
      [-halfLng, halfLat],
    ] as [number, number][]
  ).map(([dx, dy]) => [
    lat + dy * Math.cos(rot) - dx * Math.sin(rot),
    lng + dx * Math.cos(rot) + dy * Math.sin(rot),
  ]);
};

const formatPeso = (value: number): string =>
  `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const plotPopup = (plot: Plot): React.ReactNode => (
  <div className="text-[10px] leading-relaxed min-w-[140px]">
    <p className="font-bold text-slate-900 text-xs">Lot #{plot.plot_number}</p>
    <p className="text-slate-600 font-semibold">Section {plot.section || '—'}</p>
    <p className="text-slate-600 font-semibold capitalize">
      {plot.lot_kind ? `${plot.lot_kind} lot` : (plot.lot_type || 'lot')}
    </p>
    <p className="text-slate-600 font-semibold">
      {(plot.actual_area_sqm ?? 0).toFixed(2)} sq m
    </p>
    {(plot.ordinance_price ?? plot.price) != null && (
      <p className="font-bold text-emerald-700">{formatPeso(Number(plot.ordinance_price ?? plot.price))}</p>
    )}
  </div>
);

/** Read-only reference image overlay for the mini map. */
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
      [-dLng, -dLat],
      [dLng, -dLat],
      [dLng, dLat],
      [-dLng, dLat],
    ];
    const rad = (rotation * Math.PI) / 180;
    const rotated = corners.map(([dx, dy]) => [
      lat + dx * Math.sin(rad) + dy * Math.cos(rad),
      lng + dx * Math.cos(rad) - dy * Math.sin(rad),
    ] as [number, number]);

    const bounds = L.latLngBounds(rotated);
    const url = image.image_path.startsWith('http')
      ? image.image_path
      : `/storage/${image.image_path}`;
    const overlay = L.imageOverlay(url, bounds, {
      opacity: (image.opacity ?? 50) / 100,
      interactive: false,
    });
    overlay.addTo(map);
    return () => { overlay.remove(); };
  }, [map, image]);
  return null;
}

export interface PlotStack {
  stack_number: number;
  space_number: string;
  status: 'available' | 'reserved' | 'occupied';
  deceased_name?: string | null;
}

interface FitBoundsProps {
  plots: Plot[];
  /** Re-fit whenever this value changes (e.g. selected cemetery map). */
  trigger?: string;
}

const FitBounds = ({ plots, trigger }: FitBoundsProps) => {
  const map = useMap();
  useEffect(() => {
    if (plots.length === 0) return;
    const bounds = L.latLngBounds(
      plots.map((p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number]),
    );
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 21 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: refit on trigger/plots change
  }, [plots, trigger]);
  return null;
};

interface MiniCemeteryMapProps {
  plots: Plot[];
  /** Greyed-out, non-interactive shapes rendered underneath for spatial context. */
  contextPlots?: Plot[];
  selectedPlotId?: string;
  onSelectPlot?: (plotId: string) => void;
  /** Show a small info popup (number, section, kind, price, area) on selectable shapes. */
  infoPopup?: boolean;
  /** Re-fit bounds whenever this key changes (e.g. the chosen cemetery map id). */
  fitTrigger?: string;
  height?: string;
  /** Stack positions for the selected apartment plot (fetched from API). */
  selectedPlotStacks?: PlotStack[];
  /** Called when a stack chip is clicked. */
  onSelectStack?: (stack: PlotStack) => void;
  /** Currently selected stack space number (for highlight). */
  selectedSpaceNumber?: string;
  /** Cemetery ID to fetch reference images for. */
  cemeteryId?: string;
}

export default function MiniCemeteryMap({
  plots,
  contextPlots,
  selectedPlotId,
  onSelectPlot,
  infoPopup,
  fitTrigger,
  height = '280px',
  selectedPlotStacks,
  onSelectStack,
  selectedSpaceNumber,
  cemeteryId,
}: MiniCemeteryMapProps) {
  const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([]);

  useEffect(() => {
    if (!cemeteryId) { setReferenceImages([]); return; }
    let cancelled = false;
    window.axios.get('/api/reference-images', { params: { cemetery_id: cemeteryId } })
      .then((res) => { if (!cancelled) setReferenceImages(res.data?.data ?? []); })
      .catch(() => { if (!cancelled) setReferenceImages([]); });
    return () => { cancelled = true; };
  }, [cemeteryId]);

  const mapPlots = useMemo(() => plots.filter((p) => !INFRA_TYPES.has(p.lot_type || '')), [plots]);

  const ctxPlots = useMemo(
    () => (contextPlots ?? []).filter((p) => !INFRA_TYPES.has(p.lot_type || '')),
    [contextPlots],
  );

  const borderPlots = useMemo(
    () => [...plots, ...(contextPlots ?? [])].filter((p) => p.lot_type === 'border'),
    [plots, contextPlots],
  );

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

  const isApartment = selectedPlot?.lot_view === 'apartment';

  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden relative" style={{ height }}>
      <div className="absolute top-1.5 left-1.5 z-[1000] bg-white/90 backdrop-blur rounded-lg px-2 py-1 text-[9px] font-bold text-slate-600 flex items-center gap-2 shadow-sm">
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: '#00c853' }} /> Available</span>
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: '#ff1744' }} /> Occupied</span>
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: '#f59e0b' }} /> Full</span>
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm border border-slate-400" style={{ background: 'transparent' }} />◇ Ground</span>
        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm text-[6px] flex items-center justify-center font-bold text-slate-600" style={{ background: 'transparent' }}>#</span> Apartment</span>
      </div>
      <MapContainer
        center={selectedPlot ? [selectedPlot.lat || FALLBACK_PLOT_LAT, selectedPlot.lng || FALLBACK_PLOT_LNG] : DEFAULT_MAP_CENTER}
        zoom={DEFAULT_MAP_ZOOM}
        maxZoom={24}
        scrollWheelZoom={true}
        zoomControl={false}
        className="h-full w-full"
        attributionControl={false}
      >
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={24}
          maxNativeZoom={19}
        />

        {referenceImages.filter((img) => img.visible).map((img) => (
          <RefImageOverlay key={img.id} image={img} />
        ))}

        <FitBounds plots={mapPlots} trigger={`${fitTrigger ?? ''}|${selectedPlot ? '' : 'all'}`} />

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

        {/* Context shapes: dimmed, non-interactive, true footprint */}
        {ctxPlots.map((plot) => (
          <Polygon
            key={`ctx-${plot.id}`}
            positions={plotPolygonPositions(plot)}
            pathOptions={{
              color: '#ffffff',
              weight: 1,
              fillColor: statusColor(plot.computed_status),
              fillOpacity: 0.22,
            }}
            interactive={false}
          />
        ))}

        {/* Selectable shapes: polygon footprint */}
        {mapPlots.map((plot) => {
          const isSelected = plot.id === selectedPlotId;
          const color = isSelected ? '#10b981' : statusColor(plot.computed_status);
          return (
            <Polygon
              key={plot.id}
              positions={plotPolygonPositions(plot)}
              pathOptions={{
                color: isSelected ? '#065f46' : '#ffffff',
                weight: isSelected ? 3 : 1.5,
                fillColor: color,
                fillOpacity: isSelected ? 0.95 : 0.8,
              }}
              eventHandlers={
                onSelectPlot
                  ? {
                      click: () => onSelectPlot(plot.id),
                    }
                  : undefined
              }
            >
              {infoPopup ? plotPopup(plot) : null}
              {isSelected && (
                <Tooltip direction="top" offset={[0, -4]} opacity={1} permanent>
                  {plot.plot_number || ''}
                </Tooltip>
              )}
            </Polygon>
          );
        })}

        {/* DivIcon markers for apartment/ground visual distinction */}
        {mapPlots.map((plot) => {
          const lotView = plot.lot_view ?? plot.lot_type;
          const isApt = lotView === 'apartment';
          const isGround = lotView === 'ground';
          if (!isApt && !isGround) return null;

          const isSelected = plot.id === selectedPlotId;
          const color = isSelected ? '#10b981' : statusColor(plot.computed_status);
          const lat = plot.lat || FALLBACK_PLOT_LAT;
          const lng = plot.lng || FALLBACK_PLOT_LNG;

          return (
            <Marker
              key={`icon-${plot.id}`}
              position={[lat, lng]}
              icon={createPlotIcon(plot, color, isSelected)}
              interactive={!!onSelectPlot}
              eventHandlers={
                onSelectPlot
                  ? { click: () => onSelectPlot(plot.id) }
                  : undefined
              }
            />
          );
        })}
      </MapContainer>

      {/* Stack overlay panel for selected apartment plot */}
      {isApartment && selectedPlotStacks && selectedPlotStacks.length > 0 && (
        <div className="absolute bottom-0 left-0 right-0 z-[1000] bg-white/95 backdrop-blur border-t border-slate-200 px-3 py-2">
          <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Stack Positions ({selectedPlotStacks.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {selectedPlotStacks.map((st) => {
              const isAvailable = st.status === 'available';
              const isSelected = selectedSpaceNumber === st.space_number;
              return (
                <button
                  key={st.stack_number}
                  type="button"
                  disabled={!isAvailable && !isSelected}
                  onClick={() => onSelectStack?.(st)}
                  className={`flex items-center gap-1 text-[9px] font-semibold px-2 py-0.5 rounded-full border transition-all ${
                    isSelected
                      ? 'bg-emerald-600 border-emerald-700 text-white ring-2 ring-emerald-300'
                      : isAvailable
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700 cursor-pointer hover:bg-emerald-100 hover:border-emerald-300'
                        : 'bg-rose-50 border-rose-200 text-rose-700 cursor-not-allowed opacity-60'
                  }`}
                >
                  <span className="font-bold">{st.stack_number}</span>
                  <span className={isSelected ? 'text-emerald-200' : 'text-slate-400'}>·</span>
                  <span>{st.space_number}</span>
                  <span>{isAvailable ? (isSelected ? '●' : '✓') : '✗'}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
