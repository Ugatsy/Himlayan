import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { router, usePage } from '@inertiajs/react';
import { motion, AnimatePresence } from 'motion/react';
import { MapContainer, TileLayer, Polygon, Polyline, Marker, Popup, useMap, useMapEvents, ZoomControl } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Navbar } from '@/Components/Engineer/Navbar';
import CadLayoutImportButton, { type CadImportResult } from '@/Components/Engineer/CadLayoutImportButton';
import WorkspaceModeControls from '@/Components/Engineer/WorkspaceModeControls';
import LayerVisibilityPanel from '@/Components/Engineer/LayerVisibilityPanel';
import EditableLayerPanel from '@/Components/Engineer/EditableLayerPanel';
import PropertyInspector from '@/Components/Engineer/PropertyInspector';
import { useWorkspaceState } from '@/hooks/useWorkspaceState';
import type { WorkspaceMode, PlacementTool, EditableLayer } from '@/types/workspace';
import { defaultProjectContext, projectCadLayout, type CadBox } from '@/lib/parseCadLayout';
import { Plot } from '@/types';
import type { AuthUser } from '@/types/inertia';
import type { EngineerToolKey, FeaturesConfig } from '@/types';
import {
  DEFAULT_CEMETERY_ID,
  DEFAULT_MAP_CENTER,
  DEFAULT_HIMLAYAN_POLYGON,
  FALLBACK_PLOT_LAT,
  FALLBACK_PLOT_LNG,
  FLY_DURATION_SECONDS,
  PLOT_NUMBER_BASE,
  MIN_BORDER_PLOTS,
  MIN_POLYGON_POINTS,
  DEFAULT_MAP_ZOOM,
  PATH_SNAP_THRESHOLD,
} from '@/constants/geo';
import {
  Wrench,
  Save,
  ArrowRight,
  ArrowLeft,
  Layers,
  Compass,
  CheckCircle2,
  Globe,
  Sliders,
  MapPin,
  X,
  Edit3,
  RefreshCw,
  Search,
  Plus,
  Building2,
  ChevronUp,
  ChevronDown,
  User,
  Copy,
  Trash2,
  Settings,
  RotateCw,
  Pencil,
  Clock,
  LogOut,
  Check,
  DoorOpen,
  Share2,
  Unlink,
  Upload,
  Loader2,
  Camera,
  Lock,
  Unlock,
} from 'lucide-react';

// Fix Leaflet icon URLs
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Business rule: maximum number of deceased-name stacks per apartment lot
const MAX_STACKS = 5;

const MapResizer: React.FC = () => {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize();
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 300);
    return () => clearTimeout(timer);
  }, [map]);
  return null;
};

// Constrains the map view (min zoom + max pan bounds) to the active cemetery
// premises so the engineer cannot roam or place assets outside the boundary.
const MapViewConstraints: React.FC<{
  activeCemeteryId: string;
  polygonCoords: [number, number][];
  plots: Plot[];
  fallbackCenter: [number, number];
}> = ({ activeCemeteryId, polygonCoords, plots, fallbackCenter }) => {
  const map = useMap();

  useEffect(() => {
    map.setMinZoom(19);
    map.options.maxBoundsViscosity = 0.8;

    const activeBorders = plots.filter((p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);
    const coords =
      activeBorders.length >= MIN_BORDER_PLOTS
        ? sortBorderPlotsByPlacement(activeBorders).map((p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number])
        : polygonCoords.length >= MIN_POLYGON_POINTS
          ? polygonCoords
          : [];

    if (coords.length >= 3) {
      map.setMaxBounds(L.latLngBounds(coords).pad(0.1));
    } else {
      map.setMaxBounds(L.latLngBounds(
        [fallbackCenter[0] - 0.005, fallbackCenter[1] - 0.005],
        [fallbackCenter[0] + 0.005, fallbackCenter[1] + 0.005]
      ));
    }
  }, [map, activeCemeteryId, polygonCoords, plots]);

  useEffect(() => {
    if (map.getZoom() <= 19) {
      map.dragging.disable();
    } else {
      map.dragging.enable();
    }
    const onZoom = () => {
      if (map.getZoom() <= 19) {
        map.dragging.disable();
      } else {
        map.dragging.enable();
      }
    };
    map.on('zoomend', onZoom);
    return () => { map.off('zoomend', onZoom); };
  }, [map]);

  return null;
};

// Helper component for the add-cemetery mini map interactions
const MiniMapEventsController: React.FC<{
  center: [number, number];
  isLocked: boolean;
  onCoordsChange: (coords: [number, number]) => void;
  onZoomChange?: (zoom: number) => void;
}> = ({ center, isLocked, onCoordsChange, onZoomChange }) => {
  const map = useMap();

  useEffect(() => {
    if (center) {
      map.setView(center, map.getZoom(), { animate: true });
    }
  }, [center, map]);

  useMapEvents({
    dragend: () => {
      if (!isLocked) {
        const c = map.getCenter();
        onCoordsChange([c.lat, c.lng]);
      }
    },
    click: (e) => {
      if (!isLocked) {
        onCoordsChange([e.latlng.lat, e.latlng.lng]);
        map.panTo(e.latlng);
      }
    },
    zoomend: () => {
      if (onZoomChange) onZoomChange(map.getZoom());
    },
  });

  return null;
};

// Renders the imported CAD boxes as map polygons, centered on the tentative cemetery location.
const CadPreviewBoxes: React.FC<{
  boxes: CadBox[];
  anchorLat: number;
  anchorLng: number;
}> = ({ boxes, anchorLat, anchorLng }) => {
  const projected = projectCadLayout(boxes, defaultProjectContext(anchorLat, anchorLng, 1));
  return (
    <>
      {projected.map((p, idx) => {
        if (!p.width || !p.height) return null;
        const dx = (p.width / 2) * 0.0000035;
        const dy = (p.height / 2) * 0.0000035;
        const rot = (p.rotation * Math.PI) / 180;
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        const local = [
          [-dx, -dy],
          [dx, -dy],
          [dx, dy],
          [-dx, dy],
        ] as const;
        const corners: [number, number][] = local.map(([lx, ly]) => {
          const rotatedLat = -ly * c + lx * s;
          const rotatedLng = lx * c + ly * s;
          return [p.lat + rotatedLat, p.lng + rotatedLng] as [number, number];
        });
        return (
          <Polygon
            key={idx}
            positions={corners}
            pathOptions={{ color: '#10b981', weight: 1.5, fillColor: '#10b981', fillOpacity: 0.28 }}
          />
        );
      })}
    </>
  );
};

const useMapZoom = (map: L.Map | null) => {
  const [zoom, setZoom] = useState(map ? map.getZoom() : 16);
  useEffect(() => {
    if (!map) return;
    setZoom(map.getZoom());
    const onZoom = () => setZoom(map.getZoom());
    map.on('zoom', onZoom);
    return () => { map.off('zoom', onZoom); }
  }, [map]);
  return zoom;
};

// Bottom-right lat/lng readout (black box, green text) shown to the left of the zoom control.
const MapCoordsReadout: React.FC = () => {
  const map = useMap();
  const [coords, setCoords] = useState<[number, number]>([map.getCenter().lat, map.getCenter().lng]);
  const [zoom, setZoom] = useState(map.getZoom());
  const hoveringRef = useRef(false);

  useEffect(() => {
    const syncCenter = () => {
      if (!hoveringRef.current) {
        const c = map.getCenter();
        setCoords([c.lat, c.lng]);
      }
    };
    const onMove = (e: L.LeafletMouseEvent) => {
      hoveringRef.current = true;
      setCoords([e.latlng.lat, e.latlng.lng]);
    };
    const onOut = () => {
      hoveringRef.current = false;
      syncCenter();
    };
    const onZoom = () => setZoom(map.getZoom());
    map.on('mousemove', onMove);
    map.on('mouseout', onOut);
    map.on('moveend', syncCenter);
    map.on('zoomend', onZoom);
    return () => {
      map.off('mousemove', onMove);
      map.off('mouseout', onOut);
      map.off('moveend', syncCenter);
      map.off('zoomend', onZoom);
    };
  }, [map]);

  return (
    <div className="absolute z-[1000] bottom-6 right-12 px-3 py-1.5 rounded-full bg-black text-emerald-400 text-[11px] font-mono font-bold border border-emerald-900/60 shadow-lg pointer-events-none select-none whitespace-nowrap">
      <span className="text-emerald-500/80">Lat:</span> {coords[0].toFixed(5)}
      <span className="text-emerald-500/80 ml-2">Lng:</span> {coords[1].toFixed(5)}
      <span className="text-emerald-500/80 ml-2">Zoom:</span> {zoom}
    </div>
  );
};

// Helper: point-in-polygon algorithm for cemetery boundary check
const isPointInPolygon = (point: [number, number], polygon: [number, number][]): boolean => {
  if (!polygon || polygon.length < 3) return true;
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0], yi = polygon[i][1];
    const xj = polygon[j][0], yj = polygon[j][1];
    const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
};

// Helper: extract the sequential numeric suffix from a border plot number (e.g. "E-3" -> 3)
const getBorderSeqNumber = (plot: Plot): number => {
  const m = /-(\d+)$/.exec(plot.plot_number || '');
  return m ? parseInt(m[1], 10) : 0;
};

// Helper: compute the active boundary polygon (from placed border nodes, falling back to drawn boundary coords)
const getActiveBoundaryPolygon = (
  plots: Plot[],
  activeCemeteryId: string,
  polygonCoords: [number, number][]
): [number, number][] => {
  const activeBorders = plots.filter((p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);
  if (activeBorders.length >= MIN_BORDER_PLOTS) {
    return sortBorderPlotsByPlacement(activeBorders).map((p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number]);
  }
  if (activeBorders.length === 0 && polygonCoords.length >= MIN_POLYGON_POINTS) {
    return polygonCoords;
  }
  return [];
};

// Helper: order border plots by their sequential placement number (placement order)
const sortBorderPlotsByPlacement = (borderPlots: Plot[]): Plot[] => {
  return [...borderPlots].sort((a, b) => getBorderSeqNumber(a) - getBorderSeqNumber(b));
};

// Helper: compute the boundary polygon as it would be if a given border node moved to `proposed`
const getProposedBoundaryPolygon = (
  plots: Plot[],
  activeCemeteryId: string,
  movedBorderId: string,
  proposed: [number, number]
): [number, number][] => {
  const activeBorders = plots.filter((p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);
  if (activeBorders.length < MIN_BORDER_PLOTS) return [];
  return sortBorderPlotsByPlacement(activeBorders).map((p) =>
    p.id === movedBorderId ? proposed : ([p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number])
  );
};

// Helper: compute the next sequential border number for a cemetery
const nextBorderNumber = (plots: Plot[], cemeteryId: string): number => {
  const borders = plots.filter(
    (p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === cemeteryId
  );
  const max = borders.reduce((m, p) => Math.max(m, getBorderSeqNumber(p)), 0);
  return max + 1;
};

// Helper: parse deceased occupant names array from plot object or notes
const getPlotDeceasedNames = (plot: Plot): string[] => {
  if (plot.deceased_names && Array.isArray(plot.deceased_names) && plot.deceased_names.length > 0) {
    return plot.deceased_names;
  }
  if (plot.notes) {
    try {
      const parsed = JSON.parse(plot.notes);
      if (parsed && Array.isArray(parsed.deceased_names) && parsed.deceased_names.length > 0) {
        return parsed.deceased_names;
      }
    } catch {
      // not json
    }
  }
  return Array(plot.capacity || 1).fill('');
};

// Helper: extract raw user notes from plot notes JSON, or return plot notes as-is if not JSON
const getPlotUserNotes = (notes: string | undefined): string => {
  if (!notes) return '';
  try {
    const parsed = JSON.parse(notes);
    if (parsed && typeof parsed === 'object') {
      if ('user_notes' in parsed) {
        return parsed.user_notes || '';
      }
    }
  } catch {
    // not json
  }
  return notes;
};

// Helper: default (max) plot footprint per lot type when placing a new asset.
const defaultPlotSize = (lotType: Plot['lot_type']): { w: number; h: number } => {
  if (lotType === 'single') return { w: 14, h: 18 };
  if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') return { w: 12, h: 12 };
  if (lotType === 'block') return { w: 60, h: 40 };
  return { w: 18, h: 24 };
};

// Helper: compute zoom-clamped screen dimensions so plots and nodes never get oversized when zooming in
const calcPlotDimensions = (plot: Plot, zoomLevel: number) => {
  const { lot_type: lotType, width, height } = plot;

  // Blocks are real large rectangular assets, so they must track the map's
  // geographic scale (2x per zoom level) to keep their footprint consistent
  // when zooming in/out. Smaller plot markers use a gentler 1.22x clamp so
  // they never blow up at high zoom while still being readable.
  const scale = lotType === 'block'
    ? Math.pow(2, zoomLevel - 16)
    : Math.pow(1.22, Math.max(0, zoomLevel - 16));

  const baseW = width || (lotType === 'single' ? 14 : lotType === 'path' || lotType === 'border' || lotType === 'entrance' ? 12 : lotType === 'block' ? 60 : 18);
  const baseH = height || (lotType === 'single' ? 18 : lotType === 'path' || lotType === 'border' || lotType === 'entrance' ? 12 : lotType === 'block' ? 40 : 24);

  let w = baseW * scale;
  let h = baseH * scale;

  // Keep path, border, and entrance nodes compact while plots can expand without limits
  if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') {
    w = Math.min(w, 20);
    h = Math.min(h, 20);
  }

  return { w, h, scale, baseW, baseH };
};

// Block Border Colors sequence (Yellow, Blue, Green, Purple, Orange, Pink, Cyan, Red)
const BLOCK_COLORS = [
  '#facc15', // 1. Yellow
  '#3b82f6', // 2. Blue
  '#22c55e', // 3. Green
  '#a855f7', // 4. Purple
  '#f97316', // 5. Orange
  '#ec4899', // 6. Pink
  '#06b6d4', // 7. Cyan
  '#ef4444', // 8. Red
];

// Helper: check if a (lat, lng) point falls inside a block box plot
const isPointInBlockBox = (lat: number, lng: number, blockPlot: Plot, mapInstance?: L.Map | null, zoomLevel: number = 16): boolean => {
  if (!blockPlot.lat || !blockPlot.lng) return false;
  // Blocks track the map's geographic scale (2x per zoom level), mirroring calcPlotDimensions.
  const blockScale = Math.pow(2, zoomLevel - 16);
  if (mapInstance) {
    try {
      const pt = mapInstance.latLngToContainerPoint([lat, lng]);
      const blockPt = mapInstance.latLngToContainerPoint([blockPlot.lat, blockPlot.lng]);
      const wPx = (blockPlot.width || 60) * blockScale;
      const hPx = (blockPlot.height || 40) * blockScale;
      return Math.abs(pt.x - blockPt.x) <= wPx / 2 && Math.abs(pt.y - blockPt.y) <= hPx / 2;
    } catch {
      // fallback to lat/lng math
    }
  }
  const w = (blockPlot.width || 60) * blockScale;
  const h = (blockPlot.height || 40) * blockScale;
  const halfLat = (h / 2) * 0.0000035;
  const halfLng = (w / 2) * 0.0000035;
  return Math.abs(lat - blockPlot.lat) <= halfLat && Math.abs(lng - blockPlot.lng) <= halfLng;
};

const PlotEditorOverlay: React.FC<{ 
  plot: Plot, 
  map: L.Map | null, 
  onUpdate: (id: string, updates: Partial<Plot>) => void,
  zoomLevel: number,
  onDelete?: (plot: Plot) => void,
  ignoreMapClickRef?: React.MutableRefObject<boolean>,
  hideControls?: boolean,
  marker?: L.Marker | null,
  activeGisTool?: string,
  editorDragRef?: React.MutableRefObject<boolean>
}> = ({ plot, map, onUpdate, zoomLevel, onDelete, ignoreMapClickRef, hideControls = false, marker = null, activeGisTool, editorDragRef }) => {
  const [pos, setPos] = useState({ x: -9999, y: -9999 });
  const isDragActiveRef = useRef(false);

  useEffect(() => {
    if (!map) return;

    let targetMarker: L.Marker | null = marker;

    const findMarker = () => {
      if (targetMarker) return targetMarker;
      map.eachLayer((layer) => {
        if (layer instanceof L.Marker && (layer as any).plotId === plot.id) {
          targetMarker = layer as L.Marker;
        }
      });
      return targetMarker;
    };

    const updatePos = () => {
      const activeMarker = findMarker();
      const latlng = activeMarker ? activeMarker.getLatLng() : L.latLng(plot.lat || 0, plot.lng || 0);
      const pt = map.latLngToContainerPoint(latlng);
      setPos({ x: pt.x, y: pt.y });
    };

    updatePos();

    map.on('zoom move zoomend moveend', updatePos);

    const activeMarker = findMarker();
    if (activeMarker) {
      activeMarker.on('drag', updatePos);
      activeMarker.on('dragend', updatePos);
    } else {
      const timer = setTimeout(() => {
        const m = findMarker();
        if (m) {
          m.on('drag', updatePos);
          m.on('dragend', updatePos);
          updatePos();
        }
      }, 50);
      return () => {
        clearTimeout(timer);
        map.off('zoom move zoomend moveend', updatePos);
        if (targetMarker) {
          (targetMarker as L.Marker).off('drag', updatePos);
          (targetMarker as L.Marker).off('dragend', updatePos);
        }
      };
    }

    return () => {
      map.off('zoom move zoomend moveend', updatePos);
      if (targetMarker) {
        (targetMarker as L.Marker).off('drag', updatePos);
        (targetMarker as L.Marker).off('dragend', updatePos);
      }
    };
  }, [map, plot.id, plot.lat, plot.lng]);

  if (!map) return null;

  const { w, h, scale, baseW, baseH } = calcPlotDimensions(plot, zoomLevel);
  const r = plot.rotation || 0;
  const isNode = plot.lot_type === 'path' || plot.lot_type === 'border' || plot.lot_type === 'entrance';

  const handleMouseEnter = () => {
    if (map && map.dragging) {
      map.dragging.disable();
    }
  };

  const handleMouseLeave = () => {
    // Do not re-enable map dragging mid-drag: the small resize/rotate handles
    // trigger mouseleave as soon as the cursor moves off them, which would let
    // the map pan under a resize and make the box jump off-screen.
    if (map && map.dragging && !isDragActiveRef.current) {
      map.dragging.enable();
    }
  };

  const startDrag = (e: React.MouseEvent, type: 'resize' | 'rotate', corner?: string) => {
    e.stopPropagation();
    e.preventDefault();

    isDragActiveRef.current = true;
    if (editorDragRef) {
      editorDragRef.current = true;
    }

    if (map && map.dragging) {
      map.dragging.disable();
    }

    const startX = e.clientX;
    const startY = e.clientY;
    const startBaseW = baseW;
    const startBaseH = baseH;
    const startR = r;

    // Use getBoundingClientRect to calculate true centers
    const rect = map.getContainer().getBoundingClientRect();
    const centerX = rect.left + pos.x;
    const centerY = rect.top + pos.y;

    let finalW = startBaseW;
    let finalH = startBaseH;
    let finalR = startR;
    let finalLat = plot.lat ?? FALLBACK_PLOT_LAT;
    let finalLng = plot.lng ?? FALLBACK_PLOT_LNG;

    const onMove = (me: MouseEvent) => {
      me.stopPropagation();
      me.preventDefault();

      if (type === 'resize') {
        const dx = me.clientX - startX;
        const dy = me.clientY - startY;

        const rad = startR * Math.PI / 180;
        const cos = Math.cos(-rad);
        const sin = Math.sin(-rad);

        const rotDx = dx * cos - dy * sin;
        const rotDy = dx * sin + dy * cos;

        const baseDx = rotDx / scale;
        const baseDy = rotDy / scale;

        let signX = 0;
        let signY = 0;

        if (corner === 'se') { signX = 1; signY = 1; }
        else if (corner === 'sw') { signX = -1; signY = 1; }
        else if (corner === 'ne') { signX = 1; signY = -1; }
        else if (corner === 'nw') { signX = -1; signY = -1; }
        else if (corner === 'n') { signY = -1; }
        else if (corner === 's') { signY = 1; }
        else if (corner === 'w') { signX = -1; }
        else if (corner === 'e') { signX = 1; }

        finalW = Math.max(10, startBaseW + signX * baseDx);
        finalH = Math.max(10, startBaseH + signY * baseDy);

        // Cap resized plots at the default placement footprint for their lot type.
        const { w: maxW, h: maxH } = defaultPlotSize(plot.lot_type);
        finalW = Math.min(finalW, maxW);
        finalH = Math.min(finalH, maxH);

        // Anchor the opposite edge: shift the center by half the actual screen change,
        // along the dragged edge direction (compensating for plot rotation).
        const actW = finalW - startBaseW;
        const actH = finalH - startBaseH;
        const lx = (signX * actW * scale) / 2;
        const ly = (signY * actH * scale) / 2;

        const shiftX = lx * Math.cos(rad) - ly * Math.sin(rad);
        const shiftY = lx * Math.sin(rad) + ly * Math.cos(rad);

        const newCenter = map.containerPointToLatLng(L.point(pos.x + shiftX, pos.y + shiftY));
        finalLat = newCenter.lat;
        finalLng = newCenter.lng;

        onUpdate(plot.id, { width: finalW, height: finalH, lat: finalLat, lng: finalLng });
      } else if (type === 'rotate') {
        const angle = Math.atan2(me.clientY - centerY, me.clientX - centerX);
        const startAngle = Math.atan2(startY - centerY, startX - centerX);
        const delta = (angle - startAngle) * 180 / Math.PI;
        finalR = startR + delta;

        onUpdate(plot.id, { rotation: finalR });
      }
    };

    const onUp = (ue?: MouseEvent) => {
      if (ue) {
        ue.stopPropagation();
        ue.preventDefault();
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);

      isDragActiveRef.current = false;
      if (editorDragRef) {
        editorDragRef.current = false;
      }

      if (map && map.dragging) {
        map.dragging.enable();
      }

      if (type === 'resize') {
         onUpdate(plot.id, { width: finalW, height: finalH, lat: finalLat, lng: finalLng, _isFinal: true } as any);
      } else {
         onUpdate(plot.id, { rotation: finalR, _isFinal: true } as any);
      }
    };
    
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div 
      style={{
        position: 'absolute',
        left: pos.x,
        top: pos.y,
        width: 0,
        height: 0,
        zIndex: 9999,
        pointerEvents: 'none'
      }}
    >
      <div 
        style={{
          position: 'absolute',
          left: -w/2,
          top: -h/2,
          width: w,
          height: h,
          transform: `rotate(${r}deg)`,
          border: '1.5px solid #8b5cf6',
          pointerEvents: 'none'
        }}
      >
        {/* Resize Handles */}
        {!hideControls && !isNode && ['nw', 'ne', 'sw', 'se'].map(corner => (
          <div
            key={corner}
            onMouseDown={(e) => startDrag(e, 'resize', corner)}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            style={{
              position: 'absolute',
              width: 16,
              height: 16,
              backgroundColor: 'white',
              border: '2px solid #8b5cf6',
              borderRadius: '50%',
              pointerEvents: 'auto',
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(139,92,246,0.4)',
              ...(corner === 'nw' ? { top: -8, left: -8 } : {}),
              ...(corner === 'ne' ? { top: -8, right: -8 } : {}),
              ...(corner === 'sw' ? { bottom: -8, left: -8 } : {}),
              ...(corner === 'se' ? { bottom: -8, right: -8 } : {}),
            }}
          />
        ))}
        {/* Mid-point width/height handles */}
        {!hideControls && !isNode && (
          <>
            <div onMouseDown={(e) => startDrag(e, 'resize', 'n')} onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} style={{ position: 'absolute', top: -8, left: '50%', transform: 'translateX(-50%)', width: 16, height: 8, backgroundColor: 'white', border: '2px solid #8b5cf6', borderRadius: '4px', pointerEvents: 'auto', cursor: 'pointer', boxShadow: '0 2px 6px rgba(139,92,246,0.4)' }} />
            <div onMouseDown={(e) => startDrag(e, 'resize', 's')} onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} style={{ position: 'absolute', bottom: -8, left: '50%', transform: 'translateX(-50%)', width: 16, height: 8, backgroundColor: 'white', border: '2px solid #8b5cf6', borderRadius: '4px', pointerEvents: 'auto', cursor: 'pointer', boxShadow: '0 2px 6px rgba(139,92,246,0.4)' }} />
            <div onMouseDown={(e) => startDrag(e, 'resize', 'w')} onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} style={{ position: 'absolute', left: -8, top: '50%', transform: 'translateY(-50%)', width: 8, height: 16, backgroundColor: 'white', border: '2px solid #8b5cf6', borderRadius: '4px', pointerEvents: 'auto', cursor: 'pointer', boxShadow: '0 2px 6px rgba(139,92,246,0.4)' }} />
            <div onMouseDown={(e) => startDrag(e, 'resize', 'e')} onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} style={{ position: 'absolute', right: -8, top: '50%', transform: 'translateY(-50%)', width: 8, height: 16, backgroundColor: 'white', border: '2px solid #8b5cf6', borderRadius: '4px', pointerEvents: 'auto', cursor: 'pointer', boxShadow: '0 2px 6px rgba(139,92,246,0.4)' }} />
          </>
        )}
        
        {/* Rotate Handle */}
        {!hideControls && (
          <div 
            onMouseDown={(e) => startDrag(e, 'rotate')}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            style={{
              position: 'absolute',
              bottom: -32,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 24,
              height: 24,
              backgroundColor: 'white',
              border: '1.5px solid #cbd5e1',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'auto',
              cursor: 'grab',
              boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
            }}
            title="Rotate Lot"
          >
            <RotateCw size={14} className="text-slate-700" />
          </div>
        )}

        {/* Delete Handle - Centered at Top */}
        {!hideControls && onDelete && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              if (ignoreMapClickRef) ignoreMapClickRef.current = true;
              onDelete(plot);
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              if (ignoreMapClickRef) ignoreMapClickRef.current = true;
            }}
            onMouseUp={(e) => {
              e.stopPropagation();
              if (ignoreMapClickRef) ignoreMapClickRef.current = true;
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (ignoreMapClickRef) ignoreMapClickRef.current = true;
            }}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            style={{
              position: 'absolute',
              top: -32,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 26,
              height: 26,
              backgroundColor: '#ef4444',
              color: 'white',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'auto',
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(0,0,0,0.3)',
              zIndex: 10000
            }}
            title="Delete Lot"
          >
            <Trash2 size={13} className="text-white" />
          </div>
        )}
      </div>
    </div>
  );
};

const MultiSelectOverlay: React.FC<{
  plots: Plot[];
  map: L.Map | null;
  zoomLevel: number;
  ignoreMapClickRef?: React.MutableRefObject<boolean>;
  onDelete: () => void;
  onUpdate: (id: string, updates: any) => void;
  editorDragRef?: React.MutableRefObject<boolean>;
}> = ({ plots, map, zoomLevel, ignoreMapClickRef, onDelete, onUpdate, editorDragRef }) => {
  const isRotatingRef = useRef(false);
  const rotationRef = useRef(0);
  const baseBoundsRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  const selectionKey = plots.map((p) => p.id).sort().join('|');

  useEffect(() => {
    isRotatingRef.current = false;
    rotationRef.current = 0;
    baseBoundsRef.current = null;
  }, [selectionKey]);

  if (!map || plots.length < 2) return null;

  const PAD = 6;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  plots.forEach((p) => {
    const pt = map.latLngToContainerPoint(L.latLng(p.lat || 0, p.lng || 0));
    const { w, h } = calcPlotDimensions(p, zoomLevel);
    const rad = ((p.rotation || 0) * Math.PI) / 180;
    const hx = (w * Math.abs(Math.cos(rad)) + h * Math.abs(Math.sin(rad))) / 2 + PAD;
    const hy = (w * Math.abs(Math.sin(rad)) + h * Math.abs(Math.cos(rad))) / 2 + PAD;
    if (pt.x - hx < minX) minX = pt.x - hx;
    if (pt.x + hx > maxX) maxX = pt.x + hx;
    if (pt.y - hy < minY) minY = pt.y - hy;
    if (pt.y + hy > maxY) maxY = pt.y + hy;
  });

  const cur = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };

  if (!isRotatingRef.current) {
    baseBoundsRef.current = cur;
  }
  const base = baseBoundsRef.current || cur;
  const rot = isRotatingRef.current ? rotationRef.current : 0;
  const cx = base.x + base.w / 2;
  const cy = base.y + base.h / 2;

  // Anchor buttons to the frozen bounds so they do not drift with rotation,
  // then rotate their anchor points around the box center by the same angle
  // so the buttons follow the box as it spins.
  const btnCx = base.x + base.w / 2;
  const rotateBtnTop = base.y + base.h;
  const deleteBtnTop = base.y;

  const rotatePointAround = (px: number, py: number, angleDeg: number) => {
    const rad = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = px - cx;
    const dy = py - cy;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  };

  const rotateBtnPos = rotatePointAround(btnCx, rotateBtnTop, rot);
  const deleteBtnPos = rotatePointAround(btnCx, deleteBtnTop, rot);

  const anchorId = plots[0].id;

  const handleMouseEnter = () => {
    if (map && map.dragging) map.dragging.disable();
  };

  const handleMouseLeave = () => {
    if (map && map.dragging && !isRotatingRef.current) map.dragging.enable();
  };

  const startRotate = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    if (map && map.dragging) map.dragging.disable();

    isRotatingRef.current = true;
    if (editorDragRef) {
      editorDragRef.current = true;
    }
    rotationRef.current = 0;
    baseBoundsRef.current = cur;

    const rect = map.getContainer().getBoundingClientRect();
    const centerX = rect.left + cx;
    const centerY = rect.top + cy;
    const startX = e.clientX;
    const startY = e.clientY;
    const startR = plots[0].rotation || 0;
    let currentRotation = startR;

    const onMove = (me: MouseEvent) => {
      me.stopPropagation();
      me.preventDefault();
      const angle = Math.atan2(me.clientY - centerY, me.clientX - centerX);
      const startAngle = Math.atan2(startY - centerY, startX - centerX);
      const delta = (angle - startAngle) * 180 / Math.PI;
      currentRotation = startR + delta;
      rotationRef.current = delta;
      onUpdate(anchorId, { rotation: currentRotation });
    };

    const onUp = (ue?: MouseEvent) => {
      if (ue) {
        ue.stopPropagation();
        ue.preventDefault();
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (map && map.dragging) map.dragging.enable();
      isRotatingRef.current = false;
      if (editorDragRef) {
        editorDragRef.current = false;
      }
      rotationRef.current = 0;
      onUpdate(anchorId, { rotation: currentRotation, _isFinal: true });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div className="multi-select-overlay" style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, zIndex: 9998, pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          left: cx,
          top: cy,
          width: base.w,
          height: base.h,
          transform: `translate(-50%, -50%) rotate(${rot}deg)`,
          transformOrigin: 'center',
          border: '2px dashed #8b5cf6',
          backgroundColor: 'rgba(139, 92, 246, 0.08)',
          borderRadius: 4,
          pointerEvents: 'none',
        }}
      />

      <div
        onMouseDown={startRotate}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        style={{
          position: 'absolute',
          left: rotateBtnPos.x,
          top: rotateBtnPos.y,
          transform: 'translate(-50%, -50%)',
          width: 28,
          height: 28,
          backgroundColor: 'white',
          border: '2px solid #8b5cf6',
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'auto',
          cursor: 'grab',
          boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
        }}
        title="Rotate selection"
      >
        <RotateCw size={15} className="text-violet-700" />
      </div>

      <div
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          if (ignoreMapClickRef) ignoreMapClickRef.current = true;
          onDelete();
        }}
        onMouseDown={(e) => {
          e.stopPropagation();
          if (ignoreMapClickRef) ignoreMapClickRef.current = true;
        }}
        onMouseUp={(e) => {
          e.stopPropagation();
          if (ignoreMapClickRef) ignoreMapClickRef.current = true;
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (ignoreMapClickRef) ignoreMapClickRef.current = true;
        }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        style={{
          position: 'absolute',
          left: deleteBtnPos.x,
          top: deleteBtnPos.y,
          transform: 'translate(-50%, -50%)',
          width: 30,
          height: 30,
          backgroundColor: '#ef4444',
          color: 'white',
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'auto',
          cursor: 'pointer',
          boxShadow: '0 2px 6px rgba(0,0,0,0.3)',
          zIndex: 10001,
        }}
        title="Delete selection"
      >
        <Trash2 size={15} className="text-white" />
      </div>
    </div>
  );
};

const iconCache = new Map<string, L.DivIcon>();

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const createPlotIcon = (
  plot: Plot,
  isSelected?: boolean,
  zoomLevel: number = 16,
  isEntrance?: boolean,
  showAvailable: boolean = true,
  showReserved: boolean = true,
  showOccupied: boolean = true
) => {
  const { id, status, lot_type: lotType, rotation, color: customColor, capacity } = plot;
  const key = `${id}_${status}_${lotType}_${plot.width}_${plot.height}_${rotation}_${customColor || ''}_${isSelected ? 1 : 0}_${zoomLevel}_${capacity}_${isEntrance ? 1 : 0}_${showAvailable ? 1 : 0}_${showReserved ? 1 : 0}_${showOccupied ? 1 : 0}`;
  if (iconCache.has(key)) {
    return iconCache.get(key)!;
  }
  if (iconCache.size > 2000) {
    iconCache.clear();
  }

  let color = customColor || (showAvailable ? '#00c853' : '#94a3b8'); // available (green) or neutral gray
  if (status === 'reserved' && showReserved) color = '#f59e0b'; // reserved (amber)
  if ((status === 'occupied' || status === 'full') && showOccupied) color = '#ff1744'; // occupied (red)

  const activeStyle = isSelected
    ? 'outline: 2px solid #3b82f6; z-index: 1000;'
    : '';

  const { w, h } = calcPlotDimensions(plot, zoomLevel);
  const r = rotation || 0;

  const styleStr = `width: ${w}px; height: ${h}px; transform: rotate(${r}deg); ${activeStyle}`;

  let icon: L.DivIcon;
  if (lotType === 'entrance' || (lotType === 'path' && isEntrance)) {
    const entW = Math.max(w, 24);
    const entH = Math.max(h, 24);
    const entStyle = `width: ${entW}px; height: ${entH}px; transform: rotate(${r}deg); ${activeStyle}`;
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: #0d9488; border-radius: 50%; border: 2.5px solid #f59e0b; box-shadow: 0 0 10px #f59e0b, 0 0 5px #0d9488; cursor: pointer; display: flex; align-items: center; justify-content: center; ${entStyle}" title="${escapeHtml(plot.name || 'Main Entrance Node')}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14"/>
          <path d="M2 20h20"/>
          <path d="M14 12v.01"/>
        </svg>
      </div>`,
      iconSize: [entW, entH],
      iconAnchor: [entW / 2, entH / 2],
    });
  } else if (lotType === 'path') {
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: #14b8a6; border-radius: 50%; border: 2.5px solid #0f766e; box-shadow: 0 0 8px #14b8a6; cursor: pointer; ${styleStr}"></div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  } else if (lotType === 'block') {
    const blockColor = customColor || '#facc15';
    const fontSize = Math.max(12, Math.min(Math.floor(w / 4), 26));
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker custom-block-marker',
      html: `<div style="background-color: ${blockColor}24; border: 2.5px dashed ${blockColor}; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: ${fontSize}px; color: #9ca3af; letter-spacing: 0.08em; text-transform: uppercase; user-select: none; pointer-events: auto; cursor: pointer; ${styleStr}" title="${escapeHtml(plot.plot_number || 'Block')}">
        <span style="opacity: 0.75; font-family: sans-serif;">${plot.plot_number || 'A-1'}</span>
      </div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  } else if (lotType === 'border') {
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: #10b981; border-radius: 50%; border: 2.5px solid #047857; box-shadow: 0 0 8px #10b981; cursor: pointer; ${styleStr}"></div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  } else if (!lotType || lotType === 'single') {
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 2px; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}"></div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  } else if (lotType === 'apartment') {
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 3px; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 10px; color: white; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}">${capacity || 2}</div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  } else if (lotType === 'family') {
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 3px; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}"><div style="width: 6px; height: 6px; border: 1.5px solid white; transform: rotate(45deg);"></div></div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  } else {
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: ${color}; border-radius: 50%; border: 2px solid white; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}"></div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  }

  iconCache.set(key, icon);
  return icon;
};

type TileProvider = 'osm' | 'satellite' | 'topo';

const TILE_URLS: Record<TileProvider, { url: string; attribution: string; name: string; maxNativeZoom: number }> = {
  osm: {
    name: 'OpenStreetMap Standard',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxNativeZoom: 19,
  },
  satellite: {
    name: 'Esri World Imagery (Satellite)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
    maxNativeZoom: 17,
  },
  topo: {
    name: 'OpenTopoMap',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, <a href="http://viewfinderpanoramas.org">SRTM</a> | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a>',
    maxNativeZoom: 17,
  },
};

const MapEventsCapture: React.FC<{
  setMapInstance: (map: L.Map) => void;
  onMapClick: (latlng: L.LatLng) => void;
  onDropTool: (tool: 'standard' | 'apartment' | 'ground' | 'block' | 'entrance' | 'point' | 'border', latlng: L.LatLng) => void;
  onAddPlot?: (tool: 'standard' | 'apartment' | 'ground' | 'block' | 'entrance' | 'point' | 'border', latlng: L.LatLng, customW?: number, customH?: number) => void;
  activeGisTool: string;
  setActiveGisTool?: (tool: 'standard' | 'apartment' | 'ground' | 'block' | 'entrance' | 'point' | 'border' | 'select' | 'pan' | 'fill') => void;
  plots: Plot[];
  onPlotsSelected: (selected: Plot[], isAppend?: boolean) => void;
  ignoreMapClickRef: React.MutableRefObject<boolean>;
}> = ({ setMapInstance, onMapClick, onDropTool, onAddPlot, activeGisTool, setActiveGisTool, plots, onPlotsSelected, ignoreMapClickRef }) => {
  const map = useMap();
  
  useEffect(() => {
    setMapInstance(map);
  }, [map, setMapInstance]);

  // Drag and drop support directly on Leaflet map container to prevent event absorption
  useEffect(() => {
    if (!map) return;
    const container = map.getContainer();

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const handleDomDrop = (e: DragEvent) => {
      e.preventDefault();
      const tool = e.dataTransfer?.getData('text/plain') || '';
      if (!['standard', 'apartment', 'ground', 'block', 'entrance', 'point', 'border'].includes(tool)) return;

      const rect = container.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const latlng = map.containerPointToLatLng([x, y]);
      onDropTool(tool as any, latlng);
    };

    container.addEventListener('dragover', handleDragOver);
    container.addEventListener('drop', handleDomDrop);

    return () => {
      container.removeEventListener('dragover', handleDragOver);
      container.removeEventListener('drop', handleDomDrop);
    };
  }, [map, onDropTool]);

  useEffect(() => {
    if (!map) return;
    if (map.dragging) map.dragging.enable();
    if (map.scrollWheelZoom) map.scrollWheelZoom.enable();
  }, [map, activeGisTool]);

  useEffect(() => {
    const handleMapClick = (e: L.LeafletMouseEvent) => {
      if (ignoreMapClickRef.current) {
        ignoreMapClickRef.current = false;
        return;
      }
      onMapClick(e.latlng);
    };
    
    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [map, onMapClick, activeGisTool, ignoreMapClickRef]);

  // Custom Shift + Drag or Select Map Tool Multi-Selection
  useEffect(() => {
    if (!map) return;
    const container = map.getContainer();

    let startX = 0;
    let startY = 0;
    let isDrawing = false;
    let marquee: HTMLDivElement | null = null;
    let justFinishedDrag = false;

    const removeMarquee = () => {
      if (marquee) {
        marquee.remove();
        marquee = null;
      }
      isDrawing = false;
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (activeGisTool !== 'select' && activeGisTool !== 'block' && !e.shiftKey) return;

      // Ensure the click started inside the map container
      const rect = container.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        return;
      }

      // If user clicked on a marker, path, handle, button, input, or other interactive element, do not intercept
      let curr = e.target as HTMLElement | null;
      let isInteractive = false;
      while (curr && curr !== container) {
        if (
          curr.classList.contains('leaflet-marker-icon') ||
          curr.classList.contains('custom-engineer-plot-marker') ||
          curr.classList.contains('leaflet-interactive') ||
          curr.tagName === 'BUTTON' ||
          curr.tagName === 'INPUT' ||
          curr.tagName === 'SELECT' ||
          curr.tagName === 'TEXTAREA' ||
          curr.style.pointerEvents === 'auto' ||
          curr.getAttribute('role') === 'button'
        ) {
          isInteractive = true;
          break;
        }
        curr = curr.parentElement;
      }
      if (isInteractive) return;

      // Intercept completely to block standard dragging/zooming/marker-dragging
      e.preventDefault();
      e.stopPropagation();

      isDrawing = true;
      startX = e.clientX;
      startY = e.clientY;
      justFinishedDrag = false;
      
      // Temporarily disable map interactions
      map.dragging.disable();
      if (map.scrollWheelZoom) map.scrollWheelZoom.disable();
      if (map.boxZoom) map.boxZoom.disable();

      // Create a selection marquee element
      marquee = document.createElement('div');
      marquee.style.position = 'fixed';
      if (activeGisTool === 'block') {
        const existingBlockCount = plots.filter((p) => p.lot_type === 'block').length;
        const currentColor = BLOCK_COLORS[existingBlockCount % BLOCK_COLORS.length];
        marquee.style.border = `2.5px dashed ${currentColor}`;
        marquee.style.backgroundColor = `${currentColor}30`;
      } else {
        marquee.style.border = '2px dashed #3b82f6';
        marquee.style.backgroundColor = 'rgba(59, 130, 246, 0.18)';
      }
      marquee.style.pointerEvents = 'none';
      marquee.style.zIndex = '99999';
      marquee.style.left = `${startX}px`;
      marquee.style.top = `${startY}px`;
      marquee.style.width = '0px';
      marquee.style.height = '0px';
      marquee.style.borderRadius = '4px';
      document.body.appendChild(marquee);
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!isDrawing || !marquee) return;
      e.preventDefault();
      e.stopPropagation();

      const currentX = e.clientX;
      const currentY = e.clientY;

      const left = Math.min(startX, currentX);
      const top = Math.min(startY, currentY);
      const width = Math.abs(startX - currentX);
      const height = Math.abs(startY - currentY);

      marquee.style.left = `${left}px`;
      marquee.style.top = `${top}px`;
      marquee.style.width = `${width}px`;
      marquee.style.height = `${height}px`;
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (!isDrawing) return;
      isDrawing = false;

      // Re-enable map interactions depending on active tool
      if (map.dragging) map.dragging.enable();
      if (map.scrollWheelZoom) map.scrollWheelZoom.enable();
      if (map.boxZoom) map.boxZoom.disable();

      removeMarquee();

      const endX = e.clientX;
      const endY = e.clientY;

      if (Math.abs(startX - endX) < 4 && Math.abs(startY - endY) < 4) {
        return;
      }

      justFinishedDrag = true;
      ignoreMapClickRef.current = true;
      e.preventDefault();
      e.stopPropagation();

      const rect = container.getBoundingClientRect();
      const relativeStartX = startX - rect.left;
      const relativeStartY = startY - rect.top;
      const relativeEndX = endX - rect.left;
      const relativeEndY = endY - rect.top;

      const minX = Math.min(relativeStartX, relativeEndX);
      const maxX = Math.max(relativeStartX, relativeEndX);
      const minY = Math.min(relativeStartY, relativeEndY);
      const maxY = Math.max(relativeStartY, relativeEndY);

      if (activeGisTool === 'block' && onAddPlot) {
        const currentZoom = map.getZoom();
        // Normalize the captured on-screen pixels back to the zoom-16 baseline
        // so the 2x/zoom rendering scale does not double-apply.
        const normFactor = Math.pow(2, Math.max(0, currentZoom - 16));
        const centerPoint = map.containerPointToLatLng([(minX + maxX) / 2, (minY + maxY) / 2]);
        const widthPx = Math.max(30, maxX - minX) / normFactor;
        const heightPx = Math.max(20, maxY - minY) / normFactor;
        onAddPlot('block', centerPoint, widthPx, heightPx);
        return;
      }

      // Select all plots and nodes inside boundary box
      const selected = plots.filter(plot => {
        const lat = plot.lat || FALLBACK_PLOT_LAT;
        const lng = plot.lng || FALLBACK_PLOT_LNG;
        const point = map.latLngToContainerPoint([lat, lng]);
        return point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY;
      });

      onPlotsSelected(selected, e.shiftKey || activeGisTool === 'select');
    };

    // Capture and prevent trailing click from triggering click handler on map
    const handleCaptureClick = (e: MouseEvent) => {
      if (justFinishedDrag) {
        e.preventDefault();
        e.stopPropagation();
        justFinishedDrag = false;
        if (ignoreMapClickRef) ignoreMapClickRef.current = false;
      }
    };

    // Attach listeners with capturing enabled at container / window levels
    container.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('mousemove', handleMouseMove, true);
    window.addEventListener('mouseup', handleMouseUp, true);
    container.addEventListener('click', handleCaptureClick, true);

    return () => {
      removeMarquee();
      if (map.dragging) map.dragging.enable();
      container.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('mousemove', handleMouseMove, true);
      window.removeEventListener('mouseup', handleMouseUp, true);
      container.removeEventListener('click', handleCaptureClick, true);
    };
  }, [map, plots, onPlotsSelected, activeGisTool, ignoreMapClickRef, onAddPlot]);

  return null;
};

export default function EngineerWorkspacePage() {
  const user = usePage().props.auth.user as AuthUser | null;
  const features = usePage().props.features as FeaturesConfig | undefined;
  const mapVisibility = usePage().props.mapVisibility as { available?: { enabled?: boolean }; reserved?: { enabled?: boolean }; occupied?: { enabled?: boolean } } | undefined;
  const showAvailable = mapVisibility?.available?.enabled ?? true;
  const showReserved = mapVisibility?.reserved?.enabled ?? true;
  const showOccupied = mapVisibility?.occupied?.enabled ?? true;

  const isToolEnabled = (tool: EngineerToolKey): boolean =>
    features?.engineer_tools?.[tool]?.enabled ?? true;

  const [map, setMap] = useState<L.Map | null>(null);
  const zoomLevel = useMapZoom(map);

  // Workspace state: mode, layers, editability, placement tool
  const ws = useWorkspaceState();

  // Sync workspace mode/placement tool with legacy activeGisTool
  useEffect(() => {
    if (ws.mode === 'select') {
      setActiveGisTool('select');
    } else if (ws.mode === 'pan') {
      setActiveGisTool('pan');
    } else {
      setActiveGisTool(ws.activePlacementTool as any);
    }
  }, [ws.mode, ws.activePlacementTool]);

  // Map Tile & Panel State
  const [activeTile, setActiveTile] = useState<TileProvider>('osm');
  const [isLegendOpen, setIsLegendOpen] = useState(true);
  const [activeGisTool, setActiveGisTool] = useState<'standard' | 'apartment' | 'ground' | 'block' | 'entrance' | 'point' | 'border' | 'select' | 'pan' | 'fill'>('border');
  const [plots, setPlots] = useState<Plot[]>([]);
  const [selectedPlot, setSelectedPlot] = useState<Plot | null>(null);
  const [selectedPlots, setSelectedPlots] = useState<Plot[]>([]);
  const [cadImportResult, setCadImportResult] = useState<CadImportResult | null>(null);
  const [isCadImporting, setIsCadImporting] = useState(false);
  const [cadImportError, setCadImportError] = useState<string | null>(null);
  const [plotContextMenu, setPlotContextMenu] = useState<{ x: number; y: number; plotId: string } | null>(null);
  const contextMenuCardRef = useRef<HTMLDivElement | null>(null);
  const [contextMenuCardSize, setContextMenuCardSize] = useState<{ w: number; h: number } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isShiftPressed, setIsShiftPressed] = useState(false);
  const [deleteConfirmState, setDeleteConfirmState] = useState<{
    isOpen: boolean;
    plotsToDelete: Plot[];
    message: string;
  } | null>(null);
  const [deletePlotsConfirmWord, setDeletePlotsConfirmWord] = useState('');

  const dragStartLatLngRef = useRef<L.LatLng | null>(null);
  const dragStartPlotsPositionsRef = useRef<Record<string, { lat: number; lng: number }>>({});
  const dragOtherMarkersRef = useRef<{ layer: L.Marker; initialLat: number; initialLng: number }[]>([]);
  const dragStartRotationsRef = useRef<Record<string, number>>({});
  const dragLastGoodPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const isDraggingRef = useRef(false);
  // True while a resize/rotate handle drag is in progress (PlotEditorOverlay /
  // MultiSelectOverlay). The live-collab sync and remote-update fetch must NOT
  // overwrite local geometry mid-drag, or the box snaps back to the server size.
  const editorDragRef = useRef(false);
  const ignoreMapClickRef = useRef(false);
  const tempIdSwapRef = useRef<Map<string, string>>(new Map());
  // Temp ids whose server save is still in flight. The live-collab sync and
  // remote-update fetch replace/merge with server data; without this set they
  // would drop the optimistic plot (not yet on the server), and the background
  // POST callback would then treat it as user-deleted and remove the record.
  const pendingTempIdsRef = useRef<Set<string>>(new Set());
  const lastFlownCemeteryRef = useRef<string | null>(null);
  const markerRefs = useRef<Map<string, L.Marker>>(new Map());
  const polygonLoadedFromServerRef = useRef<boolean>(false);

  // Keep the right-click inspector anchored to its plot while the map pans/zooms.
  const plotContextMenuPlotId = plotContextMenu?.plotId;
  useEffect(() => {
    if (!map || !plotContextMenuPlotId) return;
    const activePlot = plots.find((p) => p.id === plotContextMenuPlotId);
    if (!activePlot) return;
    if (activePlot.lat == null || activePlot.lng == null) return;
    const plotLat = activePlot.lat;
    const plotLng = activePlot.lng;

    const syncContextMenuPosition = () => {
      const container = map.getContainer();
      const rect = container.getBoundingClientRect();
      const pt = map.latLngToContainerPoint(L.latLng(plotLat, plotLng));
      setPlotContextMenu((prev) =>
        prev && prev.plotId === plotContextMenuPlotId
          ? { ...prev, x: rect.left + pt.x, y: rect.top + pt.y }
          : prev
      );
    };

    syncContextMenuPosition();
    map.on('zoom move zoomend moveend', syncContextMenuPosition);
    return () => {
      map.off('zoom move zoomend moveend', syncContextMenuPosition);
    };
  }, [map, plotContextMenuPlotId, plots]);

  // Track the real rendered context-menu card size so clamping uses actual dimensions
  // (the card height changes when e.g. the deceased-names editor appears/disappears).
  useEffect(() => {
    const el = contextMenuCardRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setContextMenuCardSize({ w: rect.width, h: rect.height });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [plotContextMenu?.plotId, plots]);

  const [undoStack, setUndoStack] = useState<Plot[][]>([]);
  const [redoStack, setRedoStack] = useState<Plot[][]>([]);

  const saveToUndoStack = () => {
    setUndoStack((prev) => [...prev.slice(-49), plots.map((p) => ({ ...p }))]);
    setRedoStack([]);
  };

  const handleUndo = async () => {
    if (undoStack.length === 0) return;
    const previousPlots: Plot[] = undoStack[undoStack.length - 1]!;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, plots.map((p) => ({ ...p }))]);

    const currentPlots = plots;
    const previousMap = new Map<string, Plot>(previousPlots.map((p) => [p.id, p]));
    const currentMap = new Map<string, Plot>(currentPlots.map((p) => [p.id, p]));

    setPlots(previousPlots);

    if (selectedPlot && !previousMap.has(selectedPlot.id)) {
      setSelectedPlot(null);
    } else if (selectedPlot) {
      const restored = previousMap.get(selectedPlot.id);
      if (restored) setSelectedPlot(restored);
    }

    setSelectedPlots((prev) =>
      prev.filter((p) => previousMap.has(p.id)).map((p) => previousMap.get(p.id)!)
    );

    try {
      const toDelete = currentPlots.filter((p) => !previousMap.has(p.id) && !p.id.startsWith('plot-new-'));
      const toRestore = previousPlots.filter((p) => !currentMap.has(p.id));
      const toUpdate = previousPlots.filter((prevP) => {
        const currP = currentMap.get(prevP.id);
        if (!currP) return false;
        return (
          prevP.lat !== currP.lat ||
          prevP.lng !== currP.lng ||
          prevP.status !== currP.status ||
          prevP.lot_type !== currP.lot_type ||
          prevP.capacity !== currP.capacity ||
          prevP.price !== currP.price
        );
      });

      await Promise.all([
        ...toDelete.map(async (p) => {
          try {
            await window.axios.delete('/api/plots/' + p.id);
          } catch (err: any) {
            console.error(`Undo error deleting plot ${p.id}:`, err);
          }
        }),
        ...toRestore.map(async (p) => {
          try {
            await window.axios.post('/api/plots', {
              id: p.id,
              plot_number: p.plot_number,
              section: p.section,
              lot_type: p.lot_type,
              capacity: p.capacity,
              price: p.price,
              status: p.status,
              lat: p.lat,
              lng: p.lng,
              notes: p.notes || 'Restored via Undo.'
            });
          } catch (err: any) {
            console.error(`Undo error restoring plot ${p.plot_number}:`, err);
          }
        }),
        ...toUpdate.map(async (p) => {
          try {
            if (!p.id.startsWith('plot-new-')) {
              await window.axios.put('/api/plots/' + p.id, {
                lat: p.lat,
                lng: p.lng,
                status: p.status,
                lot_type: p.lot_type,
                capacity: p.capacity,
                price: p.price,
              });
            }
          } catch (err: any) {
            console.error(`Undo failed for plot ${p.id}:`, err?.response?.data || err);
          }
        })
      ]);
    } catch (err: any) {
      console.error('Failed to sync undo with server:', err?.response?.data || err);
    }
  };

  const handleRedo = async () => {
    if (redoStack.length === 0) return;
    const nextPlots: Plot[] = redoStack[redoStack.length - 1]!;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, plots.map((p) => ({ ...p }))]);

    const currentPlots = plots;
    const nextMap = new Map<string, Plot>(nextPlots.map((p) => [p.id, p]));
    const currentMap = new Map<string, Plot>(currentPlots.map((p) => [p.id, p]));

    setPlots(nextPlots);

    if (selectedPlot && !nextMap.has(selectedPlot.id)) {
      setSelectedPlot(null);
    } else if (selectedPlot) {
      const restored = nextMap.get(selectedPlot.id);
      if (restored) setSelectedPlot(restored);
    }

    setSelectedPlots((prev) =>
      prev.filter((p) => nextMap.has(p.id)).map((p) => nextMap.get(p.id)!)
    );

    try {
      const toDelete = currentPlots.filter((p) => !nextMap.has(p.id) && !p.id.startsWith('plot-new-'));
      const toRestore = nextPlots.filter((p) => !currentMap.has(p.id));

      await Promise.all([
        ...toDelete.map(async (p) => {
          try {
            await window.axios.delete('/api/plots/' + p.id);
          } catch (err: any) {
            console.error(`Redo error deleting plot ${p.id}:`, err);
          }
        }),
        ...toRestore.map(async (p) => {
          try {
            await window.axios.post('/api/plots', {
              id: p.id,
              plot_number: p.plot_number,
              section: p.section,
              lot_type: p.lot_type,
              capacity: p.capacity,
              price: p.price,
              status: p.status,
              lat: p.lat,
              lng: p.lng,
              notes: p.notes || 'Restored via Redo.'
            });
          } catch (err: any) {
            console.error(`Redo failed restoring plot ${p.plot_number}:`, err?.response?.data || err);
          }
        })
      ]);
    } catch (err: any) {
      console.error('Failed to sync redo with server:', err?.response?.data || err);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        setIsShiftPressed(true);
      }

      const isCmdOrCtrl = e.metaKey || e.ctrlKey;
      if (isCmdOrCtrl && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (isCmdOrCtrl && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      // If user is focused on an input/textarea, ignore Delete/Backspace and tool shortcuts
      const isTyping = document.activeElement && (
        document.activeElement.tagName === 'INPUT' || 
        document.activeElement.tagName === 'TEXTAREA' || 
        document.activeElement.tagName === 'SELECT' ||
        document.activeElement.getAttribute('contenteditable') === 'true'
      );
      if (isTyping) return;

      // Tool equipment shortcut commands (1-7 for placement, A/W for mode)
      if (e.key === '1' && isToolEnabled('standard')) {
        ws.setActivePlacementTool('standard');
      } else if (e.key === '2' && isToolEnabled('apartment')) {
        ws.setActivePlacementTool('apartment');
      } else if (e.key === '3' && isToolEnabled('ground')) {
        ws.setActivePlacementTool('ground');
      } else if (e.key === '4' && isToolEnabled('block')) {
        ws.setActivePlacementTool('block');
      } else if (e.key === '5' && isToolEnabled('entrance')) {
        ws.setActivePlacementTool('entrance');
      } else if (e.key === '6' && isToolEnabled('point')) {
        ws.setActivePlacementTool('point');
      } else if (e.key === '7' && isToolEnabled('border')) {
        ws.setActivePlacementTool('border');
      } else if (e.key.toLowerCase() === 'a') {
        ws.setSelectMode();
      } else if (e.key.toLowerCase() === 'w') {
        ws.setPanMode();
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedPlots.length > 0) {
          removeMultiplePlots(selectedPlots);
        } else if (selectedPlot) {
          removePlot(selectedPlot);
        }
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        setIsShiftPressed(false);
      }
    };
    const handleBlur = () => {
      setIsShiftPressed(false);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', handleBlur);
    };
  }, [selectedPlots, selectedPlot, plots, undoStack, redoStack, features]);

  // Right-click and Details States
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    plot: Plot;
    isMultiple?: boolean;
  } | null>(null);

  const [editingPlotDetails, setEditingPlotDetails] = useState<Plot | null>(null);
  const [ordinanceNewLotFee, setOrdinanceNewLotFee] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.axios
      .get('/api/ordinance')
      .then((res) => {
        if (!cancelled && res.data?.success && res.data.data?.new_lot_fee != null) {
          setOrdinanceNewLotFee(Number(res.data.data.new_lot_fee));
        }
      })
      .catch(() => {
        // Ordinance fees unavailable; price editing stays enabled.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleCloseContextMenu = () => {
      setContextMenu(null);
    };
    window.addEventListener('click', handleCloseContextMenu);
    return () => {
      window.removeEventListener('click', handleCloseContextMenu);
    };
  }, []);

  const duplicatePlot = async (plot: Plot) => {
    saveToUndoStack();
    // Place the duplicate beside the original (to its right) instead of a fixed degree offset,
    // so it stays near the source regardless of zoom level or border shape.
    const srcLat = plot.lat || DEFAULT_MAP_CENTER[0];
    const srcLng = plot.lng || DEFAULT_MAP_CENTER[1];
    let offsetLat = srcLat;
    let offsetLng = srcLng;
    if (map) {
      const { w } = calcPlotDimensions(plot, zoomLevel);
      const srcPt = map.latLngToContainerPoint(L.latLng(srcLat, srcLng));
      const dupPt = map.containerPointToLatLng(L.point(srcPt.x + Math.max(w + 10, 24), srcPt.y));
      offsetLat = dupPt.lat;
      offsetLng = dupPt.lng;
    }

    const boundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);
    if (boundary.length >= 3 && !isPointInPolygon([offsetLat, offsetLng], boundary)) {
      alert('Cannot place duplicate outside the cemetery boundary.');
      return;
    }

    const nextPlotNumber = `${plot.section}-${plots.length + PLOT_NUMBER_BASE}`;
    const targetLotType = plot.lot_type === 'border' ? 'path' : plot.lot_type;
    try {
      const res = await window.axios.post('/api/plots', {
        plot_number: nextPlotNumber,
        section: plot.section,
        lot_type: targetLotType,
        capacity: plot.capacity,
        price: plot.price,
        status: plot.status,
        lat: offsetLat,
        lng: offsetLng,
        cemetery_id: plot.cemetery_id || activeCemeteryId,
        notes: `Duplicated from Lot #${plot.plot_number}`
      });
      if (res.data?.success && res.data.data) {
        setPlots((prev) => [res.data.data, ...prev]);
        setSelectedPlot(res.data.data);
      }
    } catch (err: any) {
      console.error('Failed to duplicate plot:', err?.response?.data || err);
    }
  };

  const executeDeletePlotsDirectly = async (plotsToRemove: Plot[]) => {
    if (plotsToRemove.length === 0) return;

    saveToUndoStack();

    const allIdsToRemove = new Set(plotsToRemove.map((p) => p.id));

    // Update UI state immediately for responsive feel
    setPlots((prev) => {
      const remaining = prev.filter((p) => !allIdsToRemove.has(p.id));
      const remainingBorderPlots = remaining.filter((p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);

      if (remainingBorderPlots.length === 0) {
        setPolygonCoords([]);
        const emptyGeoJson = JSON.stringify({ type: 'FeatureCollection', features: [] }, null, 2);
        setGeojsonText(emptyGeoJson);
        setCemeteries((cPrev) =>
          cPrev.map((c) =>
            c.id === activeCemeteryId ? { ...c, polygonCoords: [], geojsonText: emptyGeoJson } : c
          )
        );
      } else if (remainingBorderPlots.length >= 3) {
        const sorted = sortBorderPlotsByPlacement(remainingBorderPlots);
        const updatedCoords = sorted.map((p) => [p.lat || 0, p.lng || 0] as [number, number]);
        setPolygonCoords(updatedCoords);
        setCemeteries((cPrev) =>
          cPrev.map((c) =>
            c.id === activeCemeteryId ? { ...c, polygonCoords: updatedCoords } : c
          )
        );
      } else {
        const updatedCoords = remainingBorderPlots.map((p) => [p.lat || 0, p.lng || 0] as [number, number]);
        setPolygonCoords(updatedCoords);
        setCemeteries((cPrev) =>
          cPrev.map((c) =>
            c.id === activeCemeteryId ? { ...c, polygonCoords: updatedCoords } : c
          )
        );
      }

      return remaining;
    });

    setSelectedPlots((prev) => prev.filter((p) => !allIdsToRemove.has(p.id)));
    if (selectedPlot && allIdsToRemove.has(selectedPlot.id)) {
      setSelectedPlot(null);
    }
    if (editingPlotDetails && allIdsToRemove.has(editingPlotDetails.id)) {
      setEditingPlotDetails(null);
    }
    setConnections((prev) => prev.filter((c) => !allIdsToRemove.has(c.fromId) && !allIdsToRemove.has(c.toId)));
    setPlotContextMenu(null);
    setContextMenu(null);

    // Fire off background deletion calls
    try {
      await Promise.all(
        plotsToRemove.map(async (plot) => {
          if (plot.id.startsWith('plot-new-')) {
            return;
          }
          try {
            await window.axios.delete('/api/plots/' + plot.id);
          } catch (err: any) {
            if (err?.response?.status === 404) {
              // Plot already deleted or never existed on server, ignore
              return;
            }
            console.error(`Failed to delete plot ${plot.id}:`, err?.response?.data || err);
          }
        })
      );
    } catch (err: any) {
      console.error('Failed to delete plots on server:', err?.response?.data || err);
    }
  };

  const removePlot = (plot: Plot) => {
    ignoreMapClickRef.current = true;
    if (selectedPlots.length > 1 && selectedPlots.some((p) => p.id === plot.id)) {
      removeMultiplePlots(selectedPlots);
      return;
    }

    // Single item deletion (box or path node): execute directly without modal prompt
    executeDeletePlotsDirectly([plot]);
  };

  const removeMultiplePlots = (plotsToRemove: Plot[]) => {
    ignoreMapClickRef.current = true;
    if (plotsToRemove.length === 0) return;

    if (plotsToRemove.length === 1) {
      executeDeletePlotsDirectly(plotsToRemove);
      return;
    }

    // Multiple items deletion: show confirmation modal dialog
    setDeleteConfirmState({
      isOpen: true,
      plotsToDelete: plotsToRemove,
      message: `Would you really like to delete these ${plotsToRemove.length} items?`,
    });
    setDeletePlotsConfirmWord('');
  };

  const executeDeleteConfirmed = async () => {
    if (!deleteConfirmState || deleteConfirmState.plotsToDelete.length === 0) return;
    const plotsToRemove = deleteConfirmState.plotsToDelete;
    setDeleteConfirmState(null);
    setDeletePlotsConfirmWord('');
    await executeDeletePlotsDirectly(plotsToRemove);
  };

  const duplicateMultiplePlots = async (plotsToDuplicate: Plot[]) => {
    try {
      saveToUndoStack();
      const idMap = new Map<string, string>();

      const boundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);

      const promises = plotsToDuplicate.map(async (plot, index) => {
        // Place each copy beside its original (to its right) at the current zoom level.
        const srcLat = plot.lat || DEFAULT_MAP_CENTER[0];
        const srcLng = plot.lng || DEFAULT_MAP_CENTER[1];
        let offsetLat = srcLat;
        let offsetLng = srcLng;
        if (map) {
          const { w } = calcPlotDimensions(plot, zoomLevel);
          const srcPt = map.latLngToContainerPoint(L.latLng(srcLat, srcLng));
          const dupPt = map.containerPointToLatLng(L.point(srcPt.x + Math.max(w + 10, 24), srcPt.y));
          offsetLat = dupPt.lat;
          offsetLng = dupPt.lng;
        }

        if (boundary.length >= 3 && !isPointInPolygon([offsetLat, offsetLng], boundary)) {
          return null;
        }

        const nextPlotNumber = plot.lot_type === 'border' ? `Border-${Date.now().toString().slice(-4)}-${index}` : `${plot.section}-${plots.length + PLOT_NUMBER_BASE + index}`;
        const res = await window.axios.post('/api/plots', {
          plot_number: nextPlotNumber,
          section: plot.section,
          lot_type: plot.lot_type,
          capacity: plot.capacity,
          price: plot.price,
          status: plot.status,
          lat: offsetLat,
          lng: offsetLng,
          rotation: plot.rotation,
          width: plot.width,
          height: plot.height,
          cemetery_id: plot.cemetery_id || activeCemeteryId,
          notes: plot.lot_type === 'border' ? 'Independent border node' : `Duplicated from Lot #${plot.plot_number}`
        });
        if (res.data?.success && res.data.data) {
          const newPlot = res.data.data;
          idMap.set(plot.id, newPlot.id);
          return newPlot;
        }
        return null;
      });
      const results = await Promise.all(promises);
      const validResults = results.filter((r): r is Plot => r !== null);
      if (validResults.length > 0) {
        setPlots((prev) => [...validResults, ...prev]);
        setSelectedPlots(validResults);

        const newConnections: Array<{ id: string; fromId: string; toId: string; cemetery_id?: string }> = [];
        connections.forEach((conn) => {
          if (idMap.has(conn.fromId) && idMap.has(conn.toId)) {
            newConnections.push({
              id: `conn-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              fromId: idMap.get(conn.fromId)!,
              toId: idMap.get(conn.toId)!,
              cemetery_id: conn.cemetery_id || activeCemeteryId,
            });
          }
        });

        // Ensure duplicated border nodes are automatically connected to each other into an independent perimeter loop
        const duplicatedBorderPlots = validResults.filter(p => p.lot_type === 'border');
        if (duplicatedBorderPlots.length >= 2) {
          const sortedBorders = sortBorderPlotsByPlacement(duplicatedBorderPlots);

          for (let i = 0; i < sortedBorders.length; i++) {
            const curr = sortedBorders[i];
            const next = sortedBorders[(i + 1) % sortedBorders.length];
            const exists = newConnections.some(
              c => (c.fromId === curr.id && c.toId === next.id) || (c.fromId === next.id && c.toId === curr.id)
            );
            if (!exists) {
              newConnections.push({
                id: `conn-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                fromId: curr.id,
                toId: next.id,
                cemetery_id: activeCemeteryId,
              });
            }
          }
        }

        if (newConnections.length > 0) {
          setConnections((prev) => [...prev, ...newConnections]);
        }
      }
    } catch (err: any) {
      console.error('Failed to duplicate multiple plots:', err?.response?.data || err);
    }
  };

  const updatePlotField = async (plotId: string, fields: Partial<Plot>) => {
    try {
      saveToUndoStack();
      const res = await window.axios.put('/api/plots/' + plotId, fields);
      if (res.data?.success && res.data.data) {
        const updated = res.data.data;
        setPlots((prev) => prev.map((p) => p.id === plotId ? updated : p));
        if (selectedPlot?.id === plotId) {
          setSelectedPlot(updated);
        }
        if (editingPlotDetails?.id === plotId) {
          setEditingPlotDetails(updated);
        }
      }
    } catch (err: any) {
      console.error('Failed to update plot fields:', err?.response?.data || err);
      console.error('HTTP status:', err?.response?.status);
    }
  };

  const renameBlock = (blockId: string, newName: string) => {
    if (!newName.trim()) return;
    const targetBlock = plots.find((p) => p.id === blockId);
    if (!targetBlock) return;
    const oldName = targetBlock.plot_number;

    saveToUndoStack();
    setPlots((prev) =>
      prev.map((p) => {
        if (p.id === blockId) {
          return { ...p, plot_number: newName, section: newName };
        }
        if (p.lot_type !== 'block' && (p.section === oldName || isPointInBlockBox(p.lat || 0, p.lng || 0, targetBlock, map, zoomLevel))) {
          const numSuffix = p.plot_number.includes('-') ? p.plot_number.split('-').pop() : p.plot_number;
          return { ...p, section: newName, plot_number: `${newName}-${numSuffix}` };
        }
        return p;
      })
    );
    updatePlotField(blockId, { plot_number: newName, section: newName });
  };

  // Build and persist the deceased-names update payload for an apartment lot (shared by add/rename/remove stack).
  const applyDeceasedNamesUpdate = async (
    targetPlot: Plot,
    nextNames: string[],
    nextCapacity: number
  ) => {
    if (nextNames.length > MAX_STACKS) {
      nextNames = nextNames.slice(0, MAX_STACKS);
      nextCapacity = Math.min(nextCapacity, MAX_STACKS);
    }
    const filledCount = nextNames.filter((n) => n.trim().length > 0).length;
    const userNotes = getPlotUserNotes(targetPlot.notes);
    const updated = {
      deceased_names: nextNames,
      capacity: Math.max(1, nextCapacity),
      current_occupants: filledCount,
      notes: JSON.stringify({ deceased_names: nextNames, user_notes: userNotes }),
    };
    setPlots((prev) => prev.map((p) => p.id === targetPlot.id ? { ...p, ...updated } : p));
    setSelectedPlot((p) => p && p.id === targetPlot.id ? { ...p, ...updated } : p);
    if (!targetPlot.id.startsWith('plot-new-')) {
      try {
        await window.axios.put('/api/plots/' + targetPlot.id, updated);
      } catch (err: any) {
        console.error('Failed to save deceased stack:', err?.response?.data || err);
      }
    }
  };

  const addPlotAtLocation = async (tool: 'standard' | 'apartment' | 'ground' | 'block' | 'entrance' | 'point' | 'border', latlng: L.LatLng, customW?: number, customH?: number) => {
    // Check if plot is placed within boundary perimeter when perimeter nodes exist
    let activePolygonCheck: [number, number][] = [];
    const activeBordersForPlacementCheck = plots.filter((p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);
    if (activeBordersForPlacementCheck.length >= 3) {
      const sorted = sortBorderPlotsByPlacement(activeBordersForPlacementCheck);
      activePolygonCheck = sorted.map((p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number]);
    } else if (activeBordersForPlacementCheck.length === 0 && polygonCoords.length >= 3) {
      activePolygonCheck = polygonCoords;
    }

    if (activePolygonCheck.length >= 3 && tool !== 'border') {
      const isInside = isPointInPolygon([latlng.lat, latlng.lng], activePolygonCheck);
      if (!isInside) {
        alert('Cannot place plot outside the created cemetery border perimeter.');
        return;
      }
    }

    saveToUndoStack();
    const totalCount = plots.length;

    // Existing blocks calculation
    const existingBlocks = plots.filter((p) => p.lot_type === 'block' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);
    const blockCount = existingBlocks.length;
    const assignedColor = BLOCK_COLORS[blockCount % BLOCK_COLORS.length];
    const letterCode = String.fromCharCode(65 + (Math.floor(blockCount / 9) % 26));
    const numberCode = (blockCount % 9) + 1;
    const defaultBlockName = `${letterCode}-${numberCode}`;

    let sec = 'A';
    let lotType: Plot['lot_type'] = 'single';
    let capacity = 1;
    let price = 85000;
    
    if (tool === 'block') {
      sec = defaultBlockName;
      lotType = 'block';
      capacity = 100;
      price = 0;
    } else if (tool === 'apartment') {
      sec = 'C';
      lotType = 'apartment';
      capacity = 8;
      price = 60000;
    } else if (tool === 'ground') {
      sec = 'B';
      lotType = 'family';
      capacity = 4;
      price = 35000;
    } else if (tool === 'entrance') {
      sec = 'ENT';
      lotType = 'entrance';
      capacity = 1;
      price = 0;
    } else if (tool === 'point') {
      sec = 'D';
      lotType = 'path';
      capacity = 1;
      price = 15000;
    } else if (tool === 'border') {
      sec = 'E';
      lotType = 'border';
      capacity = 1;
      price = 20000;
    }

    let finalSec = sec;
    let finalPlotNumber = tool === 'border' ? `E-${nextBorderNumber(plots, activeCemeteryId)}` : `${sec}-${totalCount + PLOT_NUMBER_BASE}`;

    if (tool === 'block') {
      finalSec = defaultBlockName;
      finalPlotNumber = defaultBlockName;
    } else if (tool !== 'border' && tool !== 'point' && tool !== 'entrance') {
      const containingBlock = existingBlocks.find((b) => isPointInBlockBox(latlng.lat, latlng.lng, b, map, zoomLevel));
      if (containingBlock) {
        finalSec = containingBlock.plot_number;
        const plotsInBlockCount = plots.filter((p) => p.section === containingBlock.plot_number && p.lot_type !== 'block').length;
        finalPlotNumber = `${containingBlock.plot_number}-${plotsInBlockCount + 1}`;
      }
    }

    const tempId = `plot-new-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    pendingTempIdsRef.current.add(tempId);
    const optimisticPlot: Plot = {
      id: tempId,
      plot_number: finalPlotNumber,
      name: lotType === 'entrance' ? 'Main Entrance' : undefined,
      section: finalSec,
      lot_type: lotType,
      capacity,
      current_occupants: 0,
      status: 'available',
      price,
      lat: latlng.lat,
      lng: latlng.lng,
      width: customW || (tool === 'block' ? 60 : undefined),
      height: customH || (tool === 'block' ? 40 : undefined),
      color: tool === 'block' ? assignedColor : undefined,
      cemetery_id: activeCemeteryId,
      notes: tool === 'block' ? `Block Border Box ${defaultBlockName}` : `Created via GIS ${tool} tool.`
    };

    // Optimistically update UI state immediately
    const updatedPlots = [optimisticPlot, ...plots];
    setPlots(updatedPlots);
    setSelectedPlot(optimisticPlot);

    if (tool === 'border') {
      const existingBorders = updatedPlots.filter((p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);
      const allBorders = existingBorders;

      if (allBorders.length >= 3) {
        setNeedsBorderNode(false);
      }

      const nonBorderConnections = connections.filter(c => {
        if (c.cemetery_id && c.cemetery_id !== activeCemeteryId) return true;
        const f = updatedPlots.find(p => p.id === c.fromId);
        const t = updatedPlots.find(p => p.id === c.toId);
        const isBorderConn = f?.lot_type === 'border' && t?.lot_type === 'border';
        return !isBorderConn;
      });

      if (allBorders.length >= 2) {
        const sorted = sortBorderPlotsByPlacement(allBorders);

        const newBorderConns: Array<{ id: string; fromId: string; toId: string; cemetery_id: string }> = [];
        for (let i = 0; i < sorted.length; i++) {
          const curr = sorted[i];
          const next = sorted[(i + 1) % sorted.length];
          newBorderConns.push({
            id: `conn-border-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 6)}`,
            fromId: curr.id,
            toId: next.id,
            cemetery_id: activeCemeteryId,
          });
        }
        setConnections([...nonBorderConnections, ...newBorderConns]);
        setPolygonCoords(sorted.map((b) => [b.lat || 0, b.lng || 0] as [number, number]));
      } else {
        setConnections(nonBorderConnections);
      }
    }

    // If placed node is a path or entrance node, check if it falls on any existing connection segment between two path nodes
    if (lotType === 'path' || lotType === 'entrance') {
      const existingPathNodes = plots.filter(
        (p) => (p.lot_type === 'path' || p.lot_type === 'entrance') && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId
      );
      
      connections.forEach((conn) => {
        if (conn.cemetery_id && conn.cemetery_id !== activeCemeteryId) return;
        const nodeA = existingPathNodes.find((p) => p.id === conn.fromId);
        const nodeB = existingPathNodes.find((p) => p.id === conn.toId);
        if (!nodeA || !nodeB) return;

        const ax = nodeA.lng || FALLBACK_PLOT_LNG;
        const ay = nodeA.lat || FALLBACK_PLOT_LAT;
        const bx = nodeB.lng || FALLBACK_PLOT_LNG;
        const by = nodeB.lat || FALLBACK_PLOT_LAT;
        const px = latlng.lng;
        const py = latlng.lat;

        const abx = bx - ax;
        const aby = by - ay;
        const abLenSq = abx * abx + aby * aby;
        if (abLenSq === 0) return;

        const apx = px - ax;
        const apy = py - ay;
        const t = (apx * abx + apy * aby) / abLenSq;

        if (t >= 0.05 && t <= 0.95) {
          const cx = ax + t * abx;
          const cy = ay + t * aby;
          const dist = Math.hypot(px - cx, py - cy);

          if (dist < PATH_SNAP_THRESHOLD) {
            setConnections((prevConn) => {
              const filtered = prevConn.filter((c) => c.id !== conn.id);
              return [
                ...filtered,
                {
                  id: `conn-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                  fromId: nodeA.id,
                  toId: tempId,
                  cemetery_id: activeCemeteryId,
                },
                {
                  id: `conn-${Date.now() + 1}-${Math.random().toString(36).substring(2, 6)}`,
                  fromId: tempId,
                  toId: nodeB.id,
                  cemetery_id: activeCemeteryId,
                },
              ];
            });
          }
        }
      });
    }

    // Sync with server in background
    window.axios.post('/api/plots', {
      plot_number: finalPlotNumber,
      name: lotType === 'entrance' ? 'Main Entrance' : undefined,
      section: finalSec,
      lot_type: lotType,
      capacity,
      price,
      status: 'available',
      lat: latlng.lat,
      lng: latlng.lng,
      width: customW || (tool === 'block' ? 60 : undefined),
      height: customH || (tool === 'block' ? 40 : undefined),
      color: tool === 'block' ? assignedColor : undefined,
      cemetery_id: activeCemeteryId,
      notes: tool === 'block' ? `Block Border Box ${defaultBlockName}` : `Created via GIS ${tool} tool.`
    }).then((res) => {
      if (res.data?.success && res.data.data) {
        const savedPlot = res.data.data as Plot;
        tempIdSwapRef.current.set(tempId, savedPlot.id);
        pendingTempIdsRef.current.delete(tempId);
        setPlots((prev) => {
          if (!prev.some((p) => p.id === tempId)) {
            // Plot was deleted by user before background save finished; delete the orphaned server record
            window.axios.delete('/api/plots/' + savedPlot.id).catch(() => {});
            return prev;
          }
          const local = prev.find((p) => p.id === tempId)!;
          // Preserve any local geometry edits (resize/move/rotate) made before the
          // background save finished, so the optimistic block is not replaced with
          // the original-size box the user just resized away.
          const merged: Plot = {
            ...savedPlot,
            width: local.width != null ? local.width : savedPlot.width,
            height: local.height != null ? local.height : savedPlot.height,
            lat: local.lat != null ? local.lat : savedPlot.lat,
            lng: local.lng != null ? local.lng : savedPlot.lng,
            rotation: local.rotation != null ? local.rotation : savedPlot.rotation,
          };
          if (
            local.width !== savedPlot.width ||
            local.height !== savedPlot.height ||
            local.lat !== savedPlot.lat ||
            local.lng !== savedPlot.lng ||
            local.rotation !== savedPlot.rotation
          ) {
            const reSync: Partial<Plot> = {};
            if (local.width != null && local.width !== savedPlot.width) reSync.width = local.width;
            if (local.height != null && local.height !== savedPlot.height) reSync.height = local.height;
            if (local.lat != null && local.lat !== savedPlot.lat) reSync.lat = local.lat;
            if (local.lng != null && local.lng !== savedPlot.lng) reSync.lng = local.lng;
            if (local.rotation != null && local.rotation !== savedPlot.rotation) reSync.rotation = local.rotation;
            if (Object.keys(reSync).length > 0) {
              updatePlotField(savedPlot.id, reSync);
            }
          }
          return prev.map((p) => p.id === tempId ? merged : p);
        });
        setSelectedPlot((prev) => prev && prev.id === tempId ? {
          ...savedPlot,
          width: prev.width != null ? prev.width : savedPlot.width,
          height: prev.height != null ? prev.height : savedPlot.height,
          lat: prev.lat != null ? prev.lat : savedPlot.lat,
          lng: prev.lng != null ? prev.lng : savedPlot.lng,
          rotation: prev.rotation != null ? prev.rotation : savedPlot.rotation,
        } : prev);
        setConnections((prev) =>
          prev.map((c) => ({
            ...c,
            fromId: c.fromId === tempId ? savedPlot.id : c.fromId,
            toId: c.toId === tempId ? savedPlot.id : c.toId,
          }))
        );
      }
    }).catch((err: any) => {
      console.error('Failed to save plot to server:', err?.response?.data || err);
      console.error('HTTP status:', err?.response?.status);
      pendingTempIdsRef.current.delete(tempId);
      setPlots((prev) => prev.filter((p) => p.id !== tempId));
      setSelectedPlot((prev) => prev && prev.id === tempId ? null : prev);
    });
  };

  const handleCadImport = async (result: CadImportResult) => {
    if (!map) return;
    if (isCadImporting) return;
    setCadImportError(null);
    setIsCadImporting(true);
    setCadImportResult(result);
    try {
      const boxCount = result.boxes.length;
      if (boxCount === 0) {
        setCadImportError(`No closed plot shapes found in "${result.fileName}".`);
        return;
      }
      const center = map.getCenter();
      const ctx = defaultProjectContext(center.lat, center.lng, 1);
      const projected = projectCadLayout(result.boxes, ctx);
      if (projected.length === 0) {
        setCadImportError('Could not project any shapes from the CAD file.');
        return;
      }
      const added: Plot[] = [];
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        const tempId = `plot-new-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        pendingTempIdsRef.current.add(tempId);
        const plotNumber = `${i + 1}-${plots.length + PLOT_NUMBER_BASE + i}`;
        const optimisticPlot: Plot = {
          id: tempId,
          plot_number: plotNumber,
          section: 'IMPORT',
          lot_type: 'single',
          capacity: 1,
          current_occupants: 0,
          status: 'available',
          price: 85000,
          lat: p.lat,
          lng: p.lng,
          width: Math.round(p.width),
          height: Math.round(p.height),
          rotation: Math.round(p.rotation),
          cemetery_id: activeCemeteryId,
          notes: `Imported from CAD layout (${result.fileName})`,
        };
        added.push(optimisticPlot);
        window.axios.post('/api/plots', {
          plot_number: plotNumber,
          section: 'IMPORT',
          lot_type: 'single',
          capacity: 1,
          status: 'available',
          lat: p.lat,
          lng: p.lng,
          width: Math.round(p.width),
          height: Math.round(p.height),
          rotation: Math.round(p.rotation),
          cemetery_id: activeCemeteryId,
          notes: `Imported from CAD layout (${result.fileName})`,
        }).then((res) => {
          if (res.data?.success && res.data.data) {
            const savedPlot = res.data.data;
            pendingTempIdsRef.current.delete(tempId);
            setPlots((prev) => prev.map((pl) => pl.id === tempId ? savedPlot : pl));
            setSelectedPlot((prev) => prev && prev.id === tempId ? savedPlot : prev);
          }
        }).catch((err: any) => {
          console.error('Failed to persist imported CAD plot:', err?.response?.data || err);
          pendingTempIdsRef.current.delete(tempId);
          setPlots((prev) => prev.filter((pl) => pl.id !== tempId));
        });
      }
      setPlots((prev) => [...added, ...prev]);
    } finally {
      setIsCadImporting(false);
    }
  };

  const handleDragStart = (e: React.DragEvent<HTMLButtonElement>, tool: 'standard' | 'apartment' | 'ground' | 'block' | 'entrance' | 'point' | 'border' | 'select' | 'pan' | 'fill') => {
    setActiveGisTool(tool);
    e.dataTransfer.setData('text/plain', tool);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!map) return;
    const tool = e.dataTransfer.getData('text/plain');
    if (!['standard', 'apartment', 'ground', 'block', 'entrance', 'point', 'border'].includes(tool)) return;

    const mapContainer = map.getContainer();
    const rect = mapContainer.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const latlng = map.containerPointToLatLng([x, y]);
    addPlotAtLocation(tool as any, latlng);
  };

  const handleMapClick = async (latlng: L.LatLng) => {
    if (ignoreMapClickRef.current) {
      ignoreMapClickRef.current = false;
      return;
    }
    setPlotContextMenu(null);
    // Blocks are drag-to-create only (shape drawn with the marquee), so a plain
    // click with the Block tool equipped should not place a default box.
    if (['standard', 'apartment', 'ground', 'entrance', 'point', 'border'].includes(activeGisTool)) {
      await addPlotAtLocation(activeGisTool as any, latlng);
    } else {
      setSelectedPlot(null);
      setSelectedPlots([]);
    }
  };

  // Boundary Metadata State
  const [cemeteryName, setCemeteryName] = useState('Himlayan Memorial Park');
  const [location, setLocation] = useState('Metro Manila');
  const [description, setDescription] = useState('Official surveyed boundary perimeter and sector outlines.');
  const [geojsonText, setGeojsonText] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [needsBorderNode, setNeedsBorderNode] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);

  const handlePromptLogout = () => {
    setShowLogoutModal(true);
  };

  const handleSaveAllAssets = async () => {
    setSaving(true);
    setSavedSuccess(false);
    const errors: string[] = [];

    try {
      // 1. Wait for any in-flight background plot saves to complete (max 8 s)
      const waitStart = Date.now();
      while (pendingTempIdsRef.current.size > 0 && Date.now() - waitStart < 8000) {
        await new Promise((r) => setTimeout(r, 200));
      }
      if (pendingTempIdsRef.current.size > 0) {
        console.warn(`${pendingTempIdsRef.current.size} plot(s) still pending after timeout, proceeding anyway.`);
      }

      // 2. Save boundary
      await handleSaveBoundary();

      // 3. Build connection list using resolved IDs (swap any remaining temp IDs)
      const activePlotIds = new Set(plots.map((p) => p.id));
      const activeConnections = connections
        .filter((c) => !c.cemetery_id || c.cemetery_id === activeCemeteryId)
        .filter((c) => {
          const fromId = tempIdSwapRef.current.get(c.fromId) || c.fromId;
          const toId = tempIdSwapRef.current.get(c.toId) || c.toId;
          return !fromId.startsWith('plot-new-') && !toId.startsWith('plot-new-') && activePlotIds.has(fromId) && activePlotIds.has(toId);
        })
        .map((c) => ({
          fromId: tempIdSwapRef.current.get(c.fromId) || c.fromId,
          toId: tempIdSwapRef.current.get(c.toId) || c.toId,
        }));

      try {
        await window.axios.post('/api/plot-connections/sync', {
          cemetery_id: activeCemeteryId,
          connections: activeConnections,
        });
      } catch (connErr: any) {
        console.error('Failed to sync plot connections:', connErr?.response?.data || connErr);
        errors.push('connections');
      }

      setCemeteries((prev) =>
        prev.map((c) =>
          c.id === activeCemeteryId
            ? { ...c, polygonCoords, geojsonText }
            : c
        )
      );

      if (errors.length === 0) {
        window.dispatchEvent(new CustomEvent('himlayan_plots_updated'));
        localStorage.setItem('himlayan_plots_updated_at', Date.now().toString());
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 4000);
      } else {
        console.error('Save completed with errors:', errors);
      }
    } catch (err: any) {
      console.error('Failed to save assets:', err?.response?.data || err);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadCemetery = (cemeteryId: string) => {
    const cemetery = cemeteries.find((c) => c.id === cemeteryId);
    if (!cemetery) {
      console.error('Cemetery not found:', cemeteryId);
      return;
    }

    const cemeteryPlots = plots.filter((p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === cemeteryId);
    const cemeteryPlotIds = new Set(cemeteryPlots.map((p) => p.id));
    const cemeteryConnections = connections
      .filter((c) => !c.cemetery_id || c.cemetery_id === cemeteryId)
      .filter((c) => cemeteryPlotIds.has(c.fromId) && cemeteryPlotIds.has(c.toId));

    const toGeoCoords = (lat: number, lng: number): [number, number] => [lng, lat];

    const plotToFeature = (p: Plot) => {
      const lat = p.lat ?? FALLBACK_PLOT_LAT;
      const lng = p.lng ?? FALLBACK_PLOT_LNG;
      const w = p.width || 14;
      const h = p.height || 18;
      const rot = ((p.rotation || 0) * Math.PI) / 180;
      const dx = (w / 2) * 0.0000035;
      const dy = (h / 2) * 0.0000035;
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      const local: Array<[number, number]> = [
        [-dx, -dy],
        [dx, -dy],
        [dx, dy],
        [-dx, dy],
      ];
      const corners: Array<[number, number]> = local.map(([lx, ly]) => {
        const latOff = -ly * c + lx * s;
        const lngOff = lx * c + ly * s;
        return toGeoCoords(lat + latOff, lng + lngOff);
      });
      corners.push(corners[0]!);
      return {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [corners] },
        properties: {
          id: p.id,
          plot_number: p.plot_number,
          name: p.name ?? null,
          section: p.section,
          lot_type: p.lot_type,
          status: p.status,
          capacity: p.capacity,
          current_occupants: p.current_occupants,
          price: p.price ?? null,
          width: p.width ?? null,
          height: p.height ?? null,
          rotation: p.rotation ?? 0,
          color: p.color ?? null,
          cemetery_id: p.cemetery_id ?? DEFAULT_CEMETERY_ID,
          deceased_names: p.deceased_names ?? [],
          inquirer_name: p.inquirer_name ?? null,
          deceased_name: p.deceased_name ?? null,
          notes: p.notes ?? null,
        },
      };
    };

    const features: Array<Record<string, unknown>> = [];

    if (cemetery.polygonCoords.length >= 3) {
      const boundaryCoords: Array<[number, number]> = [
        ...cemetery.polygonCoords.map(([lat, lng]) => toGeoCoords(lat, lng)),
      ];
      boundaryCoords.push(boundaryCoords[0]!);
      features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [boundaryCoords] },
        properties: {
          role: 'cemetery_boundary',
          cemetery_id: cemeteryId,
          name: cemetery.name,
          location: cemetery.location,
        },
      });
    }

    cemeteryPlots.forEach((p) => features.push(plotToFeature(p)));

    cemeteryConnections.forEach((c) => {
      const from = cemeteryPlots.find((p) => p.id === c.fromId);
      const to = cemeteryPlots.find((p) => p.id === c.toId);
      if (!from || !to) return;
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            toGeoCoords(from.lat ?? FALLBACK_PLOT_LAT, from.lng ?? FALLBACK_PLOT_LNG),
            toGeoCoords(to.lat ?? FALLBACK_PLOT_LAT, to.lng ?? FALLBACK_PLOT_LNG),
          ],
        },
        properties: {
          role: 'plot_connection',
          from_plot_id: c.fromId,
          to_plot_id: c.toId,
          cemetery_id: cemeteryId,
        },
      });
    });

    const geojson = {
      type: 'FeatureCollection',
      name: cemetery.name,
      cemetery_id: cemeteryId,
      exported_at: new Date().toISOString(),
      features,
    };

    const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = cemetery.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'cemetery';
    a.href = url;
    a.download = `${safeName}-status.geojson`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Cemeteries list state
  const [cemeteries, setCemeteries] = useState<Array<{
    id: string;
    name: string;
    location: string;
    polygonCoords: [number, number][];
    geojsonText: string;
    center: [number, number];
    zoom?: number;
  }>>([
    {
      id: DEFAULT_CEMETERY_ID,
      name: 'Himlayan Memorial Park',
      location: 'Metro Manila',
      polygonCoords: DEFAULT_HIMLAYAN_POLYGON,
      geojsonText: '',
      center: DEFAULT_MAP_CENTER,
    }
  ]);
  const [activeCemeteryId, setActiveCemeteryId] = useState(DEFAULT_CEMETERY_ID);

  // Delete Cemetery Confirmation Modal State
  const [showDeleteCemeteryPrompt, setShowDeleteCemeteryPrompt] = useState(false);
  const [deleteCemeteryConfirmWord, setDeleteCemeteryConfirmWord] = useState('');
  const [editCemeteryConfirmWord, setEditCemeteryConfirmWord] = useState('');
  const [showEditCemeteryConfirm, setShowEditCemeteryConfirm] = useState(false);
  const [editCemeteryConfirmError, setEditCemeteryConfirmError] = useState('');
  const [cemeteryToDelete, setCemeteryToDelete] = useState<{
    id: string;
    name: string;
    location: string;
    polygonCoords: [number, number][];
    geojsonText: string;
    center: [number, number];
  } | null>(null);

  // Add Cemetery Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [newCemeteryNameInput, setNewCemeteryNameInput] = useState('');
  const [newLocationInput, setNewLocationInput] = useState('');
  const [locationSuggestions, setLocationSuggestions] = useState<any[]>([]);
  const [isSearchingLocation, setIsSearchingLocation] = useState(false);
  const suppressLocationSearchRef = useRef(false);
  const [selectedLocationCoords, setSelectedLocationCoords] = useState<[number, number] | null>(null);
  const [newCemeteryImage, setNewCemeteryImage] = useState<string | null>(null);
  const [isLocationLocked, setIsLocationLocked] = useState(false);
  const [miniMapZoom, setMiniMapZoom] = useState(DEFAULT_MAP_ZOOM);
  const [addCemeteryCadImport, setAddCemeteryCadImport] = useState<CadImportResult | null>(null);
  const [addCemeteryCadError, setAddCemeteryCadError] = useState<string | null>(null);
  const addCemeteryFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (suppressLocationSearchRef.current) {
      suppressLocationSearchRef.current = false;
      return;
    }
    if (!newLocationInput || newLocationInput.trim().length < 2) {
      setLocationSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingLocation(true);
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(newLocationInput)}&limit=5`, {
          headers: { 'Accept-Language': 'en' }
        });
        const data = await res.json();
        if (Array.isArray(data)) {
          setLocationSuggestions(data);
        }
      } catch (err: any) {
        console.error('Location search error:', err);
      } finally {
        setIsSearchingLocation(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [newLocationInput]);

  // Connections and Drag Connect State
  const [connections, setConnections] = useState<Array<{ id: string; fromId: string; toId: string; cemetery_id?: string }>>([]);
  const [connectingNodeId, setConnectingNodeId] = useState<string | null>(null);

  const handlePlotClickForConnection = (targetPlotId: string) => {
    if (!connectingNodeId || connectingNodeId === targetPlotId) return;
    const sourcePlot = plots.find((p) => p.id === connectingNodeId);
    const targetPlot = plots.find((p) => p.id === targetPlotId);
    if (!sourcePlot || !targetPlot) return;

    if (sourcePlot.lot_type === 'border') {
      if (targetPlot.lot_type !== 'border') {
        alert('Border nodes can only connect to other border nodes.');
        setConnectingNodeId(null);
        return;
      }
    }
    if (sourcePlot.lot_type !== 'border' && targetPlot.lot_type === 'border') {
      alert('Other nodes cannot connect to border nodes.');
      setConnectingNodeId(null);
      return;
    }

    const exists = connections.some(
      (c) => (c.fromId === connectingNodeId && c.toId === targetPlotId) || (c.fromId === targetPlotId && c.toId === connectingNodeId)
    );
    if (!exists) {
      setConnections((prev) => [
        ...prev,
        {
          id: `conn-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          fromId: connectingNodeId,
          toId: targetPlotId,
          cemetery_id: activeCemeteryId,
        },
      ]);
    }
    setConnectingNodeId(null);
  };

  // Edit Cemetery Name Modal State
  const [showEditCemeteryModal, setShowEditCemeteryModal] = useState(false);
  const [editCemeteryNameInput, setEditCemeteryNameInput] = useState('');

  // Polygon Coordinates for Himlayan Cemetery
  const [polygonCoords, setPolygonCoords] = useState<[number, number][]>(DEFAULT_HIMLAYAN_POLYGON);

  // Load existing cemetery map GeoJSON and plots on mount
  useEffect(() => {
    const DEFAULT_CENTER: [number, number] = DEFAULT_MAP_CENTER;

    const buildCemeteryItemFromMap = (m: any): {
      id: string;
      name: string;
      location: string;
      polygonCoords: [number, number][];
      geojsonText: string;
      center: [number, number];
      zoom?: number;
    } => {
      const props = m.boundary_data?.features?.[0]?.properties || {};
      const geometry = m.boundary_data?.features?.[0]?.geometry;
      let polygonCoords: [number, number][] = [];
      if (geometry?.type === 'Polygon' && Array.isArray(geometry.coordinates?.[0])) {
        polygonCoords = geometry.coordinates[0]
          .filter((c: any) => Array.isArray(c) && c.length >= 2)
          .map((c: any) => [parseFloat(c[1]), parseFloat(c[0])] as [number, number]);
      }
      const first = polygonCoords[0] || DEFAULT_CENTER;
      const mapLat = parseFloat(m.lat);
      const mapLng = parseFloat(m.lng);
      return {
        id: m.cemetery_id || m.id,
        name: props.name || m.name || 'Himlayan Memorial Park',
        location: m.location || props.location || 'Metro Manila',
        polygonCoords,
        geojsonText: JSON.stringify(m.boundary_data || { type: 'FeatureCollection', features: [] }, null, 2),
        center: !isNaN(mapLat) && !isNaN(mapLng) ? ([mapLat, mapLng] as [number, number]) : first,
        zoom: m.zoom != null ? Number(m.zoom) : undefined,
      };
    };

    const fetchMapAndPlots = async () => {
      try {
        const [mapRes, plotsRes, connRes] = await Promise.all([
          window.axios.get('/api/cemetery-map'),
          window.axios.get('/api/plots', { params: { limit: 10000 } }),
          window.axios.get('/api/plot-connections').catch(() => ({ data: { success: false, data: [] } })),
        ]);

        if (mapRes.data?.success && Array.isArray(mapRes.data.data) && mapRes.data.data.length > 0) {
          const maps = mapRes.data.data;
          const byId = new Map<string, { id: string; name: string; location: string; polygonCoords: [number, number][]; geojsonText: string; center: [number, number]; zoom?: number }>();
          maps.forEach((m: any) => {
            const item = buildCemeteryItemFromMap(m);
            byId.set(item.id, item);
          });
          const built = Array.from(byId.values());

          const hasBaselinePlots = (plotsRes.data?.data ?? []).some((p: any) => !p.cemetery_id);
          if (hasBaselinePlots && !built.some((c: { id: string }) => c.id === DEFAULT_CEMETERY_ID)) {
            built.push({
              id: DEFAULT_CEMETERY_ID,
              name: 'Himlayan Memorial Park',
              location: 'Metro Manila',
              polygonCoords: DEFAULT_HIMLAYAN_POLYGON,
              geojsonText: '',
              center: DEFAULT_CENTER,
            });
          }

          const plotsList: any[] = plotsRes.data?.data ?? [];

          const createdAtOf = new Map<string, number>();
          (maps as any[]).forEach((m) => {
            const id = m.cemetery_id || m.id;
            const t = new Date(m.created_at || 0).getTime();
            const existing = createdAtOf.get(id);
            if (existing === undefined || t < existing) {
              createdAtOf.set(id, t);
            }
          });

          const orderedByCreated = [...built].sort(
            (a, b) => (createdAtOf.get(a.id) || 0) - (createdAtOf.get(b.id) || 0)
          );

          const hasData = (id: string) =>
            plotsList.some((p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === id);

          const urlCemeteryId = new URLSearchParams(window.location.search).get('cemeteryId');

          const target =
            (urlCemeteryId && orderedByCreated.find((c) => c.id === urlCemeteryId)) ||
            orderedByCreated.find((c) => hasData(c.id) || c.polygonCoords.length > 0) ||
            orderedByCreated[0] ||
            built[0];

          setCemeteries(orderedByCreated);
          setActiveCemeteryId((prev) => {
            if (urlCemeteryId && built.some((c) => c.id === urlCemeteryId)) {
              return urlCemeteryId;
            }
            const prevHasData = built.some((c) => c.id === prev && hasData(c.id));
            return prevHasData ? prev : target.id;
          });
          setCemeteryName(target.name);
          setLocation(target.location);
          setDescription((target as any).description || '');
          setGeojsonText(target.geojsonText);
          setPolygonCoords(target.polygonCoords);
          setNeedsBorderNode(target.polygonCoords.length === 0);
          polygonLoadedFromServerRef.current = target.polygonCoords.length > 0;
          if (map && target.center) {
            map.flyTo(target.center, target.zoom ?? DEFAULT_MAP_ZOOM, { duration: FLY_DURATION_SECONDS });
          }
        } else {
          // Initialize default GeoJSON
          const defaultGeoJson = {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: { name: cemeteryName, location },
                geometry: {
                  type: 'Polygon',
                  coordinates: [polygonCoords.map((c) => [c[1], c[0]])],
                },
              },
            ],
          };
          const defGeoStr = JSON.stringify(defaultGeoJson, null, 2);
          setGeojsonText(defGeoStr);
          setCemeteries([
            {
              id: DEFAULT_CEMETERY_ID,
              name: 'Himlayan Memorial Park',
              location: 'Metro Manila',
              polygonCoords: polygonCoords,
              geojsonText: defGeoStr,
              center: DEFAULT_MAP_CENTER,
            }
          ]);
        }

        if (plotsRes.data?.success) {
          if (isDraggingRef.current || editorDragRef.current) {
            // A drag is in progress; keep the locally-edited plots untouched.
            setPlots((prev) => {
              const activeIds = new Set(
                prev
                  .filter((p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId)
                  .map((p) => p.id)
              );
              if (activeIds.size === 0) return prev;
              const remote = (plotsRes.data.data || []) as Plot[];
              const remoteActive = remote.filter(
                (p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId
              );
              const localActive = prev.filter(
                (p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId
              );
              const localActiveById = new Map(localActive.map((p) => [p.id, p]));
              const newRemote = remoteActive.filter((p) => !localActiveById.has(p.id));
              const prevOthers = prev.filter(
                (p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) !== activeCemeteryId
              );
              return [...prevOthers, ...localActive, ...newRemote];
            });
          } else {
            // Full replace with server data, but keep optimistic plots whose
            // server save is still in flight so a freshly-placed box does not
            // vanish (and get deleted by the POST callback) during a remote
            // update.
            setPlots((prev) => {
              const serverPlots = (plotsRes.data.data || []) as Plot[];
              const serverIds = new Set(serverPlots.map((p) => p.id));
              const pendingLocals = prev.filter(
                (p) => pendingTempIdsRef.current.has(p.id) && !serverIds.has(p.id)
              );
              if (pendingLocals.length === 0) return serverPlots;
              return [...serverPlots, ...pendingLocals];
            });
          }
        }

        if (connRes.data?.success && Array.isArray(connRes.data.data)) {
          const loadedConnections = connRes.data.data.map((conn: any) => ({
            id: conn.id,
            fromId: conn.from_plot_id,
            toId: conn.to_plot_id,
            cemetery_id: conn.cemetery_id || undefined,
          }));
          setConnections((prev) => {
            const existingIds = new Set(prev.map((c) => c.id));
            const newConns = loadedConnections.filter((c: any) => !existingIds.has(c.id));
            return [...prev, ...newConns];
          });
        }
      } catch (err: any) {
        console.error('Failed to load engineer workspace data:', err?.response?.data || err);
      }
    };

    fetchMapAndPlots();

    const handleRemoteUpdate = () => {
      fetchMapAndPlots();
    };
    window.addEventListener('himlayan_plots_updated', handleRemoteUpdate);
    window.addEventListener('storage', handleRemoteUpdate);
    return () => {
      window.removeEventListener('himlayan_plots_updated', handleRemoteUpdate);
      window.removeEventListener('storage', handleRemoteUpdate);
    };
  }, []);

  // Live collaboration sync: periodically pull server plots/connections so a
  // co-engineer's changes appear without a manual refresh. Skipped while the
  // local user is actively dragging or placing something.
  useEffect(() => {
    if (!activeCemeteryId) return;
    const sync = async () => {
      if (isDraggingRef.current || editorDragRef.current) return;
      try {
        const [plotsRes, connRes] = await Promise.all([
          window.axios.get('/api/plots', { params: { limit: 10000 } }),
          window.axios.get('/api/plot-connections').catch(() => ({ data: { success: false, data: [] } })),
        ]);
        if (plotsRes.data?.success) {
          const incoming = (plotsRes.data.data || []) as Plot[];
          const incomingForCemetery = incoming.filter(
            (p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId
          );
          setPlots((prev) => {
            const prevActive = prev.filter(
              (p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId
            );
            const prevOthers = prev.filter(
              (p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) !== activeCemeteryId
            );
            if (prevActive.length === 0 && incomingForCemetery.length === 0) return prev;
            // Preserve local geometry for plots that already exist locally so a
            // sync that lands mid-resize/rotate cannot snap the box back to the
            // server's persisted size. New remote plots are still added.
            const localById = new Map(prevActive.map((p) => [p.id, p]));
            const merged = incomingForCemetery.map((p) => {
              const local = localById.get(p.id);
              if (!local) return p;
              return {
                ...p,
                width: local.width,
                height: local.height,
                lat: local.lat,
                lng: local.lng,
                rotation: local.rotation,
              };
            });
            // Keep optimistic plots whose server save is still in flight: they
            // are not in the server payload yet, but dropping them now makes the
            // background POST callback think the user deleted the box.
            const incomingIds = new Set(incomingForCemetery.map((p) => p.id));
            const pendingLocals = prevActive.filter(
              (p) => pendingTempIdsRef.current.has(p.id) && !incomingIds.has(p.id)
            );
            return [...prevOthers, ...merged, ...pendingLocals];
          });
        }
        if (connRes.data?.success && Array.isArray(connRes.data.data)) {
          setConnections((prev) => {
            const server = new Set((connRes.data.data as any[]).map((c) => c.id));
            return [...prev.filter((c) => !server.has(c.id)), ...connRes.data.data.map((c: any) => ({
              id: c.id,
              fromId: c.from_plot_id,
              toId: c.to_plot_id,
              cemetery_id: c.cemetery_id || undefined,
            }))];
          });
        }
      } catch {
        // Silent: a transient network error should not interrupt the session.
      }
    };
    sync();
    const timer = setInterval(sync, 8000);
    return () => clearInterval(timer);
  }, [activeCemeteryId]);

  // Fly to the active cemetery whenever the map becomes available or the selection changes
  useEffect(() => {
    if (!map || !activeCemeteryId) return;
    if (lastFlownCemeteryRef.current === activeCemeteryId) return;
    const cem = cemeteries.find((c) => c.id === activeCemeteryId);
    if (cem?.center) {
      lastFlownCemeteryRef.current = activeCemeteryId;
      map.flyTo(cem.center, cem.zoom ?? DEFAULT_MAP_ZOOM, { duration: FLY_DURATION_SECONDS });
    }
  }, [map, activeCemeteryId, cemeteries]);

  // Delete cemetery action
  const handleConfirmDeleteCemetery = async () => {
    if (!cemeteryToDelete) return;
    const targetId = cemeteryToDelete.id;

    // Filter out target plots
    const targetPlots = plots.filter(
      (p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === targetId || (targetId === DEFAULT_CEMETERY_ID && !p.cemetery_id)
    );

    for (const p of targetPlots) {
      try {
        await window.axios.delete('/api/plots/' + p.id);
      } catch (err: any) {
        console.error('Failed to delete plot:', err?.response?.data || err);
      }
    }

    setPlots((prev) =>
      prev.filter(
        (p) =>
          (p.cemetery_id || DEFAULT_CEMETERY_ID) !== targetId &&
          !(targetId === DEFAULT_CEMETERY_ID && !p.cemetery_id)
      )
    );

    const remaining = cemeteries.filter((c) => c.id !== targetId);
    setCemeteries(remaining);

    if (targetId !== DEFAULT_CEMETERY_ID) {
      try {
        await window.axios.delete('/api/cemetery-map', {
          params: { cemetery_id: targetId },
        });
      } catch (err: any) {
        console.error('Failed to delete cemetery:', err?.response?.data || err);
      }
    }

    if (activeCemeteryId === targetId) {
      if (remaining.length > 0) {
        const nextCem = remaining[0];
        setActiveCemeteryId(nextCem.id);
        setCemeteryName(nextCem.name);
        setLocation(nextCem.location);
        setPolygonCoords(nextCem.polygonCoords);
        setGeojsonText(nextCem.geojsonText);
        setNeedsBorderNode(nextCem.polygonCoords.length === 0);
        if (map && nextCem.center) {
          map.flyTo(nextCem.center, nextCem.zoom ?? DEFAULT_MAP_ZOOM, { duration: FLY_DURATION_SECONDS });
        }
      } else {
        setActiveCemeteryId('');
        setCemeteryName('');
        setLocation('');
        setPolygonCoords([]);
        setGeojsonText('');
      }
    }

    setShowDeleteCemeteryPrompt(false);
    setCemeteryToDelete(null);
  };

  // Automatically sync border connections and polygon coordinates for active cemetery
  useEffect(() => {
    if (!activeCemeteryId) return;
    const cemeteryBorders = plots.filter(
      (p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId
    );

    setConnections((prevConn) => {
      const nonBorderConns = prevConn.filter((c) => {
        if (c.cemetery_id && c.cemetery_id !== activeCemeteryId) return true;
        const f = plots.find((p) => p.id === c.fromId);
        const t = plots.find((p) => p.id === c.toId);
        const isBorderConn = f?.lot_type === 'border' && t?.lot_type === 'border';
        return !isBorderConn;
      });

      if (cemeteryBorders.length >= 2) {
        const sorted = sortBorderPlotsByPlacement(cemeteryBorders);

        const newBorderConns: Array<{ id: string; fromId: string; toId: string; cemetery_id: string }> = [];
        for (let i = 0; i < sorted.length; i++) {
          const curr = sorted[i];
          const next = sorted[(i + 1) % sorted.length];
          newBorderConns.push({
            id: `conn-border-${activeCemeteryId}-${i}-${curr.id}-${next.id}`,
            fromId: curr.id,
            toId: next.id,
            cemetery_id: activeCemeteryId,
          });
        }
        return [...nonBorderConns, ...newBorderConns];
      } else {
        return nonBorderConns;
      }
    });

    if (cemeteryBorders.length >= 3) {
      const sorted = sortBorderPlotsByPlacement(cemeteryBorders);
      setPolygonCoords(sorted.map((b) => [b.lat || 0, b.lng || 0] as [number, number]));
      polygonLoadedFromServerRef.current = false;
      setNeedsBorderNode(false);
    } else if (!polygonLoadedFromServerRef.current) {
      setPolygonCoords([]);
      setNeedsBorderNode(true);
    }
  }, [plots, activeCemeteryId]);

  const handleSaveBoundary = async () => {
    setSaving(true);
    setSavedSuccess(false);
    try {
      const hasPolygon = Array.isArray(polygonCoords) && polygonCoords.length >= 3;
      let parsedJson: any;
      if (hasPolygon) {
        parsedJson = {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { name: cemeteryName, location },
              geometry: {
                type: 'Polygon',
                coordinates: [polygonCoords.map((c) => [c[1], c[0]])],
              },
            },
          ],
        };
      } else {
        try {
          parsedJson = JSON.parse(geojsonText);
        } catch (e) {
          parsedJson = { type: 'FeatureCollection', features: [] };
        }
      }

      const currentCemetery = cemeteries.find((c) => c.id === activeCemeteryId);
      const res = await window.axios.post('/api/cemetery-map', {
        name: cemeteryName,
        description,
        boundary_data: parsedJson,
        cemetery_id: activeCemeteryId,
        lat: currentCemetery?.center?.[0],
        lng: currentCemetery?.center?.[1],
        location: currentCemetery?.location,
        zoom: currentCemetery?.zoom,
      });

      if (res.data?.success) {
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 4000);
      }
    } catch (err: any) {
      console.error('Failed to save cemetery boundary:', err?.response?.data || err);
      console.error('HTTP status:', err?.response?.status);
    } finally {
      setSaving(false);
    }
  };

  const handleAddCemeteryImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNewCemeteryImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddNewCemetery = async () => {
    if (!newCemeteryNameInput.trim()) return;
    const addedName = newCemeteryNameInput.trim();
    const addedLocation = newLocationInput.trim() || 'Solano';

    let lat = DEFAULT_MAP_CENTER[0];
    let lon = DEFAULT_MAP_CENTER[1];

    if (selectedLocationCoords) {
      lat = selectedLocationCoords[0];
      lon = selectedLocationCoords[1];
    } else if (newLocationInput.trim()) {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(newLocationInput)}&limit=1`);
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          lat = parseFloat(data[0].lat);
          lon = parseFloat(data[0].lon);
        }
      } catch (e) {
        // fallback
      }
    }

    setPolygonCoords([]);
    setNeedsBorderNode(true);
    setActiveGisTool('border');

    if (map) {
      map.flyTo([lat, lon], miniMapZoom, { duration: FLY_DURATION_SECONDS });
    }

    setCemeteryName(addedName);
    setLocation(addedLocation);

    const newGeoJson = {
      type: 'FeatureCollection',
      features: [],
    };
    const newGeoStr = JSON.stringify(newGeoJson, null, 2);
    setGeojsonText(newGeoStr);

    const newId = 'cemetery-' + Date.now();
    const newCemeteryItem = {
      id: newId,
      name: addedName,
      location: addedLocation,
      polygonCoords: [],
      geojsonText: newGeoStr,
      center: [lat, lon] as [number, number],
      zoom: miniMapZoom,
    };

    setCemeteries((prev) => [...prev, newCemeteryItem]);
    setActiveCemeteryId(newId);

    try {
      await window.axios.post('/api/cemetery-map', {
        name: addedName,
        description: '',
        image: newCemeteryImage || null,
        boundary_data: newGeoJson,
        cemetery_id: newId,
        lat,
        lng: lon,
        location: addedLocation,
        zoom: miniMapZoom,
      });
    } catch (err: any) {
      console.error('Failed to persist new cemetery:', err?.response?.data || err);
      console.error('HTTP status:', err?.response?.status);
    }

    if (addCemeteryCadImport && addCemeteryCadImport.boxes.length > 0) {
      const ctx = defaultProjectContext(lat, lon, 1);
      const projected = projectCadLayout(addCemeteryCadImport.boxes, ctx);
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        try {
          await window.axios.post('/api/plots', {
            plot_number: `CAD-${newId.slice(-6)}-${i + 1}`,
            section: 'A',
            lot_type: 'single',
            capacity: 1,
            status: 'available',
            lat: p.lat,
            lng: p.lng,
            width: Math.round(p.width),
            height: Math.round(p.height),
            rotation: Math.round(p.rotation),
            cemetery_id: newId,
            notes: `Imported from CAD layout (${addCemeteryCadImport.fileName})`,
          });
        } catch (err: any) {
          console.error('Failed to persist imported CAD plot:', err?.response?.data || err);
        }
      }
    }

    setShowAddModal(false);
    setNewCemeteryNameInput('');
    setNewLocationInput('');
    setSelectedLocationCoords(null);
    setLocationSuggestions([]);
    setNewCemeteryImage(null);
    setIsLocationLocked(false);
    setAddCemeteryCadImport(null);
    setAddCemeteryCadError(null);
  };

  const handleUpdateCemeteryName = () => {
    if (!editCemeteryNameInput.trim()) return;
    setEditCemeteryConfirmWord('');
    setEditCemeteryConfirmError('');
    setShowEditCemeteryConfirm(true);
  };

  const confirmUpdateCemeteryName = () => {
    if (editCemeteryConfirmWord.trim().toUpperCase() !== 'UPDATE') {
      setEditCemeteryConfirmError('Please type "UPDATE" to confirm your changes.');
      return;
    }
    const updatedName = editCemeteryNameInput.trim();
    const updatedLoc = location;
    setCemeteryName(updatedName);
    setLocation(updatedLoc);

    let updatedGeoStr = geojsonText;
    try {
      const parsed = JSON.parse(geojsonText || '{}');
      if (parsed.features && parsed.features[0]) {
        parsed.features[0].properties = {
          ...parsed.features[0].properties,
          name: updatedName,
          location: updatedLoc,
        };
        updatedGeoStr = JSON.stringify(parsed, null, 2);
        setGeojsonText(updatedGeoStr);
      }
    } catch {
      // ignore
    }

    setCemeteries((prev) =>
      prev.map((c) =>
        c.id === activeCemeteryId
          ? { ...c, name: updatedName, location: updatedLoc, geojsonText: updatedGeoStr }
          : c
      )
    );

    setShowEditCemeteryConfirm(false);
    setEditCemeteryConfirmWord('');
    setEditCemeteryConfirmError('');
    setShowEditCemeteryModal(false);
  };

  const filteredPlots = plots.filter((p) => {
    if ((p.cemetery_id || DEFAULT_CEMETERY_ID) !== activeCemeteryId) return false;
    return searchQuery
      ? p.plot_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.section.toLowerCase().includes(searchQuery.toLowerCase())
      : true;
  });

  const handleUpdateSelection = (id: string, updates: any) => {
    // If the plot is still under a temporary id that has since been swapped to its
    // real server id (background save completed mid-drag), redirect the update so
    // the resize/move is applied to the live block instead of being dropped.
    const targetId = tempIdSwapRef.current.get(id) || id;
    const isMulti = selectedPlots.length > 1 && selectedPlots.some((item) => item.id === targetId);
    if (isMulti) {
      if (Object.keys(dragStartRotationsRef.current).length === 0) {
        const initialRotations: Record<string, number> = {};
        const initialPositions: Record<string, { lat: number; lng: number }> = {};
        selectedPlots.forEach((item) => {
          initialRotations[item.id] = item.rotation || 0;
          initialPositions[item.id] = { lat: item.lat || FALLBACK_PLOT_LAT, lng: item.lng || FALLBACK_PLOT_LNG };
        });
        dragStartRotationsRef.current = initialRotations;
        dragStartPlotsPositionsRef.current = initialPositions;
      }

      const deltaRotation = updates.rotation !== undefined ? (updates.rotation - (dragStartRotationsRef.current[id] || 0)) : 0;

      const positions = Object.values(dragStartPlotsPositionsRef.current) as Array<{ lat: number; lng: number }>;
      const cLat = positions.reduce((sum, p) => sum + p.lat, 0) / positions.length;
      const cLng = positions.reduce((sum, p) => sum + p.lng, 0) / positions.length;

      const rad = -(deltaRotation * Math.PI) / 180;

      const updatedPositionsMap = new Map<string, { lat: number; lng: number; rotation?: number }>();

      selectedPlots.forEach((item) => {
        const initPos = dragStartPlotsPositionsRef.current[item.id] || { lat: item.lat || FALLBACK_PLOT_LAT, lng: item.lng || FALLBACK_PLOT_LNG };
        const dLat = initPos.lat - cLat;
        const dLng = initPos.lng - cLng;
        const newLat = cLat + dLat * Math.cos(rad) + dLng * Math.sin(rad);
        const newLng = cLng - dLat * Math.sin(rad) + dLng * Math.cos(rad);
        const newRot = updates.rotation !== undefined ? ((dragStartRotationsRef.current[item.id] || 0) + deltaRotation) : item.rotation;

        updatedPositionsMap.set(item.id, { lat: newLat, lng: newLng, rotation: newRot });

        const marker = markerRefs.current.get(item.id);
        if (marker) {
          marker.setLatLng([newLat, newLng]);
        }
      });

      setPlots((prev) => prev.map((item) => {
        const newCoords = updatedPositionsMap.get(item.id);
        if (newCoords) {
          const nextItem = { ...item, lat: newCoords.lat, lng: newCoords.lng };
          if (newCoords.rotation !== undefined) nextItem.rotation = newCoords.rotation;
          if (updates.width !== undefined) nextItem.width = updates.width;
          if (updates.height !== undefined) nextItem.height = updates.height;
          return nextItem;
        }
        return item;
      }));

      setSelectedPlots((prev) => prev.map((item) => {
        const newCoords = updatedPositionsMap.get(item.id);
        if (newCoords) {
          const nextItem = { ...item, lat: newCoords.lat, lng: newCoords.lng };
          if (newCoords.rotation !== undefined) nextItem.rotation = newCoords.rotation;
          if (updates.width !== undefined) nextItem.width = updates.width;
          if (updates.height !== undefined) nextItem.height = updates.height;
          return nextItem;
        }
        return item;
      }));

      if ((updates as any)._isFinal) {
        const { _isFinal, ...cleanUpdates } = updates as any;
        selectedPlots.forEach((item) => {
          const newCoords = updatedPositionsMap.get(item.id);
          const nextClean = { ...cleanUpdates };
          if (newCoords) {
            nextClean.lat = newCoords.lat;
            nextClean.lng = newCoords.lng;
            if (newCoords.rotation !== undefined) nextClean.rotation = newCoords.rotation;
          }
          updatePlotField(item.id, nextClean);
        });
        dragStartRotationsRef.current = {};
        dragStartPlotsPositionsRef.current = {};
      }
    } else {
      setPlots((prev) => prev.map((item) => (item.id === targetId ? { ...item, ...updates } : item)));
      setSelectedPlots((prev) => prev.map((item) => (item.id === targetId ? { ...item, ...updates } : item)));
      setSelectedPlot((prev) => (prev && prev.id === targetId ? { ...prev, ...updates } : prev));

      if ((updates as any)._isFinal) {
        const { _isFinal, ...cleanUpdates } = updates as any;
        updatePlotField(targetId, cleanUpdates);
      }
    }
  };

  return (
    <div className="h-screen w-screen bg-slate-950 font-body text-slate-900 flex flex-col relative overflow-hidden">
      {/* Top Header Navbar */}
      <Navbar
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onLogout={handlePromptLogout}
        onSaveAssets={handleSaveAllAssets}
        cemeteryId={activeCemeteryId}
        cemeteries={cemeteries.map((c) => ({ id: c.id, name: c.name }))}
        onDownloadCemetery={handleDownloadCemetery}
      />

      {/* Main Full View OpenStreetMap Container */}
      <div
        className="flex-1 w-full h-[calc(100vh-64px)] sm:h-[calc(100vh-80px)] mt-16 sm:mt-20 relative z-0"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={handleDrop}
      >
        {/* Connecting Mode Banner */}
        {connectingNodeId && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 bg-teal-600 text-white px-5 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3 text-xs font-bold animate-in fade-in slide-in-from-top-4 border border-teal-500/50">
            <span className="flex items-center gap-2">
              <Share2 className="w-4 h-4 animate-spin" />
              <span>Connecting node #{plots.find((p) => p.id === connectingNodeId)?.plot_number}. Click another path node or plot box to connect.</span>
            </span>
            <button
              onClick={() => setConnectingNodeId(null)}
              className="bg-white/20 hover:bg-white/30 text-white px-3 py-1 rounded-xl text-[11px] transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
        {/* Floating Top Right Save Control Stack (Outside Header) */}
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute top-4 right-4 sm:right-8 z-30 flex flex-col items-end gap-2"
        >
          <div className="flex items-center gap-2">
            {/* Import CAD Layout Button (left of Save) */}
            <CadLayoutImportButton
              onImport={handleCadImport}
              onError={setCadImportError}
              title="Import cemetery layout from a CAD/DXF drawing"
              className="bg-slate-900/90 backdrop-blur-md hover:bg-slate-800 text-emerald-300 font-bold text-xs py-2.5 px-4 rounded-xl shadow-xl flex items-center gap-2 border border-slate-700/80 transition-all cursor-pointer active:scale-95"
              label={
                <>
                  <Upload className="w-4 h-4 text-emerald-400" />
                  <span>{isCadImporting ? 'Importing…' : 'Import CAD Layout'}</span>
                </>
              }
            />

            {/* Green Save Button (outside header) */}
            <button
              onClick={handleSaveAllAssets}
              disabled={saving}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2.5 px-4 rounded-xl shadow-xl flex items-center gap-2 border border-emerald-500/50 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
              title="Save placed assets for currently equipped cemetery tab"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-100" />
              <span>{saving ? 'Saving...' : 'Save Placed Assets'}</span>
            </button>
          </div>

          {savedSuccess && (
            <div className="bg-emerald-500 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg shadow-md flex items-center gap-1.5 animate-in fade-in zoom-in-95">
              <Check className="w-3.5 h-3.5" />
              <span>Assets saved for {cemeteryName}!</span>
            </div>
          )}
        </div>
        {/* Floating Top Left Cemetery Selector & Manager Box */}
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute top-4 left-4 sm:left-8 z-30 max-w-xs w-full"
        >
          <div className="bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-2xl p-3 shadow-2xl space-y-2 text-white">
            {/* Top Back Link */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-800/80 px-1">
              <button
                onClick={() => router.visit('/engineer/home')}
                className="text-xs font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1.5 transition-colors group/back cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 group-hover/back:-translate-x-1 transition-transform" />
                <span>All Cemeteries</span>
              </button>
              <span className="text-[10px] text-slate-400 font-mono">
                {cemeteries.length} Total
              </span>
            </div>

            {/* Render all cemetery tabs */}
            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
              {cemeteries.map((cem) => {
                const isActive = cem.id === activeCemeteryId;
                return (
                  <div
                    key={cem.id}
                    onClick={() => {
                      setActiveCemeteryId(cem.id);
                      setCemeteryName(cem.name);
                      setLocation(cem.location);
                      setPolygonCoords(cem.polygonCoords);
                      setGeojsonText(cem.geojsonText);
                      setNeedsBorderNode(cem.polygonCoords.length === 0);
                      if (map && cem.center) {
                        map.flyTo(cem.center, cem.zoom ?? DEFAULT_MAP_ZOOM, { duration: FLY_DURATION_SECONDS });
                      }
                    }}
                    className={`w-full text-slate-900 rounded-full px-4 py-2.5 text-xs font-bold font-body flex items-center justify-between shadow-sm border transition-all cursor-pointer ${
                      isActive ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/30' : 'bg-slate-100 hover:bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className={`w-2.5 h-2.5 rounded-full ${isActive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'} shrink-0`} />
                      <span className="truncate font-bold">{cem.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 ml-1.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveCemeteryId(cem.id);
                          setCemeteryName(cem.name);
                          setLocation(cem.location);
                          setPolygonCoords(cem.polygonCoords);
                          setGeojsonText(cem.geojsonText);
                          setEditCemeteryNameInput(cem.name);
                          setShowEditCemeteryModal(true);
                        }}
                        className="p-1 text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-full transition-colors cursor-pointer"
                        title="Edit Cemetery Name"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setCemeteryToDelete(cem);
                          setDeleteCemeteryConfirmWord('');
                          setShowDeleteCemeteryPrompt(true);
                        }}
                        className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors cursor-pointer"
                        title="Delete Cemetery"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Button 2: Add new cemetery map */}
            <button
              onClick={() => {
                setNewCemeteryNameInput('');
                setNewLocationInput('');
                setSelectedLocationCoords(null);
                setLocationSuggestions([]);
                setMiniMapZoom(DEFAULT_MAP_ZOOM);
                setShowAddModal(true);
              }}
              className="w-full text-slate-900 rounded-full px-4 py-2.5 text-xs font-bold font-body flex items-center justify-between shadow-sm border transition-all cursor-pointer bg-white border-emerald-500 ring-2 ring-emerald-500/30"
            >
              <span className="text-emerald-700 font-bold pl-1">Add new cemetery map</span>
              <div className="w-6 h-6 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white flex items-center justify-center shadow-xs shrink-0">
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              </div>
            </button>
          </div>
        </div>

        {/* Workspace Mode Controls (Select/Pan) — positioned below cemetery tabs */}
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <WorkspaceModeControls mode={ws.mode} onSetMode={(m) => m === 'select' ? ws.setSelectMode() : ws.setPanMode()} />
        </div>

        {/* Layer Visibility Panel */}
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute top-4 left-4 sm:left-8 z-30 mt-[340px]"
        >
          <LayerVisibilityPanel
            visibility={ws.layerVisibility}
            onToggleLayer={ws.toggleLayer}
            onTogglePolygonSub={ws.togglePolygonSub}
            onTogglePlotSub={ws.togglePlotSub}
            onTogglePathSub={ws.togglePathSub}
            onShowAll={ws.showAllLayers}
            onHideAll={ws.hideAllLayers}
            onReset={ws.resetLayers}
          />
        </div>

        {/* Editable Layer Panel */}
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute top-4 left-4 sm:left-8 z-30 mt-[620px]"
        >
          <EditableLayerPanel
            editableLayer={ws.editableLayer}
            onSetEditableLayer={ws.setEditableLayer}
          />
        </div>

        {/* Property Inspector */}
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute top-4 left-4 sm:left-8 z-30 mt-[820px]"
        >
          <PropertyInspector
            selectedPlot={selectedPlot}
            selectedPlots={selectedPlots}
          />
        </div>

        <MapContainer
          center={DEFAULT_MAP_CENTER}
          zoom={DEFAULT_MAP_ZOOM}
          maxZoom={24}
          minZoom={19}
          maxBoundsViscosity={0.8}
          scrollWheelZoom={true}
          dragging={true}
          touchZoom={false}
          doubleClickZoom={false}
          keyboard={false}
          boxZoom={false}
          zoomControl={false}
          className={`h-full w-full z-10 ${isShiftPressed || ws.isSelectMode || activeGisTool === 'block' ? 'cursor-crosshair' : ''}`}
          style={{ height: '100%', width: '100%' }}
        >
          <ZoomControl position="bottomright" />
          <MapCoordsReadout />
          <MapResizer />
          <MapViewConstraints
            activeCemeteryId={activeCemeteryId}
            polygonCoords={polygonCoords}
            plots={plots}
            fallbackCenter={cemeteries.find((c) => c.id === activeCemeteryId)?.center ?? DEFAULT_MAP_CENTER}
          />
            <MapEventsCapture
              setMapInstance={setMap}
              onMapClick={handleMapClick}
              onDropTool={addPlotAtLocation}
              onAddPlot={addPlotAtLocation}
              activeGisTool={activeGisTool}
              setActiveGisTool={setActiveGisTool}
              plots={useMemo(
                () => plots.filter((p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId),
                [plots, activeCemeteryId]
              )}
              ignoreMapClickRef={ignoreMapClickRef}
              onPlotsSelected={useCallback((selected: Plot[], isAppend?: boolean) => {
                if (isAppend) {
                  setSelectedPlots((prev) => {
                    const existingIds = new Set(prev.map((p) => p.id));
                    const combined = [...prev, ...selected.filter((p) => !existingIds.has(p.id))];
                    return combined;
                  });
                } else {
                  setSelectedPlots(selected);
                }
                if (selected.length > 0) {
                  setSelectedPlot(null); // Clear single selection if multiple selected
                }
              }, [])}
            />
          
          {(() => {
            if (selectedPlots.length > 1) {
              return (
                <MultiSelectOverlay
                  plots={selectedPlots}
                  map={map}
                  zoomLevel={zoomLevel}
ignoreMapClickRef={ignoreMapClickRef}
                   onDelete={() => removeMultiplePlots(selectedPlots)}
                   onUpdate={handleUpdateSelection}
                   editorDragRef={editorDragRef}
                 />
              );
            }
            const activeOverlays = selectedPlots.length > 0 ? selectedPlots : (selectedPlot ? [selectedPlot] : []);
            return activeOverlays.map((p, idx) => (
              <PlotEditorOverlay 
                key={p.id}
                plot={p} 
                map={map}
                marker={markerRefs.current.get(p.id)}
                zoomLevel={zoomLevel} 
                onDelete={selectedPlots.length > 1 ? () => removeMultiplePlots(selectedPlots) : removePlot}
                ignoreMapClickRef={ignoreMapClickRef}
                hideControls={selectedPlots.length > 1 && idx !== 0}
                activeGisTool={activeGisTool}
                editorDragRef={editorDragRef}
                onUpdate={handleUpdateSelection}
              />
            ));
          })()}

          <TileLayer
            key={activeTile}
            attribution={TILE_URLS[activeTile].attribution}
            url={TILE_URLS[activeTile].url}
            maxZoom={24}
            maxNativeZoom={TILE_URLS[activeTile].maxNativeZoom}
          />

          {/* Master Perimeter Polygon Overlay (Clustered per distinct border group) */}
          {ws.shouldRender.polygon && (() => {
            const borderPlots = plots.filter((p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);
            if (borderPlots.length === 0) {
              if (polygonCoords.length >= 3) {
                return (
                  <Polygon
                    interactive={false}
                    positions={polygonCoords}
                    pathOptions={{
                      color: '#059669',
                      fillColor: '#10b981',
                      fillOpacity: 0.25,
                      weight: 3.5,
                      dashArray: '4, 8',
                    }}
                  />
                );
              }
              return null;
            }

            // Group border plots into spatial / connected components clusters
            const visited = new Set<string>();
            const clusters: Plot[][] = [];
            const adj = new Map<string, string[]>();
            borderPlots.forEach(b => adj.set(b.id, []));
            connections.forEach(conn => {
              if (adj.has(conn.fromId) && adj.has(conn.toId)) {
                adj.get(conn.fromId)!.push(conn.toId);
                adj.get(conn.toId)!.push(conn.fromId);
              }
            });

            borderPlots.forEach(startNode => {
              if (!visited.has(startNode.id)) {
                const cluster: Plot[] = [];
                const queue: Plot[] = [startNode];
                visited.add(startNode.id);

                while (queue.length > 0) {
                  const curr = queue.shift()!;
                  cluster.push(curr);

                  const neighbors = adj.get(curr.id) || [];
                  neighbors.forEach(nId => {
                    const nPlot = borderPlots.find(b => b.id === nId);
                    if (nPlot && !visited.has(nPlot.id)) {
                      visited.add(nPlot.id);
                      queue.push(nPlot);
                    }
                  });


                }
                clusters.push(cluster);
              }
            });

            return (
              <>
                {clusters.map((cluster, cIdx) => {
                  let sortedCluster: Plot[] = [];
                  const clusterIds = new Set(cluster.map(p => p.id));
                  const startNode = cluster.reduce((min, p) => ((p.lng || 0) < (min.lng || 0) ? p : min), cluster[0]);
                  const path: Plot[] = [];
                  const pathVisited = new Set<string>();

                  let currId: string | null = startNode.id;
                  while (currId && clusterIds.has(currId) && !pathVisited.has(currId)) {
                    pathVisited.add(currId);
                    const currPlot = cluster.find(p => p.id === currId);
                    if (currPlot) path.push(currPlot);

                    const neighbors: string[] = adj.get(currId) || [];
                    const nextId: string | undefined = neighbors.find((nId: string) => clusterIds.has(nId) && !pathVisited.has(nId));
                    currId = nextId || null;
                  }

                  if (path.length === cluster.length) {
                    sortedCluster = path;
                  } else {
                    sortedCluster = sortBorderPlotsByPlacement(cluster);
                  }

                  const polyCoords: [number, number][] = sortedCluster.map((p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number]);

                  if (polyCoords.length < 2) return null;

                  return (
                    <React.Fragment key={`cluster-${cIdx}`}>
                      {polyCoords.length >= 3 && (
                        <Polygon
                          interactive={false}
                          positions={polyCoords}
                          pathOptions={{
                            color: '#059669',
                            fillColor: '#10b981',
                            fillOpacity: 0.25,
                            weight: 3.5,
                            dashArray: '4, 8',
                          }}
                        />
                      )}
                      <Polyline
                        interactive={false}
                        positions={polyCoords.length >= 3 ? [...polyCoords, polyCoords[0]] : polyCoords}
                        pathOptions={{
                          color: '#10b981',
                          weight: 4,
                          dashArray: '4, 4',
                          lineCap: 'round',
                          lineJoin: 'round',
                        }}
                      />
                    </React.Fragment>
                  );
                })}
              </>
            );
          })()}

          {/* User-Established Connections (Polylines) */}
          {ws.shouldRender.pathing && ws.layerVisibility.pathSub.connections && connections
            .filter((c) => !c.cemetery_id || c.cemetery_id === activeCemeteryId)
            .map((conn) => {
              const fromPlot = plots.find((p) => p.id === conn.fromId);
              const toPlot = plots.find((p) => p.id === conn.toId);
              if (!fromPlot || !toPlot) return null;
              const fLat = fromPlot.lat || FALLBACK_PLOT_LAT;
              const fLng = fromPlot.lng || FALLBACK_PLOT_LNG;
              const tLat = toPlot.lat || FALLBACK_PLOT_LAT;
              const tLng = toPlot.lng || FALLBACK_PLOT_LNG;
              return (
                <Polyline
                  key={conn.id}
                  interactive={false}
                  positions={[[fLat, fLng], [tLat, tLng]]}
                  pathOptions={{
                    color: '#14b8a6',
                    weight: 3,
                    dashArray: '4, 4',
                    opacity: 0.85,
                  }}
                />
              );
            })}

          {/* Individual Plot Markers */}
          {(() => {
            const firstPathPlotId = plots.find((p) => p.lot_type === 'entrance')?.id || plots.find((p) => p.lot_type === 'path')?.id;
            return filteredPlots
              .filter((plot) => {
                // Check layer visibility for this plot type
                if (plot.lot_type === 'path' || plot.lot_type === 'entrance') {
                  return ws.shouldRender.pathing && ws.layerVisibility.pathSub.nodes;
                }
                if (plot.lot_type === 'border') {
                  return ws.shouldRender.polygon && ws.layerVisibility.polygonSub.borderNodes;
                }
                if (!ws.shouldRender.plots) return false;
                // Check sub-layer toggles
                if (plot.lot_type === 'single' && !ws.layerVisibility.plotSub.single) return false;
                if (plot.lot_type === 'apartment' && !ws.layerVisibility.plotSub.apartment) return false;
                if (plot.lot_type === 'family' && !ws.layerVisibility.plotSub.ground) return false;
                if (plot.lot_type === 'block' && !ws.layerVisibility.plotSub.block) return false;
                return true;
              })
              .map((plot) => (
              <Marker
                key={plot.id}
                ref={(ref) => {
                  if (ref) {
                    markerRefs.current.set(plot.id, ref);
                    (ref as any).plotId = plot.id;
                  } else {
                    markerRefs.current.delete(plot.id);
                  }
                }}
                position={[plot.lat || FALLBACK_PLOT_LAT, plot.lng || FALLBACK_PLOT_LNG]}
                icon={createPlotIcon(
                  plot,
                  selectedPlots.some((p) => p.id === plot.id),
                  zoomLevel,
                  firstPathPlotId === plot.id,
                  showAvailable,
                  showReserved,
                  showOccupied
                )}
                draggable={!isShiftPressed || selectedPlots.some((p) => p.id === plot.id)}
              eventHandlers={{
                add: (e) => {
                  (e.target as any).plotId = plot.id;
                },
                dragstart: (e) => {
                  isDraggingRef.current = true;
                  saveToUndoStack();
                  const marker = e.target;
                  (marker as any).plotId = plot.id;
                  const startPos = marker.getLatLng();
                  dragStartLatLngRef.current = startPos;
                  dragLastGoodPosRef.current = { lat: startPos.lat, lng: startPos.lng };

                  const isPlotSelected = selectedPlots.some((p) => p.id === plot.id);
                  const initialPositions: Record<string, { lat: number; lng: number }> = {};

                  const activeSelection = (isPlotSelected && selectedPlots.length > 0) ? selectedPlots : [plot];
                  activeSelection.forEach((p) => {
                    initialPositions[p.id] = {
                      lat: p.lat || FALLBACK_PLOT_LAT,
                      lng: p.lng || FALLBACK_PLOT_LNG
                    };
                  });
                  dragStartPlotsPositionsRef.current = initialPositions;

                  const otherMarkers: { layer: L.Marker; initialLat: number; initialLng: number }[] = [];
                  activeSelection.forEach((p) => {
                    if (p.id !== plot.id) {
                      const layer = markerRefs.current.get(p.id);
                      if (layer) {
                        const initial = initialPositions[p.id];
                        if (initial) {
                          otherMarkers.push({
                            layer,
                            initialLat: initial.lat,
                            initialLng: initial.lng
                          });
                        }
                      }
                    }
                  });
                  dragOtherMarkersRef.current = otherMarkers;
                },
                drag: (e) => {
                  if (!dragStartLatLngRef.current) return;
                  const marker = e.target;
                  const currentPos = marker.getLatLng();
                  const startPos = dragStartLatLngRef.current;
                  const deltaLat = currentPos.lat - startPos.lat;
                  const deltaLng = currentPos.lng - startPos.lng;

                  // Live boundary clamp: keep the dragged marker inside the placed border perimeter
                  const boundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);
                  const primaryIsBorder = plot.lot_type === 'border';
                  const proposed: [number, number] = [startPos.lat + deltaLat, startPos.lng + deltaLng];
                  let allowMove = primaryIsBorder || boundary.length < 3 || isPointInPolygon(proposed, boundary);

                  // Border node drag must not push any asset (box / node) outside the enclosed perimeter
                  if (allowMove && primaryIsBorder) {
                    const proposedPolygon = getProposedBoundaryPolygon(plots, activeCemeteryId, plot.id, proposed);
                    if (proposedPolygon.length >= 3) {
                      const oldBoundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);
                      const initialPositions = dragStartPlotsPositionsRef.current;
                      const anyAssetEjected = plots.some((p) => {
                        if (p.lot_type === 'border') return false;
                        if ((p.cemetery_id || DEFAULT_CEMETERY_ID) !== activeCemeteryId) return false;
                        const init = initialPositions[p.id];
                        const assetLat = init ? init.lat + deltaLat : (p.lat || FALLBACK_PLOT_LAT);
                        const assetLng = init ? init.lng + deltaLng : (p.lng || FALLBACK_PLOT_LNG);
                        const wasInside = oldBoundary.length < 3 || isPointInPolygon([assetLat, assetLng], oldBoundary);
                        const willBeInside = isPointInPolygon([assetLat, assetLng], proposedPolygon);
                        return wasInside && !willBeInside;
                      });
                      if (anyAssetEjected) {
                        allowMove = false;
                      }
                    }
                  }

                  if (!allowMove) {
                    const good = dragLastGoodPosRef.current || { lat: startPos.lat, lng: startPos.lng };
                    marker.setLatLng([good.lat, good.lng]);
                    return;
                  }
                  dragLastGoodPosRef.current = { lat: startPos.lat + deltaLat, lng: startPos.lng + deltaLng };

                  if (dragOtherMarkersRef.current) {
                    dragOtherMarkersRef.current.forEach(({ layer, initialLat, initialLng }) => {
                      layer.setLatLng([initialLat + deltaLat, initialLng + deltaLng]);
                    });
                  }

                  const initialPositions = dragStartPlotsPositionsRef.current;
                  if (initialPositions && Object.keys(initialPositions).length > 0) {
                    setPlots((prev) =>
                      prev.map((p) => {
                        const init = initialPositions[p.id];
                        if (init) {
                          return {
                            ...p,
                            lat: init.lat + deltaLat,
                            lng: init.lng + deltaLng,
                          };
                        }
                        return p;
                      })
                    );
                  }
                },
                dragend: async (e) => {
                  if (!dragStartLatLngRef.current) return;
                  const marker = e.target;
                  const currentPos = marker.getLatLng();
                  const startPos = dragStartLatLngRef.current;
                  const deltaLat = currentPos.lat - startPos.lat;
                  const deltaLng = currentPos.lng - startPos.lng;

                  // Verify boundary constraints
                  const isPlotSelected = selectedPlots.some((p) => p.id === plot.id);
                  const activePolygon = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);

                  if (activePolygon.length >= 3 && plot.lot_type !== 'border') {
                    const isInside = isPointInPolygon([currentPos.lat, currentPos.lng], activePolygon);
                    if (!isInside) {
                      marker.setLatLng([startPos.lat, startPos.lng]);
                      if (dragOtherMarkersRef.current) {
                        dragOtherMarkersRef.current.forEach(({ layer, initialLat, initialLng }) => {
                          layer.setLatLng([initialLat, initialLng]);
                        });
                      }
                      // Revert React state back to pre-drag positions
                      setPlots((prev) =>
                        prev.map((p) => {
                          const initial = dragStartPlotsPositionsRef.current[p.id];
                          if (initial) return { ...p, lat: initial.lat, lng: initial.lng };
                          return p;
                        })
                      );
                      if (isPlotSelected) {
                        setSelectedPlots((prev) =>
                          prev.map((p) => {
                            const initial = dragStartPlotsPositionsRef.current[p.id];
                            if (initial) return { ...p, lat: initial.lat, lng: initial.lng };
                            return p;
                          })
                        );
                      } else {
                        const initial = dragStartPlotsPositionsRef.current[plot.id];
                        if (initial) {
                          setSelectedPlot((p) => p && p.id === plot.id ? { ...p, lat: initial.lat, lng: initial.lng } : p);
                        }
                      }
                      alert('Cannot move plot outside the created cemetery border perimeter.');
                      dragStartLatLngRef.current = null;
                      dragStartPlotsPositionsRef.current = {};
                      dragOtherMarkersRef.current = [];
                      dragLastGoodPosRef.current = null;
                      setTimeout(() => { isDraggingRef.current = false; }, 150);
                      return;
                    }
                  }

                  const activeSelection = isPlotSelected && selectedPlots.length > 0 ? selectedPlots : [plot];
                  
                  const finalPositionsMap = new Map<string, { lat: number; lng: number }>();

                  setPlots((prev) =>
                    prev.map((p) => {
                      const initial = dragStartPlotsPositionsRef.current[p.id];
                      if (initial) {
                        const finalLat = initial.lat + deltaLat;
                        const finalLng = initial.lng + deltaLng;
                        finalPositionsMap.set(p.id, { lat: finalLat, lng: finalLng });
                        return { ...p, lat: finalLat, lng: finalLng };
                      }
                      return p;
                    })
                  );

                  if (isPlotSelected) {
                    setSelectedPlots((prev) =>
                      prev.map((p) => {
                        const coords = finalPositionsMap.get(p.id);
                        if (coords) {
                          return { ...p, lat: coords.lat, lng: coords.lng };
                        }
                        return p;
                      })
                    );
                  } else {
                    const coords = finalPositionsMap.get(plot.id);
                    if (coords) {
                      setSelectedPlot((p) => p && p.id === plot.id ? { ...p, lat: coords.lat, lng: coords.lng } : p);
                    }
                  }

                  try {
                    await Promise.all(
                      activeSelection.map(async (p) => {
                        if (p.id.startsWith('plot-new-')) return;
                        const coords = finalPositionsMap.get(p.id);
                        if (coords) {
                          await window.axios.put('/api/plots/' + p.id, {
                            lat: coords.lat,
                            lng: coords.lng,
                          });
                        }
                      })
                    );
                  } catch (err: any) {
                    console.error('Failed to update plot positions after drag:', err?.response?.data || err);
                  }

                  // Adopt the containing block's name as the section when a plot is dragged into a block box,
                  // and revert to the lot-type default section when dragged out of one.
                  const draggedBlocks = plots.filter((b) => b.lot_type === 'block' && (b.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);
                  const defaultSectionForLotType = (lotType: Plot['lot_type']): string => {
                    if (lotType === 'apartment') return 'C';
                    if (lotType === 'family') return 'B';
                    return 'A';
                  };
                  const sectionUpdates = new Map<string, string>();
                  activeSelection.forEach((p) => {
                    if (p.id.startsWith('plot-new-')) return;
                    if (p.lot_type === 'block' || p.lot_type === 'border' || p.lot_type === 'entrance' || p.lot_type === 'path') return;
                    const coords = finalPositionsMap.get(p.id);
                    if (!coords) return;
                    const containingBlock = draggedBlocks.find((b) => isPointInBlockBox(coords.lat, coords.lng, b, map, zoomLevel));
                    if (containingBlock && p.section !== containingBlock.plot_number) {
                      sectionUpdates.set(p.id, containingBlock.plot_number);
                    } else if (!containingBlock) {
                      const defaultSection = defaultSectionForLotType(p.lot_type);
                      const isBlockSection = draggedBlocks.some((b) => b.plot_number === p.section);
                      if (isBlockSection && p.section !== defaultSection) {
                        sectionUpdates.set(p.id, defaultSection);
                      }
                    }
                  });

                  if (sectionUpdates.size > 0) {
                    const sectionMap = Object.fromEntries(sectionUpdates);
                    setPlots((prev) => prev.map((pl) => sectionMap[pl.id] ? { ...pl, section: sectionMap[pl.id] } : pl));
                    setSelectedPlots((prev) => prev.map((pl) => sectionMap[pl.id] ? { ...pl, section: sectionMap[pl.id] } : pl));
                    setSelectedPlot((p) => p && sectionMap[p.id] ? { ...p, section: sectionMap[p.id] } : p);
                    try {
                      await Promise.all(
                        Array.from(sectionUpdates).map(async ([pid, section]) => {
                          await window.axios.put('/api/plots/' + pid, { section });
                        })
                      );
                    } catch (err: any) {
                      console.error('Failed to update plot sections after drag:', err?.response?.data || err);
                    }
                  }

                  dragStartLatLngRef.current = null;
                  dragStartPlotsPositionsRef.current = {};
                  dragOtherMarkersRef.current = [];
                  dragLastGoodPosRef.current = null;

                  setTimeout(() => {
                    isDraggingRef.current = false;
                  }, 150);
                },
                click: (e) => {
                  if (connectingNodeId) {
                    handlePlotClickForConnection(plot.id);
                    return;
                  }
                  setPlotContextMenu(null);
                  ignoreMapClickRef.current = true;
                  if (isDraggingRef.current) return;
                  const originalEvent = (e as any).originalEvent as MouseEvent | undefined;
                  const shiftDown = isShiftPressed || Boolean(originalEvent?.shiftKey) || activeGisTool === 'select';

                  if (shiftDown) {
                    setSelectedPlots((prev) => {
                      let base = [...prev];
                      if (selectedPlot && !base.some((p) => p.id === selectedPlot.id)) {
                        base.push(selectedPlot);
                      }
                      const exists = base.some((p) => p.id === plot.id);
                      let next: Plot[];
                      if (exists) {
                        next = base.filter((p) => p.id !== plot.id);
                      } else {
                        next = [...base, plot];
                      }

                      if (next.length === 1) {
                        setSelectedPlot(next[0]);
                      } else {
                        setSelectedPlot(null);
                      }
                      return next;
                    });
                  } else {
                    setSelectedPlot(plot);
                    setSelectedPlots([]);
                  }
                },
                contextmenu: (e) => {
                  const originalEvent = (e as any).originalEvent as MouseEvent | undefined;
                  if (originalEvent) {
                    originalEvent.preventDefault();
                    originalEvent.stopPropagation();
                  }
                  setSelectedPlot(plot);
                  if (originalEvent) {
                    setPlotContextMenu({
                      x: originalEvent.clientX,
                      y: originalEvent.clientY,
                      plotId: plot.id,
                    });
                  }
                }
              }}
            />
          ));
        })()}
        </MapContainer>



        {/* Floating Bottom Left Group: Legend Box + Tile Layer Selector */}
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-6 left-4 sm:left-8 z-30 flex flex-col items-start gap-3"
        >
          {/* Legend Box */}
          <div className="bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-xl w-56 sm:w-60 overflow-hidden text-slate-900 transition-all">
            {/* Header */}
            <div
              onClick={() => setIsLegendOpen(!isLegendOpen)}
              className="px-4 py-3 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-colors border-b border-slate-200/80"
            >
              <span className="font-heading text-base font-semibold text-slate-900 tracking-tight">
                Legend:
              </span>
              {isLegendOpen ? (
                <ChevronUp className="w-5 h-5 text-slate-800 stroke-[2.2]" />
              ) : (
                <ChevronDown className="w-5 h-5 text-slate-800 stroke-[2.2]" />
              )}
            </div>

            {/* Legend Content */}
            {isLegendOpen && (
              <div className="divide-y divide-slate-100 text-xs sm:text-sm font-body">
                {/* Available */}
                {showAvailable && (
                  <div className="px-4 py-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-900 font-bold">•</span>
                      <span className="text-slate-800 font-medium">Available</span>
                    </div>
                    <div className="w-4 h-5 bg-[#00c853] rounded-[2px] shadow-2xs" />
                  </div>
                )}

                {/* Reserved */}
                {showReserved && (
                  <div className="px-4 py-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-900 font-bold">•</span>
                      <span className="text-slate-800 font-medium">Reserved</span>
                    </div>
                    <div className="w-4 h-5 bg-[#f59e0b] rounded-[2px] shadow-2xs" />
                  </div>
                )}

                {/* Occupied */}
                {showOccupied && (
                  <div className="px-4 py-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-900 font-bold">•</span>
                      <span className="text-slate-800 font-medium">Occupied</span>
                    </div>
                    <div className="w-4 h-5 bg-[#ff1744] rounded-[2px] shadow-2xs" />
                  </div>
                )}

                {/* Apartment Type */}
                <div className="px-4 py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-900 font-bold">•</span>
                    <span className="text-slate-800 font-medium">Apartment Type</span>
                  </div>
                  <div className="w-5 h-6 border-2 border-slate-900 rounded-[3px] bg-white flex items-center justify-center font-bold text-xs text-slate-900">
                    2
                  </div>
                </div>

                {/* Ground Type */}
                <div className="px-4 py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-900 font-bold">•</span>
                    <span className="text-slate-800 font-medium">Ground Type</span>
                  </div>
                  <div className="w-5 h-6 border-2 border-slate-900 rounded-[3px] bg-white flex items-center justify-center">
                    <div className="w-2.5 h-2.5 border-[1.5px] border-slate-900 rotate-45" />
                  </div>
                </div>

                {/* Entrance Node */}
                <div className="px-4 py-2 flex items-center justify-between bg-teal-50/50">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-900 font-bold">•</span>
                    <span className="text-slate-900 font-bold text-xs">Entrance Node</span>
                  </div>
                  <div className="w-5 h-5 rounded-full border-2 border-amber-500 bg-teal-600 shadow-2xs flex items-center justify-center shrink-0">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14"/>
                      <path d="M2 20h20"/>
                    </svg>
                  </div>
                </div>

                {/* Path */}
                <div className="px-4 py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-900 font-bold">•</span>
                    <span className="text-slate-800 font-medium">Path</span>
                  </div>
                  <div className="w-5 h-5 rounded-full border-2 border-teal-700 bg-teal-500 shadow-2xs" />
                </div>

                {/* Border */}
                <div className="px-4 py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-900 font-bold">•</span>
                    <span className="text-slate-800 font-medium">Border</span>
                  </div>
                  <div className="w-5 h-5 rounded-full border-2 border-emerald-700 bg-emerald-500 shadow-2xs" />
                </div>
              </div>
            )}
          </div>

          {/* Floating Tile Layer Selector */}
          <div className="bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-2xl p-2.5 shadow-xl flex items-center gap-2 text-white">
            <Globe className="w-4 h-4 text-emerald-400 ml-1.5" />
            <span className="text-xs font-semibold text-slate-300 hidden sm:inline">Layer:</span>
            {(['osm', 'satellite', 'topo'] as TileProvider[]).map((layer) => (
              <button
                key={layer}
                onClick={() => setActiveTile(layer)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize transition-all cursor-pointer ${
                  activeTile === layer
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {layer}
              </button>
            ))}
          </div>
        </div>

        {/* Please add border node instruction box (appears on top of the toolbar) */}
        {needsBorderNode && (
          <div className="absolute bottom-28 left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 text-white px-4 py-2 rounded-2xl shadow-2xl border border-emerald-500/50 flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-2 duration-200 pointer-events-none">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping shrink-0" />
            <span>Please add border node to a location</span>
          </div>
        )}

        {/* Floating Bottom Center GIS Drawing Toolbar */}
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 bg-white/95 backdrop-blur-md rounded-full shadow-[0_12px_36px_rgba(0,0,0,0.16)] border border-slate-200/90 px-6 py-2.5 flex items-center gap-4 transition-all group/toolbar"
        >
          {/* Draggable Helper Text */}
          <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-slate-900/95 text-[10px] text-white px-2.5 py-1 rounded-full opacity-0 group-hover/toolbar:opacity-100 transition-opacity duration-200 pointer-events-none whitespace-nowrap shadow-md font-semibold">
            Drag & drop or press [1-7] to equip tools | A=Select W=Pan
          </div>

          {/* Tool 1: Standard Plot (Rectangle Outline) */}
          {isToolEnabled('standard') && (
            <button
              onClick={() => ws.setActivePlacementTool('standard')}
              onDragStart={(e) => handleDragStart(e, 'standard')}
              draggable={true}
              title="Standard Plot Tool (Shortcut: Key [1])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative ${
                ws.activePlacementTool === 'standard' && ws.mode !== 'select' && ws.mode !== 'pan'
                  ? 'bg-slate-100/90 shadow-sm scale-105'
                  : 'hover:bg-slate-50/60 opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-[18px] h-[30px] border-[1.5px] border-slate-800 rounded-[1.5px] bg-transparent pointer-events-none" />
              <span className="absolute -bottom-1 -right-1 bg-slate-800 text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-slate-700 pointer-events-none">
                1
              </span>
            </button>
          )}

          {/* Tool 2: Apartment Type Plot (Double Box with 2) */}
          {isToolEnabled('apartment') && (
            <button
              onClick={() => ws.setActivePlacementTool('apartment')}
              onDragStart={(e) => handleDragStart(e, 'apartment')}
              draggable={true}
              title="Apartment Type Plot Tool (Shortcut: Key [2])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative ${
                ws.activePlacementTool === 'apartment' && ws.mode !== 'select' && ws.mode !== 'pan'
                  ? 'bg-slate-100/90 shadow-sm scale-105'
                  : 'hover:bg-slate-50/60 opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-[18px] h-[30px] border-[1.5px] border-slate-800 rounded-[1.5px] bg-transparent p-[1.5px] flex items-center justify-center pointer-events-none">
                <div className="w-full h-full border border-slate-800 rounded-[1px] flex items-center justify-center">
                  <span className="font-sans font-extrabold text-[11px] text-slate-800 leading-none">2</span>
                </div>
              </div>
              <span className="absolute -bottom-1 -right-1 bg-slate-800 text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-slate-700 pointer-events-none">
                2
              </span>
            </button>
          )}

          {/* Tool 3: Ground Type Plot (Box with Diamond) */}
          {isToolEnabled('ground') && (
            <button
              onClick={() => ws.setActivePlacementTool('ground')}
              onDragStart={(e) => handleDragStart(e, 'ground')}
              draggable={true}
              title="Ground Type Plot Tool (Shortcut: Key [3])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative ${
                ws.activePlacementTool === 'ground' && ws.mode !== 'select' && ws.mode !== 'pan'
                  ? 'bg-slate-100/90 shadow-sm scale-105'
                  : 'hover:bg-slate-50/60 opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-[18px] h-[30px] border-[1.5px] border-slate-800 rounded-[1.5px] bg-transparent flex items-center justify-center pointer-events-none">
                <div className="w-2.5 h-2.5 border-[1.5px] border-slate-800 rotate-45 bg-transparent" />
              </div>
              <span className="absolute -bottom-1 -right-1 bg-slate-800 text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-slate-700 pointer-events-none">
                3
              </span>
            </button>
          )}

          {/* Tool 4: Block Border Tool */}
          {isToolEnabled('block') && (
            <button
              onClick={() => ws.setActivePlacementTool('block')}
              onDragStart={(e) => handleDragStart(e, 'block')}
              draggable={true}
              title="Block Border Tool (Click & drag or click map to create Block Box) (Shortcut: Key [4])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative ${
                ws.activePlacementTool === 'block' && ws.mode !== 'select' && ws.mode !== 'pan'
                  ? 'bg-amber-100/90 ring-2 ring-amber-500 shadow-sm scale-105'
                  : 'hover:bg-slate-50/60 opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-[28px] h-[22px] border-2 border-dashed border-amber-500 rounded-[3px] bg-amber-500/20 flex items-center justify-center font-mono font-black text-[9px] text-amber-700 pointer-events-none">
                A-1
              </div>
              <span className="absolute -bottom-1 -right-1 bg-slate-800 text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-slate-700 pointer-events-none">
                4
              </span>
            </button>
          )}

          {/* Tool 5: Entrance Node Circle */}
          {isToolEnabled('entrance') && (
            <button
              onClick={() => ws.setActivePlacementTool('entrance')}
              onDragStart={(e) => handleDragStart(e, 'entrance')}
              draggable={true}
              title="Entrance Node Tool (Shortcut: Key [5])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative ${
                ws.activePlacementTool === 'entrance' && ws.mode !== 'select' && ws.mode !== 'pan'
                  ? 'bg-slate-100/90 shadow-sm scale-105'
                  : 'hover:bg-slate-50/60 opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-6 h-6 border-2 border-[#0d9488] rounded-full bg-transparent flex items-center justify-center pointer-events-none shadow-[0_0_6px_rgba(13,148,136,0.6)]">
                <div className="w-3.5 h-3.5 rounded-full bg-[#0d9488] flex items-center justify-center">
                  <DoorOpen className="w-2.5 h-2.5 text-white pointer-events-none" />
                </div>
              </div>
              <span className="absolute -bottom-1 -right-1 bg-slate-800 text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-slate-700 pointer-events-none">
                5
              </span>
            </button>
          )}

          {/* Tool 6: Path / Point Circle */}
          {isToolEnabled('point') && (
            <button
              onClick={() => ws.setActivePlacementTool('point')}
              onDragStart={(e) => handleDragStart(e, 'point')}
              draggable={true}
              title="Path Tool (Shortcut: Key [6])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative ${
                ws.activePlacementTool === 'point' && ws.mode !== 'select' && ws.mode !== 'pan'
                  ? 'bg-slate-100/90 shadow-sm scale-105'
                  : 'hover:bg-slate-50/60 opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-6 h-6 border-[1.5px] border-slate-800 rounded-full bg-transparent flex items-center justify-center pointer-events-none">
                <div className="w-3.5 h-3.5 rounded-full bg-[#009bb4]" />
              </div>
              <span className="absolute -bottom-1 -right-1 bg-slate-800 text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-slate-700 pointer-events-none">
                6
              </span>
            </button>
          )}

          {/* Tool 7: Border Point Tool */}
          {isToolEnabled('border') && (
            <button
              onClick={() => ws.setActivePlacementTool('border')}
              onDragStart={(e) => handleDragStart(e, 'border')}
              draggable={true}
              title="Border Tool (Shortcut: Key [7])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative ${
                ws.activePlacementTool === 'border' && ws.mode !== 'select' && ws.mode !== 'pan'
                  ? 'bg-slate-100/90 shadow-sm scale-105'
                  : 'hover:bg-slate-50/60 opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-6 h-6 border-[1.5px] border-slate-800 rounded-full bg-transparent flex items-center justify-center pointer-events-none">
                <div className="w-3.5 h-3.5 rounded-full bg-[#10b981]" />
              </div>
              <span className="absolute -bottom-1 -right-1 bg-slate-800 text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-slate-700 pointer-events-none">
                7
              </span>
            </button>
          )}

          {/* Vertical Divider */}
          <div className="w-[1px] h-7 bg-slate-200/90 mx-1" />
        </div>
        {cadImportError && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute top-20 left-1/2 -translate-x-1/2 z-40 bg-red-600 text-white text-xs font-bold px-4 py-2 rounded-2xl shadow-2xl border border-red-400/60 animate-in fade-in slide-in-from-top-2 duration-200"
          >
            {cadImportError}
            <button
              type="button"
              onClick={() => setCadImportError(null)}
              className="ml-2 text-white hover:text-red-100 cursor-pointer"
              title="Dismiss"
            >
              ×
            </button>
          </div>
        )}

        {/* Right-Click Plot Details Inspector Box (positions beside right-clicked plot) */}
        {plotContextMenu && (() => {
          const activePlot = plots.find((p) => p.id === plotContextMenu.plotId);
          if (!activePlot) return null;

          const isNode = activePlot.lot_type === 'path' || activePlot.lot_type === 'border' || activePlot.lot_type === 'entrance';
          const fallbackWidth = isNode ? 240 : 320;
          const fallbackHeight = isNode ? 120 : 400;
          const measuredWidth = contextMenuCardSize?.w ?? fallbackWidth;
          const measuredHeight = contextMenuCardSize?.h ?? fallbackHeight;
          const leftPos = Math.max(10, Math.min(plotContextMenu.x + 12, window.innerWidth - measuredWidth - 16));
          const topPos = Math.max(10, Math.min(plotContextMenu.y - 20, window.innerHeight - measuredHeight - 16));

          if (activePlot.lot_type === 'block') {
            const plotsInside = plots.filter((p) => p.lot_type !== 'block' && isPointInBlockBox(p.lat || 0, p.lng || 0, activePlot, map, zoomLevel));
            const cardWidth = 288;
            const blockLeftPos = Math.max(10, Math.min(plotContextMenu.x + 12, window.innerWidth - cardWidth - 16));
            const blockTopPos = Math.max(10, Math.min(plotContextMenu.y - 20, window.innerHeight - 420 - 16));
            return (
              <div
                onMouseDown={(e) => e.stopPropagation()}
                onMouseUp={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onContextMenu={(e) => e.preventDefault()}
                className="fixed z-[9999] w-72 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-2xl p-4 flex flex-col space-y-3.5 text-slate-900 transition-all animate-in fade-in zoom-in-95 duration-150"
                style={{
                  top: `${blockTopPos}px`,
                  left: `${blockLeftPos}px`,
                }}
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-2">
                    <div
                      className="w-3.5 h-3.5 rounded-sm border-2 border-dashed"
                      style={{ borderColor: activePlot.color || '#facc15', backgroundColor: `${activePlot.color || '#facc15'}40` }}
                    />
                    <h3 className="font-heading font-bold text-sm text-slate-900">
                      Block Settings ({activePlot.plot_number})
                    </h3>
                  </div>
                  <button
                    onClick={() => setPlotContextMenu(null)}
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Block Number / Name</label>
                  <input
                    type="text"
                    value={activePlot.plot_number}
                    onChange={(e) => renameBlock(activePlot.id, e.target.value)}
                    placeholder="e.g. A-1, B-2"
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                  />
                  <p className="text-[10px] text-slate-400 font-medium">Plots inside will adopt this block text.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Block Color Accent</label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {BLOCK_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updatePlotField(activePlot.id, { color: c })}
                        className={`w-6 h-6 rounded-full cursor-pointer transition-transform border-2 ${
                          (activePlot.color || '#facc15') === c ? 'scale-110 border-slate-900 shadow-xs' : 'border-white hover:scale-105'
                        }`}
                        style={{ backgroundColor: c }}
                        title={`Select Color ${c}`}
                      />
                    ))}
                  </div>
                </div>

                <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-2.5 text-xs flex justify-between items-center text-amber-950 font-semibold">
                  <span>Plots in Block:</span>
                  <span className="font-extrabold text-amber-900 px-2 py-0.5 bg-amber-200/80 rounded-full text-[11px]">
                    {plotsInside.length} Plots
                  </span>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => {
                      duplicatePlot(activePlot);
                      setPlotContextMenu(null);
                    }}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2 rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Duplicate</span>
                  </button>
                  <button
                    onClick={() => {
                      ignoreMapClickRef.current = true;
                      removePlot(activePlot);
                      setPlotContextMenu(null);
                    }}
                    className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold py-2 rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-1 shadow-xs"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            );
          }

          if (isNode) {
            return (
              <div
                ref={contextMenuCardRef}
                onMouseDown={(e) => e.stopPropagation()}
                onMouseUp={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onContextMenu={(e) => e.preventDefault()}
                className="fixed z-[9999] w-60 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-2xl p-3.5 flex flex-col space-y-3 text-slate-900 transition-all animate-in fade-in zoom-in-95 duration-150"
                style={{
                  top: `${topPos}px`,
                  left: `${leftPos}px`,
                }}
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-teal-500 animate-pulse" />
                    <h3 className="font-heading font-bold text-xs text-slate-900 capitalize">
                      {activePlot.lot_type} Node #{activePlot.plot_number}
                    </h3>
                  </div>
                  <button
                    onClick={() => setPlotContextMenu(null)}
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {activePlot.lot_type === 'entrance' && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Gate Name
                    </label>
                    <input
                      type="text"
                      defaultValue={activePlot.name || ''}
                      placeholder="e.g. Main Entrance"
                      onBlur={(e) => {
                        const value = e.target.value.trim();
                        if (value !== (activePlot.name || '')) {
                          updatePlotField(activePlot.id, { name: value || undefined });
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-teal-600 focus:bg-white transition-all"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Shown as the starting gate in the public map's pathfinding navigator.
                    </p>
                  </div>
                )}

                <button
                  onClick={() => {
                    setConnectingNodeId(activePlot.id);
                    setPlotContextMenu(null);
                  }}
                  className="w-full bg-teal-600 hover:bg-teal-700 text-white font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Drag Connect</span>
                </button>

                <button
                  onClick={() => {
                    setConnections((prev) => prev.filter((c) => c.fromId !== activePlot.id && c.toId !== activePlot.id));
                    setPlotContextMenu(null);
                  }}
                  className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>

                <button
                  onClick={() => {
                    ignoreMapClickRef.current = true;
                    setConnections((prev) => prev.filter((c) => c.fromId !== activePlot.id && c.toId !== activePlot.id));
                    removePlot(activePlot);
                    setPlotContextMenu(null);
                  }}
                  className="w-full bg-rose-600 hover:bg-rose-700 text-white font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Node</span>
                </button>
              </div>
            );
          }

          return (
            <div
              ref={contextMenuCardRef}
              onMouseDown={(e) => e.stopPropagation()}
              onMouseUp={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
              className="fixed z-[9999] w-80 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-2xl p-4 flex flex-col space-y-3 text-slate-900 transition-all animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto"
              style={{
                top: `${topPos}px`,
                left: `${leftPos}px`,
              }}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className={`w-2.5 h-2.5 rounded-full ${activePlot.status === 'reserved' && showReserved ? 'bg-amber-500 animate-pulse' : activePlot.status === 'occupied' && showOccupied ? 'bg-rose-500' : 'bg-emerald-500 animate-pulse'}`} />
                  <h3 className="font-heading font-bold text-sm text-slate-900">
                    Selected Lot #{activePlot.plot_number}
                  </h3>
                </div>
                <button
                  onClick={() => setPlotContextMenu(null)}
                  className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-900 cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Reserved / Scheduled Burial Info Box */}
              {(activePlot.status === 'reserved' || activePlot.burial_date) && (
                <div className="bg-amber-50/90 border border-amber-300 rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-bold text-amber-950 border-b border-amber-200 pb-1.5">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Scheduled Burial Info</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-200 text-amber-900 uppercase">
                      Reserved
                    </span>
                  </div>

                  <div className="space-y-1.5 text-slate-800">
                    <div className="flex justify-between items-center text-[11px]">
                      <span className="text-slate-500 font-semibold">Scheduled Date & Time:</span>
                      <span className="font-extrabold text-amber-950">
                        {activePlot.burial_date
                          ? new Date(activePlot.burial_date).toLocaleString('en-US', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })
                          : 'Not set'}
                      </span>
                    </div>

                    {activePlot.inquirer_name && (
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-slate-500 font-semibold">Reserved By / Inquirer:</span>
                        <span className="font-bold text-slate-900">{activePlot.inquirer_name}</span>
                      </div>
                    )}

                    {activePlot.deceased_name && (
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-slate-500 font-semibold">Deceased:</span>
                        <span className="font-bold text-emerald-800">{activePlot.deceased_name}</span>
                      </div>
                    )}

                    </div>
                </div>
              )}

              {/* Deceased Person Names per Stack Level Editor (only editable when reserved/occupied/full) */}
              {(() => {
                if (activePlot.status === 'available') return null;
                let currentDeceased = getPlotDeceasedNames(activePlot);
                currentDeceased = currentDeceased.slice(0, MAX_STACKS);
                const isApartment = activePlot.lot_type === 'apartment';
                return (
                  <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-2.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800 text-[11px] uppercase tracking-wider flex items-center gap-1">
                        <User className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Deceased {isApartment ? `Names (${currentDeceased.length} Stacks)` : 'Names'}</span>
                      </span>
                      {isApartment && (
                        <button
                          onClick={async () => {
                            if (currentDeceased.length >= MAX_STACKS) return;
                            const nextNames = [...currentDeceased, ''];
                            const newCap = Math.max(activePlot.capacity || 1, nextNames.length);
                            await applyDeceasedNamesUpdate(activePlot, nextNames, newCap);
                          }}
                          disabled={currentDeceased.length >= MAX_STACKS}
                          className={`text-[10px] font-bold text-white px-2 py-0.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 shadow-2xs ${
                            currentDeceased.length >= MAX_STACKS
                              ? 'bg-slate-300 cursor-not-allowed'
                              : 'bg-emerald-600 hover:bg-emerald-700'
                          }`}
                          title={currentDeceased.length >= MAX_STACKS ? `Maximum ${MAX_STACKS} stacks` : 'Add Stack Level'}
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Stack</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {currentDeceased.map((name, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <span className="w-10 shrink-0 font-bold text-[10px] text-slate-600 bg-slate-200/80 px-1 py-1 rounded text-center">
                            #{idx + 1}
                          </span>
                          <input
                            type="text"
                            placeholder={`Deceased name ${idx + 1}`}
                            value={name}
                            onChange={async (e) => {
                              const nextNames = [...currentDeceased];
                              nextNames[idx] = e.target.value;
                              await applyDeceasedNamesUpdate(activePlot, nextNames, activePlot.capacity || nextNames.length);
                            }}
                            className="min-w-0 flex-1 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-500"
                          />
                          {currentDeceased.length > 1 && (
                            <button
                              onClick={async () => {
                                const nextNames = currentDeceased.filter((_, i) => i !== idx);
                                const newCap = Math.max(1, nextNames.length);
                                await applyDeceasedNamesUpdate(activePlot, nextNames, newCap);
                              }}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                              title="Remove Level"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              <div className="space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Section:</span>
                  <span className="font-semibold text-slate-900 bg-slate-100 px-2.5 py-0.5 rounded-full">{activePlot.section}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Lot Type:</span>
                  <span className="font-semibold text-slate-900 capitalize">{activePlot.lot_type}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Capacity:</span>
                  <span className="font-semibold text-slate-900">{activePlot.capacity} pax</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Price:</span>
                  <span className="font-semibold text-slate-900">₱{Number(activePlot.price || 0).toLocaleString()}</span>
                </div>
              </div>

              {/* Quick Status Control */}
              <div className="pt-1 border-t border-slate-100">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Status
                </div>
                <div className={`grid gap-1.5 ${showAvailable && showReserved && showOccupied ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  <button
                    onClick={() => updatePlotField(activePlot.id, { status: 'available' })}
                    className={`py-1 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                      activePlot.status === 'available'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800 font-bold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-[#00c853]" />
                    <span>Available</span>
                  </button>

                  {showReserved && (
                    <button
                      onClick={() => updatePlotField(activePlot.id, { status: 'reserved' })}
                      className={`py-1 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                        activePlot.status === 'reserved'
                          ? 'border-amber-500 bg-amber-50 text-amber-800 font-bold'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
                      <span>Reserved</span>
                    </button>
                  )}

                  <button
                    onClick={() => updatePlotField(activePlot.id, { status: 'occupied' })}
                    className={`py-1 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                      activePlot.status === 'occupied' || activePlot.status === 'full'
                        ? 'border-red-500 bg-red-50 text-red-800 font-bold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-[#ff1744]" />
                    <span>Occupied</span>
                  </button>
                </div>
              </div>

              {/* Quick Lot Type Control */}
              <div className="pt-1 border-t border-slate-100">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Type
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => updatePlotField(activePlot.id, { lot_type: 'single' })}
                    className={`py-1 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                      activePlot.lot_type === 'single'
                        ? 'border-slate-900 bg-slate-100 text-slate-900 font-bold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-sm bg-[#00c853]" />
                    <span>Single</span>
                  </button>

                  <button
                    onClick={() => updatePlotField(activePlot.id, { lot_type: 'family' })}
                    className={`py-1 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                      activePlot.lot_type === 'family'
                        ? 'border-slate-900 bg-slate-100 text-slate-900 font-bold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-sm bg-[#00c853]" />
                    <span>Family</span>
                  </button>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap gap-1.5 border-t border-slate-100">
                <button
                  onClick={() => {
                    duplicatePlot(activePlot);
                    setPlotContextMenu(null);
                  }}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer flex items-center justify-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Duplicate</span>
                </button>
                <button
                  onClick={() => {
                    setEditingPlotDetails(activePlot);
                    setPlotContextMenu(null);
                  }}
                  className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer"
                >
                  Edit Details
                </button>
                <button
                  onClick={() => {
                    removePlot(activePlot);
                    setPlotContextMenu(null);
                  }}
                  className="bg-rose-600 hover:bg-rose-700 text-white font-bold px-3 py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                  title="Delete Lot"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-100" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          );
        })()}

        {/* Floating Collapsible Selected Lots Inspector (Top Right) */}
        {selectedPlots.length > 0 && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="absolute top-4 right-4 sm:right-8 z-30 w-full max-w-xs bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-2xl p-4 flex flex-col space-y-3.5 text-slate-900 transition-all animate-in fade-in slide-in-from-top-2 duration-200"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
                <h3 className="font-heading font-bold text-sm text-slate-900">
                  Selection ({selectedPlots.length} items)
                </h3>
              </div>
              <button
                onClick={() => setSelectedPlots([])}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-900 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600 max-h-32 overflow-y-auto space-y-1.5 pr-1">
              <p className="font-semibold text-slate-700">Selected Lots:</p>
              <div className="flex flex-wrap gap-1.5">
                {selectedPlots.map((p) => (
                  <span key={p.id} className="bg-slate-100 text-slate-800 px-2 py-0.5 rounded text-[10px] font-mono font-bold border border-slate-200">
                    #{p.plot_number}
                  </span>
                ))}
              </div>
            </div>

            <div className="pt-2.5 flex flex-col gap-2">
              <div className="flex gap-2">
                <button
                  onClick={() => removeMultiplePlots(selectedPlots)}
                  className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold py-2.5 rounded-xl text-xs text-center transition-all cursor-pointer shadow-sm hover:shadow-md flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-200" />
                  <span>Delete</span>
                </button>
              </div>
              <button
                onClick={() => setSelectedPlots([])}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2 rounded-xl text-xs transition-colors cursor-pointer"
              >
                Clear Selection
              </button>
            </div>
          </div>
        )}

        {/* Custom Delete Confirmation Modal */}
        {deleteConfirmState?.isOpen && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-0 z-[10000] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          >
            <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 relative flex flex-col space-y-4 animate-in zoom-in-95 duration-150 text-slate-900">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-heading font-bold text-base text-slate-900">
                    Confirm Deletion
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    This action cannot be undone immediately.
                  </p>
                </div>
              </div>

              <p className="text-sm text-slate-700 font-semibold">
                {deleteConfirmState.message}
              </p>

              {/* Lot Number Badges Preview */}
              <div className="max-h-28 overflow-y-auto bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 flex flex-wrap gap-1.5">
                {deleteConfirmState.plotsToDelete.map((p) => (
                  <span
                    key={p.id}
                    className="bg-white text-slate-800 px-2 py-0.5 rounded text-[11px] font-mono font-bold border border-slate-200 shadow-2xs"
                  >
                    #{p.plot_number}
                  </span>
                ))}
              </div>

              <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
                Type <span className="font-mono font-bold text-rose-600 select-none">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={deletePlotsConfirmWord}
                onChange={(e) => setDeletePlotsConfirmWord(e.target.value)}
                placeholder="Type DELETE"
                autoComplete="off"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-rose-500 focus:bg-white transition-all"
              />

              <div className="flex gap-2.5 pt-1">
                <button
                  onClick={() => {
                    setDeleteConfirmState(null);
                    setDeletePlotsConfirmWord('');
                  }}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={executeDeleteConfirmed}
                  disabled={deletePlotsConfirmWord.trim().toUpperCase() !== 'DELETE'}
                  className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold py-2.5 rounded-xl text-xs transition-all cursor-pointer shadow-md flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add Another Cemetery Modal */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-white rounded-3xl max-w-xl w-full p-5 sm:p-7 shadow-2xl border border-slate-100 relative font-body my-8"
            >
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-md">
                    <Plus className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <div>
                    <h3 className="text-lg font-heading font-bold text-slate-900">Add a Cemetery</h3>
                    <p className="text-[11px] text-slate-500">Configure name, cover image, location & fixed GIS pin</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowAddModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                </button>
              </div>

              <div className="space-y-4">
                {/* Top Section: Cemetery Name Input + Picture Box Side-by-Side */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                  {/* Left 2 Cols: Cemetery Name Input */}
                  <div className="sm:col-span-2 space-y-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                        Cemetery Name *
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                          type="text"
                          placeholder="e.g. Solano Memorial Park"
                          value={newCemeteryNameInput}
                          onChange={(e) => setNewCemeteryNameInput(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 font-bold"
                          autoFocus
                        />
                      </div>
                    </div>
                  </div>

                  {/* Right 1 Col: Picture Upload Box */}
                  <div className="sm:col-span-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                      Cemetery Picture
                    </label>
                    <input
                      type="file"
                      ref={addCemeteryFileInputRef}
                      accept="image/*"
                      onChange={handleAddCemeteryImageUpload}
                      className="hidden"
                    />
                    <div
                      onClick={() => addCemeteryFileInputRef.current?.click()}
                      className="relative h-20 w-full rounded-xl border-2 border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/50 hover:bg-emerald-50 cursor-pointer overflow-hidden group transition-all flex flex-col items-center justify-center p-1"
                    >
                      {newCemeteryImage ? (
                        <>
                          <img
                            src={newCemeteryImage}
                            alt="Cemetery Preview"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover rounded-lg"
                          />
                          <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold gap-1">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Change</span>
                          </div>
                        </>
                      ) : (
                        <div className="text-center p-2 text-slate-500 group-hover:text-emerald-700">
                          <Camera className="w-5 h-5 mx-auto mb-1 text-emerald-600" />
                          <span className="text-[10px] font-bold block">Upload Photo</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Location / Address Input */}
                <div className="relative z-30">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Location / Address Search
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      placeholder="Search barangay, municipality or location..."
                      value={newLocationInput}
                      onChange={(e) => {
                        setNewLocationInput(e.target.value);
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-9 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                    />
                    {isSearchingLocation && (
                      <Loader2 className="w-4 h-4 text-emerald-600 animate-spin absolute right-3 top-3" />
                    )}
                  </div>

                  {/* Autocomplete Location Suggestions Dropdown */}
                  {locationSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl z-[1000] max-h-48 overflow-y-auto divide-y divide-slate-100">
                      {locationSuggestions.map((item, idx) => (
                        <div
                          key={idx}
                          onClick={() => {
                            suppressLocationSearchRef.current = true;
                            setNewLocationInput(item.display_name);
                            const lat = parseFloat(item.lat);
                            const lon = parseFloat(item.lon);
                            if (!isNaN(lat) && !isNaN(lon)) {
                              setSelectedLocationCoords([lat, lon]);
                            }
                            setLocationSuggestions([]);
                          }}
                          className="p-2.5 text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-900 cursor-pointer flex items-start gap-2"
                        >
                          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span className="line-clamp-2 text-[11px]">{item.display_name}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Interactive Mini Map Box below Location Input */}
                <div className="relative z-10">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                      <Compass className="w-3.5 h-3.5 text-emerald-600" />
                      Set Target GIS Location Pin
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsLocationLocked(!isLocationLocked)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                        isLocationLocked
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200'
                      }`}
                    >
                      {isLocationLocked ? (
                        <>
                          <Lock className="w-3 h-3" />
                          <span>Location Fixed (Locked)</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3 text-amber-700 animate-bounce" />
                          <span>Click to Lock Pin</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Mini Map Container */}
                  <div className="relative h-44 w-full rounded-2xl overflow-hidden border border-slate-200 shadow-inner bg-slate-100">
                    <MapContainer
                      center={selectedLocationCoords || DEFAULT_MAP_CENTER}
                      zoom={16}
                      zoomControl={false}
                      dragging={!isLocationLocked}
                      touchZoom={!isLocationLocked}
                      doubleClickZoom={!isLocationLocked}
                      scrollWheelZoom={!isLocationLocked}
                      attributionControl={false}
                      className="w-full h-full"
                    >
                      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                      <Marker position={selectedLocationCoords || DEFAULT_MAP_CENTER} />
                      {addCemeteryCadImport && selectedLocationCoords && addCemeteryCadImport.boxes.length > 0 && (
                        <CadPreviewBoxes
                          boxes={addCemeteryCadImport.boxes}
                          anchorLat={selectedLocationCoords[0]}
                          anchorLng={selectedLocationCoords[1]}
                        />
                      )}
                      <MiniMapEventsController
                        center={selectedLocationCoords || DEFAULT_MAP_CENTER}
                        isLocked={isLocationLocked}
                        onCoordsChange={(coords) => setSelectedLocationCoords(coords)}
                        onZoomChange={(zoom) => setMiniMapZoom(zoom)}
                      />
                    </MapContainer>

                    {/* Status Badge Overlay */}
                    <div className="absolute top-2 left-2 z-10 pointer-events-none">
                      {isLocationLocked ? (
                        <span className="px-2.5 py-1 bg-emerald-950/85 text-emerald-300 border border-emerald-500/40 rounded-full text-[10px] font-bold flex items-center gap-1.5 shadow-md backdrop-blur-md">
                          <Lock className="w-3 h-3 text-emerald-400" />
                          <span>Target Location Fixed</span>
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 bg-amber-950/85 text-amber-300 border border-amber-500/40 rounded-full text-[10px] font-bold flex items-center gap-1.5 shadow-md backdrop-blur-md">
                          <Unlock className="w-3 h-3 text-amber-400" />
                          <span>Drag or click map to adjust pin</span>
                        </span>
                      )}
                    </div>

                    {/* Coords Footer Overlay */}
                    <div className="absolute bottom-2 left-2 right-2 z-10 pointer-events-none flex items-center justify-between text-[10px] text-white bg-slate-950/70 backdrop-blur-md px-2.5 py-1 rounded-lg border border-slate-800">
                      <span className="font-mono">
                        Lat: {selectedLocationCoords?.[0]?.toFixed(5) ?? DEFAULT_MAP_CENTER[0].toFixed(5)}, Lng: {selectedLocationCoords?.[1]?.toFixed(5) ?? DEFAULT_MAP_CENTER[1].toFixed(5)}
                      </span>
                      <span className="font-bold text-emerald-400">
                        {isLocationLocked ? 'Fixed Location' : 'Draggable'}
                      </span>
                    </div>

                    {/* Optional CAD layout import below the coords strip */}
                    <div className="absolute bottom-11 left-2 right-2 z-10 flex items-center justify-between gap-2">
                      <CadLayoutImportButton
                        onImport={(result) => {
                          setAddCemeteryCadImport(result);
                          setAddCemeteryCadError(null);
                        }}
                        onError={(message) => setAddCemeteryCadError(message)}
                        label={
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-700 text-white text-[10px] font-bold shadow-md border border-emerald-400/40 transition-colors">
                            <Upload className="w-3 h-3" />
                            Import Layout (DXF/CAD)
                          </span>
                        }
                      />
                      {addCemeteryCadImport && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/80 text-emerald-300 text-[10px] font-bold border border-emerald-500/30 max-w-[55%] truncate">
                          <Compass className="w-3 h-3 shrink-0" />
                          <span className="truncate">{addCemeteryCadImport.boxes.length} shapes from {addCemeteryCadImport.fileName}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setAddCemeteryCadImport(null);
                              setAddCemeteryCadError(null);
                            }}
                            className="ml-0.5 text-emerald-200 hover:text-white shrink-0 cursor-pointer"
                            title="Remove imported layout"
                          >
                            ×
                          </button>
                        </span>
                      )}
                    </div>
                    {addCemeteryCadError && (
                      <div className="absolute bottom-11 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 rounded-lg bg-red-600/95 text-white text-[10px] font-bold shadow-md max-w-[90%] truncate">
                        {addCemeteryCadError}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 mt-6 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAddNewCemetery}
                  disabled={!newCemeteryNameInput.trim()}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50 flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create & Open GIS</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* Delete Cemetery Confirmation Modal */}
        {showDeleteCemeteryPrompt && cemeteryToDelete && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 relative animate-in fade-in zoom-in-95 duration-200">
              <button
                onClick={() => {
                  setShowDeleteCemeteryPrompt(false);
                  setCemeteryToDelete(null);
                }}
                className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-r from-rose-500 to-red-500 text-white flex items-center justify-center shadow-md">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-heading font-bold text-lg text-slate-900">
                    Delete Cemetery
                  </h3>
                  <p className="text-xs text-slate-500">
                    This action cannot be undone.
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-700 mb-4 leading-relaxed">
                Are you sure you want to delete{' '}
                <span className="font-bold text-slate-900">{cemeteryToDelete.name}</span>?
                All plots, boundaries, and data tied to this cemetery map will be permanently removed.
              </p>

              <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
                Type <span className="font-mono font-bold text-rose-600 select-none">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={deleteCemeteryConfirmWord}
                onChange={(e) => setDeleteCemeteryConfirmWord(e.target.value)}
                placeholder="Type DELETE"
                autoComplete="off"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-rose-500 focus:bg-white transition-all mb-4"
              />

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  onClick={() => {
                    setShowDeleteCemeteryPrompt(false);
                    setDeleteCemeteryConfirmWord('');
                    setCemeteryToDelete(null);
                  }}
                  className="px-4 py-2.5 rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirmDeleteCemetery}
                  disabled={deleteCemeteryConfirmWord.trim().toUpperCase() !== 'DELETE'}
                  className="px-5 py-2.5 rounded-full text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 shadow-sm transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Permanently</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Edit Cemetery Name Modal */}
        {showEditCemeteryModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative animate-in fade-in zoom-in-95 duration-200">
              <button
                onClick={() => setShowEditCemeteryModal(false)}
                className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white flex items-center justify-center shadow-md">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-heading font-bold text-lg text-slate-900">
                    Edit Cemetery Name
                  </h3>
                  <p className="text-xs text-slate-500">
                    Update the official name of this cemetery map.
                  </p>
                </div>
              </div>

              <div className="space-y-4 text-xs my-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Cemetery Name *
                  </label>
                  <input
                    type="text"
                    value={editCemeteryNameInput}
                    onChange={(e) => setEditCemeteryNameInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  onClick={() => setShowEditCemeteryModal(false)}
                  className="px-4 py-2.5 rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleUpdateCemeteryName}
                  disabled={!editCemeteryNameInput.trim()}
                  className="px-5 py-2.5 rounded-full text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save Changes</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Edit Cemetery Name Confirm Popup */}
        {showEditCemeteryConfirm && (
          <div className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 relative animate-in fade-in zoom-in-95 duration-200">
              <button
                onClick={() => {
                  setShowEditCemeteryConfirm(false);
                  setEditCemeteryConfirmWord('');
                  setEditCemeteryConfirmError('');
                }}
                className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white flex items-center justify-center shadow-md">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-heading font-bold text-lg text-slate-900">
                    Confirm Update
                  </h3>
                  <p className="text-xs text-slate-500">
                    Type UPDATE to save your changes.
                  </p>
                </div>
              </div>

              {editCemeteryConfirmError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3.5 py-2.5 rounded-xl mb-4">
                  <span className="font-bold">Error:</span> {editCemeteryConfirmError}
                </div>
              )}

              <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
                Please type <span className="font-mono font-bold text-emerald-700 select-none">UPDATE</span> to confirm
              </label>
              <input
                type="text"
                value={editCemeteryConfirmWord}
                onChange={(e) => setEditCemeteryConfirmWord(e.target.value)}
                placeholder="Type UPDATE"
                autoComplete="off"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all mb-4"
              />

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  onClick={() => {
                    setShowEditCemeteryConfirm(false);
                    setEditCemeteryConfirmWord('');
                    setEditCemeteryConfirmError('');
                  }}
                  className="px-4 py-2.5 rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmUpdateCemeteryName}
                  className="px-5 py-2.5 rounded-full text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirm Update</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Enter Details Dialog Modal */}
        {editingPlotDetails && (
          <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative animate-in fade-in zoom-in-95 duration-200">
              <button
                onClick={() => setEditingPlotDetails(null)}
                className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-5 border-b border-slate-100 pb-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shadow-xs">
                  <Settings className="w-5 h-5 stroke-[2]" />
                </div>
                <div>
                  <h3 className="font-heading font-bold text-base text-slate-900">
                    Enter Lot Details
                  </h3>
                  <p className="text-xs text-slate-500 font-body">
                    Update specifications, coordinates, capacity, and pricing.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3.5 text-xs font-body">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Plot Number *
                  </label>
                  <input
                    type="text"
                    value={editingPlotDetails.plot_number}
                    onChange={(e) =>
                      setEditingPlotDetails({
                        ...editingPlotDetails,
                        plot_number: e.target.value,
                      })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Section
                  </label>
                  <input
                    type="text"
                    value={editingPlotDetails.section}
                    onChange={(e) =>
                      setEditingPlotDetails({
                        ...editingPlotDetails,
                        section: e.target.value,
                      })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                  />
                </div>

                {editingPlotDetails.lot_type === 'entrance' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Gate Name
                    </label>
                    <input
                      type="text"
                      value={editingPlotDetails.name || ''}
                      placeholder="e.g. Main Entrance"
                      onChange={(e) =>
                        setEditingPlotDetails({
                          ...editingPlotDetails,
                          name: e.target.value,
                        })
                      }
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Shown as the starting gate in the public map's pathfinding navigator.
                    </p>
                  </div>
                )}

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Lot Price (₱)
                  </label>
                  <input
                    type="number"
                    value={ordinanceNewLotFee != null ? ordinanceNewLotFee : (editingPlotDetails.price || 0)}
                    onChange={(e) =>
                      setEditingPlotDetails({
                        ...editingPlotDetails,
                        price: Number(e.target.value),
                      })
                    }
                    disabled={ordinanceNewLotFee != null}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                  />
                  {ordinanceNewLotFee != null && (
                    <p className="text-[10px] text-slate-400 mt-1">
                      Lot price adopts the municipal ordinance new-lot fee (₱{ordinanceNewLotFee.toLocaleString()}). Contact the RCC to update the fee.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Capacity (Max Occupants)
                  </label>
                  <input
                    type="number"
                    value={editingPlotDetails.lot_type === 'single' ? 1 : editingPlotDetails.capacity}
                    onChange={(e) =>
                      setEditingPlotDetails({
                        ...editingPlotDetails,
                        capacity: Number(e.target.value),
                      })
                    }
                    disabled={editingPlotDetails.lot_type === 'single'}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                  />
                  {editingPlotDetails.lot_type === 'single' && (
                    <p className="text-[10px] text-slate-400 mt-1">
                      Single lawn capacity is fixed at 1. Switch to Family to adjust.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Current Occupants
                  </label>
                  <input
                    type="number"
                    value={editingPlotDetails.current_occupants}
                    onChange={(e) =>
                      setEditingPlotDetails({
                        ...editingPlotDetails,
                        current_occupants: Number(e.target.value),
                      })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Lot Type
                  </label>
                  <select
                    value={editingPlotDetails.lot_type}
                    onChange={(e) => {
                      const nextType = e.target.value as any;
                      setEditingPlotDetails({
                        ...editingPlotDetails,
                        lot_type: nextType,
                        capacity: nextType === 'single' ? 1 : editingPlotDetails.capacity,
                      });
                    }}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                  >
                    <option value="single">Single Lawn</option>
                    <option value="family">Family Ground</option>
                    <option value="apartment">Apartment</option>
                  </select>
                </div>

                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Status
                  </label>
                  <div className={`grid gap-1.5 ${showAvailable && showReserved ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingPlotDetails({
                          ...editingPlotDetails,
                          status: 'available',
                        })
                      }
                      className={`py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        editingPlotDetails.status === 'available'
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-800 font-bold'
                          : 'border-slate-300 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-[#00c853]" />
                      <span>Available</span>
                    </button>

                    {showReserved && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingPlotDetails({
                            ...editingPlotDetails,
                            status: 'reserved',
                          })
                        }
                        className={`py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          editingPlotDetails.status === 'reserved'
                            ? 'border-amber-500 bg-amber-50 text-amber-800 font-bold'
                            : 'border-slate-300 hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
                        <span>Reserved</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setEditingPlotDetails({
                          ...editingPlotDetails,
                          status: editingPlotDetails.status === 'full' ? 'occupied' : 'full',
                        })
                      }
                      className={`py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        editingPlotDetails.status === 'occupied' || editingPlotDetails.status === 'full'
                          ? 'border-red-500 bg-red-50 text-red-800 font-bold'
                          : 'border-slate-300 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-[#ff1744]" />
                      <span>{editingPlotDetails.status === 'full' ? 'Full' : 'Occupied'}</span>
                    </button>
                  </div>
                </div>

                {editingPlotDetails.status !== 'available' && (() => {
                  const isApartment = editingPlotDetails.lot_type === 'apartment';
                  let currentDeceased = editingPlotDetails.deceased_names && Array.isArray(editingPlotDetails.deceased_names)
                    ? editingPlotDetails.deceased_names
                    : getPlotDeceasedNames(editingPlotDetails);
                  currentDeceased = currentDeceased.slice(0, MAX_STACKS);
                  const updateDeceased = (nextNames: string[]) => {
                    const trimmed = nextNames.filter((n) => n.trim().length > 0);
                    const userNotes = getPlotUserNotes(editingPlotDetails.notes);
                    setEditingPlotDetails({
                      ...editingPlotDetails,
                      deceased_names: nextNames,
                      current_occupants: trimmed.length,
                      notes: JSON.stringify({ deceased_names: nextNames, user_notes: userNotes }),
                    });
                  };
                  return (
                    <div className="col-span-2 bg-slate-50 border border-slate-200/90 rounded-xl p-2.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800 text-[11px] uppercase tracking-wider flex items-center gap-1">
                          <User className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Deceased {isApartment ? `Names (${currentDeceased.length} Stacks)` : 'Names'}</span>
                        </span>
                        {isApartment && (
                          <button
                            type="button"
                            onClick={() => {
                              if (currentDeceased.length >= MAX_STACKS) return;
                              updateDeceased([...currentDeceased, '']);
                            }}
                            disabled={currentDeceased.length >= MAX_STACKS}
                            className={`text-[10px] font-bold text-white px-2 py-0.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 shadow-2xs ${
                              currentDeceased.length >= MAX_STACKS
                                ? 'bg-slate-300 cursor-not-allowed'
                                : 'bg-emerald-600 hover:bg-emerald-700'
                            }`}
                            title={currentDeceased.length >= MAX_STACKS ? `Maximum ${MAX_STACKS} stacks` : 'Add Stack Level'}
                          >
                            <Plus className="w-3 h-3" />
                            <span>Add Stack</span>
                          </button>
                        )}
                      </div>

                      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                        {currentDeceased.map((name, idx) => (
                          <div key={idx} className="flex items-center gap-1.5">
                            <span className="w-10 shrink-0 font-bold text-[10px] text-slate-600 bg-slate-200/80 px-1 py-1 rounded text-center">
                              #{idx + 1}
                            </span>
                            <input
                              type="text"
                              placeholder={`Deceased name ${idx + 1}`}
                              value={name}
                              onChange={(e) => {
                                const nextNames = [...currentDeceased];
                                nextNames[idx] = e.target.value;
                                updateDeceased(nextNames);
                              }}
                              className="min-w-0 flex-1 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-500"
                            />
                            {currentDeceased.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextNames = currentDeceased.filter((_, i) => i !== idx);
                                  updateDeceased(nextNames);
                                }}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                title="Remove Level"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Type
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingPlotDetails({
                          ...editingPlotDetails,
                          lot_type: 'single',
                        })
                      }
                      className={`py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        editingPlotDetails.lot_type === 'single'
                          ? 'border-slate-900 bg-slate-100 text-slate-900 font-bold'
                          : 'border-slate-300 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-sm bg-[#00c853]" />
                      <span>Single</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingPlotDetails({
                          ...editingPlotDetails,
                          lot_type: 'family',
                        })
                      }
                      className={`py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        editingPlotDetails.lot_type === 'family'
                          ? 'border-slate-900 bg-slate-100 text-slate-900 font-bold'
                          : 'border-slate-300 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-sm bg-[#00c853]" />
                      <span>Family</span>
                    </button>
                  </div>
                </div>

                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Notes
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Describe specific features or directions for this plot."
                    value={editingPlotDetails.notes || ''}
                    onChange={(e) =>
                      setEditingPlotDetails({
                        ...editingPlotDetails,
                        notes: e.target.value,
                      })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 mt-4 border-t border-slate-100">
                <button
                  onClick={() => setEditingPlotDetails(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    const payload = ordinanceNewLotFee != null
                      ? { ...editingPlotDetails, price: ordinanceNewLotFee }
                      : editingPlotDetails;
                    updatePlotField(editingPlotDetails.id, payload);
                    setEditingPlotDetails(null);
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2 rounded-xl text-xs shadow-sm transition-colors cursor-pointer"
                >
                  Save Details
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Center Logout Confirmation Modal */}
        <AnimatePresence>
          {showLogoutModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[9999] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 max-w-md w-full text-center space-y-4 font-body relative"
              >
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-inner">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                </div>

                <div className="space-y-1">
                  <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900 leading-snug">
                    Do you want to save the placed assets first?
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Save current boxes, border nodes, and layout changes for{' '}
                    <strong className="text-slate-800">{cemeteryName}</strong>.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
                  {/* Green Save button */}
                  <button
                    onClick={async () => {
                      await handleSaveAllAssets();
                      setShowLogoutModal(false);
                      router.post('/logout');
                    }}
                    className="w-full sm:flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-3 px-4 rounded-xl shadow-md flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-100" />
                    <span>Save & Log Out</span>
                  </button>

                  {/* Black "Cancel" button */}
                  <button
                    onClick={() => {
                      setShowLogoutModal(false);
                    }}
                    className="w-full sm:flex-1 bg-slate-900 hover:bg-black text-white font-bold text-xs py-3 px-4 rounded-xl border border-slate-800 shadow-md flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95"
                  >
                    <X className="w-4 h-4 text-slate-400" />
                    <span>Cancel</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

