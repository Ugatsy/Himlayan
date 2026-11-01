import MapTransferControls from '@/Components/Engineer/MapTransferControls';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { router, usePage } from '@inertiajs/react';
import { motion, AnimatePresence } from 'motion/react';
import { MapContainer, TileLayer, Polygon, Polyline, CircleMarker, Marker, Popup, Pane, useMap, useMapEvents, ZoomControl } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Navbar } from '@/Components/Engineer/Navbar';
import WorkspaceLayout from '@/Components/Engineer/WorkspaceLayout';
import CadLayoutImportButton, { type CadImportResult } from '@/Components/Engineer/CadLayoutImportButton';
import LayerManagementPanel from '@/Components/Engineer/LayerManagementPanel';
import MapStatusBar, { type TileProvider } from '@/Components/Engineer/MapStatusBar';
import ReferenceImagesPanel from '@/Components/Engineer/ReferenceImagesPanel';
import RotatedImageOverlay from '@/Components/Engineer/RotatedImageOverlay';
import { useWorkspaceState } from '@/hooks/useWorkspaceState';
import EngineerCollaborationProvider from '@/Components/Engineer/EngineerCollaborationProvider';
import AdminPresenceProvider from '@/Components/Admin/AdminPresenceProvider';
import MapCursorOverlay from '@/Components/Engineer/MapCursorOverlay';
import type { WorkspaceMode, PlacementTool, EditableLayer } from '@/types/workspace';
import { defaultProjectContext, projectCadLayout, type CadBox } from '@/lib/parseCadLayout';
import { formatPeso, formatPesoRate } from '@/lib/money';
import { gateIconHtml } from '@/lib/gateIcon';
import {
  apiErrorMessage,
  connectPathNodes,
  createGisMarker,
  createPathNode,
  createPathway,
  deleteGisMarker,
  deletePathway,
  disconnectPathEdge,
  gisKindOf,
  isGisMarker,
  normalizeBlock,
  normalizeBorderNode,
  normalizePathNode,
  splitConnections,
  splitPathEdge,
  updateGisMarker,
  updatePathway,
  type ChainEdge,
  type ChainNode,
} from '@/lib/gisApi';
import {
  mergeServerConnections,
  mergeServerPlots,
  mergeCemeteryGisMarkers,
  revertUnconfirmedPositions,
  appendUniquePlots,
  swapTempPlotId,
  plotScopeOf,
  PLOTS_UPDATED_STORAGE_KEY,
  scopeOf,
} from '@/lib/workspaceMerge';
import {
  buildWalkwayRuns,
  connectedChain,
  connectionRejectionMessage,
  degreeOf,
  edgeSegments,
  entranceDiameterPx,
  findSegmentHit,
  haversineMeters,
  hitToleranceMeters,
  insertNodeOnEdge,
  isValidCoordinate,
  neighborsOf,
  nodeDiameterPx,
  nodeHandleDiameterPx,
  snapToExistingNode,
  splitRejectionMessage,
  validateConnection,
  validateDraftChain,
  walkwayWeightPx,
  type DraftVertex,
  type LatLng,
  type PathEdge,
  type PathVertex,
  PATHWAY_HIT_TOLERANCE_PX,
} from '@/lib/pathNetwork';
import { Plot } from '@/types';
import type { AutoMatchResult, BorderNode, PathNode } from '@/types';
import type { ReferenceImage } from '@/types';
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
  DEFAULT_REGULAR_PLOT_CAPACITY,
  MAX_REGULAR_PLOT_CAPACITY,
  MIN_BORDER_PLOTS,
  MIN_POLYGON_POINTS,
  DEFAULT_MAP_ZOOM,
  COLLAB_POLL_INTERVAL_MS,
  PATH_NODE_SNAP_METERS,
  PATH_SEGMENT_SNAP_METERS,
  PATH_MIN_SEGMENT_METERS,
  pixelsPerMeter,
  PLOT_MIN_PX,
  DUPLICATE_SINGLE_OFFSET,
  UNASSIGNED_CEMETERY_NAME,
} from '@/constants/geo';
import { setPlotSyncHandler } from '@/hooks/useEngineerCollaboration';
import {
  Wrench,
  Save,
  ArrowRight,
  ArrowLeft,
  Layers,
  Compass,
  CheckCircle2,
  Sliders,
  MapPin,
  X,
  Edit3,
  RefreshCw,
  Search,
  Plus,
  Building2,
  User,
  Copy,
  Trash2,
  Settings,
  RotateCw,
  Pencil,
  LogOut,
  DoorOpen,
  Share2,
  Unlink,
  Upload,
  Loader2,
  Camera,
  Lock,
  Unlock,
  MousePointer2,
  Hand,
  FileText,
  Calendar,
  Link2,
} from 'lucide-react';

// Fix Leaflet icon URLs
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Business rule: maximum number of deceased-name stacks per apartment lot
const MAX_STACKS = 8;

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
    // Match the container's own minZoom so the two cannot disagree. These used
    // to be 19 here and DEFAULT_MAP_ZOOM (16) everywhere else: Leaflet clamps
    // the initial zoom up to the minimum, so the map could never actually open
    // at its own default, and `maxBounds` around a whole park then fought the
    // clamped viewport.
    map.setMinZoom(DEFAULT_MAP_ZOOM);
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

  // Panning is intentionally left entirely to `dragging={true}` on
  // MapContainer. This used to toggle `map.dragging` off at or below zoom 19,
  // which combined with the minZoom mismatch above meant panning was disabled
  // at the only zoom the map could be at — the view looked stuck. The
  // maxBounds above is what keeps the engineer inside the cemetery; suppressing
  // the drag gesture on top of that only broke the one control they had.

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

/**
 * Current zoom level, as React state.
 *
 * Subscribes to `zoomend`, not `zoom`: Leaflet fires `zoom` on every frame of a
 * scroll-wheel pinch or a `flyTo` animation, and each one re-rendered every plot
 * icon in the workspace. `zoomend` fires once, when the camera has settled, which
 * is the only moment the rendered icon sizes are actually correct for.
 */
const useMapZoom = (map: L.Map | null) => {
  const [zoom, setZoom] = useState(map ? map.getZoom() : DEFAULT_MAP_ZOOM);
  useEffect(() => {
    if (!map) return;
    setZoom(map.getZoom());
    const onZoomEnd = () => setZoom(map.getZoom());
    map.on('zoomend', onZoomEnd);
    return () => { map.off('zoomend', onZoomEnd); }
  }, [map]);
  return zoom;
};

// Bottom-right lat/lng readout shown to the left of the zoom control. Uses the
// dashboard navy surface (`primary`) so it reads as application chrome rather
// than as terminal output — same panel treatment as the Admin/RCC shells.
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
    <div className="absolute z-[1000] bottom-4 right-4 sm:right-8 px-3 py-1.5 rounded-full bg-primary text-primary-fg text-[11px] font-mono font-bold border border-primary-dark shadow-lg pointer-events-none select-none whitespace-nowrap">
      <span className="text-primary-fg/70">Lat:</span> {coords[0].toFixed(5)}
      <span className="text-primary-fg/70 ml-2">Lng:</span> {coords[1].toFixed(5)}
      <span className="text-primary-fg/70 ml-2">Zoom:</span> {zoom}
    </div>
  );
};

type WorkspaceConnection = { id: string; fromId: string; toId: string; cemetery_id?: string };

/**
 * What a click in Path mode does.
 *
 * These are sub-modes of the existing Path tool, not a second toolbar: Draw is
 * the original chain-drawing flow (unchanged), and the other three are the
 * node/edge operations the network editor needs.
 */
type PathToolMode = 'draw' | 'node' | 'connect' | 'insert';

/** The segment under the cursor in Insert mode, and the point on it. */
interface SegmentPreview {
  edgeId: string;
  point: LatLng;
  distanceMeters: number;
}

/** Human-readable label + one-line hint for each Path sub-mode, for the HUD. */
const PATH_TOOL_MODES: Array<{ id: PathToolMode; label: string; hint: string }> = [
  { id: 'draw', label: 'Draw', hint: 'Click to add points, Enter or Finish Path to save the walkway.' },
  { id: 'node', label: 'Node', hint: 'Click anywhere to drop a standalone walkway node. Connect it afterwards.' },
  { id: 'connect', label: 'Connect', hint: 'Click one node, then click another to join them with a routing edge.' },
  { id: 'insert', label: 'Insert', hint: 'Hover a line, then click it to insert a node at that exact point.' },
];


/**
 * Replace one cemetery's connection list with the server's, in place.
 *
 * Merging by id (the previous behaviour) left every edge the server had since
 * deleted behind forever, so the map grew a duplicate polyline per removed
 * edge on each poll. Connections belonging to other cemeteries are preserved.
 *
 * `incoming` MUST already contain every edge of the cemetery — plot adjacency
 * AND walkway edges. Calling this once per source replaces the whole list each
 * time, so two calls would make the second erase the first.
 *
 * Scope comparison goes through `scopeOf`, so rows held without an explicit
 * `cemetery_id` count as belonging to the sentinel scope instead of being kept
 * as if they were another park's. And the merge returns the *previous* array
 * reference when the result is structurally identical, which is what stops a
 * poll that changed nothing from re-arming the debounced replace-all writer.
 */
const replaceCemeteryConnections = (
  current: WorkspaceConnection[],
  incoming: WorkspaceConnection[],
  cemeteryId: string,
): WorkspaceConnection[] => mergeServerConnections(current, incoming, cemeteryId);

/**
 * Convert a local cemetery scope into the value an API expects.
 *
 * `DEFAULT_CEMETERY_ID` is a client-side grouping bucket for markers that have
 * no cemetery of their own — it is labelled "Unassigned plots" in the picker and
 * is not a record in the database. Sending it as a `cemetery_id` writes a scope
 * that no cemetery row owns, which is how walkway nodes ended up needing a
 * cemetery scope to be deleted and then refusing to delete.
 *
 * Every write-side `cemetery_id` goes through this. Reads may use the sentinel
 * freely, because "no scope" is exactly what they need to match on.
 */
const apiCemeteryId = (id: string | undefined): string | null =>
  id && id !== DEFAULT_CEMETERY_ID ? id : null;

/**
 * A walkway node kept in local state instead of persisted.
 *
 * Used when the active scope is the sentinel: `path_nodes.cemetery_id` is
 * `required`, so an unscoped node has no valid payload. The shape mirrors
 * `normalizePathNode`, so a draft node renders and behaves exactly like a saved
 * one. The id must be a `plot-new-` temp id registered in `pendingTempIdsRef`,
 * which is what tells the collaboration poll to leave it alone — otherwise the
 * next poll sees a row the server does not have and drops it.
 */
const makeLocalPathNode = (
  id: string,
  lat: number,
  lng: number,
  nodeType: 'path' | 'entrance' = 'path',
  label?: string | null,
): Plot => ({
  id,
  plot_number: label ?? id,
  name: label ?? undefined,
  section: 'A',
  lat,
  lng,
  lot_type: nodeType,
  capacity: 1,
  status: 'available',
  computed_status: 'available',
  is_accessible: true,
});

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

// Helper: get non-available occupant names from plot.occupants
const getPlotDeceasedNames = (plot: Plot): string[] => {
  return plot.occupants?.filter(o => o.label !== 'Available').map(o => o.label) ?? [];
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

// Helper: format ISO date string to readable format like "November 11, 1952"
const formatDate = (dateStr: string | null | undefined): string | null => {
  if (!dateStr) return null;
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  } catch {
    return null;
  }
};

// Helper: default real-world footprint (meters) per lot type when placing a new asset.
const defaultPlotSize = (lotType: Plot['lot_type']): { w: number; h: number } => {
  if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') return { w: 2, h: 2 };
  return { w: 2.5, h: 3 };
};

// Helper: compute the on-screen pixel dimensions of a plot from its stored
// real-world size (meters). The scale factor is pixels-per-meter at the
// plot's latitude and the current zoom, so a plot that covers a house
// footprint keeps covering that same footprint at every zoom level — zooming
// changes the view, never the geographic size. `scale` is also consumed by
// the resize handles (screen px -> meters) and edge anchoring math.
//
// `w`/`h` are the *rendered* box and carry a PLOT_MIN_PX floor so a lot stays
// visible and grabbable when zoomed out (see geo.ts). `scale`, `baseW` and
// `baseH` are returned unfloored, because every metre <-> pixel conversion the
// editor does must keep using the true geographic ratio — otherwise a drag
// computed from the floored box would land in the wrong place.
const calcPlotDimensions = (plot: Plot, zoomLevel: number) => {
  const { lot_type: lotType, width, height } = plot;

  const scale = pixelsPerMeter(plot.lat ?? FALLBACK_PLOT_LAT, zoomLevel);

  const baseW = width || defaultPlotSize(lotType).w;
  const baseH = height || defaultPlotSize(lotType).h;

  const w = Math.max(baseW * scale, PLOT_MIN_PX);
  const h = Math.max(baseH * scale, PLOT_MIN_PX);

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

// Helper: compute the centroid of polygon vertices.
const computeCentroid = (vertices: Array<[number, number]>): [number, number] => {
  if (vertices.length === 0) return [FALLBACK_PLOT_LAT, FALLBACK_PLOT_LNG];
  const sumLat = vertices.reduce((s, v) => s + v[0], 0);
  const sumLng = vertices.reduce((s, v) => s + v[1], 0);
  return [sumLat / vertices.length, sumLng / vertices.length];
};

// Helper: check if a (lat, lng) point falls inside a block polygon.
const isPointInBlockBox = (lat: number, lng: number, blockPlot: Plot, _mapInstance?: L.Map | null, _zoomLevel: number = 16): boolean => {
  if (!blockPlot.lat || !blockPlot.lng) return false;

  if (blockPlot.polygon_vertices && blockPlot.polygon_vertices.length >= 3) {
    return isPointInPolygon([lat, lng], blockPlot.polygon_vertices);
  }
  return false;
};

// Helper: perpendicular distance from point to line segment (in lat/lng degrees)
const distanceToSegment = (point: [number, number], a: [number, number], b: [number, number]): number => {
  const [px, py] = point;
  const [ax, ay] = a;
  const [bx, by] = b;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.sqrt((px - ax) ** 2 + (py - ay) ** 2);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.sqrt((px - projX) ** 2 + (py - projY) ** 2);
};

// Pixel-space perpendicular distance from a container point to a segment (in screen px).
const pixelDistanceToSegment = (
  clickPt: L.Point, a: L.Point, b: L.Point,
): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return clickPt.distanceTo(a);
  let t = ((clickPt.x - a.x) * dx + (clickPt.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return clickPt.distanceTo(L.point(a.x + t * dx, a.y + t * dy));
};

// Helper: find which border polygon contains a given point (returns border plot or null)
const findContainingBorder = (lat: number, lng: number, plots: Plot[], cemeteryId: string): Plot | null => {
  const borders = plots.filter((p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === cemeteryId);
  if (borders.length < MIN_BORDER_PLOTS) return null;
  const sorted = sortBorderPlotsByPlacement(borders);
  const borderPolygon = sorted.map((p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number]);
  if (borderPolygon.length >= 3 && isPointInPolygon([lat, lng], borderPolygon)) {
    return borders[0];
  }
  return null;
};

// Helper: find which block polygon contains a given point (returns block plot or null)
const findContainingBlock = (lat: number, lng: number, plots: Plot[], cemeteryId: string): Plot | null => {
  const blocks = plots.filter((p) => p.lot_type === 'block' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === cemeteryId);
  for (const block of blocks) {
    if (block.polygon_vertices && block.polygon_vertices.length >= 3) {
      if (isPointInPolygon([lat, lng], block.polygon_vertices)) {
        return block;
      }
    }
  }
  return null;
};

// Lot types that never take their name from a block. Blocks and borders *are*
// the geometry; walkway markers are infrastructure inside it, not inventory
// within it, and they keep their own section letters ('D' / 'ENT'). The Point
// tool is absent because it places a `path` marker, not a `point` lot.
const SECTIONLESS_LOT_TYPES = new Set<Plot['lot_type']>(['block', 'border', 'path', 'entrance']);

// The section a lot falls back to when it is inside no block. Same letters
// `addPlotAtLocation` assigns when placing one by hand.
const defaultSectionForLotType = (lotType: Plot['lot_type']): string => {
  if (lotType === 'apartment') return 'C';
  if (lotType === 'family') return 'B';
  return 'A';
};

/** A lot whose section moved as a result of a block-membership recompute. */
export interface SectionChange {
  plotId: string;
  section: string;
}

/**
 * Recompute block membership — and the section name that goes with it — for
 * every lot, against the current block polygons in one cemetery.
 *
 * A lot's section is not independent state: it *is* the name of the block that
 * contains it, falling back to the lot-type default outside every block. Three
 * places used to derive that separately — `addPlotAtLocation` for a new lot, the
 * drag handler for a moved one — and a block drawn around lots that already
 * existed derived it not at all, so the details panel kept naming a section
 * that no longer appeared anywhere on the map.
 *
 * Returns the next list plus the lots whose *section* moved. `block_id` is
 * deliberately not in that list: the durable write for it is server-side, in
 * `App\Support\BlockAssignment`, which re-derives the column on every block
 * create/reshape/move/delete and on every lot move. The client cannot do it —
 * it does not know which rows the server has already written, and a block still
 * waiting on its own POST has no id to send. The section is different: it only
 * needs the block's *label*, which is final the moment the polygon is drawn.
 */
const syncBlockMembership = (plots: Plot[], cemeteryId: string): { plots: Plot[]; sectionChanges: SectionChange[] } => {
  const blocks = plots.filter((p) => p.lot_type === 'block' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === cemeteryId);
  const blockSections = new Set(blocks.map((b) => b.plot_number));
  const sectionChanges: SectionChange[] = [];

  const next = plots.map((p) => {
    if (SECTIONLESS_LOT_TYPES.has(p.lot_type) || !p.lat || !p.lng) return p;
    const containingBlock = blocks.find((b) =>
      b.polygon_vertices && b.polygon_vertices.length >= 3 && isPointInPolygon([p.lat!, p.lng!], b.polygon_vertices)
    );
    const newBlockId = containingBlock?.id;

    // Outside every block the lot falls back to its lot-type default — but only
    // when the section it currently carries is a *block's* name. A section the
    // engineer typed by hand is theirs, and moving the lot must not overwrite it.
    const newSection = containingBlock
      ? containingBlock.plot_number
      : blockSections.has(p.section) ? defaultSectionForLotType(p.lot_type) : p.section;

    if (p.section === newSection && p.block_id === newBlockId) return p;

    if (p.section !== newSection) sectionChanges.push({ plotId: p.id, section: newSection });

    return { ...p, section: newSection, block_id: newBlockId };
  });

  return { plots: next, sectionChanges };
};

// Helper: check that every vertex of a block polygon falls inside the active
// cemetery boundary. Returns true if valid (all inside or no boundary defined).
const isBlockInsideBoundary = (
  vertices: [number, number][],
  plots: Plot[],
  cemeteryId: string,
  polygonCoords: [number, number][]
): boolean => {
  const boundary = getActiveBoundaryPolygon(plots, cemeteryId, polygonCoords);
  if (boundary.length < 3) return true;
  return vertices.every((v) => isPointInPolygon(v, boundary));
};

// Helper: line segment intersection test used by doPolygonsOverlap.
const segmentsIntersect = (
  a1: [number, number], a2: [number, number],
  b1: [number, number], b2: [number, number]
): boolean => {
  const [ax1, ay1] = a1;
  const [ax2, ay2] = a2;
  const [bx1, by1] = b1;
  const [bx2, by2] = b2;
  const d1x = ax2 - ax1; const d1y = ay2 - ay1;
  const d2x = bx2 - bx1; const d2y = by2 - by1;
  const cross = d1x * d2y - d1y * d2x;
  if (Math.abs(cross) < 1e-12) return false;
  const t = ((bx1 - ax1) * d2y - (by1 - ay1) * d2x) / cross;
  const u = ((bx1 - ax1) * d1y - (by1 - ay1) * d1x) / cross;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
};

// Helper: check whether two polygons overlap (edge intersection or full containment).
const doPolygonsOverlap = (a: [number, number][], b: [number, number][]): boolean => {
  if (a.length < 3 || b.length < 3) return false;
  // 1) Any edge of A intersects any edge of B
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i]; const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j]; const b2 = b[(j + 1) % b.length];
      if (segmentsIntersect(a1, a2, b1, b2)) return true;
    }
  }
  // 2) One polygon fully contains the other (test a vertex of each)
  if (isPointInPolygon(a[0], b)) return true;
  if (isPointInPolygon(b[0], a)) return true;
  return false;
};

// Combined validation: boundary containment + no overlap between blocks.
// Returns null if valid, or an error message string.
const validateBlockMutation = (
  vertices: [number, number][],
  plots: Plot[],
  cemeteryId: string,
  polygonCoords: [number, number][],
  excludeBlockId?: string
): string | null => {
  if (!isBlockInsideBoundary(vertices, plots, cemeteryId, polygonCoords)) {
    return 'Cannot move block outside the cemetery boundary.';
  }
  const otherBlocks = plots.filter(
    (p) => p.lot_type === 'block' && p.id !== excludeBlockId && (p.cemetery_id || DEFAULT_CEMETERY_ID) === cemeteryId
  );
  for (const other of otherBlocks) {
    if (other.polygon_vertices && other.polygon_vertices.length >= 3 && doPolygonsOverlap(vertices, other.polygon_vertices)) {
      return 'Blocks cannot overlap each other.';
    }
  }
  return null;
};

const PlotEditorOverlay: React.FC<{
  plot: Plot,
  map: L.Map | null,
  onUpdate: (id: string, updates: Partial<Plot>) => void,
  zoomLevel: number,
  onDelete?: (plot: Plot) => void,
  ignoreMapClickRef?: React.MutableRefObject<boolean>,
  hideControls?: boolean,
  locked?: boolean,
  marker?: L.Marker | null,
  activeGisTool?: string,
  editorDragRef?: React.MutableRefObject<boolean>,
  /**
   * Cleared next to `editorDragRef` in `onUp`, so the parent's "one undo frame
   * per gesture" flag is dropped on *every* path that ends a gesture — including
   * one that never reached `handleUpdateSelection` again.
   */
  dragUndoSnapshotRef?: React.MutableRefObject<boolean>
}> = ({ plot, map, onUpdate, zoomLevel, onDelete, ignoreMapClickRef, hideControls = false, locked = false, marker = null, activeGisTool, editorDragRef, dragUndoSnapshotRef }) => {
  const [pos, setPos] = useState({ x: -9999, y: -9999 });
  const isDragActiveRef = useRef(false);

  /**
   * The marker instance this overlay is actually listening to.
   *
   * Markers are replaced whenever their icon re-renders (the parent's ref
   * callback runs null -> new instance), and the effect below does not re-run
   * for that: `plot.id`, `plot.lat` and `plot.lng` are unchanged. Holding the
   * instance in a closure local meant cleanup detached from whatever the
   * effect had captured — the replaced marker kept its `drag`/`dragend`
   * listeners for the rest of the session while the live one had none.
   * Detaching through this ref instead releases exactly what was attached.
   */
  const foundMarkerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!map) return;
    // Narrowed alias: the hoisted functions below are not closures over the
    // guard, so they see `map` as `L.Map | null`.
    const activeMap = map;

    // Hint only — a hint that is no longer on the map must not win, or the
    // search below never runs and we listen to a dead marker forever.
    let hintMarker: L.Marker | null = marker;

    function findMarker(): L.Marker | null {
      if (hintMarker && activeMap.hasLayer(hintMarker)) return hintMarker;
      activeMap.eachLayer((layer) => {
        if (layer instanceof L.Marker && (layer as any).plotId === plot.id) {
          hintMarker = layer as L.Marker;
        }
      });
      return hintMarker;
    }

    function detach() {
      const attached = foundMarkerRef.current;
      if (!attached) return;
      attached.off('drag', updatePos);
      attached.off('dragend', updatePos);
      foundMarkerRef.current = null;
    }

    function attach(m: L.Marker) {
      if (foundMarkerRef.current === m) return;
      detach();
      foundMarkerRef.current = m;
      m.on('drag', updatePos);
      m.on('dragend', updatePos);
    }

    function updatePos() {
      const activeMarker = findMarker();
      // Self-heal a marker swap the effect never saw: the next map interaction
      // re-attaches to the live instance instead of the removed one.
      if (activeMarker) attach(activeMarker);
      const latlng = activeMarker ? activeMarker.getLatLng() : L.latLng(plot.lat || 0, plot.lng || 0);
      const pt = activeMap.latLngToContainerPoint(latlng);
      setPos({ x: pt.x, y: pt.y });
    }

    updatePos();

    map.on('zoom move zoomend moveend', updatePos);

    if (!foundMarkerRef.current) {
      const timer = setTimeout(() => updatePos(), 50);
      return () => {
        clearTimeout(timer);
        map.off('zoom move zoomend moveend', updatePos);
        detach();
      };
    }

    return () => {
      map.off('zoom move zoomend moveend', updatePos);
      detach();
    };
  }, [map, marker, plot.id, plot.lat, plot.lng]);

  if (!map) return null;
  if (plot.lot_type === 'block') return null;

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

        // Width/height are meters: screen px -> meters via pixels-per-meter.
        finalW = Math.max(0.5, startBaseW + signX * baseDx);
        finalH = Math.max(0.5, startBaseH + signY * baseDy);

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
        finalR = ((startR + delta) % 360 + 360) % 360;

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
      if (dragUndoSnapshotRef) {
        dragUndoSnapshotRef.current = false;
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
        {!hideControls && !locked && !isNode && ['nw', 'ne', 'sw', 'se'].map(corner => (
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
        {!hideControls && !locked && !isNode && (
          <>
            <div onMouseDown={(e) => startDrag(e, 'resize', 'n')} onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} style={{ position: 'absolute', top: -8, left: '50%', transform: 'translateX(-50%)', width: 16, height: 8, backgroundColor: 'white', border: '2px solid #8b5cf6', borderRadius: '4px', pointerEvents: 'auto', cursor: 'pointer', boxShadow: '0 2px 6px rgba(139,92,246,0.4)' }} />
            <div onMouseDown={(e) => startDrag(e, 'resize', 's')} onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} style={{ position: 'absolute', bottom: -8, left: '50%', transform: 'translateX(-50%)', width: 16, height: 8, backgroundColor: 'white', border: '2px solid #8b5cf6', borderRadius: '4px', pointerEvents: 'auto', cursor: 'pointer', boxShadow: '0 2px 6px rgba(139,92,246,0.4)' }} />
            <div onMouseDown={(e) => startDrag(e, 'resize', 'w')} onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} style={{ position: 'absolute', left: -8, top: '50%', transform: 'translateY(-50%)', width: 8, height: 16, backgroundColor: 'white', border: '2px solid #8b5cf6', borderRadius: '4px', pointerEvents: 'auto', cursor: 'pointer', boxShadow: '0 2px 6px rgba(139,92,246,0.4)' }} />
            <div onMouseDown={(e) => startDrag(e, 'resize', 'e')} onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} style={{ position: 'absolute', right: -8, top: '50%', transform: 'translateY(-50%)', width: 8, height: 16, backgroundColor: 'white', border: '2px solid #8b5cf6', borderRadius: '4px', pointerEvents: 'auto', cursor: 'pointer', boxShadow: '0 2px 6px rgba(139,92,246,0.4)' }} />
          </>
        )}

        {/* Rotate Handle */}
        {!hideControls && !locked && (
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
            <RotateCw size={14} className="text-foreground" />
          </div>
        )}

        {/* Delete Handle - Centered at Top */}
        {!hideControls && !locked && onDelete && (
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

const LOT_TYPE_LAYER: Record<string, EditableLayer> = {
  standard: 'plots', apartment: 'plots', ground: 'plots', family: 'plots',
  block: 'polygon', border: 'polygon',
  entrance: 'pathing', point: 'pathing', path: 'pathing',
};

function lotTypeToLayer(lotType: string): EditableLayer {
  return LOT_TYPE_LAYER[lotType] || 'plots';
}

/**
 * Turn a plot create/update response's `auto_matched` array into the
 * real-count feedback the Engineer sees ("2 contracts linked, 1 ambiguous
 * match found") — never a fabricated message. Returns null when the array
 * is empty (no candidates existed, nothing to report) or absent (an
 * unrelated field change, which the backend correctly never triggers
 * matching for).
 */
function summarizeAutoMatchForEngineer(
  autoMatched: AutoMatchResult[] | undefined | null,
): { tone: 'info' | 'warning'; message: string } | null {
  if (!autoMatched || autoMatched.length === 0) return null;

  let linkedContracts = 0;
  let linkedDeceased = 0;
  let ambiguous = 0;
  let capacityExceeded = 0;
  let unlinked = 0;

  for (const result of autoMatched) {
    if (result.unlinked) unlinked++;
    const isDeceasedRow = result.deceased_record_id !== undefined;
    if (result.assigned) {
      if (isDeceasedRow) linkedDeceased++;
      else linkedContracts++;
    } else if (result.reason === 'ambiguous_plot_number') {
      ambiguous++;
    } else if (result.reason === 'capacity_exceeded') {
      capacityExceeded++;
    }
  }

  const linkedParts: string[] = [];
  if (linkedContracts > 0) linkedParts.push(`${linkedContracts} contract${linkedContracts === 1 ? '' : 's'} linked`);
  if (linkedDeceased > 0) linkedParts.push(`${linkedDeceased} deceased record${linkedDeceased === 1 ? '' : 's'} associated`);

  const flaggedParts: string[] = [];
  if (unlinked > 0) flaggedParts.push(`${unlinked} record${unlinked === 1 ? '' : 's'} detached from the previous lot number`);
  if (ambiguous > 0) flaggedParts.push(`${ambiguous} ambiguous match${ambiguous === 1 ? '' : 'es'}`);
  if (capacityExceeded > 0) flaggedParts.push(`${capacityExceeded} capacity conflict${capacityExceeded === 1 ? '' : 's'}`);

  if (linkedParts.length === 0 && flaggedParts.length === 0) {
    return null;
  }

  if (linkedParts.length > 0 && flaggedParts.length === 0) {
    return { tone: 'info', message: `Automatic matching complete — ${linkedParts.join(', ')}.` };
  }

  if (linkedParts.length === 0 && flaggedParts.length > 0) {
    return { tone: 'warning', message: `Matching review required — ${flaggedParts.join(', ')}, 0 records automatically linked.` };
  }

  return {
    tone: 'warning',
    message: `Automatic matching: ${linkedParts.join(', ')}; ${flaggedParts.join(', ')} need review.`,
  };
}

const MultiSelectOverlay: React.FC<{
  plots: Plot[];
  map: L.Map | null;
  zoomLevel: number;
  ignoreMapClickRef?: React.MutableRefObject<boolean>;
  onDelete: () => void;
  onUpdate: (id: string, updates: any) => void;
  editorDragRef?: React.MutableRefObject<boolean>;
  /** See PlotEditorOverlay: cleared with `editorDragRef` when the gesture ends. */
  dragUndoSnapshotRef?: React.MutableRefObject<boolean>;
  lockedPlotIds?: Set<string>;
}> = ({ plots, map, zoomLevel, ignoreMapClickRef, onDelete, onUpdate, editorDragRef, dragUndoSnapshotRef, lockedPlotIds }) => {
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

  const allLocked = lockedPlotIds != null && lockedPlotIds.size > 0 && plots.every((p) => lockedPlotIds.has(p.id));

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
      currentRotation = ((startR + delta) % 360 + 360) % 360;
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
      if (dragUndoSnapshotRef) {
        dragUndoSnapshotRef.current = false;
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

      {!allLocked && (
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
      )}

      {!allLocked && (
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
      )}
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
  showOccupied: boolean = true
) => {
  const { id, computed_status, lot_type: lotType, lot_view: lotView, rotation, color: customColor, capacity } = plot;
  const status = computed_status;
  // `is_accessible` has to be in the key: it selects the walkable-node fill
  // (#14b8a6) versus the grey of a closed one, so two nodes that differ only in
  // accessibility used to share a cache entry and render identically until the
  // cache happened to clear.
  const key = `${id}_${status}_${lotType}_${lotView ?? ''}_${plot.width}_${plot.height}_${rotation}_${customColor || ''}_${isSelected ? 1 : 0}_${zoomLevel}_${capacity}_${plot.stacks_count ?? ''}_${isEntrance ? 1 : 0}_${showAvailable ? 1 : 0}_${showOccupied ? 1 : 0}_${plot.is_accessible === false ? 1 : 0}`;
  if (iconCache.has(key)) {
    return iconCache.get(key)!;
  }
  if (iconCache.size > 2000) {
    iconCache.clear();
  }

  let color = customColor || (showAvailable ? '#00c853' : '#94a3b8'); // available (green) or neutral gray
  if (status === 'occupied' && showOccupied) color = '#ff1744'; // occupied (red)
  else if (status === 'full' && showOccupied) color = '#f59e0b'; // full (amber)

  const activeStyle = isSelected
    ? 'outline: 2px solid #3b82f6; z-index: 1000;'
    : '';

  const { w, h } = calcPlotDimensions(plot, zoomLevel);
  const r = rotation || 0;

  const styleStr = `width: ${w}px; height: ${h}px; transform: rotate(${r}deg); ${activeStyle}`;

  // lot_view is the single source of truth for burial lot visuals.
  // lot_type is only used for infrastructure markers (path/border/entrance/block)
  // which have no lot_view.
  const view = lotView ?? lotType;

  // A walkway node is a geographic object, so its on-screen size is derived from
  // its real size (about a metre across) at the current zoom — NOT from a fixed
  // pixel size. That is what stops a saved node from becoming a chunky
  // screen-wide disc when the engineer zooms in, or vanishing when they zoom out.
  const nodeLat = plot.lat || FALLBACK_PLOT_LAT;

  let icon: L.DivIcon;
  if (lotType === 'entrance' || (lotType === 'path' && isEntrance)) {
    const size = isSelected
      ? nodeHandleDiameterPx(nodeLat, zoomLevel)
      : entranceDiameterPx(nodeLat, zoomLevel);
    // The shared factory (lib/gateIcon): same disc, ring and door glyph the
    // public map's gate markers and the legend swatch are built from, sized
    // here from real-world metres and outlined when selected exactly as before.
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: gateIconHtml({
        size,
        rotation: r,
        selected: isSelected ?? false,
        className: 'custom-engineer-plot-marker',
        title: plot.name || 'Main Entrance Node',
      }),
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
  } else if (lotType === 'path') {
    // Selected (or freshly placed) nodes get the larger grab handle; a node at
    // rest keeps its geographic size. The handle is bounded, so it stays easy to
    // grab without dominating the map.
    const nodeSize = isSelected
      ? nodeHandleDiameterPx(nodeLat, zoomLevel)
      : nodeDiameterPx(nodeLat, zoomLevel);
    const core = isSelected ? 4 : 2;
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: ${plot.is_accessible === false ? '#94a3b8' : '#14b8a6'}; border-radius: 50%; border: ${isSelected ? 3 : 2}px solid #0f766e; box-shadow: 0 0 8px #14b8a6; cursor: pointer; width: ${nodeSize}px; height: ${nodeSize}px; display: flex; align-items: center; justify-content: center; transform: rotate(${r}deg); ${activeStyle}"><div style="width: ${core}px; height: ${core}px; border-radius: 50%; background: #ecfeff;"></div></div>`,
      iconSize: [nodeSize, nodeSize],
      iconAnchor: [nodeSize / 2, nodeSize / 2],
    });
  } else if (lotType === 'border') {
    // No separate floor here: calcPlotDimensions already floors every branch
    // at PLOT_MIN_PX. This branch used to carry the only `Math.max(w, 9)` in
    // the function, which is why border nodes stayed visible at low zoom while
    // every other marker shrank to sub-pixel.
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: #10b981; border-radius: 50%; border: 2px solid #047857; box-shadow: 0 0 8px #10b981; cursor: pointer; width: ${w}px; height: ${h}px; transform: rotate(${r}deg); ${activeStyle}"></div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  } else if (view === 'apartment') {
    // Show the number of stack positions, not deceased capacity.
    const stackLabel = plot.stacks_count != null ? String(plot.stacks_count) : '';
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 3px; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 10px; color: white; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}">${stackLabel}</div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  } else if (view === 'ground') {
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 3px; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}"><div style="width: 6px; height: 6px; border: 1.5px solid white; transform: rotate(45deg);"></div></div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  } else {
    // single / default — standard rectangle
    icon = L.divIcon({
      className: 'custom-engineer-plot-marker',
      html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 2px; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}"></div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  }

  iconCache.set(key, icon);
  return icon;
};

// `TileProvider` is declared by the bottom status bar, which owns the switcher.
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
  onDropTool: (tool: 'standard' | 'apartment' | 'ground' | 'entrance' | 'point' | 'border', latlng: L.LatLng) => void;
  onAddPlot?: (tool: 'standard' | 'apartment' | 'ground' | 'entrance' | 'point' | 'border', latlng: L.LatLng, customW?: number, customH?: number) => void;
  activeGisTool: string;
  setActiveGisTool?: (tool: 'standard' | 'apartment' | 'ground' | 'block' | 'entrance' | 'point' | 'border' | 'select' | 'pan' | 'fill') => void;
  plots: Plot[];
  onPlotsSelected: (selected: Plot[], isAppend?: boolean) => void;
  ignoreMapClickRef: React.MutableRefObject<boolean>;
  onBlockMouseMove?: (latlng: L.LatLng) => void;
  onPathCursorMove?: (latlng: L.LatLng) => void;
}> = ({ setMapInstance, onMapClick, onDropTool, onAddPlot, activeGisTool, setActiveGisTool, plots, onPlotsSelected, ignoreMapClickRef, onBlockMouseMove, onPathCursorMove }) => {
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
      // Block placement requires click-to-draw (see handleMapClick) so it
      // always gets real polygon_vertices; dropping it here would otherwise
      // silently create a vertex-less rectangle block (renders as a plain
      // marker/marquee instead of the drawn shape). The Path tool is excluded
      // for the same reason: it draws a connected chain, and a drop would
      // strand an isolated node with no routing edges.
      if (!['standard', 'apartment', 'ground', 'entrance', 'border'].includes(tool)) return;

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

  // Block polygon drawing: track mouse move for vertex preview
  useEffect(() => {
    if (!map || activeGisTool !== 'block' || !onBlockMouseMove) return;
    const handleMouseMove = (e: L.LeafletMouseEvent) => {
      onBlockMouseMove(e.latlng);
    };
    map.on('mousemove', handleMouseMove);
    return () => {
      map.off('mousemove', handleMouseMove);
    };
  }, [map, activeGisTool, onBlockMouseMove]);

  // Path drawing: follow the cursor so the in-progress walkway has a live preview
  useEffect(() => {
    if (!map || !onPathCursorMove) return;
    const handleMouseMove = (e: L.LeafletMouseEvent) => onPathCursorMove(e.latlng);
    map.on('mousemove', handleMouseMove);
    return () => {
      map.off('mousemove', handleMouseMove);
    };
  }, [map, onPathCursorMove]);

  // Block polygon drawing: double-click to finish polygon
  useEffect(() => {
    if (!map || activeGisTool !== 'block') return;
    const handleDblClick = () => {
      // Dispatch a custom event that the main component can handle
      window.dispatchEvent(new CustomEvent('block-polygon-finish'));
    };
    map.on('dblclick', handleDblClick);
    return () => {
      map.off('dblclick', handleDblClick);
    };
  }, [map, activeGisTool]);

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
      if (activeGisTool !== 'select' && !e.shiftKey) return;
      // Block tool uses polygon drawing, not marquee
      if (activeGisTool === 'block') return;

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

      // Select every *lot* whose centre falls inside the box.
      //
      // Polygon-layer markers are deliberately skipped. A block and a border
      // node are drawn areas, not inventory: a block is picked by clicking its
      // interior (which selects it *alone* and enables its vertex handles and
      // whole-polygon drag), and a border node is picked on its own marker.
      // Letting the marquee catch one put it into `selectedPlots`, where
      // `MultiSelectOverlay` filters blocks back out and then bails on
      // `plots.length < 2` — so boxing one lot inside a block produced a
      // selection of two entries that rendered as nothing at all. That is the
      // "hold-select does not work inside a block" symptom.
      const selected = plots.filter(plot => {
        if (lotTypeToLayer(plot.lot_type) === 'polygon') return false;
        const lat = plot.lat || FALLBACK_PLOT_LAT;
        const lng = plot.lng || FALLBACK_PLOT_LNG;
        const point = map.latLngToContainerPoint([lat, lng]);
        return point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY;
      });

      onPlotsSelected(selected, e.shiftKey);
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
  const mapVisibility = usePage().props.mapVisibility as { available?: { enabled?: boolean }; occupied?: { enabled?: boolean } } | undefined;
  const showAvailable = mapVisibility?.available?.enabled ?? true;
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
      // 'place' mode — sync from activePlacementTool
      setActiveGisTool(ws.activePlacementTool as any);
    }
  }, [ws.mode, ws.activePlacementTool]);

  // Guardrail: if active placement tool becomes hidden (via toolVisibility or parent layer),
  // fallback to select mode so the user is never stuck on an invisible tool.
  useEffect(() => {
    if (ws.mode === 'place' && !ws.isToolVisible(ws.activePlacementTool)) {
      ws.setSelectMode();
      setActiveGisTool('select');
    }
  }, [ws.mode, ws.activePlacementTool, ws.toolVisibility, ws.layerVisibility]);

  // Map Tile & Panel State
  const [activeTile, setActiveTile] = useState<TileProvider>('osm');
  const [activeGisTool, setActiveGisTool] = useState<'standard' | 'apartment' | 'ground' | 'block' | 'entrance' | 'point' | 'border' | 'select' | 'pan' | 'fill'>('border');

  // Block polygon drawing state: vertex-by-vertex polygon creation
  const [drawingVertices, setDrawingVertices] = useState<Array<[number, number]>>([]);
  const [drawingMouseLatLng, setDrawingMouseLatLng] = useState<L.LatLng | null>(null);
  const isDrawingPolygon = activeGisTool === 'block' && ws.mode === 'place';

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
  /**
   * The cemetery to scope this session to.
   *
   * Seeded synchronously from `?cemeteryId=` so the very first render already
   * knows the real target. It used to start as the `default-himlayan` sentinel
   * and only be corrected from inside the async mount loader, which meant the
   * poll effect below fired once against the sentinel and again against the real
   * id — every one of its six endpoints fetched twice on load.
   *
   * A `?cemeteryId=` that does not match a known cemetery is still corrected
   * later, by the loader's own validation; seeding optimistically only decides
   * which scope the *first* request uses.
   */
  const [activeCemeteryId, setActiveCemeteryId] = useState(
    () => new URLSearchParams(window.location.search).get('cemeteryId') ?? DEFAULT_CEMETERY_ID
  );

  /**
   * True once the loader has validated `activeCemeteryId` against the
   * cemeteries the server actually returned.
   *
   * Collaboration is gated on it so the presence channel is never opened
   * against an id that came straight off the URL - the same rule the poll
   * effect follows.
   * It used to be a write-only ref (`cemeteryResolvedRef`); it has to be state
   * so flipping it re-runs the collaboration effect.
   */
  const [cemeteryResolved, setCemeteryResolved] = useState(false);

  /**
   * Plots with an unsaved local edit.
   *
   * A collaboration poll must not overwrite these. The poll is what used to
   * silently revert an engineer's work every 8 seconds: the merge preserved only
   * `width/height/lat/lng/rotation`, so `polygon_vertices`, `notes`, `color`,
   * `plot_number`, `capacity`, `is_accessible` and `lot_view` all snapped back
   * to the server's copy mid-edit.
   *
   * An id is added by `markDirty` when a handler mutates a plot locally, and
   * removed by `markClean` once that plot's save has been confirmed.
   */
  const dirtyPlotIdsRef = useRef<Set<string>>(new Set());

  /**
   * True while a collaboration poll is committing.
   *
   * The poll writes into `connections`, which re-arms the debounced replace-all
   * writer that persists the entire edge graph. A poll must never be the reason
   * the whole graph is written back, so the writer stands down for the duration.
   * The structural comparison in `mergeServerConnections` should make this
   * unnecessary; it is the backstop for any field that still churns.
   */
  const pollOriginRef = useRef(false);
  /**
   * Coalesces overlapping collaboration syncs into one in-flight request.
   *
   * `sync()` is reachable from three independent triggers (the 250 ms
   * `plot.workspace.changed` debounce, the slow safety-net interval, and
   * tab-visibility resume) and does six parallel GETs including a full
   * `/api/plots?limit=10000` — a HAR capture of a ~20-plot delete burst
   * showed up to 19 of those firing concurrently because each broadcast
   * started a brand new round trip without waiting for the last one, which
   * saturated the browser's per-origin connection limit and starved the
   * DELETE requests behind them. A call that arrives while one is already
   * running now just asks the in-flight call to run once more when it
   * finishes, instead of starting a competing one.
   */
  const syncInFlightRef = useRef(false);
  const syncAgainRequestedRef = useRef(false);

  const [plots, setPlots] = useState<Plot[]>([]);
  const [selectedPlot, setSelectedPlot] = useState<Plot | null>(null);
  const [selectedPlots, setSelectedPlots] = useState<Plot[]>([]);
  const [cadImportResult, setCadImportResult] = useState<CadImportResult | null>(null);
  const [isCadImporting, setIsCadImporting] = useState(false);
  const [cadImportError, setCadImportError] = useState<string | null>(null);
  const [isDuplicating, setIsDuplicating] = useState(false);

  // Reference image overlay state
  const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([]);
  const [selectedRefImageId, setSelectedRefImageId] = useState<string | null>(null);
  const [isUploadingRefImage, setIsUploadingRefImage] = useState(false);

  const [plotContextMenu, setPlotContextMenu] = useState<{ x: number; y: number; plotId: string } | null>(null);
  const contextMenuCardRef = useRef<HTMLDivElement | null>(null);
  const [contextMenuCardSize, setContextMenuCardSize] = useState<{ w: number; h: number } | null>(null);
  const [isShiftPressed, setIsShiftPressed] = useState(false);
  const [deleteConfirmState, setDeleteConfirmState] = useState<{
    isOpen: boolean;
    plotsToDelete: Plot[];
    message: string;
  } | null>(null);
  const [deletePlotsConfirmWord, setDeletePlotsConfirmWord] = useState('');
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  /** Transient delete feedback shown in the HUD — mirrors pathStatus's shape. */
  const [deleteStatus, setDeleteStatus] = useState<{ tone: 'info' | 'error'; message: string } | null>(null);
  // `updatePlotField`'s only prior failure surface was `console.error` — a
  // failed drag/edit save (network error, server rejection) left the
  // optimistic move on screen with nothing telling the engineer it never
  // reached the server. Mirrors `deleteStatus`'s dismissible-error pattern.
  const [saveStatus, setSaveStatus] = useState<{ message: string } | null>(null);
  /** Real backend auto_matched feedback after a plot create or identity
   *  change (plot_number/block_id/cemetery_id) — mirrors saveStatus's
   *  dismissible-HUD pattern. Never fabricated; built from the actual
   *  `auto_matched` array the create/update response carries. */
  const [matchStatus, setMatchStatus] = useState<{ tone: 'info' | 'warning'; message: string } | null>(null);
  /** On-demand occupancy breakdown (PlotOccupancyService::summary(), via
   *  GET /api/plots/{id}) for whichever plot's inspector card is open —
   *  never computed client-side. Cleared whenever the inspector closes or
   *  switches to a different plot. */
  const [inspectorOccupancySummary, setInspectorOccupancySummary] = useState<{
    plotId: string;
    summary: NonNullable<Plot['occupancy_summary']>;
  } | null>(null);
  /** Plot ids with an in-flight DELETE, so a duplicate click/submit is dropped
   *  instead of re-sent while the first request is still pending. */
  const deletingPlotIdsRef = useRef<Set<string>>(new Set());
  const inspectedPlot = plotContextMenu ? plots.find((plot) => plot.id === plotContextMenu.plotId) : undefined;
  const inspectedOccupancyKey = inspectedPlot ? `${inspectedPlot.occupant_count}:${inspectedPlot.computed_status}:${inspectedPlot.direct_deceased_records?.length}` : '';

  // Fetches PlotOccupancyService::summary() for the plot behind the
  // right-click inspector, on demand — not on every map render/pan/zoom,
  // and not for block/path/border/entrance markers, which have no
  // contract/deceased relationships to show. Refreshes on inspector open
  // and on occupancy changes from an RCC edit, rather than every map update.
  useEffect(() => {
    if (!plotContextMenu) {
      setInspectorOccupancySummary(null);
      return;
    }

    const plotId = plotContextMenu.plotId;
    const plot = plotsRef.current.find((p) => p.id === plotId);
    const isRegularLot = plot && !['block', 'path', 'border', 'entrance'].includes(plot.lot_type);

    if (!isRegularLot) {
      setInspectorOccupancySummary(null);
      return;
    }

    let cancelled = false;

    setInspectorOccupancySummary(null);

    window.axios.get(`/api/plots/${plotId}`)
      .then((res) => {
        if (cancelled) return;
        const summary = res.data?.data?.occupancy_summary;
        if (summary) {
          setInspectorOccupancySummary({ plotId, summary });
        }
      })
      .catch(() => {
        // Silent — the card still renders from the already-loaded plot's
        // own fields; the summary is a progressive enhancement on top.
      });

    return () => {
      cancelled = true;
    };
  }, [plotContextMenu, inspectedOccupancyKey]);

  /** Truthful status for a cemetery switch's border/block/path fetch: 'info'
   *  while in flight, 'error' if it fails and stays up until dismissed. */
  const [cemeterySwitchStatus, setCemeterySwitchStatus] = useState<{ tone: 'info' | 'error'; message: string } | null>(null);
  /** Bumped on every `loadCemeteryGisData` call. A response whose token no
   *  longer matches belongs to a cemetery the engineer has since switched
   *  away from — applying it would overwrite the newly-selected cemetery's
   *  (possibly already-loaded) data with a stale one's. */
  const gisLoadTokenRef = useRef(0);

  const dragStartLatLngRef = useRef<L.LatLng | null>(null);
  const blockPreDragVerticesRef = useRef<Map<string, [number, number][]>>(new Map());
  const blockDragRef = useRef<{
    blockId: string;
    startLatLng: L.LatLng;
    startClientPt: L.Point;
    preDragVertices: [number, number][];
  } | null>(null);
  const blockDragDidDragRef = useRef(false);
  /**
   * Stable `L.DivIcon` instances for block-vertex handles, keyed by
   * `idx|isVertexSelected`. `L.divIcon({...})` called inline in the render
   * loop below returns a brand-new object every render even when its content
   * is unchanged; react-leaflet treats a new `icon` object identity as a
   * reason to call `marker.setIcon()`, which replaces the marker's DOM node.
   * Doing that on the vertex currently being dragged destroys the very
   * element Leaflet's own L.Draggable is tracking mid-gesture, so the drag
   * dies silently after its first frame and `dragend` never fires. Caching
   * by key keeps the same icon object across re-renders whenever its actual
   * content hasn't changed, so an in-progress drag is never interrupted.
   */
  const vertexIconCacheRef = useRef<Map<string, L.DivIcon>>(new Map());
  const selectedVertexRef = useRef<{ blockId: string; vertexIdx: number } | null>(null);
  const [selectedVertex, setSelectedVertex] = useState<{ blockId: string; vertexIdx: number } | null>(null);
  // Keep ref and state in sync — ref for synchronous reads in handlers, state for re-renders.
  const selectVertex = useCallback((v: { blockId: string; vertexIdx: number } | null) => {
    selectedVertexRef.current = v;
    setSelectedVertex(v);
  }, []);
  const dragStartPlotsPositionsRef = useRef<Record<string, { lat: number; lng: number }>>({});
  const dragOtherMarkersRef = useRef<{ layer: L.Marker; initialLat: number; initialLng: number }[]>([]);
  const dragStartRotationsRef = useRef<Record<string, number>>({});
  /**
   * True from the first `handleUpdateSelection` of a resize/rotate drag until
   * its `_isFinal` update.
   *
   * A drag emits one update per mousemove. Snapshotting in any single one of
   * them would put the mid-drag geometry on the undo stack and make Ctrl+Z stop
   * one pixel into the move instead of restoring the whole gesture, so the one
   * snapshot for the gesture is taken on its first update, before any of them
   * have mutated local state.
   */
  const dragUndoSnapshotTakenRef = useRef(false);
  const dragLastGoodPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const isDraggingRef = useRef(false);
  /**
   * Coalesces the per-pointer-move `setPlots` calls fired by plot/vertex/block
   * dragging to at most once per animation frame. Each `drag` handler still
   * runs its boundary-clamp / collision checks and visual marker updates
   * synchronously on every raw mousemove — only the React state write (which
   * re-renders every plot marker) is deferred.
   *
   * `dragend`/`onUp` must call `flushScheduledSetPlots`, not
   * `cancelScheduledSetPlots`, whenever it then reads final geometry back out
   * of `plots`/`plotsRef`. mouseup commonly fires in the same tick as the
   * last mousemove, well before that mousemove's RAF has run — cancelling at
   * that point discards the last pending frame outright, so the handler would
   * persist the second-to-last position instead of the actual drop position.
   * Only skip the flush when the handler already derives the final position
   * from its own event (e.g. `marker.getLatLng()`) instead of from `plots`.
   */
  const plotsRafIdRef = useRef<number | null>(null);
  const pendingPlotsUpdateRef = useRef<((prev: Plot[]) => Plot[]) | null>(null);
  const scheduleSetPlots = useCallback((updater: (prev: Plot[]) => Plot[]) => {
    pendingPlotsUpdateRef.current = updater;
    if (plotsRafIdRef.current === null) {
      plotsRafIdRef.current = requestAnimationFrame(() => {
        plotsRafIdRef.current = null;
        const pending = pendingPlotsUpdateRef.current;
        pendingPlotsUpdateRef.current = null;
        if (pending) setPlots(pending);
      });
    }
  }, []);
  const cancelScheduledSetPlots = useCallback(() => {
    if (plotsRafIdRef.current !== null) {
      cancelAnimationFrame(plotsRafIdRef.current);
      plotsRafIdRef.current = null;
    }
    pendingPlotsUpdateRef.current = null;
  }, []);
  /** Cancels any pending frame but, unlike cancelScheduledSetPlots, applies it
   *  synchronously first and returns the resulting array — so a caller that
   *  needs the just-dropped geometry right away never has to wait for (or
   *  settle for a frame older than) the next React render. */
  const flushScheduledSetPlots = useCallback((): Plot[] | null => {
    if (plotsRafIdRef.current !== null) {
      cancelAnimationFrame(plotsRafIdRef.current);
      plotsRafIdRef.current = null;
    }
    const pending = pendingPlotsUpdateRef.current;
    pendingPlotsUpdateRef.current = null;
    if (!pending) return null;
    const next = pending(plotsRef.current);
    plotsRef.current = next;
    setPlots(next);
    return next;
  }, []);
  // True while a resize/rotate handle drag is in progress (PlotEditorOverlay /
  // MultiSelectOverlay). The live-collab sync and remote-update fetch must NOT
  // overwrite local geometry mid-drag, or the box snaps back to the server size.
  const editorDragRef = useRef(false);
  const ignoreMapClickRef = useRef(false);
  const activeCemeteryIdRef = useRef<string>(DEFAULT_CEMETERY_ID);
  const polygonCoordsRef = useRef<[number, number][]>([]);
  const tempIdSwapRef = useRef<Map<string, string>>(new Map());
  // Temp ids whose server save is still in flight. The live-collab sync and
  // remote-update fetch replace/merge with server data; without this set they
  // would drop the optimistic plot (not yet on the server), and the background
  // POST callback would then treat it as user-deleted and remove the record.
  const pendingTempIdsRef = useRef<Set<string>>(new Set());

  /**
   * Flag a plot as carrying an unsaved local edit, so a collaboration poll
   * leaves it alone. Called by every handler that mutates a plot locally.
   *
   * Stable identity matters: these are called from handlers that other effects
   * depend on, so an inline arrow would be a new function on every render.
   */
  const markDirty = useCallback((id: string) => {
    dirtyPlotIdsRef.current.add(id);
  }, []);

  /** Clear the flag once the plot's save has been confirmed by the server. */
  const markClean = useCallback((id: string) => {
    dirtyPlotIdsRef.current.delete(id);
  }, []);
  const lastFlownCemeteryRef = useRef<string | null>(null);
  const markerRefs = useRef<Map<string, L.Marker>>(new Map());
  const plotsRef = useRef<Plot[]>(plots);
  const referenceImagesRef = useRef<ReferenceImage[]>(referenceImages);
  const polygonLoadedFromServerRef = useRef<boolean>(false);

  // Keep these refs current so `saveToUndoStack` (used by drag/delete gestures)
  // can be a stable, dependency-free callback that always snapshots the latest
  // plots instead of closing over a stale render's array.
  useEffect(() => {
    plotsRef.current = plots;
    referenceImagesRef.current = referenceImages;
  }, [plots, referenceImages]);

  // Clear vertex selection when the selected block changes or is cleared.
  useEffect(() => {
    if (!selectedVertexRef.current) return;
    if (!selectedPlot || selectedPlot.id !== selectedVertexRef.current.blockId || selectedPlot.lot_type !== 'block') {
      selectVertex(null);
    }
  }, [selectedPlot]);

  // Attach DOM mousedown listeners to vertex handle elements for selection.
  // Raw DOM mousedown fires on the icon div before React-Leaflet's own
  // `eventHandlers.mousedown` prop runs, so selection is read here instead.
  //
  // This used to also call `e.stopPropagation()`, which silently broke
  // Leaflet's own L.Draggable for every vertex handle: L.Draggable attaches
  // its mousedown listener to this exact same icon element, and a
  // same-element capture-phase listener still fires during the event's
  // "at target" dispatch, in registration order — stopPropagation() there
  // only blocks the following bubble phase, but Leaflet's drag-start never
  // got a chance to begin because nothing was actually consuming the event
  // before it; dragging simply never started. There is no other listener
  // here to guard against (the marquee-select handler on the map container
  // already bails out on `leaflet-marker-icon`/`leaflet-interactive`
  // targets), so the call was dead weight with an unintended side effect.
  useEffect(() => {
    const handles = document.querySelectorAll('.block-vertex-handle');
    const cleanups: Array<() => void> = [];
    handles.forEach((el) => {
      const handler = () => {
        // Find which vertex this handle belongs to by reading the title attr
        const title = (el as HTMLElement).querySelector('div')?.getAttribute('title') || '';
        const idxMatch = title.match(/Vertex (\d+)/);
        if (!idxMatch) return;
        const vertexIdx = parseInt(idxMatch[1], 10) - 1;
        // Walk up to find the block plot id from the marker's key or the selectedPlot
        if (selectedPlot && selectedPlot.lot_type === 'block') {
          selectVertex({ blockId: selectedPlot.id, vertexIdx });
        }
      };
      el.addEventListener('mousedown', handler, true);
      cleanups.push(() => el.removeEventListener('mousedown', handler, true));
    });
    return () => { cleanups.forEach((fn) => fn()); };
  }, [selectedPlot, plots]);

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
  const [refImageUndoStack, setRefImageUndoStack] = useState<ReferenceImage[][]>([]);
  const [refImageRedoStack, setRefImageRedoStack] = useState<ReferenceImage[][]>([]);

  // The original File for each reference image uploaded in this session, keyed
  // by image id. Undo/redo has to re-POST the row, and the server's store()
  // requires the binary (`required|file`), so without the bytes in hand the
  // restore 422s and the row is silently lost while the UI keeps showing it.
  // Capped to match the 50-deep undo stacks; Map preserves insertion order, so
  // the oldest entry is the first key.
  const refImageFilesRef = useRef<Map<string, File>>(new Map());
  const rememberRefImageFile = useCallback((id: string, file: File) => {
    const cache = refImageFilesRef.current;
    cache.delete(id);
    cache.set(id, file);
    while (cache.size > 50) {
      const oldest = cache.keys().next();
      if (oldest.done) break;
      cache.delete(oldest.value);
    }
  }, []);

  const saveToUndoStack = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-49), plotsRef.current.map((p) => ({ ...p }))]);
    setRedoStack([]);
    setRefImageUndoStack((prev) => [...prev.slice(-49), referenceImagesRef.current.map((r) => ({ ...r }))]);
    setRefImageRedoStack([]);
  }, []);

  const saveRefImageOnlyToUndoStack = () => {
    setRefImageUndoStack((prev) => [...prev.slice(-49), referenceImages.map((r) => ({ ...r }))]);
    setRefImageRedoStack([]);
  };

  /**
   * The cemetery scope to send when undo/redo deletes a plot from the server.
   *
   * The plot's own scope wins, because undo can run after the user has switched
   * parks; the active cemetery is only a fallback for the sentinel ("Unassigned")
   * bucket, which `apiCemeteryId` maps to null.
   */
  const plotDeleteScope = (p: Plot): string | undefined =>
    apiCemeteryId(plotScopeOf(p)) ?? apiCemeteryId(activeCemeteryId) ?? undefined;

  const handleUndo = async () => {
    if (undoStack.length === 0 && refImageUndoStack.length === 0) return;

    if (undoStack.length > 0) {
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
        // `rotation`, `width` and `height` belong here too. They are real,
        // persisted geometry — a resize or a rotate is an edit the engineer can
        // see on the map — but leaving them out meant undo restored them only in
        // local state: the UI snapped back while the server kept the newer size,
        // and the next poll or reload re-applied it.
        return (
          prevP.lat !== currP.lat ||
          prevP.lng !== currP.lng ||
          prevP.rotation !== currP.rotation ||
          prevP.width !== currP.width ||
          prevP.height !== currP.height ||
          prevP.status !== currP.status ||
          prevP.lot_type !== currP.lot_type ||
          prevP.capacity !== currP.capacity ||
          prevP.price !== currP.price
        );
      });

      await Promise.all([
        ...toDelete.map(async (p) => {
          try {
            if (isGisMarker(p.lot_type)) {
              // Scope is mandatory for walkway nodes: `deleteGisMarker` throws
              // without one, and the throw was swallowed by this try/catch — so
              // undoing a path-node deletion restored it locally while the server
              // row survived and the next poll brought it straight back.
              await deleteGisMarker(p.id, p.lot_type, plotDeleteScope(p));
            } else {
              await window.axios.delete('/api/plots/' + p.id);
            }
          } catch (err: any) {
            console.error(`Undo error deleting plot ${p.id}:`, err);
          }
        }),
        ...toRestore.map(async (p) => {
          try {
            if (isGisMarker(p.lot_type)) {
              // Restore through the resolved scope: the snapshot may carry the
              // picker sentinel, and `path_nodes.cemetery_id` is required — with
              // no scope there is nothing valid to POST, while the row is
              // already back in local state.
              const scope = apiCemeteryId(p.cemetery_id ?? activeCemeteryId);
              if (gisKindOf(p.lot_type) === 'path' && scope === null) return;
              await createGisMarker({ ...p, cemetery_id: scope ?? undefined });
            } else {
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
                cemetery_id: apiCemeteryId(p.cemetery_id ?? activeCemeteryId),
                notes: p.notes || 'Restored via Undo.'
              });
            }
          } catch (err: any) {
            console.error(`Undo error restoring plot ${p.plot_number}:`, err);
          }
        }),
        ...toUpdate.map(async (p) => {
          try {
            if (!p.id.startsWith('plot-new-')) {
              if (isGisMarker(p.lot_type)) {
                await updateGisMarker(p, {
                  lat: p.lat,
                  lng: p.lng,
                  rotation: p.rotation,
                  width: p.width,
                  height: p.height,
                });
              } else {
                await window.axios.put('/api/plots/' + p.id, {
                  lat: p.lat,
                  lng: p.lng,
                  rotation: p.rotation,
                  width: p.width,
                  height: p.height,
                  lot_type: p.lot_type,
                  capacity: p.capacity,
                  price: p.price,
                });
              }
            }
          } catch (err: any) {
            console.error(`Undo failed for plot ${p.id}:`, err?.response?.data || err);
          }
        })
      ]);
    } catch (err: any) {
      console.error('Failed to sync undo with server:', err?.response?.data || err);
    }
    }

    if (refImageUndoStack.length > 0) {
      const previousImages: ReferenceImage[] = refImageUndoStack[refImageUndoStack.length - 1]!;
      setRefImageUndoStack((prev) => prev.slice(0, -1));
      setRefImageRedoStack((prev) => [...prev, referenceImages.map((r) => ({ ...r }))]);

      const currentImages = referenceImages;
      const prevImgMap = new Map(previousImages.map((r) => [r.id, r]));
      const currImgMap = new Map(currentImages.map((r) => [r.id, r]));

      setReferenceImages(previousImages);
      if (selectedRefImageId && !prevImgMap.has(selectedRefImageId)) {
        setSelectedRefImageId(null);
      }

      try {
        const toDeleteImgs = currentImages.filter((r) => !prevImgMap.has(r.id));
        const toRestoreImgs = previousImages.filter((r) => !currImgMap.has(r.id));
        const toUpdateImgs = previousImages.filter((prevR) => {
          const currR = currImgMap.get(prevR.id);
          if (!currR) return false;
          return JSON.stringify(prevR) !== JSON.stringify(currR);
        });

        await Promise.all([
          ...toDeleteImgs.map(async (r) => {
            try { await window.axios.delete(`/api/reference-images/${r.id}`); } catch (err) { console.error('Undo delete ref image failed:', err); }
          }),
          ...toUpdateImgs.map(async (r) => {
            try { await window.axios.put(`/api/reference-images/${r.id}`, r); } catch (err) { console.error('Undo update ref image failed:', err); }
          })
        ]);

        // Restores run last and need the cached File, so they are sequential.
        // Any row the server refused is dropped from local state — an earlier
        // version restored optimistically and left a phantom image behind whose
        // thumbnail 404s, because the 422'd POST had never created the row.
        const unrestored = new Set<string>();
        for (const r of toRestoreImgs) {
          const created = await restoreReferenceImage(r);
          if (!created) unrestored.add(r.id);
        }
        setReferenceImages(previousImages.filter((r) => !unrestored.has(r.id)));
      } catch (err) { console.error('Undo ref images sync failed:', err); }
    }
  };

  const handleRedo = async () => {
    if (redoStack.length === 0 && refImageRedoStack.length === 0) return;

    if (redoStack.length > 0) {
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
      // Redo had no update pass at all, so redoing a resize or a rotate moved
      // the markers in the UI and left the server on the pre-redo geometry —
      // which the next poll then pulled straight back. Mirrors handleUndo.
      const toUpdate = nextPlots.filter((nextP) => {
        const currP = currentMap.get(nextP.id);
        if (!currP) return false;
        return (
          nextP.lat !== currP.lat ||
          nextP.lng !== currP.lng ||
          nextP.rotation !== currP.rotation ||
          nextP.width !== currP.width ||
          nextP.height !== currP.height ||
          nextP.status !== currP.status ||
          nextP.lot_type !== currP.lot_type ||
          nextP.capacity !== currP.capacity ||
          nextP.price !== currP.price
        );
      });

      await Promise.all([
        ...toDelete.map(async (p) => {
          try {
            if (isGisMarker(p.lot_type)) {
              // See handleUndo: the cemetery scope is what makes a walkway-node
              // delete actually reach the server instead of throwing here.
              await deleteGisMarker(p.id, p.lot_type, plotDeleteScope(p));
            } else {
              await window.axios.delete('/api/plots/' + p.id);
            }
          } catch (err: any) {
            console.error(`Redo error deleting plot ${p.id}:`, err);
          }
        }),
        ...toRestore.map(async (p) => {
          try {
            if (isGisMarker(p.lot_type)) {
              // Same rule as undo: restore through the resolved scope, and skip
              // a walkway node that has no scope to save under.
              const scope = apiCemeteryId(p.cemetery_id ?? activeCemeteryId);
              if (gisKindOf(p.lot_type) === 'path' && scope === null) return;
              await createGisMarker({ ...p, cemetery_id: scope ?? undefined });
            } else {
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
                cemetery_id: apiCemeteryId(p.cemetery_id ?? activeCemeteryId),
                notes: p.notes || 'Restored via Redo.'
              });
            }
          } catch (err: any) {
            console.error(`Redo failed restoring plot ${p.plot_number}:`, err);
          }
        }),
        ...toUpdate.map(async (p) => {
          try {
            if (!p.id.startsWith('plot-new-')) {
              if (isGisMarker(p.lot_type)) {
                await updateGisMarker(p, {
                  lat: p.lat,
                  lng: p.lng,
                  rotation: p.rotation,
                  width: p.width,
                  height: p.height,
                });
              } else {
                await window.axios.put('/api/plots/' + p.id, {
                  lat: p.lat,
                  lng: p.lng,
                  rotation: p.rotation,
                  width: p.width,
                  height: p.height,
                  lot_type: p.lot_type,
                  capacity: p.capacity,
                  price: p.price,
                });
              }
            }
          } catch (err: any) {
            console.error(`Redo failed for plot ${p.id}:`, err?.response?.data || err);
          }
        })
      ]);
    } catch (err: any) {
      console.error('Failed to sync redo with server:', err?.response?.data || err);
    }
    }

    if (refImageRedoStack.length > 0) {
      const nextImages: ReferenceImage[] = refImageRedoStack[refImageRedoStack.length - 1]!;
      setRefImageRedoStack((prev) => prev.slice(0, -1));
      setRefImageUndoStack((prev) => [...prev, referenceImages.map((r) => ({ ...r }))]);

      const currentImages = referenceImages;
      const nextImgMap = new Map(nextImages.map((r) => [r.id, r]));
      const currImgMap = new Map(currentImages.map((r) => [r.id, r]));

      setReferenceImages(nextImages);
      if (selectedRefImageId && !nextImgMap.has(selectedRefImageId)) {
        setSelectedRefImageId(null);
      }

      try {
        const toDeleteImgs = currentImages.filter((r) => !nextImgMap.has(r.id));
        const toUpdateImgs = nextImages.filter((nextR) => {
          const currR = currImgMap.get(nextR.id);
          if (!currR) return false;
          return JSON.stringify(nextR) !== JSON.stringify(currR);
        });

        await Promise.all([
          ...toDeleteImgs.map(async (r) => {
            try { await window.axios.delete(`/api/reference-images/${r.id}`); } catch (err) { console.error('Redo delete ref image failed:', err); }
          }),
          ...toUpdateImgs.map(async (r) => {
            try { await window.axios.put(`/api/reference-images/${r.id}`, r); } catch (err) { console.error('Redo update ref image failed:', err); }
          })
        ]);

        // See handleUndo: a restore the server refused must not survive in
        // local state as an image the server has never heard of.
        const toRestoreImgs = nextImages.filter((r) => !currImgMap.has(r.id));
        const unrestored = new Set<string>();
        for (const r of toRestoreImgs) {
          const created = await restoreReferenceImage(r);
          if (!created) unrestored.add(r.id);
        }
        setReferenceImages(nextImages.filter((r) => !unrestored.has(r.id)));
      } catch (err) { console.error('Redo ref images sync failed:', err); }
    }
  };

  // Boundary perimeter of the active cemetery, in Leaflet order ([lat, lng]).
  const [polygonCoords, setPolygonCoords] = useState<[number, number][]>(DEFAULT_HIMLAYAN_POLYGON);
  const [needsBorderNode, setNeedsBorderNode] = useState(false);

  const [connections, setConnections] = useState<WorkspaceConnection[]>([]);
  const [connectingNodeId, setConnectingNodeId] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Walkway network
  //
  // A "path" here is not a separate record: it is a graph over walkway nodes
  // joined by routing edges. Nodes are independent objects — they can exist,
  // move, connect, branch and be deleted on their own — and these derivations
  // are the single source of truth that both editing and rendering read from.
  // Every graph operation itself lives in lib/pathNetwork.ts; this component
  // only decides *when* to apply one.
  // ---------------------------------------------------------------------------
  const [pathDraft, setPathDraft] = useState<DraftVertex[]>([]);
  const [pathDraftCursor, setPathDraftCursor] = useState<LatLng | null>(null);
  const [pathStatus, setPathStatus] = useState<{ tone: 'info' | 'error'; message: string } | null>(null);

  /** Which graph operation a click in Path mode performs. */
  const [pathMode, setPathMode] = useState<PathToolMode>('draw');
  /** First endpoint of a manual connection, awaiting its partner. */
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  /** Segment under the cursor in Insert mode, with the point on it. */
  const [insertPreview, setInsertPreview] = useState<SegmentPreview | null>(null);
  /** A path mutation is in flight — blocks overlapping edits of the same graph. */
  const [pathBusy, setPathBusy] = useState(false);

  const isPathToolActive =
    ws.mode === 'place' && ws.activePlacementTool === 'point' && ws.isToolVisible('point');

  /** Walkway nodes of the active cemetery, in the pathNetwork shape. */
  const pathVertices = useMemo<PathVertex[]>(() => {
    if (!activeCemeteryId) return [];

    return plots
      .filter(
        (p) =>
          (p.lot_type === 'path' || p.lot_type === 'entrance') &&
          (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId,
      )
      .map((p) => ({
        id: p.id,
        lat: p.lat ?? FALLBACK_PLOT_LAT,
        lng: p.lng ?? FALLBACK_PLOT_LNG,
        nodeType: p.lot_type === 'entrance' ? 'entrance' : 'path',
        label: p.name ?? p.plot_number,
        isAccessible: p.is_accessible ?? true,
        cemeteryId: p.cemetery_id || DEFAULT_CEMETERY_ID,
      }));
  }, [plots, activeCemeteryId]);


  const pathVertexIds = useMemo(() => new Set(pathVertices.map((v) => v.id)), [pathVertices]);

  /**
   * Edges whose *both* endpoints are walkway nodes of this cemetery. Anything
   * else is lot adjacency and is rendered separately.
   */
  const pathEdges = useMemo<PathEdge[]>(
    () =>
      connections
        .filter(
          (c) =>
            c.cemetery_id === activeCemeteryId &&
            pathVertexIds.has(c.fromId) &&
            pathVertexIds.has(c.toId),
        )
        .map((c) => ({ id: c.id, fromId: c.fromId, toId: c.toId })),
    [connections, activeCemeteryId, pathVertexIds],
  );

  /** Lot adjacency: everything of this cemetery that is not a walkway edge. */
  const adjacencyEdges = useMemo(
    () =>
      connections.filter(
        (c) =>
          c.cemetery_id === activeCemeteryId &&
          !(pathVertexIds.has(c.fromId) && pathVertexIds.has(c.toId)),
      ),
    [connections, activeCemeteryId, pathVertexIds],
  );

  /** Continuous walkway polylines (multi-node pathways draw as one line). */
  const walkwayRuns = useMemo(
    () => buildWalkwayRuns(pathVertices, pathEdges),
    [pathVertices, pathEdges],
  );

/** Ids of the walkway chain the user currently has selected. */
  const selectedPathNodeIds = useMemo(() => {
    const anchor =
      selectedPlot && pathVertexIds.has(selectedPlot.id)
        ? selectedPlot.id
        : selectedPlots.find((p) => pathVertexIds.has(p.id))?.id;

    if (!anchor) return new Set<string>();
    return new Set(connectedChain(anchor, pathVertices, pathEdges));
  }, [selectedPlot, selectedPlots, pathVertexIds, pathVertices, pathEdges]);

  /**
   * Walkway runs that make up the current selection, so the engineer can see the
   * whole pathway they picked rather than one highlighted dot.
   */
  const selectedWalkwayRuns = useMemo(() => {
    if (selectedPathNodeIds.size === 0) return [];

    const selectedKeys = new Set(
      pathVertices
        .filter((v) => selectedPathNodeIds.has(v.id))
        .map((v) => `${v.lat},${v.lng}`),
    );

    if (selectedKeys.size === 0) return [];

    return walkwayRuns.filter((run) => run.every(([lat, lng]) => selectedKeys.has(`${lat},${lng}`)));
  }, [walkwayRuns, selectedPathNodeIds, pathVertices]);

  const resetPathDraft = useCallback(() => {
    setPathDraft([]);
    setPathDraftCursor(null);
    setPathStatus(null);
  }, []);

  /** Abandon every in-flight path gesture: draft, pending connection, insert hover. */
  const cancelPathEditing = useCallback(() => {
    resetPathDraft();
    setConnectFromId(null);
    setInsertPreview(null);
  }, [resetPathDraft]);

  // Leaving Path mode abandons the gesture instead of silently persisting it.
  useEffect(() => {
    if (!isPathToolActive) cancelPathEditing();
  }, [isPathToolActive, cancelPathEditing]);

  // Switching cemeteries must never carry a gesture across parks.
  useEffect(() => {
    cancelPathEditing();
    setPathMode('draw');
  }, [activeCemeteryId, cancelPathEditing]);

  /** Switching sub-mode drops any partial gesture so the new mode starts clean. */
  const changePathMode = useCallback(
    (mode: PathToolMode) => {
      resetPathDraft();
      setConnectFromId(null);
      setInsertPreview(null);
      setPathMode(mode);
    },
    [resetPathDraft],
  );

  /**
   * The segment under the cursor, within an explicit real-world tolerance.
   *
   * The tolerance is a parameter rather than a constant because hit-testing has
   * two callers with different intents: drawing a walkway keeps the original
   * tight meter snap, while Insert mode needs a screen-scale tolerance so the
   * target is equally easy to hit at block-level zoom and at whole-park zoom.
   */
  const segmentUnderCursor = useCallback(
    (point: LatLng, toleranceMeters: number): SegmentPreview | null => {
      const hit = findSegmentHit(point, pathVertices, pathEdges, toleranceMeters);
      if (!hit) return null;
      return { edgeId: hit.edge.id, point: hit.point, distanceMeters: hit.distanceMeters };
    },
    [pathVertices, pathEdges],
  );

  /**
   * Screen-scale tolerance for Insert mode, in meters.
   *
   * Hit testing is a screen-space concern: a fixed meter threshold would be a
   * fraction of a pixel when the engineer is looking at the whole park, and
   * would swallow the map when they zoom into a single block. So it is authored
   * in pixels and converted to meters at the cursor's latitude.
   */
  const insertHitTolerance = useCallback(
    (lat: number) =>
      Math.max(PATH_SEGMENT_SNAP_METERS, hitToleranceMeters(lat, zoomLevel, PATHWAY_HIT_TOLERANCE_PX)),
    [zoomLevel],
  );

  /** Adopt server-assigned rows into the editor's single source of truth. */
  const adoptServerEdges = useCallback(
    (edges: ChainEdge[], cemeteryId: string) => {
      const added = edges.map((edge) => ({
        id: edge.id,
        fromId: edge.from_node_id,
        toId: edge.to_node_id,
        cemetery_id: cemeteryId,
      }));

      setConnections((prev) => {
        const kept = prev.filter(
          (c) => !(c.cemetery_id === cemeteryId && added.some((a) => a.id === c.id)),
        );
        return [...kept, ...added];
      });
    },
    [],
  );

  /**
   * The debounced replace-all sync must not re-persist edges a dedicated
   * endpoint has already committed. Consume-once: set before mutating state,
   * cleared by the sync effect that observes the change.
   */
  const suppressNextConnectionSyncRef = useRef(false);

  /**
   * A walkway edge kept in local state instead of persisted.
   *
   * Same shape as an edge the server handed back, and the only way to draw a
   * segment while "Unassigned plots" is active: there is no cemetery to POST it
   * to, and `connectionSyncTimerRef`'s replace-all writer stands down for the
   * same reason, so nothing later re-sends it either.
   */
  const addLocalPathEdge = useCallback(
    (fromId: string, toId: string) => {
      setConnections((prev) => {
        const exists = prev.some(
          (c) =>
            (c.fromId === fromId && c.toId === toId) ||
            (c.fromId === toId && c.toId === fromId),
        );
        if (exists) return prev;
        return [
          ...prev,
          {
            id: `conn-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            fromId,
            toId,
            cemetery_id: activeCemeteryId,
          },
        ];
      });
    },
    [activeCemeteryId],
  );

  /** Edge the engineer has picked by clicking its line, for Delete Segment. */
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  /** Every edge with both endpoints resolved — the hit-testable / drawable list. */
  const pathSegments = useMemo(() => edgeSegments(pathVertices, pathEdges), [pathVertices, pathEdges]);

  /**
   * Reference latitude for walkway sizing.
   *
   * Line stroke width is the one thing that has no position of its own, so it is
   * sized at the centre of the network. The whole park spans a few hundred
   * metres, where the Web Mercator ground resolution varies by well under a
   * pixel, so this is exact for practical purposes and always well defined.
   */
  const walkwayLat = useMemo(() => {
    if (pathVertices.length === 0) return DEFAULT_MAP_CENTER[0];
    return pathVertices.reduce((sum, v) => sum + v.lat, 0) / pathVertices.length;
  }, [pathVertices]);

  /**
   * Whether the invisible line hit targets accept clicks.
   *
   * Select mode only. There a click on a line selects the segment and its
   * pathway — which is what makes a 2 px line usable with a mouse. Everywhere
   * else they stay inert: a walkway line must never swallow a lot placement, a
   * point being drawn, or the "Insert Node Here" gesture, which `handleMapClick`
   * resolves itself against the nearest segment.
   */
  const walkwayLinesAreInteractive = ws.mode === 'select';

  /** Clear the selected edge when it stops existing (deleted, or another park). */
  useEffect(() => {
    if (selectedEdgeId && !pathEdges.some((e) => e.id === selectedEdgeId)) setSelectedEdgeId(null);
  }, [selectedEdgeId, pathEdges]);

  /**
   * Remove one routing edge — the editor's "Disconnect" / "Delete Segment".
   *
   * Persisted, not cosmetic: once this lands the edge is gone from
   * `path_connections`, so A* stops routing across it and it stays gone after a
   * reload. Only that edge goes; both nodes and every other edge survive.
   */
  const deletePathEdge = useCallback(
    async (edgeId: string) => {
      const edge = pathEdges.find((e) => e.id === edgeId);
      if (!edge) return;

      setPathBusy(true);
      try {
        suppressNextConnectionSyncRef.current = true;
        // Address the edge by its endpoint pair as well as its row id: the pair
        // is what identifies the walkway, and the id can be stale if the network
        // was rewritten since the editor last read it.
        //
        // Under "Unassigned plots" there is no cemetery to disconnect from, so
        // the local removal *is* the delete: the edge was never written.
        const scope = apiCemeteryId(activeCemeteryId);
        if (scope !== null) {
          await disconnectPathEdge({
            cemeteryId: scope,
            edgeId,
            fromId: edge.fromId,
            toId: edge.toId,
          });
        }
        setConnections((prev) =>
          prev.filter(
            (c) =>
              c.id !== edgeId &&
              !(
                (c.fromId === edge.fromId && c.toId === edge.toId) ||
                (c.fromId === edge.toId && c.toId === edge.fromId)
              ),
          ),
        );
        setSelectedEdgeId(null);
        setPathStatus({ tone: 'info', message: 'Segment removed — those two nodes are no longer connected.' });
      } catch (err) {
        setPathStatus({ tone: 'error', message: apiErrorMessage(err, 'Could not remove the segment.') });
      } finally {
        setPathBusy(false);
      }
    },
    [pathEdges, activeCemeteryId],
  );

  /**
   * Delete one walkway node, optionally bridging its neighbours.
   *
   * The default is `bridge = false`: removing a node removes every edge attached
   * to it and silently rejoining its neighbours would be a guess about where the
   * walkway should go. Reconnecting is a separate, explicit action.
   */
  const deletePathNode = useCallback(
    async (nodeId: string, bridge = false) => {
      const vertex = pathVertices.find((v) => v.id === nodeId);
      if (!vertex) return;

      // Bridging only makes sense for a node with exactly two neighbours;
      // anything else would mean guessing which pairs to join.
      const canBridge = degreeOf(nodeId, pathEdges) === 2;
      const doBridge = bridge && canBridge;
      const neighbors = neighborsOf(nodeId, pathEdges);
      const removedEdgeIds = new Set(
        pathEdges.filter((e) => e.fromId === nodeId || e.toId === nodeId).map((e) => e.id),
      );

      setPathBusy(true);
      try {
        // DELETE /api/path-nodes/{id} detaches every edge in the same
        // transaction, so a partial delete cannot leave a dangling edge.
        await deleteGisMarker(nodeId, vertex.nodeType, activeCemeteryId);

        if (doBridge) {
          suppressNextConnectionSyncRef.current = true;
          const scope = apiCemeteryId(activeCemeteryId);
          if (scope !== null) {
            const edge = await connectPathNodes({
              cemeteryId: scope,
              fromId: neighbors[0],
              toId: neighbors[1],
            });
            adoptServerEdges([edge], activeCemeteryId);
          } else {
            // No cemetery to write the re-join to; keep it in the local graph.
            addLocalPathEdge(neighbors[0], neighbors[1]);
          }
        }

        suppressNextConnectionSyncRef.current = true;
        setPlots((prev) => prev.filter((p) => p.id !== nodeId));
        setConnections((prev) => prev.filter((c) => !removedEdgeIds.has(c.id)));
        if (connectFromId === nodeId) setConnectFromId(null);
        setSelectedPlot(null);
        setSelectedPlots([]);
        setPathStatus({
          tone: 'info',
          message: doBridge
            ? 'Node removed — its two neighbours are now connected directly.'
            : `Node removed with ${removedEdgeIds.size} attached segment${removedEdgeIds.size === 1 ? '' : 's'}.`,
        });
      } catch (err) {
        setPathStatus({ tone: 'error', message: apiErrorMessage(err, 'Could not delete the node.') });
      } finally {
        setPathBusy(false);
      }
    },
    [pathVertices, pathEdges, activeCemeteryId, connectFromId, adoptServerEdges, addLocalPathEdge],
  );

  /** Add one standalone walkway node — no chain, no edges, ready to connect. */
  const addIndependentPathNode = useCallback(
    async (latlng: L.LatLng) => {
      const point: LatLng = [latlng.lat, latlng.lng];

      if (!isValidCoordinate(point[0], point[1])) {
        setPathStatus({ tone: 'error', message: 'That is not a valid position.' });
        return;
      }

      const boundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);
      if (boundary.length >= 3 && !isPointInPolygon(point, boundary)) {
        setPathStatus({ tone: 'error', message: 'Pathways must stay inside the cemetery boundary.' });
        return;
      }

      // A node on top of an existing one would be a duplicate the engineer never
      // asked for, and the graph would then have two coincident vertices.
      const existing = snapToExistingNode(point, pathVertices, PATH_NODE_SNAP_METERS);
      if (existing) {
        setPathStatus({
          tone: 'error',
          message: 'There is already a node here — use Connect to join to it.',
        });
        return;
      }

      setPathBusy(true);
      try {
        const scope = apiCemeteryId(activeCemeteryId);
        // `path_nodes.cemetery_id` is required, so an unscoped node has no
        // valid payload. Keep it in local state instead — the row is registered
        // as pending so the collaboration poll does not drop it.
        if (scope === null) {
          const tempId = `plot-new-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
          pendingTempIdsRef.current.add(tempId);
          const localNode = makeLocalPathNode(tempId, point[0], point[1]);
          setPlots((prev) => appendUniquePlots(prev, [localNode]));
          setSelectedPlot(localNode);
          setSelectedPlots([]);
          setPathStatus({
            tone: 'info',
            message: 'Node added (kept in this draft — select a cemetery to save it).',
          });
          return;
        }

        const created = await createPathNode({
          cemeteryId: scope,
          lat: point[0],
          lng: point[1],
        });
        setPlots((prev) => appendUniquePlots(prev, [created]));
        setSelectedPlot(created);
        setSelectedPlots([]);
        setPathStatus({ tone: 'info', message: 'Node added. Switch to Connect to join it to another node.' });
      } catch (err) {
        setPathStatus({ tone: 'error', message: apiErrorMessage(err, 'Could not add the node.') });
      } finally {
        setPathBusy(false);
      }
    },
    [plots, activeCemeteryId, polygonCoords, pathVertices],
  );

  /**
   * Handle a click on a walkway node in Connect mode.
   *
   * First click picks the source, second creates the edge. The proposed edge is
   * validated against the live graph first — self-connections, undirected
   * duplicates (including the reversed form) and cross-cemetery links are all
   * refused — and the server enforces the same rules independently.
   */
  const clickPathNodeToConnect = useCallback(
    async (nodeId: string) => {
      if (!connectFromId) {
        setConnectFromId(nodeId);
        // Selecting the source enlarges it into a grab handle, which is what
        // makes "waiting for its partner" readable at a glance.
        const source = plots.find((p) => p.id === nodeId);
        if (source) {
          setSelectedPlot(source);
          setSelectedPlots([]);
        }
        setPathStatus({ tone: 'info', message: 'Now click a second node to connect them.' });
        return;
      }

      if (connectFromId === nodeId) {
        setConnectFromId(null);
        setPathStatus({ tone: 'info', message: 'Connection cancelled.' });
        return;
      }

      const rejection = validateConnection(
        connectFromId,
        nodeId,
        pathVertices,
        pathEdges,
        activeCemeteryId,
      );
      if (rejection) {
        setPathStatus({ tone: 'error', message: connectionRejectionMessage(rejection) });
        setConnectFromId(null);
        return;
      }

      setPathBusy(true);
      try {
        suppressNextConnectionSyncRef.current = true;
        const scope = apiCemeteryId(activeCemeteryId);
        if (scope !== null) {
          const edge = await connectPathNodes({
            cemeteryId: scope,
            fromId: connectFromId,
            toId: nodeId,
          });
          adoptServerEdges([edge], activeCemeteryId);
        } else {
          // No cemetery to persist the edge under; keep it in the local graph.
          addLocalPathEdge(connectFromId, nodeId);
        }
        setConnectFromId(null);
        setPathStatus({
          tone: 'info',
          message:
            scope !== null
              ? 'Nodes connected — A* can route across this segment.'
              : 'Segment kept in this draft — select a cemetery to save it.',
        });
      } catch (err) {
        setPathStatus({ tone: 'error', message: apiErrorMessage(err, 'Could not connect those nodes.') });
        setConnectFromId(null);
      } finally {
        setPathBusy(false);
      }
    },
    [connectFromId, pathVertices, pathEdges, activeCemeteryId, adoptServerEdges, addLocalPathEdge, plots],
  );

  /**
   * Insert a node into an existing segment: `A ─── B` becomes `A ── C ── B`.
   *
   * `point` is the closest point ON the segment, not the cursor position. The
   * server re-projects it and performs the whole replacement in one transaction,
   * so the original A→B edge is genuinely gone rather than hidden underneath the
   * two new segments.
   */
  const insertNodeOnSegment = useCallback(
    async (edgeId: string, point: LatLng) => {
      const rejection = validateConnection(
        pathEdges.find((e) => e.id === edgeId)?.fromId ?? '',
        pathEdges.find((e) => e.id === edgeId)?.toId ?? '',
        pathVertices,
        pathEdges,
        activeCemeteryId,
        new Set([edgeId]),
      );
      if (rejection === 'cross-cemetery' || rejection === 'missing-node') {
        setPathStatus({ tone: 'error', message: connectionRejectionMessage(rejection) });
        return;
      }

      // Real ids up front: under a real cemetery this is only the pre-flight
      // check (the server mints its own rows), but under the sentinel the very
      // same computation *is* the split, so it has to produce usable ids.
      const nodeId = `plot-new-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const edgeAId = `conn-${Date.now()}-a-${Math.random().toString(36).substring(2, 6)}`;
      const edgeBId = `conn-${Date.now()}-b-${Math.random().toString(36).substring(2, 6)}`;
      const probe = insertNodeOnEdge(
        edgeId,
        point,
        pathVertices,
        pathEdges,
        { nodeId, edgeAId, edgeBId, cemeteryId: activeCemeteryId },
      );
      if (!probe.ok) {
        setPathStatus({
          tone: 'error',
          message: splitRejectionMessage(probe.rejection ?? 'invalid-point'),
        });
        return;
      }

      setPathBusy(true);
      try {
        suppressNextConnectionSyncRef.current = true;
        const edge = pathEdges.find((e) => e.id === edgeId);
        const scope = apiCemeteryId(activeCemeteryId);

        let created: Plot;
        let added: Array<{ id: string; fromId: string; toId: string; cemetery_id?: string }>;

        if (scope === null) {
          // `path_nodes.cemetery_id` is required, so the split stays local:
          // the node is registered pending, and both new segments are local
          // edges the replace-all writer already refuses to send.
          pendingTempIdsRef.current.add(nodeId);
          created = makeLocalPathNode(
            nodeId,
            point[0],
            point[1],
            probe.vertex?.nodeType ?? 'path',
            probe.vertex?.label ?? null,
          );
          added = [
            { id: edgeAId, fromId: edge?.fromId ?? '', toId: nodeId, cemetery_id: activeCemeteryId },
            { id: edgeBId, fromId: nodeId, toId: edge?.toId ?? '', cemetery_id: activeCemeteryId },
          ];
        } else {
          const result = await splitPathEdge({
            cemeteryId: scope,
            edgeId,
            fromId: edge?.fromId,
            toId: edge?.toId,
            lat: point[0],
            lng: point[1],
          });

          created = normalizePathNode(result.node as PathNode);
          added = result.connections.map((conn) => ({
            id: conn.id,
            fromId: conn.from_node_id,
            toId: conn.to_node_id,
            cemetery_id: activeCemeteryId,
          }));
        }

        setPlots((prev) => appendUniquePlots(prev, [created]));
        setConnections((prev) => [
          // Drop the original by id *and* by endpoint pair, so a stale local id
          // can never leave the pre-split edge drawn underneath the new segments.
          ...prev.filter(
            (c) =>
              c.id !== edgeId &&
              !(
                edge &&
                ((c.fromId === edge.fromId && c.toId === edge.toId) ||
                  (c.fromId === edge.toId && c.toId === edge.fromId))
              ),
          ),
          ...added,
        ]);
        setSelectedPlot(created);
        setSelectedPlots([]);
        setInsertPreview(null);
        setPathStatus({
          tone: 'info',
          message:
            scope === null
              ? 'Node inserted (kept in this draft — select a cemetery to save it).'
              : 'Node inserted — drag it anywhere; both segments follow.',
        });
      } catch (err) {
        setPathStatus({ tone: 'error', message: apiErrorMessage(err, 'Could not insert the node.') });
      } finally {
        setPathBusy(false);
      }
    },
    [pathEdges, pathVertices, activeCemeteryId],
  );

  /**
   * Append one point to the walkway being drawn.
   *
   * A click near an existing node reuses that node (so two pathways can meet),
   * and a click on an existing segment inserts a vertex that splits it. Both
   * tolerances are real-world meters, so this behaves the same at every zoom.
   */
  const appendPathPoint = useCallback(
    (latlng: L.LatLng) => {
      const point: LatLng = [latlng.lat, latlng.lng];

      const boundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);
      if (boundary.length >= 3 && !isPointInPolygon(point, boundary)) {
        setPathStatus({ tone: 'error', message: 'Pathways must stay inside the cemetery boundary.' });
        return;
      }

      setPathDraft((prev) => {
        const snappedNode = snapToExistingNode(point, pathVertices, PATH_NODE_SNAP_METERS);
        // Drawing keeps its original tight meter snap; only Insert mode widens
        // the target to a screen-scale tolerance.
        const segmentHit = snappedNode
          ? null
          : segmentUnderCursor(point, PATH_SEGMENT_SNAP_METERS);

        let next: LatLng = point;
        let nodeId: string | undefined;

        if (snappedNode) {
          next = [snappedNode.lat, snappedNode.lng];
          nodeId = snappedNode.id;
        } else if (segmentHit) {
          // Snap onto the segment so the new vertex lands exactly on the
          // existing walkway rather than a few pixels off it.
          next = segmentHit.point;
        }

        // Only meaningful once there IS a previous point: indexing `prev` at
        // -1 on the first click would throw.
        if (prev.length > 0) {
          const lastPoint: LatLng = [prev[prev.length - 1].lat, prev[prev.length - 1].lng];
          if (haversineMeters(lastPoint, next) < PATH_MIN_SEGMENT_METERS) {
            setPathStatus({ tone: 'error', message: 'That point is too close to the previous one.' });
            return prev;
          }
        }

        setPathStatus({
          tone: 'info',
          message: nodeId
            ? 'Connected to an existing pathway node.'
            : segmentHit
              ? 'Inserting a vertex into an existing pathway.'
              : `${prev.length + 1} point${prev.length === 0 ? '' : 's'} — press Enter or click Finish Path.`,
        });

        return [...prev, { lat: next[0], lng: next[1], nodeId }];
      });
    },
    [plots, activeCemeteryId, polygonCoords, pathVertices, segmentUnderCursor],
  );

  /**
   * Merge a persisted chain into the single source of truth (`plots` /
   * `connections`). Declared before `finishPathDraft` so that callback can take
   * it as a real dependency rather than closing over it by accident.
   */
  const applySavedChain = useCallback(
    (rows: ChainNode[], edges: ChainEdge[]) => {
      const savedPlots = rows.map((row) => normalizePathNode(row as PathNode));

      setPlots((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        savedPlots.forEach((plot) => byId.set(plot.id, plot));
        return [...byId.values()];
      });

      setConnections((prev) => {
        const savedIds = new Set(rows.map((row) => row.id));
        // Drop only edges internal to this chain; edges leaving it belong to
        // other pathways and must survive.
        const replaced = prev
          .filter((c) => !(savedIds.has(c.fromId) && savedIds.has(c.toId)))
          .map((c) => ({ id: c.id, fromId: c.fromId, toId: c.toId, cemetery_id: c.cemetery_id }));

        const added = edges.map((edge) => ({
          id: edge.id,
          fromId: edge.from_node_id,
          toId: edge.to_node_id,
          cemetery_id: activeCemeteryId,
        }));

        return [...replaced, ...added];
      });
    },
    [activeCemeteryId],
  );

  /**
   * Persist the walkway being drawn.
   *
   * The whole chain goes to the server in one transaction: a half-saved
   * pathway would show up as an unreachable graph, which is worse than a
   * rejected edit.
   */
  const finishPathDraft = useCallback(async () => {
    if (pathDraft.length < 2) {
      setPathStatus({ tone: 'error', message: 'Add at least two points before finishing the pathway.' });
      return;
    }

    const points: LatLng[] = pathDraft.map((p) => [p.lat, p.lng]);
    const invalid = validateDraftChain(points, PATH_MIN_SEGMENT_METERS);
    if (invalid) {
      setPathStatus({ tone: 'error', message: invalid });
      return;
    }

    const chain = pathDraft.map((p) => ({
      id: p.nodeId,
      lat: p.lat,
      lng: p.lng,
      node_label: null,
    }));

    // Reuse `bulkUpdate` when the chain touches an existing node so that node's
    // identity (and any other pathway feeding into it) is preserved.
    const reusesExisting = chain.some((node) => node.id);

    const scope = apiCemeteryId(activeCemeteryId);
    try {
      // Under "Unassigned plots" there is no cemetery to write the chain to, so
      // it is applied locally instead: each new point becomes a pending
      // `plot-new-` node and each pair becomes a local edge, which is exactly
      // what the server would have returned minus the ids.
      if (scope === null) {
        const localNodes: ChainNode[] = chain.map((node) => {
          const existing = node.id ? plots.find((p) => p.id === node.id) : undefined;
          const id = node.id ?? `plot-new-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
          if (!node.id) pendingTempIdsRef.current.add(id);
          return {
            id,
            lat: node.lat,
            lng: node.lng,
            node_label: existing?.name ?? undefined,
            node_type: existing?.lot_type === 'entrance' ? 'entrance' : 'path',
            is_accessible: existing?.is_accessible ?? true,
            cemetery_id: apiCemeteryId(existing?.cemetery_id) ?? undefined,
            rotation: existing?.rotation,
            width: existing?.width,
            height: existing?.height,
            color: existing?.color,
          };
        });
        const localEdges: ChainEdge[] = localNodes.slice(0, -1).map((node, index) => ({
          id: `conn-${Date.now()}-${index}-${Math.random().toString(36).substring(2, 6)}`,
          from_node_id: node.id,
          to_node_id: localNodes[index + 1].id,
        }));

        saveToUndoStack();
        applySavedChain(localNodes, localEdges);
        resetPathDraft();
        setPathStatus({
          tone: 'info',
          message: `Pathway kept in this draft - ${localNodes.length} nodes, ${localEdges.length} segments. Select a cemetery to save it.`,
        });
        return;
      }

      const result = reusesExisting
        ? await updatePathway({ cemeteryId: scope, nodes: chain })
        : await createPathway({ cemeteryId: scope, nodes: chain });

      // Only reconcile local state after the server actually committed, so a
      // failed request never leaves a phantom pathway on the map.
      saveToUndoStack();
      applySavedChain(result.nodes, result.connections);
      resetPathDraft();
      setPathStatus({
        tone: 'info',
        message: `Pathway saved - ${result.nodes.length} nodes, ${result.connections.length} segments.`,
      });
    } catch (err) {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Could not save the pathway.';
      setPathStatus({ tone: 'error', message });
    }
  }, [pathDraft, plots, activeCemeteryId, saveToUndoStack, applySavedChain, resetPathDraft]);

  /** Every walkway node reachable from `nodeId` - the "path" a selection refers to. */
  const pathChainFor = useCallback(
    (nodeId: string) => connectedChain(nodeId, pathVertices, pathEdges),
    [pathVertices, pathEdges],
  );

  /** Select a whole pathway, not just one of its dots. */
  const selectPathChain = useCallback(
    (nodeId: string) => {
      const ids = new Set(pathChainFor(nodeId));
      const chainPlots = plots.filter((p) => ids.has(p.id));

      if (chainPlots.length === 0) return;
      if (chainPlots.length === 1) {
        setSelectedPlot(chainPlots[0]);
        setSelectedPlots([]);
        return;
      }

      setSelectedPlots(chainPlots);
      setSelectedPlot(null);
    },
    [pathChainFor, plots],
  );

  /**
   * Click on a walkway line in Select mode: select the segment and its pathway.
   *
   * "Insert Node Here" is NOT handled here — `handleMapClick` owns that gesture
   * and resolves the nearest segment itself. Keeping one owner per gesture is
   * what stops a single click from both swallowing and inserting.
   */
  const clickPathSegment = useCallback(
    (edgeId: string) => {
      const segment = pathSegments.find((s) => s.edge.id === edgeId);
      if (!segment) return;

      setSelectedEdgeId(edgeId);
      selectPathChain(segment.edge.fromId);
    },
    [pathSegments, selectPathChain],
  );

  /** Track the segment under the cursor so Insert mode can offer a ghost preview. */
  const updateInsertPreview = useCallback(
    (latlng: L.LatLng) => {
      if (pathMode !== 'insert' || pathBusy) {
        setInsertPreview(null);
        return;
      }

      const hit = segmentUnderCursor([latlng.lat, latlng.lng], insertHitTolerance(latlng.lat));
      // Mousemove fires far more often than the ghost actually moves. Only
      // re-render when the segment or the snapped point meaningfully changed, so
      // hovering does not re-render the whole map on every pixel.
      setInsertPreview((prev) => {
        if (!hit && !prev) return prev;
        if (!hit) return null;
        if (
          prev &&
          prev.edgeId === hit.edgeId &&
          Math.abs(prev.point[0] - hit.point[0]) < 1e-6 &&
          Math.abs(prev.point[1] - hit.point[1]) < 1e-6
        ) {
          return prev;
        }
        return hit;
      });
    },
    [pathMode, pathBusy, segmentUnderCursor, insertHitTolerance],
  );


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
      if (e.key === '1' && isToolEnabled('standard') && ws.isToolVisible('standard')) {
        ws.setActivePlacementTool('standard');
        ws.setPlaceMode();
      } else if (e.key === '2' && isToolEnabled('apartment') && ws.isToolVisible('apartment')) {
        ws.setActivePlacementTool('apartment');
        ws.setPlaceMode();
      } else if (e.key === '3' && isToolEnabled('ground') && ws.isToolVisible('ground')) {
        ws.setActivePlacementTool('ground');
        ws.setPlaceMode();
      } else if (e.key === '4' && isToolEnabled('entrance') && ws.isToolVisible('entrance')) {
        ws.setActivePlacementTool('entrance');
        ws.setPlaceMode();
      } else if (e.key === '5' && isToolEnabled('point') && ws.isToolVisible('point')) {
        ws.setActivePlacementTool('point');
        ws.setPlaceMode();
      } else if (e.key === '6' && isToolEnabled('block') && ws.isToolVisible('block')) {
        ws.setActivePlacementTool('block');
        ws.setPlaceMode();
      } else if (e.key === '7' && isToolEnabled('border') && ws.isToolVisible('border')) {
        ws.setActivePlacementTool('border');
        ws.setPlaceMode();
      } else if (e.key.toLowerCase() === 'a') {
        ws.setSelectMode();
      } else if (e.key.toLowerCase() === 'w') {
        ws.setPanMode();
      }

      // Escape: abandon the pathway in progress, else cancel block polygon
      // drawing or clear the vertex selection.
      if (e.key === 'Escape') {
        if (pathDraft.length > 0 || connectFromId || insertPreview) {
          e.preventDefault();
          cancelPathEditing();
          return;
        }
        if (selectedVertexRef.current) {
          selectVertex(null);
          return;
        }
        if (drawingVertices.length > 0) {
          setDrawingVertices([]);
          setDrawingMouseLatLng(null);
          return;
        }
      }

      // Enter: finish the pathway in progress.
      if (e.key === 'Enter' && pathDraft.length >= 2) {
        e.preventDefault();
        finishPathDraft();
        return;
      }

      // Delete/Backspace: delete selected vertex (priority over plot deletion)
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedVertexRef.current) {
        e.preventDefault();
        const { blockId, vertexIdx } = selectedVertexRef.current;
        deleteBlockVertexByIdx(blockId, vertexIdx);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        // Only delete if at least one selected plot is in an unlocked layer
        const hasUnlocked = [...selectedPlots, ...(selectedPlot ? [selectedPlot] : [])].some(
          (p) => !ws.isLayerLocked[lotTypeToLayer(p.lot_type)]
        );
        if (!hasUnlocked) return;
        if (selectedPlots.length > 0) {
          removeMultiplePlots(selectedPlots.filter((p) => !ws.isLayerLocked[lotTypeToLayer(p.lot_type)]));
        } else if (selectedPlot && !ws.isLayerLocked[lotTypeToLayer(selectedPlot.lot_type)]) {
          removePlot(selectedPlot);
        }
      }

      // Ctrl/Cmd + D: duplicate the selection (CAD-style), duplicates stay selected.
      if (isCmdOrCtrl && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (isTyping) return;
        const targets = selectedPlots.length > 0 ? selectedPlots : (selectedPlot ? [selectedPlot] : []);
        if (targets.length > 0 && targets.some((p) => !ws.isLayerLocked[lotTypeToLayer(p.lot_type)])) {
          duplicatePlots(targets);
        }
        return;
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
  }, [selectedPlots, selectedPlot, plots, undoStack, redoStack, features, drawingVertices, pathDraft, connectFromId, insertPreview, cancelPathEditing, finishPathDraft]);

  // Right-click and Details States
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    plot: Plot;
    isMultiple?: boolean;
  } | null>(null);

  const [editingPlotDetails, setEditingPlotDetails] = useState<Plot | null>(null);
  const [ordinanceNewLotFee, setOrdinanceNewLotFee] = useState<number | null>(null);
  /** Active ordinance rates for live price previews in the details modal. */
  const [ordinanceFees, setOrdinanceFees] = useState<{ individualFixed: number; familyPerSqm: number; contractYears: number }>({
    individualFixed: 2000,
    familyPerSqm: 80,
    contractYears: 10,
  });
  const [isApplyingOrdinance, setIsApplyingOrdinance] = useState(false);
  /** Editor model for an apartment's stack positions (1..8 numbered spaces,
   * each holding up to `caps[i]` deceased). */
  const [apartmentStacks, setApartmentStacks] = useState<{
    plotId: string;
    count: number;
    names: string[][];
    caps: number[];
    spaceNumbers: string[];
  } | null>(null);

  // Load (or lazily synthesize) the stack viewer whenever an apartment is opened.
  useEffect(() => {
    const pd = editingPlotDetails;
    if (!pd || (pd.lot_view ?? pd.lot_type) !== 'apartment') {
      return;
    }
    const synthesize = () => {
      const count = Math.max(1, Math.min(MAX_STACKS, pd.capacity && pd.capacity <= MAX_STACKS ? pd.capacity : 8));
      setApartmentStacks({
        plotId: pd.id,
        count,
        names: Array.from({ length: count }, () => []),
        caps: Array.from({ length: count }, () => MAX_STACKS),
        spaceNumbers: Array.from({ length: count }, (_, i) => `${pd.plot_number}-${String(i + 1).padStart(2, '0')}`),
      });
    };
    let cancelled = false;
    window.axios.get(`/api/plots/${pd.id}/stacks`).then((res) => {
      if (cancelled) return;
      const rows: Array<{ stack_number: number; space_number: string; capacity?: number; deceased_name: string | null; deceased_names?: string[] | null }> = res.data?.data ?? [];
      if (rows.length > 0) {
        setApartmentStacks({
          plotId: pd.id,
          count: Math.max(1, Math.min(MAX_STACKS, rows.length)),
          names: rows.map((r) => (Array.isArray(r.deceased_names) && r.deceased_names.length > 0 ? r.deceased_names : [r.deceased_name ?? ''])),
          caps: rows.map((r) => Math.max(1, Math.min(MAX_STACKS, r.capacity ?? 8))),
          spaceNumbers: rows.map((r) => r.space_number),
        });
        return;
      }
      synthesize();
    }).catch(() => {
      if (!cancelled) synthesize();
    });
    return () => {
      cancelled = true;
    };
  }, [editingPlotDetails?.id, editingPlotDetails?.lot_view, editingPlotDetails?.lot_type]);

  useEffect(() => {
    let cancelled = false;
    window.axios
      .get('/api/ordinance')
      .then((res) => {
        if (!cancelled && res.data?.success && res.data.data) {
          const fees = res.data.data;
          setOrdinanceNewLotFee(Number(fees.new_lot_fee));
          const familyRates: Array<{ annual: number }> = fees.family_rates ?? [];
          const currentRate = familyRates.length > 0 ? Number(familyRates[familyRates.length - 1].annual) : 80;
          setOrdinanceFees({
            individualFixed: Number(fees.new_lot_fee),
            familyPerSqm: currentRate,
            contractYears: Number(fees.default_contract_years ?? 10),
          });
        }
      })
      .catch(() => {
        // Ordinance fees unavailable; price editing stays enabled.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Live ordinance pricing ΓÇö recalculates immediately from Lot Kind + actual
  // dimensions so the engineer always sees the current amount before saving.
  useEffect(() => {
    const pd = editingPlotDetails;
    if (!pd) return;
    const w = Number(pd.actual_width_m ?? 0);
    const l = Number(pd.actual_length_m ?? 0);
    if (!(w > 0) || !(l > 0)) return;
    const area = Math.round(w * l * 100) / 100;
    const isFamily = (pd.lot_kind || 'individual') === 'family';
    const price = isFamily
      ? Math.round(area * ordinanceFees.contractYears * ordinanceFees.familyPerSqm * 100) / 100
      : ordinanceFees.individualFixed;
    const ref = isFamily
      ? `ordinance: family ${area.toFixed(2)} sqm x ${ordinanceFees.contractYears} yrs x ${ordinanceFees.familyPerSqm.toFixed(2)}/sqm/yr`
      : 'ordinance: individual fixed new-lot fee';

    setEditingPlotDetails((cur) => {
      if (!cur || cur.id !== pd.id) return cur;
      if (
        cur.price === price &&
        cur.ordinance_price === price &&
        cur.ordinance_reference === ref &&
        Number(cur.actual_area_sqm ?? -1) === area
      ) {
        return cur;
      }
      return { ...cur, actual_area_sqm: area, price, ordinance_price: price, ordinance_reference: ref };
    });
  }, [
    editingPlotDetails?.id,
    editingPlotDetails?.actual_width_m,
    editingPlotDetails?.actual_length_m,
    editingPlotDetails?.lot_kind,
    ordinanceFees,
  ]);

  useEffect(() => {
    const handleCloseContextMenu = () => {
      setContextMenu(null);
    };
    window.addEventListener('click', handleCloseContextMenu);
    return () => {
      window.removeEventListener('click', handleCloseContextMenu);
    };
  }, []);

  /** Screen-space gap between an original and its duplicate (CAD-style nudge). */
  const DUPLICATE_GAP_PX = 16;

  /** Increment a plot number (e.g. "A-1" ΓåÆ "A-2"), skipping any that already exist. */
  const nextDuplicatePlotNumber = (sourcePlotNumber: string, existingNumbers: Set<string>): string => {
    const match = sourcePlotNumber.match(/^(.*?)(\d+)$/);
    if (!match) return `${sourcePlotNumber}-copy`;
    const prefix = match[1];
    let num = parseInt(match[2], 10) + 1;
    while (existingNumbers.has(`${prefix}${num}`)) {
      num++;
    }
    return `${prefix}${num}`;
  };

  /**
   * Duplicate the given plots (1..n) with full property fidelity ΓÇö width,
   * height, rotation, color, capacity, price, notes ΓÇö offset to the right of
   * the source bounding box so the copies are immediately visible. Locked
   * layers are skipped. The duplicates become the active selection.
   */
  const duplicatePlots = async (sources: Plot[]) => {
    const unlocked = sources.filter((p) => !ws.isLayerLocked[lotTypeToLayer(p.lot_type)]);
    if (unlocked.length === 0) return;
    saveToUndoStack();

    const srcLat = (p: Plot) => p.lat || DEFAULT_MAP_CENTER[0];
    const srcLng = (p: Plot) => p.lng || DEFAULT_MAP_CENTER[1];

    // Shared screen-space offset: clear the widest extent plus a small gap.
    let deltaX = DUPLICATE_GAP_PX;
    if (map) {
      const xs = unlocked.map((p) => map.latLngToContainerPoint(L.latLng(srcLat(p), srcLng(p))).x);
      deltaX = Math.max(...xs) - Math.min(...xs) + DUPLICATE_GAP_PX;
    }

    const targets = unlocked.map((p) => {
      if (!map) return { lat: srcLat(p) + DUPLICATE_SINGLE_OFFSET, lng: srcLng(p) };
      const pt = map.latLngToContainerPoint(L.latLng(srcLat(p), srcLng(p)));
      const dup = map.containerPointToLatLng(L.point(pt.x + deltaX, pt.y));
      return { lat: dup.lat, lng: dup.lng };
    });

    const boundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);
    if (boundary.length >= 3 && targets.some((t) => !isPointInPolygon([t.lat, t.lng], boundary))) {
      alert('Cannot place duplicate outside the cemetery boundary.');
      return;
    }

    try {
      const existingPlotNumbers = new Set(plots.map((p) => p.plot_number));
      const created: Plot[] = [];
      let skippedUnscoped = 0;
      for (let i = 0; i < unlocked.length; i++) {
        const plot = unlocked[i];
        const pos = targets[i];
        const nextPlotNumber = nextDuplicatePlotNumber(plot.plot_number, existingPlotNumbers);
        existingPlotNumbers.add(nextPlotNumber);
        // Border perimeter markers duplicate as walkway points; everything else keeps its type.
        const targetLotType = plot.lot_type === 'border' ? 'path' : plot.lot_type;
        // The copy inherits the source's scope, never the picker sentinel.
        const dupScope = apiCemeteryId(plot.cemetery_id || activeCemeteryId);

        if (isGisMarker(targetLotType)) {
          if (gisKindOf(targetLotType) === 'path' && dupScope === null) {
            skippedUnscoped += 1;
            continue;
          }
          const saved = await createGisMarker({
            ...plot,
            id: undefined as unknown as string,
            plot_number: nextPlotNumber,
            lot_type: targetLotType,
            lat: pos.lat,
            lng: pos.lng,
            cemetery_id: dupScope ?? undefined,
          });
          if (saved) created.push(saved);
        } else {
          const res = await window.axios.post('/api/plots', {
            plot_number: nextPlotNumber,
            name: plot.name,
            section: plot.section,
            lot_type: targetLotType,
            capacity: plot.capacity,
            price: plot.price,
            status: plot.status,
            lat: pos.lat,
            lng: pos.lng,
            width: plot.width,
            height: plot.height,
            rotation: plot.rotation,
            color: plot.color,
            cemetery_id: dupScope,
            notes: `Duplicated from Lot #${plot.plot_number}`,
          });
          if (res.data?.success && res.data.data) {
            created.push(res.data.data as Plot);
          }
        }
      }

      if (skippedUnscoped > 0) {
        alert(
          `${skippedUnscoped} walkway duplicate(s) were skipped: select a cemetery first so the nodes have a scope to save under.`,
        );
      }
      if (created.length === 0) return;

      setPlots((prev) => appendUniquePlots(prev, created));
      setSelectedPlots(created);
      setSelectedPlot(created[0]);
    } catch (err: any) {
      console.error('Failed to duplicate selection:', err?.response?.data || err);
    }
  };

  const duplicatePlot = async (plot: Plot) => {
    await duplicatePlots([plot]);
  };

  /**
   * Undo the optimistic removal for exactly the plots whose server-side
   * delete was rejected. Reads `plotsRef.current` rather than the render-time
   * `plots` closure — this runs after an awaited network round trip, by which
   * point `plots` may be stale — and mirrors executeDeletePlotsDirectly's own
   * border/block-membership recompute so a rejected border-node deletion
   * doesn't leave the perimeter polygon missing a vertex it still has.
   */
  const restoreFailedDeletions = (failedPlots: Plot[]) => {
    if (failedPlots.length === 0) return;

    const restored = appendUniquePlots(plotsRef.current, failedPlots);
    const released = syncBlockMembership(restored, activeCemeteryId);
    persistSectionChanges(released.sectionChanges);
    setPlots(released.plots);

    const borderPlots = released.plots.filter(
      (p) => p.lot_type === 'border' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId
    );
    if (borderPlots.length === 0) {
      setPolygonCoords([]);
      const emptyGeoJson = JSON.stringify({ type: 'FeatureCollection', features: [] }, null, 2);
      setGeojsonText(emptyGeoJson);
      setCemeteries((cPrev) =>
        cPrev.map((c) =>
          c.id === activeCemeteryId ? { ...c, polygonCoords: [], geojsonText: emptyGeoJson } : c
        )
      );
    } else if (borderPlots.length >= 3) {
      const sorted = sortBorderPlotsByPlacement(borderPlots);
      const updatedCoords = sorted.map((p) => [p.lat || 0, p.lng || 0] as [number, number]);
      setPolygonCoords(updatedCoords);
      setCemeteries((cPrev) =>
        cPrev.map((c) => (c.id === activeCemeteryId ? { ...c, polygonCoords: updatedCoords } : c))
      );
    } else {
      const updatedCoords = borderPlots.map((p) => [p.lat || 0, p.lng || 0] as [number, number]);
      setPolygonCoords(updatedCoords);
      setCemeteries((cPrev) =>
        cPrev.map((c) => (c.id === activeCemeteryId ? { ...c, polygonCoords: updatedCoords } : c))
      );
    }
  };

  const executeDeletePlotsDirectly = async (plotsToRemoveRequested: Plot[]) => {
    if (plotsToRemoveRequested.length === 0) return;

    // A plot already mid-delete (a duplicate click, or a double-submit from
    // the confirmation modal) is dropped here rather than re-sent — it is
    // either already gone from the map or about to be, and a second DELETE
    // for the same id only adds load to an already-slow request queue.
    const plotsToRemove = plotsToRemoveRequested.filter((p) => !deletingPlotIdsRef.current.has(p.id));
    if (plotsToRemove.length === 0) return;
    plotsToRemove.forEach((p) => deletingPlotIdsRef.current.add(p.id));

    setDeleteStatus({
      tone: 'info',
      message: plotsToRemove.length === 1 ? 'Deleting plot…' : `Deleting ${plotsToRemove.length} plots…`,
    });

    saveToUndoStack();

    const allIdsToRemove = new Set(plotsToRemove.map((p) => p.id));

    // Update UI state immediately for responsive feel.
    //
    // Computed from the render-time `plots` rather than inside a `setPlots`
    // updater, so the section writes below can be fired outside it — a `setPlots`
    // updater must stay pure, and React may run it more than once.
    let remaining = plots.filter((p) => !allIdsToRemove.has(p.id));
    // If any deleted items were blocks, clear block_id from their contained plots
    const deletedBlockIds = plotsToRemove.filter((p) => p.lot_type === 'block').map((p) => p.id);
    if (deletedBlockIds.length > 0) {
      remaining = remaining.map((p) =>
        p.block_id && deletedBlockIds.includes(p.block_id) ? { ...p, block_id: undefined } : p
      );
    }

    // A released lot must also drop the block's name from its section, or the
    // details panel keeps naming a block that no longer exists.
    const released = syncBlockMembership(remaining, activeCemeteryId);
    remaining = released.plots;
    persistSectionChanges(released.sectionChanges);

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

    setPlots(remaining);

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

    // Fire off background deletion calls. Every branch below resolves
    // (never rejects) and records its own outcome in `failedPlots` instead —
    // a server rejection must roll back the optimistic removal and surface an
    // error, never look identical to a success (see restoreFailedDeletions).
    const plotById = new Map(plotsToRemove.map((p) => [p.id, p]));
    const failedPlots: Plot[] = [];
    let lastErrorMessage: string | null = null;
    const recordFailure = (ids: string[], err: unknown, fallback: string) => {
      if ((err as { response?: { status?: number } })?.response?.status === 404) {
        // Already gone server-side — not a failure, nothing to roll back.
        return;
      }
      lastErrorMessage = apiErrorMessage(err, fallback);
      ids.forEach((id) => {
        const plot = plotById.get(id);
        if (plot) failedPlots.push(plot);
      });
    };

    try {
      // A walkway is deleted as one chain so its nodes, routing edges and
      // adjacency rows go away together instead of one request per node.
      const walkwayIds = plotsToRemove
        .filter((p) => p.lot_type === 'path' || p.lot_type === 'entrance')
        .filter((p) => !p.id.startsWith('plot-new-'))
        .map((p) => p.id);
      const chainGroups = new Map<string, string[]>();
      walkwayIds.forEach((id) => {
        const key = pathChainFor(id).join('|') || id;
        const group = chainGroups.get(key) ?? [];
        group.push(id);
        chainGroups.set(key, group);
      });

      // Regular burial plots: one bulk delete for a multi-select instead of
      // one DELETE per plot (each burned a write budget slot in the
      // throttle:api bucket — the same storm that produced the rate-limit
      // errors on bulk duplicate).
      const regularPlots = plotsToRemove
        .filter((p) => p.lot_type !== 'path' && p.lot_type !== 'entrance')
        .filter((p) => !isGisMarker(p.lot_type))
        .filter((p) => !p.id.startsWith('plot-new-'));
      const isMultiRegularDelete = regularPlots.length > 1;

      await Promise.all([
        ...Array.from(chainGroups.values()).map(async (ids) => {
          try {
            await deletePathway(activeCemeteryId, ids);
          } catch (err) {
            recordFailure(ids, err, 'Could not delete the walkway.');
          }
        }),
        ...plotsToRemove
          .filter((p) => p.lot_type !== 'path' && p.lot_type !== 'entrance')
          .map(async (plot) => {
            if (plot.id.startsWith('plot-new-')) {
              return;
            }
            try {
              if (isGisMarker(plot.lot_type)) {
                await deleteGisMarker(plot.id, plot.lot_type);
                return;
              }
              if (isMultiRegularDelete) {
                // Handled by the single bulk delete below.
                return;
              }
              await window.axios.delete('/api/plots/' + plot.id);
            } catch (err) {
              recordFailure([plot.id], err, `Could not delete plot ${plot.plot_number}.`);
            }
          }),
      ]);

      if (isMultiRegularDelete) {
        try {
          await window.axios.delete('/api/plots/bulk', { data: { plot_ids: regularPlots.map((p) => p.id) } });
        } catch (err) {
          recordFailure(regularPlots.map((p) => p.id), err, 'Could not delete the selected plots.');
        }
      }
    } catch (err) {
      recordFailure(plotsToRemove.map((p) => p.id), err, 'Could not delete the selected plots.');
    } finally {
      plotsToRemove.forEach((p) => deletingPlotIdsRef.current.delete(p.id));
    }

    if (failedPlots.length > 0) {
      restoreFailedDeletions(failedPlots);
      setDeleteStatus({
        tone: 'error',
        message: lastErrorMessage ?? 'Some plots could not be deleted and were restored.',
      });
    } else {
      setDeleteStatus(null);
    }
  };

  const removePlot = (plot: Plot) => {
    if (ws.isLayerLocked[lotTypeToLayer(plot.lot_type)]) return;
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
    // Filter out locked-layer plots
    const unlocked = plotsToRemove.filter((p) => !ws.isLayerLocked[lotTypeToLayer(p.lot_type)]);
    if (unlocked.length === 0) return;
    if (unlocked.length === 1) {
      executeDeletePlotsDirectly(unlocked);
      return;
    }

    // Multiple items deletion: show confirmation modal dialog
    setDeleteConfirmState({
      isOpen: true,
      plotsToDelete: unlocked,
      message: `Would you really like to delete these ${unlocked.length} items?`,
    });
    setDeletePlotsConfirmWord('');
  };

  const executeDeleteConfirmed = async () => {
    if (!deleteConfirmState || deleteConfirmState.plotsToDelete.length === 0 || isConfirmingDelete) return;
    const plotsToRemove = deleteConfirmState.plotsToDelete;
    setIsConfirmingDelete(true);
    try {
      // The modal (with its Confirm button disabled and spinning) stays up
      // for the duration of the delete — this is the one confirmation dialog
      // in the workspace and the riskiest delete path, so it gets the
      // deliberate loading state Phase 5 asked for instead of the ambient
      // HUD banner alone. Closed after, success or failure either way, so
      // the failure path's error (surfaced via the HUD banner) is never
      // hidden behind a stuck modal.
      await executeDeletePlotsDirectly(plotsToRemove);
    } finally {
      setIsConfirmingDelete(false);
      setDeleteConfirmState(null);
      setDeletePlotsConfirmWord('');
    }
  };

  const duplicateMultiplePlots = async (plotsToDuplicate: Plot[]) => {
    try {
      setIsDuplicating(true);
      saveToUndoStack();
      const idMap = new Map<string, string>();

      const boundary = getActiveBoundaryPolygon(plots, activeCemeteryId, polygonCoords);
      const existingPlotNumbers = new Set(plots.map((p) => p.plot_number));
      let skippedUnscoped = 0;

      // Pre-compute plot numbers synchronously so the batch stays sequential
      // (1,2,3 -> 4,5,6) instead of every copy reading the same initial state.
      const plotNumbers: string[] = [];
      for (let i = 0; i < plotsToDuplicate.length; i++) {
        const source = plotsToDuplicate[i];
        const num = source.lot_type === 'border'
          ? `Border-${Date.now().toString().slice(-4)}-${i}`
          : nextDuplicatePlotNumber(source.plot_number, existingPlotNumbers);
        existingPlotNumbers.add(num);
        plotNumbers.push(num);
      }

      // Build ALL payloads in one pass (same fields as single duplicate).
      // Only plots that pass the boundary + scope filters are included.
      type DupPayload = {
        plot_number: string;
        section: string;
        lot_type: string;
        capacity: number | null | undefined;
        price: number | null | undefined;
        status: string;
        lat: number;
        lng: number;
        rotation: number | null | undefined;
        width: number | null | undefined;
        height: number | null | undefined;
        cemetery_id: string | null | undefined;
        notes: string;
      };
      const payloads: DupPayload[] = [];
      const sources: Plot[] = [];
      for (let i = 0; i < plotsToDuplicate.length; i++) {
        const plot = plotsToDuplicate[i];
        const nextPlotNumber = plotNumbers[i];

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
          continue;
        }

        // Inherit the source's scope; the picker sentinel is never a real one.
        const dupScope = apiCemeteryId(plot.cemetery_id || activeCemeteryId);
        if (isGisMarker(plot.lot_type) && gisKindOf(plot.lot_type) === 'path' && dupScope === null) {
          // `path_nodes.cemetery_id` is required, so an unscoped walkway node
          // has no valid payload. Skip instead of letting the 422 abort the batch.
          skippedUnscoped += 1;
          continue;
        }

        payloads.push({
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
          cemetery_id: dupScope,
          notes: `Duplicated from Lot #${plot.plot_number}`,
        });
        sources.push(plot);
      }

      if (payloads.length === 0) {
        if (skippedUnscoped > 0) {
          alert(
            `${skippedUnscoped} walkway duplicate(s) were skipped: select a cemetery first so the nodes have a scope to save under.`,
          );
        }
        return;
      }

      // Send ONE request instead of N concurrent POSTs.
      const res = await window.axios.post('/api/plots/bulk', { plots: payloads });
      if (!res.data?.success || !Array.isArray(res.data.data)) {
        throw new Error(res.data?.error || 'Bulk create failed');
      }

      const created = res.data.data as Plot[];
      const matchSummary = summarizeAutoMatchForEngineer(res.data.auto_matched as AutoMatchResult[] | undefined);
      if (matchSummary) {
        setMatchStatus(matchSummary);
      }

      // Map source IDs to real server IDs (created order matches payload order).
      for (let i = 0; i < created.length; i++) {
        idMap.set(sources[i].id, created[i].id);
      }

      // ONE React state update at the end — no updates inside a loop.
      // Skip ids the collaboration poll already delivered: each create fires a
      // `PlotWorkspaceChanged` broadcast, so a sync landing between the POST
      // and this callback would otherwise append the same rows twice.
      setPlots((prev) => {
        const existing = new Set(prev.map((p) => p.id));
        return [...created.filter((c) => !existing.has(c.id)), ...prev];
      });
      setSelectedPlots(created);

      if (skippedUnscoped > 0) {
        alert(
          `${skippedUnscoped} walkway duplicate(s) were skipped: select a cemetery first so the nodes have a scope to save under.`,
        );
      }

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
      const duplicatedBorderPlots = created.filter((p) => p.lot_type === 'border');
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
    } catch (err: any) {
      console.error('Failed to duplicate multiple plots:', err?.response?.data || err);
    } finally {
      setIsDuplicating(false);
    }
  };

  /**
   * Persist a change to a plot's own fields.
   *
   * Deliberately does NOT snapshot the undo stack. This is called from text
   * inputs, so snapshotting here meant every keystroke pushed an undo frame:
   * typing a ten-character plot number buried nine no-op steps in the history and
   * one Ctrl+Z reverted a single character instead of the whole edit. Callers
   * that represent a real commit (a Save button, a blur) snapshot explicitly.
   *
   * The plot is marked dirty for the duration of the request so a collaboration
   * poll landing mid-flight cannot overwrite the edit with the server's older
   * copy, then cleaned once the server has confirmed it.
   */
  const updatePlotField = async (plotId: string, fields: Partial<Plot>, rollbackFields?: Partial<Plot>) => {
    const resolvedId = tempIdSwapRef.current.get(plotId) || plotId;
    // The dirty flag is owned entirely by this function: it is set before the
    // first await and cleared in `finally`, so it cannot be left up when the
    // request is skipped, rejects, or the id turns out to be a temp one. Callers
    // must not pre-mark — a flag set outside and never cleared would exclude that
    // plot from every future collaboration poll.
    markDirty(plotId);
    if (resolvedId.startsWith('plot-new-')) {
      markClean(plotId);
      return;
    }
    const current = plots.find((p) => p.id === plotId || p.id === resolvedId);
    try {
      // GIS markers persist in border_nodes / path_nodes, not plots.
      if (current && isGisMarker(current.lot_type)) {
        await updateGisMarker({ ...current, id: resolvedId }, fields);
        return;
      }
      const res = await window.axios.put('/api/plots/' + resolvedId, fields);
      if (res.data?.success && res.data.data) {
        const updated = res.data.data;
        setPlots((prev) => prev.map((p) => (p.id === plotId || p.id === resolvedId) ? updated : p));
        if (selectedPlot?.id === plotId || selectedPlot?.id === resolvedId) {
          setSelectedPlot(updated);
        }
        if (editingPlotDetails?.id === plotId || editingPlotDetails?.id === resolvedId) {
          setEditingPlotDetails(updated);
        }
        // Real backend auto_matched feedback — only non-null when this
        // update actually changed a lot-identity field (plot_number/
        // block_id/cemetery_id) AND found at least one candidate to report;
        // a geometry-only drag or an unrelated field edit never triggers
        // matching server-side, so this is silently absent for those.
        const matchSummary = summarizeAutoMatchForEngineer(res.data.auto_matched as AutoMatchResult[] | undefined);
        if (matchSummary) {
          setMatchStatus(matchSummary);
        }
      }
    } catch (err: any) {
      console.error('Failed to update plot fields:', err?.response?.data || err);
      console.error('HTTP status:', err?.response?.status);
      if (rollbackFields) {
        // Only revert where every field this call attempted to save still
        // holds the attempted value — if something newer (another save, a
        // poll) already changed it again, that is newer truth and must not
        // be clobbered by reverting to this failed attempt's starting point.
        const fieldKeys = Object.keys(fields) as (keyof Plot)[];
        const revertIfUnchanged = (p: Plot): Plot => {
          if (p.id !== plotId && p.id !== resolvedId) return p;
          for (const key of fieldKeys) {
            if (p[key] !== fields[key]) return p;
          }
          return { ...p, ...rollbackFields };
        };
        setPlots((prev) => prev.map(revertIfUnchanged));
        setSelectedPlot((p) => (p ? revertIfUnchanged(p) : p));
        setSelectedPlots((prev) => prev.map(revertIfUnchanged));
      }
      setSaveStatus({ message: apiErrorMessage(err, rollbackFields ? 'Could not save that change — it has been reverted. Try again.' : 'Could not save that change. Try again.') });
    } finally {
      markClean(plotId);
    }
  };

  /**
   * Persist the section names a block-membership recompute produced.
   *
   * One PUT per lot, fired together. `updatePlotField` marks each lot dirty for
   * the duration of its own request, so a collaboration poll landing in between
   * cannot merge the server's older section straight back over the new one.
   */
  const persistSectionChanges = (changes: SectionChange[]) => {
    changes.forEach(({ plotId, section }) => {
      void updatePlotField(plotId, { section });
    });
  };

  const renameBlock = (blockId: string, newName: string) => {
    if (!newName.trim()) return;
    const targetBlock = plots.find((p) => p.id === blockId);
    if (!targetBlock) return;
    const oldName = targetBlock.plot_number;

    // The single snapshot for this edit. It used to be taken here *and* again
    // inside updatePlotField, so one rename pushed two identical frames and the
    // first Ctrl+Z appeared to do nothing.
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
    // updatePlotField marks this id clean when its own request settles, so the
    // dirty flag does not outlive the save.
    updatePlotField(blockId, { plot_number: newName, section: newName });
  };

  // Finish drawing a block polygon from accumulated vertices
  const finishBlockPolygon = useCallback(() => {
    if (drawingVertices.length < 3 || !map) return;

    const centroid = computeCentroid(drawingVertices);
    const currentCemeteryId = activeCemeteryIdRef.current;
    const currentPolygonCoords = polygonCoordsRef.current;

    // Validate every vertex is inside cemetery boundary + no overlap with other blocks
    const validationError = validateBlockMutation(drawingVertices, plots, currentCemeteryId, currentPolygonCoords);
    if (validationError) {
      alert(validationError);
      setDrawingVertices([]);
      return;
    }

    // Auto-assign border_id: find which border polygon contains this block
    const containingBorder = findContainingBorder(centroid[0], centroid[1], plots, currentCemeteryId);
    const assignedBorderId = containingBorder ? containingBorder.border_id ?? containingBorder.id : null;

    // Compute block name
    const existingBlocks = plots.filter((p) => p.lot_type === 'block' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === currentCemeteryId);
    const blockCount = existingBlocks.length;
    const assignedColor = BLOCK_COLORS[blockCount % BLOCK_COLORS.length];
    const letterCode = String.fromCharCode(65 + (Math.floor(blockCount / 9) % 26));
    const numberCode = (blockCount % 9) + 1;
    const defaultBlockName = `${letterCode}-${numberCode}`;

    saveToUndoStack();

    const tempId = `plot-new-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    pendingTempIdsRef.current.add(tempId);

    const optimisticPlot: Plot = {
      id: tempId,
      plot_number: defaultBlockName,
      section: defaultBlockName,
      lot_type: 'block',
      capacity: 100,
      status: 'available',
      computed_status: 'available',
      price: 0,
      lat: centroid[0],
      lng: centroid[1],
      polygon_vertices: [...drawingVertices],
      color: assignedColor,
      cemetery_id: currentCemeteryId,
      notes: `Block ${defaultBlockName}`,
    };
    optimisticPlot.border_id = assignedBorderId ?? undefined;

    // Draw the block around whatever it now encloses: the lots inside adopt its
    // name as their section, which is the field the plot details panel shows.
    // This runs before the block's own POST resolves, so `block_id` can only be
    // set optimistically (the temporary id is swapped below) — but the section
    // is just the block's label, so it is already final and can be written now.
    // Computed from the render-time `plots` rather than inside a `setPlots`
    // updater, which must stay pure.
    const synced = syncBlockMembership([optimisticPlot, ...plots], currentCemeteryId);
    setPlots(synced.plots);
    persistSectionChanges(synced.sectionChanges);
    setSelectedPlot(optimisticPlot);
    setDrawingVertices([]);
    setDrawingMouseLatLng(null);

    // Persist to server. The local row keeps `currentCemeteryId` so it stays in
    // the active picker bucket, but the payload strips the sentinel: writing it
    // would store a scope no cemetery row owns.
    createGisMarker({ ...optimisticPlot, cemetery_id: apiCemeteryId(currentCemeteryId) ?? undefined }).then((saved) => {
      if (!saved) return;
      tempIdSwapRef.current.set(tempId, saved.id);
      pendingTempIdsRef.current.delete(tempId);
      setPlots((prev) => {
        if (!prev.some((p) => p.id === tempId)) {
          deleteGisMarker(saved.id, saved.lot_type).catch(() => {});
          return prev;
        }
        const local = prev.find((p) => p.id === tempId)!;
        const merged: Plot = { ...saved, polygon_vertices: local.polygon_vertices ?? saved.polygon_vertices };
        return swapTempPlotId(prev, tempId, merged);
      });
      setSelectedPlot((prev) => prev && prev.id === tempId ? { ...saved, polygon_vertices: optimisticPlot.polygon_vertices } : prev);
    }).catch((err: any) => {
      console.error('Failed to save block to server:', err?.response?.data || err);
      pendingTempIdsRef.current.delete(tempId);
      setPlots((prev) => prev.filter((p) => p.id !== tempId));
      setSelectedPlot((prev) => prev && prev.id === tempId ? null : prev);
    });
  }, [drawingVertices, map, plots, saveToUndoStack]);

  const addPlotAtLocation = async (tool: 'standard' | 'apartment' | 'ground' | 'entrance' | 'point' | 'border', latlng: L.LatLng, customW?: number, customH?: number) => {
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

    let sec = 'A';
    let lotType: Plot['lot_type'] = 'single';
    let capacity = 1;
    let price = 85000;
    // Business classification + authoritative burial dimensions (meters).
    let lotKind: 'individual' | 'family' = 'individual';
    let lotView: 'single' | 'ground' | 'apartment' = 'single';
    let actualW: number | undefined = 1;
    let actualL: number | undefined = 2;

    if (tool === 'apartment') {
      // The structure is a visual container; each stack inside it is an
      // individual burial space (priced per stack by the ordinance).
      sec = 'C';
      lotType = 'apartment';
      capacity = 8;
      price = 0;
      lotKind = 'individual';
      lotView = 'apartment';
      actualW = undefined;
      actualL = undefined;
    } else if (tool === 'ground') {
      sec = 'B';
      lotType = 'family';
      capacity = DEFAULT_REGULAR_PLOT_CAPACITY;
      price = 35000;
      lotKind = 'family';
      lotView = 'ground';
      actualW = 2;
      actualL = 3;
    } else if (tool === 'entrance') {
      sec = 'ENT';
      lotType = 'entrance';
      capacity = 1;
      price = 0;
      actualW = undefined;
      actualL = undefined;
    } else if (tool === 'point') {
      sec = 'D';
      lotType = 'path';
      capacity = 1;
      price = 15000;
      actualW = undefined;
      actualL = undefined;
    } else if (tool === 'border') {
      sec = 'E';
      lotType = 'border';
      capacity = 1;
      price = 20000;
      actualW = undefined;
      actualL = undefined;
    } else if (tool === 'standard') {
      capacity = DEFAULT_REGULAR_PLOT_CAPACITY;
      price = 2000;
    }

    let finalSec = sec;
    let finalPlotNumber = tool === 'border' ? `E-${nextBorderNumber(plots, activeCemeteryId)}` : `${sec}-${totalCount + PLOT_NUMBER_BASE}`;
    let assignedBlockId: string | null = null;

    if (tool !== 'border' && tool !== 'point' && tool !== 'entrance') {
      const existingBlocks = plots.filter((p) => p.lot_type === 'block' && (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId);
      const containingBlock = existingBlocks.find((b) => isPointInBlockBox(latlng.lat, latlng.lng, b, map, zoomLevel));
      if (containingBlock) {
        finalSec = containingBlock.plot_number;
        assignedBlockId = containingBlock.id;
        // Send the next bare sequence number ΓÇö the backend prefixes with the
        // block's plot_number and auto-increments if the number is taken.
        const plotsInBlockCount = plots.filter((p) => p.section === containingBlock.plot_number && p.lot_type !== 'block').length;
        finalPlotNumber = String(plotsInBlockCount + 1);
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
      lot_kind: isGisMarker(lotType) ? undefined : lotKind,
      lot_view: isGisMarker(lotType) ? undefined : lotView,
      actual_width_m: actualW,
      actual_length_m: actualL,
      capacity,
      status: 'available',
      computed_status: 'available',
      price,
      lat: latlng.lat,
      lng: latlng.lng,
      width: customW || defaultPlotSize(lotType).w,
      height: customH || defaultPlotSize(lotType).h,
      color: undefined,
      cemetery_id: activeCemeteryId,
      block_id: assignedBlockId ?? undefined,
      notes: `Created via GIS ${tool} tool.`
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

    // Sync with server in background
    const markerDraft: Plot = {
      id: tempId,
      plot_number: finalPlotNumber,
      name: lotType === 'entrance' ? 'Main Entrance' : undefined,
      section: finalSec,
      lot_type: lotType,
      capacity,
      price,
      status: 'available',
      computed_status: 'available',
      lat: latlng.lat,
      lng: latlng.lng,
      width: customW || defaultPlotSize(lotType).w,
      height: customH || defaultPlotSize(lotType).h,
      // This draft is the *payload* for createGisMarker, so it must not carry
      // the sentinel. A walkway node written under `default-himlayan` could not
      // later be deleted, because deleteGisMarker refuses to delete a path node
      // without the cemetery scope it belongs to.
      cemetery_id: apiCemeteryId(activeCemeteryId) ?? undefined,
    };

    // GIS markers (border / block / path / entrance) persist in their own tables.
    if (isGisMarker(lotType)) {
      // `markerDraft` already had the sentinel stripped to `undefined`, and
      // `pathNodePayload` turns that into `cemetery_id: null` — which the
      // `required` rule on `path_nodes.cemetery_id` rejects with a 422 and
      // rolls the optimistic node back. Under "Unassigned plots" there is no
      // scope to send, so keep the node on the map and skip the POST.
      if (gisKindOf(lotType) === 'path' && apiCemeteryId(activeCemeteryId) === null) {
        return;
      }
      createGisMarker(markerDraft).then((saved) => {
        if (!saved) return;
        tempIdSwapRef.current.set(tempId, saved.id);
        pendingTempIdsRef.current.delete(tempId);
        setPlots((prev) => {
          if (!prev.some((p) => p.id === tempId)) {
            // Deleted by the user before the background save finished; clean up.
            deleteGisMarker(saved.id, saved.lot_type).catch(() => {});
            return prev;
          }
          const local = prev.find((p) => p.id === tempId)!;
          const merged: Plot = {
            ...saved,
            width: local.width != null ? local.width : saved.width,
            height: local.height != null ? local.height : saved.height,
            lat: local.lat != null ? local.lat : saved.lat,
            lng: local.lng != null ? local.lng : saved.lng,
            rotation: local.rotation != null ? local.rotation : saved.rotation,
          };
          if (
            local.width !== saved.width ||
            local.height !== saved.height ||
            local.lat !== saved.lat ||
            local.lng !== saved.lng ||
            local.rotation !== saved.rotation
          ) {
            updatePlotField(saved.id, {
              width: local.width ?? undefined,
              height: local.height ?? undefined,
              lat: local.lat ?? undefined,
              lng: local.lng ?? undefined,
              rotation: local.rotation ?? undefined,
            });
          }
          return swapTempPlotId(prev, tempId, merged);
        });
        setSelectedPlot((prev) => prev && prev.id === tempId ? {
          ...saved,
          width: prev.width != null ? prev.width : saved.width,
          height: prev.height != null ? prev.height : saved.height,
          lat: prev.lat != null ? prev.lat : saved.lat,
          lng: prev.lng != null ? prev.lng : saved.lng,
          rotation: prev.rotation != null ? prev.rotation : saved.rotation,
        } : prev);
        setConnections((prev) =>
          prev.map((c) => ({
            ...c,
            fromId: c.fromId === tempId ? saved.id : c.fromId,
            toId: c.toId === tempId ? saved.id : c.toId,
          }))
        );
      }).catch((err: any) => {
        console.error('Failed to save GIS marker to server:', err?.response?.data || err);
        pendingTempIdsRef.current.delete(tempId);
        setPlots((prev) => prev.filter((p) => p.id !== tempId));
        setSelectedPlot((prev) => prev && prev.id === tempId ? null : prev);
      });
      return;
    }

    window.axios.post('/api/plots', {
      plot_number: finalPlotNumber,
      name: lotType === 'entrance' ? 'Main Entrance' : undefined,
      section: finalSec,
      lot_type: lotType,
      lot_kind: lotKind,
      lot_view: lotView,
      actual_width_m: actualW ?? null,
      actual_length_m: actualL ?? null,
      capacity,
      price,
      status: 'available',
      lat: latlng.lat,
      lng: latlng.lng,
      width: customW || defaultPlotSize(lotType).w,
      height: customH || defaultPlotSize(lotType).h,
      // `apiCemeteryId` so the sentinel is never persisted as a cemetery. The
      // local `optimisticPlot` above keeps the real scope, because the UI filter
      // still needs to bucket it under "Unassigned plots".
      cemetery_id: apiCemeteryId(activeCemeteryId),
      block_id: assignedBlockId ?? null,
      notes: `Created via GIS ${tool} tool.`
    }).then((res) => {
      if (res.data?.success && res.data.data) {
        const savedPlot = res.data.data as Plot;
        tempIdSwapRef.current.set(tempId, savedPlot.id);
        pendingTempIdsRef.current.delete(tempId);
        const matchSummary = summarizeAutoMatchForEngineer(res.data.auto_matched as AutoMatchResult[] | undefined);
        if (matchSummary) {
          setMatchStatus(matchSummary);
        }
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
          return swapTempPlotId(prev, tempId, merged);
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
          status: 'available',
          computed_status: 'available',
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
          cemetery_id: apiCemeteryId(activeCemeteryId),
          notes: `Imported from CAD layout (${result.fileName})`,
        }).then((res) => {
          if (res.data?.success && res.data.data) {
            const savedPlot = res.data.data;
            pendingTempIdsRef.current.delete(tempId);
            setPlots((prev) => swapTempPlotId(prev, tempId, savedPlot));
            setSelectedPlot((prev) => prev && prev.id === tempId ? savedPlot : prev);
          }
        }).catch((err: any) => {
          console.error('Failed to persist imported CAD plot:', err?.response?.data || err);
          pendingTempIdsRef.current.delete(tempId);
          setPlots((prev) => prev.filter((pl) => pl.id !== tempId));
        });
      }
      setPlots((prev) => appendUniquePlots(prev, added));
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
    // Same reasoning as the DOM-level drop handler above: block must be
    // drawn (click-to-place vertices), not dropped, or it ends up without
    // polygon_vertices and falls back to the rectangle marker.
    if (!['standard', 'apartment', 'ground', 'entrance', 'point', 'border'].includes(tool)) return;
    if (!ws.isToolVisible(tool as any)) return;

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
    selectVertex(null);
    setPlotContextMenu(null);

    // Block tool: add polygon vertex instead of placing a plot
    const tool = ws.activePlacementTool;
    if (ws.mode === 'place' && tool === 'block' && ws.isToolVisible('block')) {
      // Check if clicking near the first vertex to close the polygon
      if (drawingVertices.length >= 3 && map) {
        const firstPt = map.latLngToContainerPoint(L.latLng(drawingVertices[0][0], drawingVertices[0][1]));
        const clickPt = map.latLngToContainerPoint(latlng);
        const distPx = Math.sqrt(Math.pow(firstPt.x - clickPt.x, 2) + Math.pow(firstPt.y - clickPt.y, 2));
        if (distPx < 12) {
          // Close the polygon
          finishBlockPolygon();
          return;
        }
      }
      // Add vertex
      setDrawingVertices((prev) => [...prev, [latlng.lat, latlng.lng]]);
      return;
    }

    // Path tool: the active sub-mode decides what a click on open map does.
    // Draw extends the walkway being drawn; Node drops a standalone node;
    // Connect and Insert are driven by clicks on existing nodes and lines
    // respectively, so an empty-map click in those modes just clears the gesture.
    if (isPathToolActive) {
      if (pathMode === 'node') {
        await addIndependentPathNode(latlng);
        return;
      }
      if (pathMode === 'connect') {
        setInsertPreview(null);
        setPathStatus(null);
        return;
      }
      if (pathMode === 'insert') {
        // The map click is the primary "Insert Node Here" gesture, not a
        // fallback: it resolves the nearest segment itself, so inserting never
        // depends on an invisible SVG stroke receiving the event. The polyline
        // hit target handles *selecting* a line and sets
        // ignoreMapClickRef so the two cannot both fire for one click.
        const hit = segmentUnderCursor([latlng.lat, latlng.lng], insertHitTolerance(latlng.lat));

        if (!hit) {
          setInsertPreview(null);
          setPathStatus({ tone: 'error', message: 'Click on a pathway line to insert a node into it.' });
          return;
        }

        void insertNodeOnSegment(hit.edgeId, hit.point);
        return;
      }
      appendPathPoint(latlng);
      return;
    }

    // Only place a plot if a placement tool is active AND we're not in select/pan mode.
    // 'point' is deliberately absent: the Path tool is handled above and must
    // never fall through, or a click would strand a node with no routing edges.
    if (ws.mode === 'place' && ['standard', 'apartment', 'ground', 'entrance', 'border'].includes(tool) && ws.isToolVisible(tool)) {
      await addPlotAtLocation(tool as 'standard' | 'apartment' | 'ground' | 'entrance' | 'border', latlng);
    } else {
      setSelectedPlot(null);
      setSelectedPlots([]);
    }
  };

  // Block polygon drawing: listen for double-click to finish
  useEffect(() => {
    const handleFinish = () => {
      if (drawingVertices.length >= 3) {
        finishBlockPolygon();
      }
    };
    window.addEventListener('block-polygon-finish', handleFinish);
    return () => {
      window.removeEventListener('block-polygon-finish', handleFinish);
    };
  }, [drawingVertices.length, finishBlockPolygon]);

  // Auto-finish block polygon when switching away from block tool or place mode
  const prevToolRef = useRef(ws.activePlacementTool);
  const prevModeRef = useRef(ws.mode);
  useEffect(() => {
    const toolChanged = prevToolRef.current !== ws.activePlacementTool;
    const modeChanged = prevModeRef.current !== ws.mode;
    prevToolRef.current = ws.activePlacementTool;
    prevModeRef.current = ws.mode;

    if ((toolChanged || modeChanged) && drawingVertices.length >= 3) {
      finishBlockPolygon();
    }
  }, [ws.activePlacementTool, ws.mode, drawingVertices.length, finishBlockPolygon]);

  // Boundary Metadata State
  const [cemeteryName, setCemeteryName] = useState('Himlayan Memorial Park');
  const [location, setLocation] = useState('Metro Manila');
  const [description, setDescription] = useState('Official surveyed boundary perimeter and sector outlines.');
  const [geojsonText, setGeojsonText] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);


  const handleDownloadCemetery = (cemeteryId: string) => {    const cemetery = cemeteries.find((c) => c.id === cemeteryId);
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

    const plotProperties = (p: Plot) => ({
      id: p.id,
      plot_number: p.plot_number,
      name: p.name ?? null,
      section: p.section,
      lot_type: p.lot_type,
      status: p.computed_status,
      capacity: p.capacity,
      occupant_count: p.occupant_count,
      price: p.price ?? null,
      width: p.width ?? null,
      height: p.height ?? null,
      rotation: p.rotation ?? 0,
      color: p.color ?? null,
      occupants: p.occupants ?? [],
      notes: p.notes ?? null,
    });

    const plotToFeature = (p: Plot) => {
      const lat = p.lat ?? FALLBACK_PLOT_LAT;
      const lng = p.lng ?? FALLBACK_PLOT_LNG;
      const properties = plotProperties(p);

      // Blocks store their real outline in `polygon_vertices` — an arbitrary
      // drawn polygon. The rectangle path below would flatten it to
      // width/height/rotation (and `defaultPlotSize` when those are null), so
      // export the drawn shape instead.
      const vertices = p.polygon_vertices;
      if (vertices && vertices.length >= 3) {
        const ring: Array<[number, number]> = vertices.map(([vLat, vLng]) => toGeoCoords(vLat, vLng));
        ring.push(ring[0]!);
        return {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [ring] },
          properties,
        };
      }

      // Width/height are real-world meters; convert half-extents to degrees.
      const w = p.width || defaultPlotSize(p.lot_type).w;
      const h = p.height || defaultPlotSize(p.lot_type).h;
      const rot = ((p.rotation || 0) * Math.PI) / 180;
      const metersPerDegLat = 111320;
      const metersPerDegLng = metersPerDegLat * Math.cos((lat * Math.PI) / 180);
      const dx = (w / 2) / metersPerDegLng;
      const dy = (h / 2) / metersPerDegLat;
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
        properties,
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
        },
      });
    });

    const geojson = {
      type: 'FeatureCollection',
      name: cemetery.name,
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


  // Keep activeCemeteryIdRef in sync with the state value so that
  // finishBlockPolygon and other handlers always read the current cemetery.
  useEffect(() => {
    activeCemeteryIdRef.current = activeCemeteryId;
  }, [activeCemeteryId]);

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

  // Delete a vertex from a block polygon by index (shared by right-click and Delete key).
  const deleteBlockVertexByIdx = useCallback((blockId: string, vertexIdx: number) => {
    const block = plots.find((p) => p.id === blockId);
    if (!block?.polygon_vertices || block.polygon_vertices.length <= 3) return;
    const newVerts = block.polygon_vertices.filter((_, i) => i !== vertexIdx);
    const err = validateBlockMutation(newVerts, plots, activeCemeteryId, polygonCoords, blockId);
    if (err) { alert(err); return; }
    saveToUndoStack();
    const c = computeCentroid(newVerts);
    const reshaped = plots.map((p) => p.id === blockId ? { ...p, polygon_vertices: newVerts, lat: c[0], lng: c[1] } : p);
    const synced = syncBlockMembership(reshaped, activeCemeteryId);
    setPlots(synced.plots);
    persistSectionChanges(synced.sectionChanges);
    updatePlotField(blockId, { polygon_vertices: newVerts, lat: c[0], lng: c[1] });
    selectVertex(null);
  }, [plots, activeCemeteryId, polygonCoords, saveToUndoStack]);

  // --- Reference Image API helpers ---
  //
  // A failed load must never silently empty the list. The workspace fetches
  // while a deploy may be rewriting the tree underneath it, and an early
  // transient 5xx left `referenceImages` empty — which reads to the user as
  // "my uploaded overlay was deleted", even though the row and the file are
  // both intact on the server. On failure the previous state is left untouched
  // and the request is retried a few times before giving up.
  const fetchReferenceImages = useCallback(async (attempt = 0) => {
    try {
      const res = await window.axios.get('/api/reference-images', { params: { cemetery_id: activeCemeteryId } });
      if (res.data?.success) setReferenceImages(res.data.data);
    } catch (err) {
      if (attempt < 4) {
        const delay = 600 * (attempt + 1);
        console.warn(`Failed to fetch reference images (attempt ${attempt + 1}), retrying in ${delay}ms`);
        setTimeout(() => { void fetchReferenceImages(attempt + 1); }, delay);
        return;
      }
      console.error('Failed to fetch reference images:', err);
    }
  }, [activeCemeteryId]);

  useEffect(() => {
    if (activeCemeteryId) fetchReferenceImages();
  }, [activeCemeteryId, fetchReferenceImages]);

  const handleUploadReferenceImage = useCallback(async (file: File) => {
    if (!map || isUploadingRefImage) return;
    setIsUploadingRefImage(true);
    try {
      const center = map.getCenter();
      const zoom = map.getZoom();

      const naturalDims = await new Promise<{ w: number; h: number }>((resolve) => {
        const url = URL.createObjectURL(file);
        const img = document.createElement('img');
        img.onload = () => { resolve({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(url); };
        img.onerror = () => { resolve({ w: 800, h: 600 }); URL.revokeObjectURL(url); };
        img.src = url;
      });

      const ppm = pixelsPerMeter(center.lat, zoom);
      const container = map.getContainer();
      const viewW = container.clientWidth;
      const viewH = container.clientHeight;
      const viewSpanM = Math.max(viewW, viewH) / Math.max(ppm, 0.01);
      const targetM = viewSpanM * 1.2;

      const aspect = naturalDims.w / naturalDims.h;
      let widthM: number;
      let heightM: number;
      if (aspect >= 1) {
        widthM = targetM;
        heightM = targetM / aspect;
      } else {
        heightM = targetM;
        widthM = targetM * aspect;
      }

      const formData = new FormData();
      formData.append('image', file);
      formData.append('name', file.name.replace(/\.[^.]+$/, ''));
      formData.append('cemetery_id', activeCemeteryId || '');
      formData.append('center_lat', String(center.lat));
      formData.append('center_lng', String(center.lng));
      formData.append('width_m', String(widthM));
      formData.append('height_m', String(heightM));
      formData.append('opacity', '50');
      formData.append('rotation', '0');
      formData.append('visible', 'true');
      formData.append('locked', 'false');
      formData.append('z_index', String(referenceImages.length));

      const res = await window.axios.post('/api/reference-images', formData);
      if (res.data?.success) {
        rememberRefImageFile(res.data.data.id, file);
        setReferenceImages((prev) => [...prev, res.data.data]);
        setSelectedRefImageId(res.data.data.id);
      }
    } catch (err: unknown) {
      console.error('Failed to upload reference image:', err);
      const msg = err instanceof Error && 'response' in err
        ? JSON.stringify((err as any).response?.data?.errors || err.message)
        : 'Check file size (max 20MB) and format (PNG/JPG/WebP).';
      alert('Failed to upload reference image: ' + msg);
    } finally {
      setIsUploadingRefImage(false);
    }
  }, [map, activeCemeteryId, isUploadingRefImage, referenceImages.length, rememberRefImageFile]);

  /**
   * Re-create a reference image row during undo/redo.
   *
   * The server's store() requires the binary, so the cached File from the
   * original upload has to ride along. Returns the created row, or null when
   * the bytes are no longer available (uploaded before this page load) or the
   * request failed — the caller must drop the row from local state in that
   * case rather than leaving a phantom whose thumbnail 404s.
   */
  const restoreReferenceImage = useCallback(async (r: ReferenceImage): Promise<ReferenceImage | null> => {
    const file = refImageFilesRef.current.get(r.id);

    if (!file) {
      console.warn(
        `Cannot restore reference image "${r.name}": the uploaded file is not in this session. Add it again manually.`
      );
      return null;
    }

    const formData = new FormData();
    formData.append('image', file);
    formData.append('name', r.name ?? '');
    formData.append('cemetery_id', r.cemetery_id ?? '');
    formData.append('center_lat', String(r.center_lat));
    formData.append('center_lng', String(r.center_lng));
    formData.append('width_m', String(r.width_m));
    formData.append('height_m', String(r.height_m));
    formData.append('opacity', String(r.opacity ?? 50));
    formData.append('rotation', String(r.rotation ?? 0));
    formData.append('visible', String(r.visible ?? true));
    formData.append('locked', String(r.locked ?? false));
    formData.append('z_index', String(r.z_index ?? 0));

    try {
      const res = await window.axios.post('/api/reference-images', formData);
      if (res.data?.success && res.data.data) {
        refImageFilesRef.current.set(r.id, file);
        return res.data.data as ReferenceImage;
      }
      return null;
    } catch (err) {
      console.error('Restore reference image failed:', err);
      return null;
    }
  }, []);

  const saveRefImageUndoSnapshot = useCallback(() => {
    setRefImageUndoStack((prev) => [...prev.slice(-49), referenceImages.map((r) => ({ ...r }))]);
    setRefImageRedoStack([]);
  }, [referenceImages]);

  const handleUpdateReferenceImage = useCallback(async (id: string, fields: Partial<ReferenceImage>) => {
    setReferenceImages((prev) => prev.map((img) => (img.id === id ? { ...img, ...fields } : img)));

    const existing = refImageSaveTimersRef.current.get(id);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(async () => {
      refImageSaveTimersRef.current.delete(id);
      try {
        await window.axios.put(`/api/reference-images/${id}`, fields);
      } catch (err) {
        console.error('Failed to save reference image:', err);
      }
    }, 300);
    refImageSaveTimersRef.current.set(id, timer);
  }, []);

  const handleDeleteReferenceImage = useCallback(async (id: string) => {
    setRefImageUndoStack((prev) => [...prev.slice(-49), referenceImages.map((r) => ({ ...r }))]);
    setRefImageRedoStack([]);
    setReferenceImages((prev) => prev.filter((img) => img.id !== id));
    if (selectedRefImageId === id) setSelectedRefImageId(null);
    try {
      await window.axios.delete(`/api/reference-images/${id}`);
    } catch (err) {
      console.error('Failed to delete reference image:', err);
    }
  }, [selectedRefImageId, referenceImages]);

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
      // Pin the cemetery this fetch is scoped to. It is captured once so the
      // query params and the scope stamped onto the loaded connections can never
      // disagree — every connection ends up owned by exactly one cemetery.
      const cemeteryForLoad = activeCemeteryId;

      try {
        const [mapRes, plotsRes, connRes, bordersRes, blocksRes, pathNodesRes, pathConnsRes] = await Promise.all([
          window.axios.get('/api/cemetery-map'),
          window.axios.get('/api/plots', { params: { limit: 10000 } }),
          window.axios.get('/api/plot-connections', { params: { cemetery_id: cemeteryForLoad } }).catch(() => ({ data: { success: false, data: [] } })),
          window.axios.get('/api/border-nodes', { params: { cemetery_id: cemeteryForLoad } }).catch(() => ({ data: { success: false, data: [] } })),
          window.axios.get('/api/blocks', { params: { cemetery_id: cemeteryForLoad } }).catch(() => ({ data: { success: false, data: [] } })),
          window.axios.get('/api/path-nodes', { params: { cemetery_id: cemeteryForLoad } }).catch(() => ({ data: { success: false, data: [] } })),
          window.axios.get('/api/path-connections', { params: { cemetery_id: cemeteryForLoad } }).catch(() => ({ data: { success: false, data: [] } })),
        ]);

        // GIS markers live in their own tables; normalize into the unified
        // editor shape and merge with burial plots for local state.
        const gisMarkers: Plot[] = [
          ...((blocksRes.data?.data ?? []) as Record<string, unknown>[]).map((row) => normalizeBlock(row)),
          ...((bordersRes.data?.data ?? []) as BorderNode[]).map((row) => normalizeBorderNode(row as BorderNode)),
          ...((pathNodesRes.data?.data ?? []) as PathNode[]).map((row) => normalizePathNode(row as PathNode)),
        ];
        const allMarkers = [...((plotsRes.data?.data ?? []) as Plot[]), ...gisMarkers];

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
            plotsList.some((p) => plotScopeOf(p) === id);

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
          // The id is now validated against the cemeteries that actually exist,
          // so a collaboration poll may start. Until this flips, `activeCemeteryId`
          // could still be the unvalidated value seeded from the URL, and polling
          // it would scope the first round of requests to a cemetery that does
          // not exist. It also gates `EngineerCollaborationProvider`, which
          // would otherwise open a presence channel for that same phantom id.
          setCemeteryResolved(true);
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
              name: UNASSIGNED_CEMETERY_NAME,
              location: '',
              polygonCoords: polygonCoords,
              geojsonText: defGeoStr,
              center: DEFAULT_MAP_CENTER,
            }
          ]);
          setCemeteryResolved(true);
        }

        if (plotsRes.data?.success) {
          // The same merge the collaboration poll uses. It used to be two
          // hand-written branches here — one for "a drag is in flight", one for
          // a full replace — and neither of them knew about an unsaved *field*
          // edit. A contract saved in another tab dispatched
          // `himlayan_plots_updated`, this loader re-ran, and the full-replace
          // branch discarded every local edit that was not mid-drag.
          const remoteActive = (allMarkers as Plot[]).filter(
            (p) => plotScopeOf(p) === cemeteryForLoad
          );
          pollOriginRef.current = true;
          try {
            setPlots((prev) =>
              mergeServerPlots(prev, remoteActive, {
                cemeteryId: cemeteryForLoad,
                pendingIds: pendingTempIdsRef.current,
                dirtyIds: dirtyPlotIdsRef.current,
                deletingIds: deletingPlotIdsRef.current,
              })
            );
          } finally {
            pollOriginRef.current = false;
          }
        }

        // One combined replacement for the whole cemetery, mirroring the
        // collaboration poll. Appending per source (the previous behaviour)
        // accumulated a duplicate entry every time this loader re-ran.
        const loadedPlotConnections: WorkspaceConnection[] =
          connRes.data?.success && Array.isArray(connRes.data.data)
            ? connRes.data.data.map((conn: any) => ({
                id: conn.id,
                fromId: conn.from_plot_id,
                toId: conn.to_plot_id,
                // The scope the row came back under, never the sentinel. A
                // server row already knows its real cemetery; stamping the
                // sentinel here made it look like a row belonging to another
                // park, so the merge kept it *alongside* the correctly-scoped
                // copy and the edge set doubled on every load.
                cemetery_id: conn.cemetery_id || cemeteryForLoad,
              }))
            : [];
        const loadedPathConnections: WorkspaceConnection[] =
          pathConnsRes.data?.success && Array.isArray(pathConnsRes.data.data)
            ? pathConnsRes.data.data.map((conn: any) => ({
                id: conn.id,
                fromId: conn.from_node_id,
                toId: conn.to_node_id,
                // Carrying the scope keeps these edges from rendering in - or
                // being synced into - another cemetery.
                cemetery_id: conn.cemetery_id || cemeteryForLoad,
              }))
            : [];

        // Never overwrite an unsynced local connection change.
        if (!connectionsDirtyRef.current) {
          pollOriginRef.current = true;
          try {
            setConnections((prev) =>
              replaceCemeteryConnections(
                prev,
                [...loadedPlotConnections, ...loadedPathConnections],
                cemeteryForLoad,
              )
            );
          } finally {
            pollOriginRef.current = false;
          }
        }
      } catch (err: any) {
        console.error('Failed to load engineer workspace data:', err?.response?.data || err);
      }
    };

    fetchMapAndPlots();
    fetchReferenceImages();

    const handleRemoteUpdate = () => {
      fetchMapAndPlots();
      fetchReferenceImages();
    };
    window.addEventListener('himlayan_plots_updated', handleRemoteUpdate);
    // `storage` fires in this tab for a write made in *another* one, and it fires
    // for every key that changed — workspace prefs, the theme, anything. It used
    // to reload the entire map for all of them, so opening the workspace in two
    // tabs and toggling a layer in one would yank the map out from under an
    // engineer mid-edit in the other. Only react to the key that means "plots
    // changed".
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== PLOTS_UPDATED_STORAGE_KEY) return;
      handleRemoteUpdate();
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('himlayan_plots_updated', handleRemoteUpdate);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Live collaboration sync: pull server plots/connections so a co-engineer's
  // changes appear without a manual refresh. Skipped while the local user is
  // actively dragging or placing something.
  //
  // Two paths reach here. The fast one is the `plot.workspace.changed`
  // broadcast, which calls `setPlotSyncHandler`'s registered `sync` through the
  // 250 ms debouncer in `useEngineerCollaboration`. This interval is only a
  // safety net for writers that do not yet fire that event (plot assignment,
  // bulk imports), so it runs slowly on purpose.
  useEffect(() => {
    if (!activeCemeteryId) return;

    const sync = async () => {
      if (isDraggingRef.current || editorDragRef.current) return;
      // A backgrounded tab has nobody watching it; polling there just burns
      // requests and re-renders for a view that is not on screen.
      if (typeof document !== 'undefined' && document.hidden) return;

      if (syncInFlightRef.current) {
        syncAgainRequestedRef.current = true;
        return;
      }
      syncInFlightRef.current = true;
      try {
        do {
          syncAgainRequestedRef.current = false;
          await runSync();
        } while (syncAgainRequestedRef.current);
      } finally {
        syncInFlightRef.current = false;
      }
    };

    const runSync = async () => {
      const cemeteryAtSync = activeCemeteryId;
      try {
        const [plotsRes, connRes, bordersRes, blocksRes, pathNodesRes, pathConnsRes] = await Promise.all([
          window.axios.get('/api/plots', { params: { limit: 10000 } }),
          window.axios.get('/api/plot-connections', { params: { cemetery_id: cemeteryAtSync } }).catch(() => ({ data: { success: false, data: [] } })),
          window.axios.get('/api/border-nodes', { params: { cemetery_id: cemeteryAtSync } }).catch(() => ({ data: { success: false, data: [] } })),
          window.axios.get('/api/blocks', { params: { cemetery_id: cemeteryAtSync } }).catch(() => ({ data: { success: false, data: [] } })),
          window.axios.get('/api/path-nodes', { params: { cemetery_id: cemeteryAtSync } }).catch(() => ({ data: { success: false, data: [] } })),
          window.axios.get('/api/path-connections', { params: { cemetery_id: cemeteryAtSync } }).catch(() => ({ data: { success: false, data: [] } })),
        ]);
        const gisMarkersSync: Plot[] = [
          ...((blocksRes.data?.data ?? []) as Record<string, unknown>[]).map((row) => normalizeBlock(row)),
          ...((bordersRes.data?.data ?? []) as BorderNode[]).map((row) => normalizeBorderNode(row as BorderNode)),
          ...((pathNodesRes.data?.data ?? []) as PathNode[]).map((row) => normalizePathNode(row as PathNode)),
        ];
        if (plotsRes.data?.success || gisMarkersSync.length > 0) {
          const incoming = [...((plotsRes.data?.data ?? []) as Plot[]), ...gisMarkersSync];
          const incomingForCemetery = incoming.filter(
            (p) => plotScopeOf(p) === cemeteryAtSync
          );
          pollOriginRef.current = true;
          try {
            setPlots((prev) =>
              mergeServerPlots(prev, incomingForCemetery, {
                cemeteryId: cemeteryAtSync,
                pendingIds: pendingTempIdsRef.current,
                dirtyIds: dirtyPlotIdsRef.current,
                deletingIds: deletingPlotIdsRef.current,
              })
            );
          } finally {
            pollOriginRef.current = false;
          }
        }
        // One combined replacement for the whole cemetery. Plot adjacency and
        // walkway edges live in different tables but share this one list, so
        // they must be merged into a single incoming set before replacing.
        const serverPlotConnections: WorkspaceConnection[] = connRes.data?.success && Array.isArray(connRes.data.data)
          ? connRes.data.data.map((c: any) => ({
              id: c.id,
              fromId: c.from_plot_id,
              toId: c.to_plot_id,
              cemetery_id: (c.cemetery_id as string) || cemeteryAtSync,
            }))
          : [];
        const serverPathConnections: WorkspaceConnection[] =
          pathConnsRes.data?.success && Array.isArray(pathConnsRes.data.data)
            ? pathConnsRes.data.data.map((c: any) => ({
                id: c.id,
                fromId: c.from_node_id,
                toId: c.to_node_id,
                cemetery_id: (c.cemetery_id as string) || cemeteryAtSync,
              }))
            : [];

        const hasServerConnections =
          connRes.data?.success && Array.isArray(connRes.data.data) && connRes.data.data.length > 0;
        const hasServerPathConnections =
          pathConnsRes.data?.success && Array.isArray(pathConnsRes.data.data) && pathConnsRes.data.data.length > 0;

        // Skipped while a local connection change is still unsynced, otherwise
        // the poll would overwrite the engineer's in-flight edit.
        if (!connectionsDirtyRef.current && (hasServerConnections || hasServerPathConnections)) {
          pollOriginRef.current = true;
          try {
            setConnections((prev) =>
              replaceCemeteryConnections(
                prev,
                [...serverPlotConnections, ...serverPathConnections],
                cemeteryAtSync,
              )
            );
          } finally {
            pollOriginRef.current = false;
          }
        }
      } catch {
        // Silent: a transient network error should not interrupt the session.
      }
    };

    // One interval per effect, restarted on resume rather than added to, so a
    // backgrounded tab cannot accumulate duplicate timers. The interval is the
    // safety net only; the normal path is the broadcast below.
    let timer: ReturnType<typeof setInterval> | null = null;
    const startTimer = () => {
      if (timer !== null) return;
      timer = setInterval(sync, COLLAB_POLL_INTERVAL_MS);
    };
    const stopTimer = () => {
      if (timer === null) return;
      clearInterval(timer);
      timer = null;
    };
    const handleVisibility = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        stopTimer();
      } else {
        sync();
        startTimer();
      }
    };

    // `plot.workspace.changed` arrives on the collaboration channel and is
    // debounced there; this is the refetch it points at.
    setPlotSyncHandler(sync);

    startTimer();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      setPlotSyncHandler(null);
      stopTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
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
    // Backstop for the hidden control: "Unassigned plots" is a client-side
    // bucket, not a cemetery row. Deleting it would take every plot with no
    // cemetery of its own with it, and there is no server row to remove.
    if (targetId === DEFAULT_CEMETERY_ID) {
      setCemeteryToDelete(null);
      setShowDeleteCemeteryPrompt(false);
      return;
    }
    const targetScope = apiCemeteryId(targetId) ?? undefined;

    // Filter out target plots
    const targetPlots = plots.filter((p) => plotScopeOf(p) === targetId);

    // Deleting in parallel rather than one awaited loop: a sequential walk
    // meant a cemetery with many walkway nodes issued hundreds of round trips
    // one after another, and the first rejection decided how long the whole
    // operation took. `allSettled` keeps every failure visible in the log
    // without letting one bad row abandon the rest of the cemetery.
    const results = await Promise.allSettled(
      targetPlots.map(async (p) => {
        if (isGisMarker(p.lot_type)) {
          // The scope is mandatory for walkway nodes: `deleteGisMarker` refuses
          // to delete one without it, and the error was swallowed by the
          // per-row try/catch — so deleting a cemetery quietly left its pathway
          // behind with no visible cause.
          await deleteGisMarker(p.id, p.lot_type, targetScope);
          return;
        }
        await window.axios.delete('/api/plots/' + p.id);
      })
    );

    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error(
          'Failed to delete plot:',
          (result.reason as { response?: { data?: unknown } })?.response?.data ?? result.reason,
          targetPlots[index]?.id
        );
      }
    });

    setPlots((prev) => prev.filter((p) => plotScopeOf(p) !== targetId));
    // Edges are not a server-owned child of the cemetery on the client — the
    // editor holds plot adjacency and walkway routing in one list — so the
    // deleted cemetery's edges have to be dropped locally too, or they keep
    // rendering as lines to markers that no longer exist.
    setConnections((prev) => prev.filter((c) => scopeOf(c) !== targetId));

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

  // Optional overrides exist because `confirmUpdateCemeteryName` renames in the
  // same tick it posts: the setters it calls have not landed in state yet, so
  // without them this closure would happily re-save the *old* name/location.
  const handleSaveBoundary = async (overrides?: {
    name?: string;
    location?: string;
    geojsonText?: string;
  }) => {
    // The sentinel is the client-side "Unassigned plots" bucket, not a cemetery,
    // so there is no boundary row to write. Posting here created a real
    // `cemeteries` record named after the sentinel, which then showed up in the
    // picker as a genuine park the engineer had never created.
    if (apiCemeteryId(activeCemeteryId) === null) return;

    const nameToSave = overrides?.name ?? cemeteryName;
    const locationToSave = overrides?.location ?? location;
    const geojsonToSave = overrides?.geojsonText ?? geojsonText;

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
              properties: { name: nameToSave, location: locationToSave },
              geometry: {
                type: 'Polygon',
                coordinates: [polygonCoords.map((c) => [c[1], c[0]])],
              },
            },
          ],
        };
      } else {
        try {
          parsedJson = JSON.parse(geojsonToSave);
        } catch (e) {
          parsedJson = { type: 'FeatureCollection', features: [] };
        }
      }

      const currentCemetery = cemeteries.find((c) => c.id === activeCemeteryId);
      const res = await window.axios.post('/api/cemetery-map', {
        name: nameToSave,
        description,
        boundary_data: parsedJson,
        cemetery_id: activeCemeteryId,
        lat: currentCemetery?.center?.[0],
        lng: currentCemetery?.center?.[1],
        location: overrides?.location ?? currentCemetery?.location,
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

  // Auto-save the boundary whenever polygonCoords change (e.g. border-node drags,
  // CAD import, node add/remove). Debounced; skips the baseline snapshot taken on
  // cemetery load/switch so we never re-save identical data on mount.
  const boundarySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBoundaryKeyRef = useRef<string>('');
  const boundaryCemeteryRef = useRef<string | null>(null);
  useEffect(() => {
    const key = activeCemeteryId + ':' + JSON.stringify(polygonCoords);
    if (boundaryCemeteryRef.current !== activeCemeteryId) {
      boundaryCemeteryRef.current = activeCemeteryId;
      lastBoundaryKeyRef.current = key;
      return;
    }
    if (key === lastBoundaryKeyRef.current) return;
    lastBoundaryKeyRef.current = key;
    if (polygonCoords.length < 3) return;
    if (boundarySaveTimerRef.current) clearTimeout(boundarySaveTimerRef.current);
    boundarySaveTimerRef.current = setTimeout(() => { handleSaveBoundary(); }, 1200);
    return () => {
      if (boundarySaveTimerRef.current) clearTimeout(boundarySaveTimerRef.current);
    };
  }, [polygonCoords, activeCemeteryId]);

  // Real-time connection sync: any connect/disconnect (drag-connect tool, node
  // deletion cascade, border rebuild, temp-id resolution) is persisted shortly
  // after the change settles — no manual save required.
  const connectionSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const plotsConnSyncRef = useRef<Plot[]>([]);
  useEffect(() => { plotsConnSyncRef.current = plots; }, [plots]);
  const lastConnectionsKeyRef = useRef<string>('');
  const connectionsCemeteryRef = useRef<string | null>(null);
  // True from the moment a local connection change is pending until its
  // replace-all sync lands. The collaboration poll must not clobber it.
  const connectionsDirtyRef = useRef(false);
  const refImageSaveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  useEffect(() => {
    const key = activeCemeteryId + ':' + connections.map((c) => `${c.fromId}>${c.toId}`).sort().join('|');
    if (connectionsCemeteryRef.current !== activeCemeteryId) {
      connectionsCemeteryRef.current = activeCemeteryId;
      lastConnectionsKeyRef.current = key;
      return;
    }
    if (key === lastConnectionsKeyRef.current) return;
    lastConnectionsKeyRef.current = key;

    // A dedicated endpoint (connect / disconnect / split) already committed this
    // exact graph and handed back the authoritative rows. Re-sending it through
    // the replace-all sync would delete and recreate every edge in the cemetery
    // to arrive at the same place, so consume the flag and stand down.
    if (suppressNextConnectionSyncRef.current) {
      suppressNextConnectionSyncRef.current = false;
      connectionsDirtyRef.current = false;
      return;
    }

    connectionsDirtyRef.current = true;
    if (connectionSyncTimerRef.current) clearTimeout(connectionSyncTimerRef.current);
    connectionSyncTimerRef.current = setTimeout(async () => {
      // A read must never be the reason the whole graph is written back. The
      // merge helpers should mean no poll ever reaches this line, but this is
      // the backstop: these two endpoints are replace-all, so a single spurious
      // trigger deletes and recreates every edge in the cemetery.
      if (pollOriginRef.current) {
        connectionsDirtyRef.current = false;
        return;
      }

      const cemeteryAtSync = activeCemeteryId;

      try {
        const kindFor = (id: string) => {
          const p = plotsConnSyncRef.current.find((m) => m.id === id);
          return gisKindOf(p?.lot_type);
        };
        // Strictly the active cemetery, matched through `scopeOf` so an edge the
        // editor is holding without an explicit cemetery_id is recognised as
        // belonging to the sentinel scope instead of being filtered out. Testing
        // `c.cemetery_id === cemeteryAtSync` directly dropped exactly those rows,
        // which is what made the written graph disagree with the drawn one.
        const resolved = connections
          .filter((c) => scopeOf(c) === cemeteryAtSync)
          .map((c) => ({
            fromId: tempIdSwapRef.current.get(c.fromId) || c.fromId,
            toId: tempIdSwapRef.current.get(c.toId) || c.toId,
          }))
          .filter((c) => !c.fromId.startsWith('plot-new-') && !c.toId.startsWith('plot-new-'));
        const { plotConnections, pathConnections } = splitConnections(resolved, kindFor);

        // Both syncs are replace-all and MUST always be sent for a real
        // cemetery. Guarding them on a non-empty list meant removing the last
        // connection never reached the database, leaving a stale edge that kept
        // routing visitors down a walkway that no longer exists.
        //
        // Under the sentinel there is no cemetery to write to: both endpoints
        // require a real `cemetery_id`, and `default-himlayan` is not one — it is
        // the client-side "Unassigned plots" bucket. So the writer stands down
        // instead of posting a scope that no cemetery row owns (which validated
        // as a string, persisted the edges under a phantom park, and then made
        // those edges impossible to delete, because deleting a walkway node
        // requires the scope it was written with).
        if (apiCemeteryId(cemeteryAtSync) === null) {
          // Clear the flag as well: leaving it up would suppress the poll's
          // connection replacement for every later cemetery too, because the
          // flag is only ever consumed by a change this writer stands down for.
          connectionsDirtyRef.current = false;
          return;
        }

        await Promise.all([
          window.axios.post('/api/plot-connections/sync', {
            cemetery_id: cemeteryAtSync,
            connections: plotConnections,
          }),
          window.axios.post('/api/path-connections/sync', {
            cemetery_id: cemeteryAtSync,
            connections: pathConnections,
          }),
        ]);
      } catch (err: any) {
        console.error('Failed to sync connections:', err?.response?.data || err);
      } finally {
        connectionsDirtyRef.current = false;
      }
    }, 800);
    return () => {
      if (connectionSyncTimerRef.current) clearTimeout(connectionSyncTimerRef.current);
    };
  }, [connections, activeCemeteryId]);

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

    // Boundary state is cleared *after* the switch, never before it.
    //
    // `polygonCoords` / `geojsonText` belong to whichever cemetery is active, so
    // clearing them while the previous one is still selected reads as a boundary
    // edit for that park — the auto-save effect would then be one `length >= 3`
    // away from persisting an empty polygon over the boundary the engineer was
    // just working in. Scoped to the new id first, the same setters can only
    // mean "this cemetery starts with no boundary".
    setPolygonCoords([]);
    setGeojsonText(newGeoStr);
    setNeedsBorderNode(true);
    setActiveGisTool('border');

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

    // Persist it. Without this the rename lived only in React state and reverted
    // on reload; the same cemetery-map POST also rewrites the boundary's
    // `properties.name`/`location`, so the two stay in step. Skipped by
    // `handleSaveBoundary` itself for the sentinel (local-only by design).
    handleSaveBoundary({ name: updatedName, location: updatedLoc, geojsonText: updatedGeoStr });

    setShowEditCemeteryConfirm(false);
    setEditCemeteryConfirmWord('');
    setEditCemeteryConfirmError('');
    setShowEditCemeteryModal(false);
  };

  // Cemetery scope only: `searchQuery` used to filter by plot number/section
  // here, but nothing ever called its setter, so the query was pinned to ''
  // and the branch was dead code. A real plot search needs an input to drive it.
  //
  // Safety net first: drop same-id duplicates before anything renders. The
  // collaboration poll can land a just-created plot (via the
  // `PlotWorkspaceChanged` broadcast) while the HTTP response handler is still
  // about to append the same row — a real race that produced
  // "two children with the same key, plot-xxxx". Deduping here keeps React
  // keys unique without changing single-plot delete, numbering, or reconnect.
  const uniquePlots = useMemo(() => {
    const seen = new Set<string>();
    return plots.filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [plots]);

  const filteredPlots = useMemo(
    () => uniquePlots.filter((p) => (p.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId),
    [uniquePlots, activeCemeteryId]
  );

  const firstPathPlotId = useMemo(
    () => plots.find((p) => p.lot_type === 'entrance')?.id || plots.find((p) => p.lot_type === 'path')?.id,
    [plots]
  );

  // The visibility filter + render-order sort for the plot marker pass below,
  // split out so it does not re-run on every render of this ~9,000-line
  // component — only when the plot list or the layer toggles that gate it
  // actually change. The per-plot JSX (icons, drag handlers) still rebuilds
  // on every render; memoizing that too would mean auditing every closure's
  // dependencies for staleness, which is not done here.
  const visibleSortedPlots = useMemo(() => {
    return filteredPlots
      .filter((plot) => {
        // Check layer visibility for this plot type
        if (plot.lot_type === 'path' || plot.lot_type === 'entrance') {
          return ws.shouldRender.pathing && ws.layerVisibility.pathSub.nodes;
        }
        if (plot.lot_type === 'border') {
          return ws.shouldRender.polygon && ws.layerVisibility.polygonSub.borderNodes;
        }
        if (plot.lot_type === 'block') {
          return ws.shouldRender.polygon && ws.layerVisibility.polygonSub.block;
        }
        if (!ws.shouldRender.plots) return false;
        // Use lot_view for burial lot sub-type visibility (lot_type only for infrastructure)
        const view = plot.lot_view ?? plot.lot_type;
        if (view === 'single' && !ws.layerVisibility.plotSub.single) return false;
        if (view === 'apartment' && !ws.layerVisibility.plotSub.apartment) return false;
        if (view === 'ground' && !ws.layerVisibility.plotSub.ground) return false;
        return true;
      })
      .sort((a, b) => {
        // Render order: border(0) → block(1) → entrance(2) → path(3) → plots(4)
        const order: Record<string, number> = { border: 0, block: 1, entrance: 2, path: 3, point: 3, standard: 4, apartment: 4, family: 4, ground: 4 };
        const aKey = a.lot_type === 'block' || a.lot_type === 'border' || a.lot_type === 'path' || a.lot_type === 'entrance' ? a.lot_type : (a.lot_view ?? a.lot_type);
        const bKey = b.lot_type === 'block' || b.lot_type === 'border' || b.lot_type === 'path' || b.lot_type === 'entrance' ? b.lot_type : (b.lot_view ?? b.lot_type);
        return (order[aKey] ?? 4) - (order[bKey] ?? 4);
      });
  }, [filteredPlots, ws.shouldRender, ws.layerVisibility]);

  const handleUpdateSelection = (id: string, updates: any) => {
    // If the plot is still under a temporary id that has since been swapped to its
    // real server id (background save completed mid-drag), redirect the update so
    // the resize/move is applied to the live block instead of being dropped.
    const targetId = tempIdSwapRef.current.get(id) || id;
    const isFinal = Boolean((updates as any)._isFinal);

    // Recovery for a gesture that never reported `_isFinal` (mouseup released
    // outside the window, so `onUp` never ran and never cleared `editorDragRef`).
    // `editorDragRef` is set in `startDrag`/`startRotate` and cleared in `onUp`
    // *before* the final `onUpdate` — so an update arriving with no gesture in
    // flight means the previous gesture's flag was left up, and holding it would
    // make the next drag skip its snapshot.
    if (!isFinal && !editorDragRef.current) {
      dragUndoSnapshotTakenRef.current = false;
    }

    // One snapshot for the whole gesture, taken before the first local mutation
    // and never on the final update (whose flag is already up from the moves).
    const beginDragUndoSnapshot = () => {
      if (isFinal || dragUndoSnapshotTakenRef.current) return;
      dragUndoSnapshotTakenRef.current = true;
      saveToUndoStack();
    };

    const isMulti = selectedPlots.length > 1 && selectedPlots.some((item) => item.id === targetId);
    if (isMulti) {
      // Filter out locked-layer plots — they cannot be rotated or moved
      const unlockedPlots = selectedPlots.filter((item) => !ws.isLayerLocked[lotTypeToLayer(item.lot_type)]);
      // Nothing below mutates state, so snapshot only after this: an all-locked
      // selection must not push a frame that Ctrl+Z could not visibly undo.
      if (unlockedPlots.length === 0) return;

      beginDragUndoSnapshot();

      if (Object.keys(dragStartRotationsRef.current).length === 0) {
        const initialRotations: Record<string, number> = {};
        const initialPositions: Record<string, { lat: number; lng: number }> = {};
        unlockedPlots.forEach((item) => {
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

      unlockedPlots.forEach((item) => {
        const initPos = dragStartPlotsPositionsRef.current[item.id] || { lat: item.lat || FALLBACK_PLOT_LAT, lng: item.lng || FALLBACK_PLOT_LNG };
        const dLat = initPos.lat - cLat;
        const dLng = initPos.lng - cLng;
        const newLat = cLat + dLat * Math.cos(rad) + dLng * Math.sin(rad);
        const newLng = cLng - dLat * Math.sin(rad) + dLng * Math.cos(rad);
        const newRot = updates.rotation !== undefined ? (((dragStartRotationsRef.current[item.id] || 0) + deltaRotation) % 360 + 360) % 360 : item.rotation;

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
        unlockedPlots.forEach((item) => {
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
        dragUndoSnapshotTakenRef.current = false;
      }
    } else {
      beginDragUndoSnapshot();
      setPlots((prev) => prev.map((item) => (item.id === targetId ? { ...item, ...updates } : item)));
      setSelectedPlots((prev) => prev.map((item) => (item.id === targetId ? { ...item, ...updates } : item)));
      setSelectedPlot((prev) => (prev && prev.id === targetId ? { ...prev, ...updates } : prev));

      if ((updates as any)._isFinal) {
        const { _isFinal, ...cleanUpdates } = updates as any;
        updatePlotField(targetId, cleanUpdates);
        dragUndoSnapshotTakenRef.current = false;
      }
    }
  };

  /**
   * Eagerly load one cemetery's border nodes, blocks, pathway nodes and
   * both connection graphs, and merge them into local state.
   *
   * Switching cemeteries in the sidebar used to only swap local state that
   * was already in memory from the mount-time load — it never re-fetched
   * anything, so a cemetery not visited since the page opened showed no
   * borders, blocks or pathways (and the toolbar's "no border yet" warning)
   * — and no regular plot markers either, since `plots` state has only ever
   * held one cemetery's burial plots at a time (both the mount loader and
   * the collaboration poll replace it with whichever cemetery they last
   * scoped to) — until the 60s poll happened to catch up, or the page was
   * reloaded with `?cemeteryId=` in the URL. This is the fetch that was
   * missing — called directly from the cemetery-switch handler, not tied to
   * component mount, so it is not a duplicate of the mount-time loader above.
   *
   * Deliberately skipped for `DEFAULT_CEMETERY_ID`: that id is a client-side
   * grouping sentinel, never a real cemetery_id, and border-nodes/path-nodes
   * require a real one (sending the sentinel 400s there and empties blocks).
   * The default cemetery's GIS data still loads once, correctly, at mount —
   * this only needed to cover every *other* cemetery, which the mount loader
   * never scopes to.
   */
  const loadCemeteryGisData = useCallback(async (cemeteryId: string) => {
    if (cemeteryId === DEFAULT_CEMETERY_ID) return;

    const requestToken = ++gisLoadTokenRef.current;
    setCemeterySwitchStatus({ tone: 'info', message: 'Loading cemetery map data…' });

    try {
      const [plotsRes, bordersRes, blocksRes, pathNodesRes, pathConnsRes, plotConnsRes] = await Promise.all([
        // Scoped, not the unfiltered `?limit=10000` the mount loader uses —
        // this cemetery's own plots only, the opt-in filter PlotController
        // added for exactly this kind of targeted read.
        window.axios.get('/api/plots', { params: { cemetery_id: cemeteryId, limit: 10000 } }),
        window.axios.get('/api/border-nodes', { params: { cemetery_id: cemeteryId } }),
        window.axios.get('/api/blocks', { params: { cemetery_id: cemeteryId } }),
        window.axios.get('/api/path-nodes', { params: { cemetery_id: cemeteryId } }),
        window.axios.get('/api/path-connections', { params: { cemetery_id: cemeteryId } }),
        window.axios.get('/api/plot-connections', { params: { cemetery_id: cemeteryId } }),
      ]);

      // A newer switch (or this same function called again) has started
      // since this request went out — its own response will settle state
      // instead, so applying this one now would only overwrite it with
      // stale data for whatever cemetery is active at this point.
      if (gisLoadTokenRef.current !== requestToken) return;

      const gisMarkers: Plot[] = [
        ...((blocksRes.data?.data ?? []) as Record<string, unknown>[]).map((row) => normalizeBlock(row)),
        ...((bordersRes.data?.data ?? []) as BorderNode[]).map((row) => normalizeBorderNode(row as BorderNode)),
        ...((pathNodesRes.data?.data ?? []) as PathNode[]).map((row) => normalizePathNode(row as PathNode)),
      ];

      // `plots` state only ever holds the regular burial plots for whichever
      // cemetery the mount load or the last poll most recently scoped itself
      // to — switching cemeteries never left its own plots behind, but it
      // never brought the newly-selected one's plots in either. Two merges,
      // called back to back (not awaited apart) so React applies both before
      // the next render: `mergeServerPlots` folds in this cemetery's regular
      // plots exactly as the mount loader and collaboration poll do, and
      // `mergeCemeteryGisMarkers` folds in its border/block/path markers.
      setPlots((prev) =>
        mergeServerPlots(prev, plotsRes.data?.success ? (plotsRes.data.data as Plot[]) : [], {
          cemeteryId,
          pendingIds: pendingTempIdsRef.current,
          dirtyIds: dirtyPlotIdsRef.current,
          deletingIds: deletingPlotIdsRef.current,
        })
      );
      setPlots((prev) =>
        mergeCemeteryGisMarkers(prev, gisMarkers, {
          cemeteryId,
          pendingIds: pendingTempIdsRef.current,
          dirtyIds: dirtyPlotIdsRef.current,
        })
      );

      if (!connectionsDirtyRef.current) {
        const loadedPlotConnections: WorkspaceConnection[] = (plotConnsRes.data?.data ?? []).map((c: any) => ({
          id: c.id,
          fromId: c.from_plot_id,
          toId: c.to_plot_id,
          cemetery_id: c.cemetery_id || cemeteryId,
        }));
        const loadedPathConnections: WorkspaceConnection[] = (pathConnsRes.data?.data ?? []).map((c: any) => ({
          id: c.id,
          fromId: c.from_node_id,
          toId: c.to_node_id,
          cemetery_id: c.cemetery_id || cemeteryId,
        }));
        setConnections((prev) =>
          replaceCemeteryConnections(prev, [...loadedPlotConnections, ...loadedPathConnections], cemeteryId)
        );
      }

      setCemeterySwitchStatus(null);
    } catch (err: any) {
      if (gisLoadTokenRef.current !== requestToken) return;
      console.error('Failed to load cemetery map data:', err?.response?.data || err);
      setCemeterySwitchStatus({
        tone: 'error',
        message: apiErrorMessage(err, "Could not load this cemetery's borders, blocks and pathways."),
      });
    }
  }, []);

  return (
    // One provider, two contexts: presence re-renders only the header panels,
    // and the ~9,000 line subtree below is left alone. `cemeteryResolved`
    // keeps the channel pointed at an id that actually exists.
    //
    // AdminPresenceProvider wraps all of it: a second, independent channel
    // join (`admin.presence`) so an engineer with this tab open reads as
    // Active on the Admin User Accounts page. It shares no state with the
    // collaboration layer below, and none of that layer's files change.
    <AdminPresenceProvider>
    <EngineerCollaborationProvider
      cemeteryId={cemeteryResolved ? activeCemeteryId : null}
      user={user}
    >
    <div className="h-dvh w-full bg-background font-body text-foreground flex flex-col relative overflow-hidden">
      {/* Top Header Navbar */}
      <Navbar
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={undoStack.length > 0 || refImageUndoStack.length > 0}
        canRedo={redoStack.length > 0 || refImageRedoStack.length > 0}
        cemeteryId={activeCemeteryId}
        cemeteries={cemeteries.map((c) => ({ id: c.id, name: c.name }))}
        onDownloadCemetery={handleDownloadCemetery}
      />

      {/* Main Full View OpenStreetMap Container — the shell owns the geometry */}
      <WorkspaceLayout
        areaProps={{
          onDragOver: (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          },
          onDrop: handleDrop,
        }}
        hud={(<>
        {/* Connecting Mode Banner */}
        {connectingNodeId && (
          <div className="pointer-events-auto bg-primary text-primary-fg px-5 py-2.5 rounded-lg shadow-xl flex items-center gap-3 text-xs font-bold border border-primary-dark">
            <span className="flex items-center gap-2">
              <Share2 className="w-4 h-4 animate-spin" />
              <span>Connecting node #{plots.find((p) => p.id === connectingNodeId)?.plot_number}. Click another path node or plot box to connect.</span>
            </span>
            <button
              onClick={() => setConnectingNodeId(null)}
              className="border border-primary-fg/20 bg-primary-fg/5 hover:bg-primary-fg/10 text-primary-fg px-3 py-1 rounded-xl text-[11px] transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
        {/* Path mode HUD — the existing Path tool, extended with the graph
            operations it now supports. Sub-modes live here rather than in a new
            toolbar, so the tool system stays one tool with four gestures. */}
        {isPathToolActive && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto bg-primary text-primary-fg px-4 py-2.5 rounded-lg shadow-xl border border-primary-dark flex flex-col items-center gap-2 text-xs font-bold max-w-full"
          >
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-secondary animate-pulse shrink-0" />
              <div className="flex items-center gap-1 rounded-xl bg-primary-dark p-1">
                {PATH_TOOL_MODES.map((mode) => (
                  <button
                    key={mode.id}
                    onClick={() => changePathMode(mode.id)}
                    disabled={pathBusy}
                    title={mode.hint}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                      pathMode === mode.id
                        ? 'bg-secondary text-secondary-fg'
                        : 'text-primary-fg/80 hover:bg-primary-fg/10'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              {pathMode === 'draw' && (
                <span>
                  click the map to add points
                  {pathDraft.length > 0 ? ` (${pathDraft.length} staged)` : ''}
                </span>
              )}
              {pathMode === 'node' && <span>click to drop a standalone node</span>}
              {pathMode === 'connect' && (
                <span>
                  {connectFromId
                    ? `from ${plots.find((p) => p.id === connectFromId)?.plot_number ?? connectFromId} — click the second node`
                    : 'click the first node'}
                </span>
              )}
              {pathMode === 'insert' && <span>hover a line, then click it to insert a node</span>}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium text-primary-fg/80">
              <span className="hidden sm:inline">
                {PATH_TOOL_MODES.find((m) => m.id === pathMode)?.hint}
              </span>

              {pathMode === 'draw' && pathDraft.length > 0 && (
                <>
                  <button
                    onClick={cancelPathEditing}
                    className="border border-primary-fg/20 bg-primary-fg/5 hover:bg-primary-fg/10 text-primary-fg px-3 py-1.5 rounded-xl text-[11px] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={finishPathDraft}
                    disabled={pathDraft.length < 2}
                    className="bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    Finish Path
                  </button>
                </>
              )}

              {(pathMode === 'connect' || pathMode === 'insert') && (
                <button
                  onClick={cancelPathEditing}
                  className="border border-primary-fg/20 bg-primary-fg/5 hover:bg-primary-fg/10 text-primary-fg px-3 py-1.5 rounded-xl text-[11px] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              )}

              {selectedEdgeId && (
                <button
                  onClick={() => void deletePathEdge(selectedEdgeId)}
                  disabled={pathBusy}
                  className="bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  Delete Segment
                </button>
              )}
            </div>

            {/* Rejections have to surface here too: the standalone status toast
                is hidden while Path mode owns the top of the screen. */}
            {isPathToolActive && pathStatus && (
              <div
                className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold ${
                  pathStatus.tone === 'error'
                    ? 'bg-red-600/90 text-white'
                    : 'bg-primary-fg/10 text-primary-fg/90'
                }`}
              >
                {pathStatus.message}
              </div>
            )}
          </div>
        )}

        {/* Feedback for the last path action (snapped / saved / rejected) */}
        {pathStatus && !isPathToolActive && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`pointer-events-auto px-4 py-2 rounded-lg shadow-xl border text-xs font-bold flex items-center gap-2 ${
              pathStatus.tone === 'error'
                ? 'bg-red-700/95 border-red-400/60 text-white'
                : 'bg-primary/95 border-primary-dark text-primary-fg'
            }`}
          >
            <span>{pathStatus.message}</span>
            <button
              onClick={() => setPathStatus(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
              title="Dismiss"
            >
              ×
            </button>
          </div>
        )}

        {/* Delete feedback: an info banner the moment a delete is confirmed
            (clears itself once the request settles) or an error banner that
            stays up until dismissed — the optimistic removal rolled back by
            restoreFailedDeletions is otherwise invisible, so this is the only
            place a rejected delete becomes visible to the engineer. */}
        {deleteStatus && (
          <div
            role="status"
            aria-live="polite"
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`pointer-events-auto px-4 py-2 rounded-lg shadow-xl border text-xs font-bold flex items-center gap-2 ${
              deleteStatus.tone === 'error'
                ? 'bg-red-700/95 border-red-400/60 text-white'
                : 'bg-primary/95 border-primary-dark text-primary-fg'
            }`}
          >
            {deleteStatus.tone === 'info' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{deleteStatus.message}</span>
            {deleteStatus.tone === 'error' && (
              <button
                onClick={() => setDeleteStatus(null)}
                className="opacity-70 hover:opacity-100 cursor-pointer"
                title="Dismiss"
              >
                ×
              </button>
            )}
          </div>
        )}

        {/* A failed drag/field save (network error, server rejection) has no
            other visible trace — the optimistic change is already on screen,
            so without this the engineer has no way to know it didn't save. */}
        {saveStatus && (
          <div
            role="alert"
            aria-live="assertive"
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto px-4 py-2 rounded-lg shadow-xl border text-xs font-bold flex items-center gap-2 bg-red-700/95 border-red-400/60 text-white"
          >
            <span>{saveStatus.message}</span>
            <button
              onClick={() => setSaveStatus(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
              title="Dismiss"
            >
              ×
            </button>
          </div>
        )}

        {/* Automatic matching feedback after a plot create or identity
            change (plot_number/block_id/cemetery_id) — real backend
            auto_matched counts only, built by summarizeAutoMatchForEngineer.
            'info' (all linked, nothing to review) auto-dismisses; 'warning'
            (ambiguous/capacity conflicts, or nothing linked) stays until
            dismissed, since it names something the Engineer should look at. */}
        {matchStatus && (
          <div
            role="status"
            aria-live="polite"
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`pointer-events-auto px-4 py-2 rounded-lg shadow-xl border text-xs font-bold flex items-center gap-2 ${
              matchStatus.tone === 'warning'
                ? 'bg-amber-600/95 border-amber-400/60 text-white'
                : 'bg-primary/95 border-primary-dark text-primary-fg'
            }`}
          >
            <span>{matchStatus.message}</span>
            <button
              onClick={() => setMatchStatus(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
              title="Dismiss"
            >
              ×
            </button>
          </div>
        )}

        {/* Cemetery-switch feedback: info while its borders/blocks/pathways
            are loading, a dismissible error if that fetch fails — without
            this, a failed switch looked identical to a cemetery that
            genuinely has no border drawn yet. */}
        {cemeterySwitchStatus && (
          <div
            role="status"
            aria-live="polite"
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`pointer-events-auto px-4 py-2 rounded-lg shadow-xl border text-xs font-bold flex items-center gap-2 ${
              cemeterySwitchStatus.tone === 'error'
                ? 'bg-red-700/95 border-red-400/60 text-white'
                : 'bg-primary/95 border-primary-dark text-primary-fg'
            }`}
          >
            {cemeterySwitchStatus.tone === 'info' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{cemeterySwitchStatus.message}</span>
            {cemeterySwitchStatus.tone === 'error' && (
              <button
                onClick={() => setCemeterySwitchStatus(null)}
                className="opacity-70 hover:opacity-100 cursor-pointer"
                title="Dismiss"
              >
                ×
              </button>
            )}
          </div>
        )}

        {/* A walkway segment picked outside Path mode still needs a way to be
            removed — otherwise the only route to "disconnect these two nodes"
            would be switching tools. */}
        {selectedEdgeId && !isPathToolActive && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto bg-primary/95 border border-primary-dark text-primary-fg px-4 py-2 rounded-lg shadow-xl text-xs font-bold flex items-center gap-2"
          >
            <span>Walkway segment selected</span>
            <button
              onClick={() => void deletePathEdge(selectedEdgeId)}
              disabled={pathBusy}
              className="bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white px-3 py-1.5 rounded-xl text-[11px] transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              Delete Segment
            </button>
            <button
              onClick={() => setSelectedEdgeId(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
              title="Dismiss"
            >
              ×
            </button>
          </div>
        )}

        {/* Please add border node instruction box */}
        {needsBorderNode && (
          <div className="bg-primary/95 text-primary-fg px-4 py-2 rounded-lg shadow-xl border border-secondary/40 flex items-center gap-2.5 text-xs font-bold pointer-events-none">
            <span className="w-2.5 h-2.5 rounded-full bg-secondary animate-ping shrink-0" />
            <span>Please add border node to a location</span>
          </div>
        )}

        {cadImportError && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto bg-red-600 text-white text-xs font-bold px-4 py-2 rounded-lg shadow-xl border border-red-400/60"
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
        </>)}
        dataMenu={(
          <MapTransferControls
            cemeteryId={activeCemeteryId}
            blocks={plots.filter((plot) => plot.lot_type === 'block' && (plot.cemetery_id || DEFAULT_CEMETERY_ID) === activeCemeteryId).map((plot) => ({ id: plot.id, label: plot.name || plot.plot_number }))}
          />
        )}
        cemeteries={(<div className="bg-primary/95 backdrop-blur-md border border-primary-dark rounded-lg p-3 shadow-xl space-y-2 text-primary-fg">
            {/* Top Back Link */}
            <div className="flex items-center justify-between pb-2 border-b border-primary-fg/15 px-1">
              <button
                onClick={() => router.visit('/engineer')}
                className="text-xs font-bold text-secondary hover:text-secondary/80 flex items-center gap-1.5 transition-colors group/back cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 group-hover/back:-translate-x-1 transition-transform" />
                <span>All Cemeteries</span>
              </button>
              <span className="text-[10px] text-primary-fg/60 font-mono">
                {cemeteries.length} Total
              </span>
            </div>

            {/* Render all cemetery tabs */}
            <div className="no-scrollbar space-y-1.5 max-h-60 overflow-x-hidden overflow-y-auto pr-0.5">
              {cemeteries.map((cem) => {
                const isActive = cem.id === activeCemeteryId;
                return (
                  <div
                    key={cem.id}
                    onClick={() => {
                      const switchingCemetery = cem.id !== activeCemeteryId;
                      setActiveCemeteryId(cem.id);
                      setCemeteryName(cem.name);
                      setLocation(cem.location);
                      setPolygonCoords(cem.polygonCoords);
                      setGeojsonText(cem.geojsonText);
                      setNeedsBorderNode(cem.polygonCoords.length === 0);
                      if (map && cem.center) {
                        map.flyTo(cem.center, cem.zoom ?? DEFAULT_MAP_ZOOM, { duration: FLY_DURATION_SECONDS });
                      }
                      // Re-selecting the cemetery already active is a no-op —
                      // its data is already loaded and nothing is stale.
                      if (switchingCemetery) {
                        void loadCemeteryGisData(cem.id);
                      }
                    }}
                    className={`w-full text-foreground rounded-full px-4 py-2.5 text-xs font-bold font-body flex items-center justify-between shadow-sm border transition-all cursor-pointer ${
                      isActive
                        ? 'bg-primary text-primary-fg border-primary-dark'
                        : 'bg-card text-foreground border-border hover:bg-muted hover:border-primary/40'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className={`w-2.5 h-2.5 rounded-full ${isActive ? 'bg-secondary animate-pulse' : 'bg-muted-fg'} shrink-0`} />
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
                        className="p-1 text-muted-fg hover:text-primary hover:bg-primary/10 rounded-full transition-colors cursor-pointer"
                        title="Edit Cemetery Name"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {cem.id !== DEFAULT_CEMETERY_ID && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setCemeteryToDelete(cem);
                            setDeleteCemeteryConfirmWord('');
                            setShowDeleteCemeteryPrompt(true);
                          }}
                          className="p-1 text-muted-fg hover:text-destructive hover:bg-destructive/10 rounded-full transition-colors cursor-pointer"
                          title="Delete Cemetery"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Button: Add new cemetery map */}
            <button
              onClick={() => {
                setNewCemeteryNameInput('');
                setNewLocationInput('');
                setSelectedLocationCoords(null);
                setLocationSuggestions([]);
                setMiniMapZoom(DEFAULT_MAP_ZOOM);
                setShowAddModal(true);
              }}
              className="w-full text-primary-fg rounded-full px-4 py-2.5 text-xs font-bold font-body flex items-center justify-between shadow-sm border transition-all cursor-pointer border border-primary-fg/20 bg-primary-fg/5 hover:bg-primary-fg/10"
            >
              <span className="text-primary-fg font-bold pl-1">Add new cemetery map</span>
              <div className="w-6 h-6 rounded-full bg-secondary text-secondary-fg flex items-center justify-center shadow-xs shrink-0">
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              </div>
            </button>
        </div>)}
        layers={(<LayerManagementPanel
          visibility={ws.layerVisibility}
          onToggleLayer={ws.toggleLayer}
          toolVisibility={ws.toolVisibility}
          onToggleTool={ws.toggleTool}
          layerLockState={ws.layerLockState}
          onLockLayer={ws.lockLayer}
          onUnlockLayer={ws.unlockLayer}
          onShowAll={ws.showAllLayers}
          onHideAll={ws.hideAllLayers}
          onReset={ws.resetLayers}
        />)}
        images={(<ReferenceImagesPanel
          images={referenceImages}
          selectedId={selectedRefImageId}
          onSelect={setSelectedRefImageId}
          onUpdate={handleUpdateReferenceImage}
          onDelete={handleDeleteReferenceImage}
          onUpload={handleUploadReferenceImage}
          isUploading={isUploadingRefImage}
        />)}
        imageCount={referenceImages.length}
        inspector={selectedPlots.length > 0 && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="w-full bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-xl p-4 flex flex-col space-y-3.5 text-foreground transition-all duration-200"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
                <h3 className="font-display font-bold text-sm text-foreground">
                  Selection ({selectedPlots.length} items)
                </h3>
              </div>
              <button
                onClick={() => setSelectedPlots([])}
                className="p-1 rounded-lg hover:bg-muted text-muted-fg hover:text-foreground cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-muted-fg max-h-32 overflow-y-auto space-y-1.5 pr-1">
              <p className="font-semibold text-foreground">Selected Lots:</p>
              <div className="flex flex-wrap gap-1.5">
                {selectedPlots.map((p) => (
                  <span key={p.id} className="bg-muted text-foreground px-2 py-0.5 rounded text-[10px] font-mono font-bold border border-border">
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
                className="w-full bg-muted hover:bg-border text-foreground font-semibold py-2 rounded-xl text-xs transition-colors cursor-pointer"
              >
                Clear Selection
              </button>
            </div>
          </div>
        )}
        map={(<><MapCursorOverlay map={map} /><MapContainer
          center={DEFAULT_MAP_CENTER}
          zoom={DEFAULT_MAP_ZOOM}
          maxZoom={24}
          minZoom={DEFAULT_MAP_ZOOM}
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
          <ZoomControl position="bottomleft" />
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
                () => plots.filter((p) => {
                  if ((p.cemetery_id || DEFAULT_CEMETERY_ID) !== activeCemeteryId) return false;
                  // Exclude plots from hidden layers so marquee can't select them
                  if (p.lot_type === 'path' || p.lot_type === 'entrance') {
                    if (!ws.layerVisibility.pathing || !ws.layerVisibility.pathSub.nodes) return false;
                  } else if (p.lot_type === 'border') {
                    if (!ws.layerVisibility.polygon || !ws.layerVisibility.polygonSub.borderNodes) return false;
                  } else {
                    if (!ws.layerVisibility.plots) return false;
                    const view = p.lot_view ?? p.lot_type;
                    if (view === 'single' && !ws.layerVisibility.plotSub.single) return false;
                    if (view === 'apartment' && !ws.layerVisibility.plotSub.apartment) return false;
                    if (view === 'ground' && !ws.layerVisibility.plotSub.ground) return false;
                    if (p.lot_type === 'block' && !ws.layerVisibility.polygonSub.block) return false;
                  }
                  return true;
                }),
                [plots, activeCemeteryId, ws.layerVisibility]
              )}
              ignoreMapClickRef={ignoreMapClickRef}
              onPlotsSelected={useCallback((hits: Plot[], isAppend?: boolean) => {
                // A locked layer is not selectable, whatever caught the click.
                // Delete, rotate, duplicate and drag all refuse a locked layer
                // individually; letting one into the selection produced a
                // marquee that looked like it had grabbed something it then
                // silently ignored. Filter on the way in instead, so the
                // overlay's "everything selected is locked" state is honest.
                const selected = hits.filter((p) => !ws.isLayerLocked[lotTypeToLayer(p.lot_type)]);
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
              }, [ws.isLayerLocked])}
              onBlockMouseMove={useCallback((latlng: L.LatLng) => {
                setDrawingMouseLatLng(latlng);
              }, [])}
              onPathCursorMove={useCallback((latlng: L.LatLng) => {
                if (!isPathToolActive) return;
                if (pathMode === 'insert') {
                  updateInsertPreview(latlng);
                  return;
                }
                if (pathMode === 'draw') setPathDraftCursor([latlng.lat, latlng.lng]);
              }, [isPathToolActive, pathMode, updateInsertPreview])}
            />

          {(() => {
            if (selectedPlots.length > 1) {
              return (
                <MultiSelectOverlay
                  plots={selectedPlots.filter((p) => p.lot_type !== 'block')}
                  map={map}
                  zoomLevel={zoomLevel}
ignoreMapClickRef={ignoreMapClickRef}
                   onDelete={() => removeMultiplePlots(selectedPlots)}
                   onUpdate={handleUpdateSelection}
                   editorDragRef={editorDragRef}
                   dragUndoSnapshotRef={dragUndoSnapshotTakenRef}
                   lockedPlotIds={new Set(selectedPlots.filter((p) => ws.isLayerLocked[lotTypeToLayer(p.lot_type)]).map((p) => p.id))}
                 />
              );
            }
            const activeOverlays = (selectedPlots.length > 0 ? selectedPlots : (selectedPlot ? [selectedPlot] : [])).filter((p) => p.lot_type !== 'block');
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
                locked={ws.isLayerLocked[lotTypeToLayer(p.lot_type)]}
                activeGisTool={activeGisTool}
                editorDragRef={editorDragRef}
                dragUndoSnapshotRef={dragUndoSnapshotTakenRef}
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

          {/* Master Perimeter Polygon Overlay (Clustered per distinct border group) — rendered in a low z-index pane so plots/nodes always sit in front of the boundary */}
          {ws.shouldRender.polygon && (
            <Pane name="boundary-pane" style={{ zIndex: 350 }}>
            {(() => {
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

            // Border perimeter adjacency is re-derived from placement order on
            // every render, never read from `connections`. Border-to-border
            // edges are deliberately never persisted (`splitConnections` drops
            // them), so the collaboration poll replaces `connections` with
            // server rows that cannot contain them. Reading the ring from
            // `connections` made the whole perimeter blink off on every poll
            // tick while the border-node markers stayed put — the exact
            // "green layout disappears and reappears" report.
            const orderedBorders = sortBorderPlotsByPlacement(borderPlots);
            const visited = new Set<string>();
            const clusters: Plot[][] = [];
            const adj = new Map<string, string[]>();
            orderedBorders.forEach(b => adj.set(b.id, []));
            if (orderedBorders.length >= 2) {
              for (let i = 0; i < orderedBorders.length; i++) {
                const curr = orderedBorders[i];
                const next = orderedBorders[(i + 1) % orderedBorders.length];
                adj.get(curr.id)!.push(next.id);
                adj.get(next.id)!.push(curr.id);
              }
            }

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
            </Pane>
          )}

          {/* Walkway network — the routing edges A* actually traverses, drawn as
              continuous chains so a multi-node pathway reads as one walkway.

              Stroke width comes from the walkway's real width at the current
              zoom (lib/pathNetwork), so a path is never a thick screen-width
              stroke at one zoom and an invisible hairline at the next. */}
          {ws.shouldRender.pathing && ws.layerVisibility.pathSub.connections && (
            <Pane name="connections-pane" style={{ zIndex: 380 }}>
              {/* Invisible, wider hit target per segment, so a 2 px line stays
                  easy to pick in Select mode. It is deliberately inert
                  everywhere else — see walkwayLinesAreInteractive. */}
              {pathSegments.map((segment) => (
                <Polyline
                  key={`walkway-hit-${segment.edge.id}`}
                  interactive={walkwayLinesAreInteractive}
                  className="walkway-hit-target"
                  positions={[
                    [segment.from.lat, segment.from.lng],
                    [segment.to.lat, segment.to.lng],
                  ]}
                  pathOptions={{
                    color: '#0f766e',
                    weight: PATHWAY_HIT_TOLERANCE_PX,
                    opacity: 0,
                  }}
                  eventHandlers={{
                    click: () => {
                      if (!walkwayLinesAreInteractive) return;
                      ignoreMapClickRef.current = true;
                      setPlotContextMenu(null);
                      clickPathSegment(segment.edge.id);
                    },
                  }}
                />
              ))}

              {walkwayRuns.map((run, index) => (
                <Polyline
                  key={`walkway-${index}`}
                  interactive={false}
                  positions={run}
                  pathOptions={{
                    color: '#14b8a6',
                    weight: walkwayWeightPx(walkwayLat, zoomLevel),
                    opacity: 0.9,
                    lineCap: 'round',
                    lineJoin: 'round',
                  }}
                />
              ))}

              {/* Edges incident to the node being connected from, so the pending
                  connection reads as "this node, waiting for its partner". */}
              {connectFromId &&
                pathSegments
                  .filter((s) => s.edge.fromId === connectFromId || s.edge.toId === connectFromId)
                  .map((segment) => (
                    <Polyline
                      key={`walkway-pending-${segment.edge.id}`}
                      interactive={false}
                      positions={[
                        [segment.from.lat, segment.from.lng],
                        [segment.to.lat, segment.to.lng],
                      ]}
                      pathOptions={{
                        color: '#f59e0b',
                        weight: walkwayWeightPx(walkwayLat, zoomLevel, true),
                        opacity: 0.9,
                        dashArray: '6, 6',
                        lineCap: 'round',
                      }}
                    />
                  ))}

              {/* The single edge the engineer picked, ready to be deleted. */}
              {selectedEdgeId &&
                pathSegments
                  .filter((s) => s.edge.id === selectedEdgeId)
                  .map((segment) => (
                    <Polyline
                      key={`walkway-selected-edge-${segment.edge.id}`}
                      interactive={false}
                      positions={[
                        [segment.from.lat, segment.from.lng],
                        [segment.to.lat, segment.to.lng],
                      ]}
                      pathOptions={{
                        color: '#ef4444',
                        weight: walkwayWeightPx(walkwayLat, zoomLevel, true),
                        opacity: 0.95,
                        lineCap: 'round',
                      }}
                    />
                  ))}

              {/* The chain the engineer has selected. */}
              {selectedWalkwayRuns.map((run, index) => (
                <Polyline
                  key={`walkway-selected-${index}`}
                  interactive={false}
                  positions={run}
                  pathOptions={{
                    color: '#3b82f6',
                    weight: walkwayWeightPx(walkwayLat, zoomLevel, true),
                    opacity: 0.85,
                    lineCap: 'round',
                  }}
                />
              ))}

              {/* Lot adjacency — not walkable, so drawn faintly and dashed. */}
              {adjacencyEdges.map((conn) => {
                const fromPlot = plots.find((p) => p.id === conn.fromId);
                const toPlot = plots.find((p) => p.id === conn.toId);
                if (!fromPlot || !toPlot) return null;
                if (fromPlot.lot_type === 'border' && toPlot.lot_type === 'border') return null;
                return (
                  <Polyline
                    key={conn.id}
                    interactive={false}
                    positions={[
                      [fromPlot.lat || FALLBACK_PLOT_LAT, fromPlot.lng || FALLBACK_PLOT_LNG],
                      [toPlot.lat || FALLBACK_PLOT_LAT, toPlot.lng || FALLBACK_PLOT_LNG],
                    ]}
                    pathOptions={{
                      color: '#94a3b8',
                      weight: 1.5,
                      dashArray: '3, 6',
                      opacity: 0.5,
                    }}
                  />
                );
              })}
            </Pane>
          )}

          {/* Pathway being drawn: live preview so the engineer always sees what
              they are about to save. Point markers use the same zoom-aware sizes
              a saved node would get, so nothing jumps when the pathway commits. */}
          {isPathToolActive && pathDraft.length > 0 && (
            <Pane name="path-draft-pane" style={{ zIndex: 460 }}>
              <Polyline
                positions={
                  pathDraftCursor
                    ? [...pathDraft.map((p) => [p.lat, p.lng] as [number, number]), pathDraftCursor]
                    : pathDraft.map((p) => [p.lat, p.lng] as [number, number])
                }
                pathOptions={{
                  color: '#0d9488',
                  weight: walkwayWeightPx(walkwayLat, zoomLevel, true),
                  dashArray: '8, 6',
                  opacity: 0.95,
                }}
                interactive={false}
              />
              {pathDraft.map((point, index) => (
                <CircleMarker
                  key={`path-draft-${index}`}
                  center={[point.lat, point.lng]}
                  radius={
                    (point.nodeId
                      ? nodeHandleDiameterPx(point.lat, zoomLevel)
                      : nodeDiameterPx(point.lat, zoomLevel)) / 2
                  }
                  pathOptions={{
                    color: '#0f766e',
                    weight: 2,
                    fillColor: point.nodeId ? '#f59e0b' : '#5eead4',
                    fillOpacity: 0.95,
                  }}
                  interactive={false}
                />
              ))}
            </Pane>
          )}

          {/* Insert-mode ghost: the "Insert Node Here" offer, drawn at the exact
              point on the segment the cursor is over — not at the cursor. */}
          {isPathToolActive && pathMode === 'insert' && insertPreview && (
            <Pane name="path-insert-preview-pane" style={{ zIndex: 465 }}>
              <CircleMarker
                center={insertPreview.point}
                radius={nodeHandleDiameterPx(insertPreview.point[0], zoomLevel) / 2}
                pathOptions={{
                  color: '#f59e0b',
                  weight: 3,
                  dashArray: '4, 3',
                  fillColor: '#fde68a',
                  fillOpacity: 0.7,
                }}
                interactive={false}
              />
              <Marker
                position={insertPreview.point}
                interactive={false}
                icon={L.divIcon({
                  className: 'custom-path-insert-hint',
                  html: `<div style="transform: translateY(-100%); margin-bottom: 6px; white-space: nowrap; background: #0f172a; color: #fde68a; border: 1px solid #f59e0b; border-radius: 9999px; padding: 3px 10px; font-size: 11px; font-weight: 700; box-shadow: 0 2px 8px rgba(0,0,0,0.35);">Insert Node Here</div>`,
                  iconSize: [0, 0],
                  iconAnchor: [0, 0],
                })}
              />
            </Pane>
          )}

          {/* Individual Plot Markers */}
          {(() => {
            return visibleSortedPlots
              .map((plot) => {
              // Blocks: always render as Polygon (guaranteed polygon_vertices by finishBlockPolygon)
              if (plot.lot_type === 'block') {
                if (!plot.polygon_vertices || plot.polygon_vertices.length < 3) {
                  console.warn(`[Block] Skipping block ${plot.id} — missing polygon_vertices`);
                  return null;
                }
                const blockColor = plot.color || '#facc15';
                const isPolygonLocked = ws.isLayerLocked.polygon;
                const isSelected = selectedPlots.some((p) => p.id === plot.id) || selectedPlot?.id === plot.id;
                const vertices = plot.polygon_vertices;
                return (
                  <React.Fragment key={plot.id}>
                    <Polygon
                      positions={vertices}
                      pathOptions={{
                        color: isSelected ? '#3b82f6' : blockColor,
                        weight: isSelected ? 3 : 2.5,
                        dashArray: isSelected ? undefined : '6, 4',
                        fillColor: blockColor,
                        fillOpacity: isSelected ? 0.2 : 0.12,
                      }}
                      interactive={!isPolygonLocked}
                      eventHandlers={{
                        mousedown: (e) => {
                          if (isPolygonLocked || !map) return;
                          // Don't start whole-block drag if clicking near an edge (vertex insertion)
                          const clickLatLng: [number, number] = [e.latlng.lat, e.latlng.lng];
                          let nearEdge = false;
                          for (let i = 0; i < vertices.length; i++) {
                            const a = vertices[i];
                            const b = vertices[(i + 1) % vertices.length];
                            if (distanceToSegment(clickLatLng, a, b) < 0.00005) {
                              nearEdge = true;
                              break;
                            }
                          }
                          if (nearEdge) return;
                          // Only start drag when block is selected
                          if (!isSelected) return;
                          blockDragRef.current = {
                            blockId: plot.id,
                            startLatLng: e.latlng,
                            startClientPt: map.latLngToContainerPoint(e.latlng),
                            preDragVertices: vertices.map((v) => [...v] as [number, number]),
                          };
                          blockDragDidDragRef.current = false;
                          const onMove = (ev: L.LeafletMouseEvent) => {
                            if (!blockDragRef.current || blockDragRef.current.blockId !== plot.id) return;
                            const dLat = ev.latlng.lat - blockDragRef.current.startLatLng.lat;
                            const dLng = ev.latlng.lng - blockDragRef.current.startLatLng.lng;
                            // Only treat as a real drag once mouse has moved past 5px threshold
                            if (!blockDragDidDragRef.current) {
                              const curPt = map.latLngToContainerPoint(ev.latlng);
                              const dx = curPt.x - blockDragRef.current.startClientPt.x;
                              const dy = curPt.y - blockDragRef.current.startClientPt.y;
                              if (dx * dx + dy * dy > 25) {
                                blockDragDidDragRef.current = true;
                                // The drag is real now, and this is still the last
                                // frame before the vertices move — snapshot here so
                                // the whole block move is one undo step (mousedown
                                // that never drags must not push a dead frame).
                                saveToUndoStack();
                              } else {
                                return;
                              }
                            }
                            const newVerts = blockDragRef.current.preDragVertices.map(
                              ([vLat, vLng]) => [vLat + dLat, vLng + dLng] as [number, number]
                            );
                            const c = computeCentroid(newVerts);
                            scheduleSetPlots((prev) => prev.map((p) => p.id === plot.id ? { ...p, polygon_vertices: newVerts, lat: c[0], lng: c[1] } : p));
                          };
                          const onUp = () => {
                            map.off('mousemove', onMove);
                            map.off('mouseup', onUp);
                            const flushed = flushScheduledSetPlots();
                            if (!blockDragRef.current || blockDragRef.current.blockId !== plot.id) return;
                            if (blockDragDidDragRef.current) {
                              // `plots` here is the closure captured at mousedown, before
                              // the drag moved anything — stale whenever the per-frame RAF
                              // already applied and cleared the pending update (any pause,
                              // even one frame, between the last mousemove and mouseup).
                              // `plotsRef.current` is kept live by a separate effect and
                              // always reflects the latest geometry.
                              const finalPlots = flushed ?? plotsRef.current;
                              const updated = finalPlots.find((p) => p.id === plot.id);
                              if (updated?.polygon_vertices) {
                                const err = validateBlockMutation(updated.polygon_vertices, finalPlots, activeCemeteryId, polygonCoords, plot.id);
                                if (err) {
                                  const orig = blockDragRef.current.preDragVertices;
                                  const origC = computeCentroid(orig);
                                  setPlots((prev) => prev.map((p) => p.id === plot.id ? { ...p, polygon_vertices: orig, lat: origC[0], lng: origC[1] } : p));
                                  updatePlotField(plot.id, { polygon_vertices: orig, lat: origC[0], lng: origC[1] });
                                  alert(err);
                                } else {
                                  const c = computeCentroid(updated.polygon_vertices);
                                  const preDragVertices = blockDragRef.current.preDragVertices;
                                  const preDragCentroid = computeCentroid(preDragVertices);
                                  updatePlotField(
                                    plot.id,
                                    { polygon_vertices: updated.polygon_vertices, lat: c[0], lng: c[1] },
                                    { polygon_vertices: preDragVertices, lat: preDragCentroid[0], lng: preDragCentroid[1] },
                                  );
                                  const moved = finalPlots.map((p) => p.id === plot.id ? { ...p, polygon_vertices: updated.polygon_vertices, lat: c[0], lng: c[1] } : p);
                                  const synced = syncBlockMembership(moved, activeCemeteryId);
                                  setPlots(synced.plots);
                                  persistSectionChanges(synced.sectionChanges);
                                }
                              }
                            }
                            blockDragRef.current = null;
                          };
                          map.on('mousemove', onMove);
                          map.on('mouseup', onUp);
                        },
                        click: (e) => {
                          if (isPolygonLocked) return;
                          // Suppress click if a whole-block drag just finished
                          if (blockDragDidDragRef.current) {
                            blockDragDidDragRef.current = false;
                            return;
                          }
                          L.DomEvent.stop(e.originalEvent);
                          if (!map) return;
                          // Work entirely in screen-pixel space so thresholds scale with zoom.
                          const clickPt = map.latLngToContainerPoint(e.latlng);
                          const vertexPts = vertices.map((v) => map.latLngToContainerPoint(L.latLng(v[0], v[1])));
                          // 1. If click is within 12 px of an existing vertex, select it and bail out.
                          //    (Leaflet's L.Draggable intercepts events on draggable markers, so
                          //    selection must be handled here in the polygon click handler.)
                          for (let i = 0; i < vertexPts.length; i++) {
                            if (clickPt.distanceTo(vertexPts[i]) < 12) {
                              selectVertex({ blockId: plot.id, vertexIdx: i });
                              return;
                            }
                          }
                          // Clear vertex selection when clicking a different block
                          if (selectedVertexRef.current && selectedVertexRef.current.blockId !== plot.id) {
                            selectVertex(null);
                          }
                          // 2. If click is within 10 px of an edge, insert a vertex there.
                          let closestEdgeIdx = -1;
                          let closestPixelDist = Infinity;
                          for (let i = 0; i < vertexPts.length; i++) {
                            const a = vertexPts[i];
                            const b = vertexPts[(i + 1) % vertexPts.length];
                            const dist = pixelDistanceToSegment(clickPt, a, b);
                            if (dist < closestPixelDist) {
                              closestPixelDist = dist;
                              closestEdgeIdx = i;
                            }
                          }
                          if (closestEdgeIdx >= 0 && closestPixelDist > 0 && closestPixelDist < 10) {
                            ignoreMapClickRef.current = true;
                            const clickLatLng: [number, number] = [e.latlng.lat, e.latlng.lng];
                            const newVertices = [...vertices];
                            newVertices.splice(closestEdgeIdx + 1, 0, clickLatLng);
                            const insertErr = validateBlockMutation(newVertices, plots, activeCemeteryId, polygonCoords, plot.id);
                            if (insertErr) {
                              alert(insertErr);
                              return;
                            }
                            const newCentroid = computeCentroid(newVertices);
                            saveToUndoStack();
                            setPlots((prev) => prev.map((p) => p.id === plot.id ? { ...p, polygon_vertices: newVertices, lat: newCentroid[0], lng: newCentroid[1] } : p));
                            updatePlotField(plot.id, { polygon_vertices: newVertices, lat: newCentroid[0], lng: newCentroid[1] });
                            return;
                          }
                          // 3. Interior click — select the block, no vertex inserted.
                          ignoreMapClickRef.current = true;
                          setSelectedPlot(plot);
                          setSelectedPlots([]);
                        },
                        contextmenu: (e) => {
                          if (isPolygonLocked) return;
                          L.DomEvent.stop(e.originalEvent);
                          setSelectedPlot(plot);
                          setPlotContextMenu({
                            x: (e.originalEvent as MouseEvent).clientX,
                            y: (e.originalEvent as MouseEvent).clientY,
                            plotId: plot.id,
                          });
                        },
                      }}
                    />
                    {/* Block label at centroid */}
                    <Marker
                      position={vertices.reduce(
                        (acc, v) => [acc[0] + v[0] / vertices.length, acc[1] + v[1] / vertices.length],
                        [0, 0] as [number, number]
                      )}
                      icon={L.divIcon({
                        className: 'custom-block-label',
                        html: `<div style="font-weight: 900; font-size: 13px; color: #9ca3af; text-transform: uppercase; letter-spacing: 0.08em; text-align: center; pointer-events: none; white-space: nowrap; text-shadow: 0 1px 3px rgba(0,0,0,0.3);">${escapeHtml(plot.plot_number || 'Block')}</div>`,
                        iconSize: [80, 20],
                        iconAnchor: [40, 10],
                      })}
                      interactive={false}
                    />
                    {/* Vertex handles when selected — click to select, right-click or Delete to remove */}
                    {isSelected && !isPolygonLocked && vertices.map((v, idx) => {
                      const isVertexSelected = selectedVertex?.blockId === plot.id && selectedVertex?.vertexIdx === idx;
                      const vertexIconKey = `${idx}|${isVertexSelected}`;
                      let vertexIcon = vertexIconCacheRef.current.get(vertexIconKey);
                      if (!vertexIcon) {
                        vertexIcon = L.divIcon({
                          className: 'block-vertex-handle',
                          html: isVertexSelected
                            ? `<div style="width: 14px; height: 14px; background: #ef4444; border: 3px solid white; border-radius: 50%; cursor: move; box-shadow: 0 0 0 2px #ef4444, 0 2px 6px rgba(0,0,0,0.4);" title="Vertex ${idx + 1} — selected, press Delete to remove"></div>`
                            : `<div style="width: 12px; height: 12px; background: #3b82f6; border: 2px solid white; border-radius: 50%; cursor: move; box-shadow: 0 1px 4px rgba(0,0,0,0.3);" title="Vertex ${idx + 1} — click to select, right-click to delete"></div>`,
                          iconSize: isVertexSelected ? [14, 14] : [12, 12],
                          iconAnchor: isVertexSelected ? [7, 7] : [6, 6],
                        });
                        vertexIconCacheRef.current.set(vertexIconKey, vertexIcon);
                      }
                      return (
                      <Marker
                        key={`${plot.id}-vertex-${idx}`}
                        position={v}
                        draggable={true}
                        icon={vertexIcon}
                        eventHandlers={{
                          drag: (e) => {
                            // Save original vertices on first drag event for potential revert
                            if (!blockPreDragVerticesRef.current.has(plot.id)) {
                              blockPreDragVerticesRef.current.set(plot.id, vertices.map((v) => [...v] as [number, number]));
                              // First frame of this vertex drag, still pre-move: one
                              // snapshot for the whole drag, not one per drag event.
                              saveToUndoStack();
                            }
                            const pos = e.target.getLatLng();
                            const newVerts = [...vertices];
                            newVerts[idx] = [pos.lat, pos.lng];
                            scheduleSetPlots((prev) => prev.map((p) => p.id === plot.id ? { ...p, polygon_vertices: newVerts, lat: computeCentroid(newVerts)[0], lng: computeCentroid(newVerts)[1] } : p));
                          },
                          dragend: () => {
                            const flushed = flushScheduledSetPlots();
                            // See the whole-block drag's onUp above: `plots` is the
                            // mousedown-time closure and goes stale once the per-frame
                            // RAF already applied and cleared the pending update.
                            const finalPlots = flushed ?? plotsRef.current;
                            const updated = finalPlots.find((p) => p.id === plot.id);
                            if (updated?.polygon_vertices) {
                              const err = validateBlockMutation(updated.polygon_vertices, finalPlots, activeCemeteryId, polygonCoords, plot.id);
                              if (err) {
                                // Revert to pre-drag vertices
                                const original = blockPreDragVerticesRef.current.get(plot.id);
                                if (original) {
                                  const origCentroid = computeCentroid(original);
                                  setPlots((prev) => prev.map((p) => p.id === plot.id ? { ...p, polygon_vertices: original, lat: origCentroid[0], lng: origCentroid[1] } : p));
                                  updatePlotField(plot.id, { polygon_vertices: original, lat: origCentroid[0], lng: origCentroid[1] });
                                }
                                blockPreDragVerticesRef.current.delete(plot.id);
                                alert(err);
                                return;
                              }
                              const centroid = computeCentroid(updated.polygon_vertices);
                              const preDragVertices = blockPreDragVerticesRef.current.get(plot.id);
                              updatePlotField(
                                plot.id,
                                { polygon_vertices: updated.polygon_vertices, lat: centroid[0], lng: centroid[1] },
                                preDragVertices
                                  ? { polygon_vertices: preDragVertices, lat: computeCentroid(preDragVertices)[0], lng: computeCentroid(preDragVertices)[1] }
                                  : undefined,
                              );
                              const moved = finalPlots.map((p) => p.id === plot.id ? { ...p, polygon_vertices: updated.polygon_vertices, lat: centroid[0], lng: centroid[1] } : p);
                              const synced = syncBlockMembership(moved, activeCemeteryId);
                              setPlots(synced.plots);
                              persistSectionChanges(synced.sectionChanges);
                            }
                            blockPreDragVerticesRef.current.delete(plot.id);
                          },
                          contextmenu: (e) => {
                            L.DomEvent.stop(e.originalEvent);
                            if (vertices.length > 3) {
                              ignoreMapClickRef.current = true;
                              deleteBlockVertexByIdx(plot.id, idx);
                            }
                          },
                        }}
                      />
                      );
                    })}
                  </React.Fragment>
                );
              }
              // All other plots: render as Marker
              return (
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
                  selectedPlots.some((p) => p.id === plot.id) || selectedPlot?.id === plot.id,
                  zoomLevel,
                  firstPathPlotId === plot.id,
                  showAvailable,
                  showOccupied
                )}
                draggable={(!isShiftPressed || selectedPlots.some((p) => p.id === plot.id)) && !ws.isLayerLocked[lotTypeToLayer(plot.lot_type)]}
              eventHandlers={{
                add: (e) => {
                  (e.target as any).plotId = plot.id;
                },
                dragstart: (e) => {
                  if (ws.isLayerLocked[lotTypeToLayer(plot.lot_type)]) return;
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

                  // A walkway node must never come to rest on top of another one:
                  // two coincident vertices are a duplicate the engineer did not
                  // ask for, and every edge to them would be a zero-length
                  // segment A* cannot route through.
                  if (allowMove && !primaryIsBorder && (plot.lot_type === 'path' || plot.lot_type === 'entrance')) {
                    const collides = snapToExistingNode(
                      proposed,
                      pathVertices.filter((v) => v.id !== plot.id),
                      PATH_NODE_SNAP_METERS,
                    );
                    if (collides) allowMove = false;
                  }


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
                    scheduleSetPlots((prev) =>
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
                  cancelScheduledSetPlots();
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

                  // Deterministic final positions computed from the pre-drag snapshot
                  // plus the drop delta. Never populate this via side effects inside a
                  // setPlots updater — React defers updaters, which left this map empty
                  // at save time and silently skipped the server persistence.
                  const finalPositionsMap = new Map<string, { lat: number; lng: number }>();
                  // Snapshotted now, not read again from the ref inside the
                  // catch below — a new drag started before this one's save
                  // settles would have already overwritten the ref.
                  const preDragPositionsForSave = { ...dragStartPlotsPositionsRef.current };
                  Object.entries(dragStartPlotsPositionsRef.current).forEach(([pid, initial]) => {
                    finalPositionsMap.set(pid, { lat: initial.lat + deltaLat, lng: initial.lng + deltaLng });
                  });

                  // Re-derive block membership and section from the drop position.
                  // A lot dropped into a block adopts that block's name as its
                  // section; dropped out of every block it falls back to the
                  // lot-type default. Same rule a block drawn *around* existing
                  // lots follows, which is why both go through this one helper.
                  const moved = plots.map((p) => {
                    const coords = finalPositionsMap.get(p.id);
                    return coords ? { ...p, lat: coords.lat, lng: coords.lng } : p;
                  });
                  const synced = syncBlockMembership(moved, activeCemeteryId);
                  setPlots(synced.plots);
                  const sectionById = new Map(synced.sectionChanges.map((c) => [c.plotId, c.section]));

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

                  // These writes bypass updatePlotField, so flag the moved plots
                  // here: a collaboration poll landing between this dragend and
                  // the responses would otherwise merge the server's older
                  // coordinates straight back over the drop.
                  activeSelection.forEach((p) => markDirty(p.id));

                  try {
                    // One bulk write for the whole gesture. A PUT per selected
                    // marker turned a twenty-marker multi-select drag into
                    // twenty of the 240 writes the API limiter allows per
                    // minute, so a few drags could throttle the workspace.
                    const movedMarkers: Array<{ marker: Plot; coords: { lat: number; lng: number } }> = [];
                    const movedPlots: Array<{ id: string; lat: number; lng: number }> = [];

                    activeSelection.forEach((p) => {
                      const coords = finalPositionsMap.get(p.id);
                      if (!coords) return;
                      // For temp plots, resolve the real server ID if the background save already completed.
                      const realId = tempIdSwapRef.current.get(p.id);
                      const serverId = realId || p.id;
                      if (!realId && p.id.startsWith('plot-new-')) return;
                      if (isGisMarker(p.lot_type)) {
                        movedMarkers.push({ marker: { ...p, id: serverId }, coords });
                        return;
                      }
                      movedPlots.push({ id: serverId, lat: coords.lat, lng: coords.lng });
                    });

                    // GIS markers persist in border_nodes / path_nodes, not plots.
                    if (movedMarkers.length > 0) {
                      await Promise.all(
                        movedMarkers.map(({ marker, coords }) =>
                          updateGisMarker(marker, { lat: coords.lat, lng: coords.lng })
                        )
                      );
                    }

                    if (movedPlots.length > 0) {
                      const bulkRes = await window.axios.put('/api/plots/bulk', { plots: movedPlots });
                      // A multi-select drag can shift lots across a block boundary,
                      // which re-derives block_id server-side (BlockAssignment) —
                      // report real matching feedback the same as a single-plot move.
                      const matchSummary = summarizeAutoMatchForEngineer(bulkRes.data?.auto_matched as AutoMatchResult[] | undefined);
                      if (matchSummary) {
                        setMatchStatus(matchSummary);
                      }
                    }

                    // Write the sections after the coordinates, so a rejected
                    // coordinate write never leaves a lot named after a block it
                    // is not sitting in.
                    if (sectionById.size > 0) {
                      setSelectedPlots((prev) => prev.map((pl) => (sectionById.has(pl.id) ? { ...pl, section: sectionById.get(pl.id)! } : pl)));
                      setSelectedPlot((p) => (p && sectionById.has(p.id) ? { ...p, section: sectionById.get(p.id)! } : p));
                      try {
                        const sectionUpdates = Array.from(sectionById).map(([pid, section]) => ({
                          id: tempIdSwapRef.current.get(pid) || pid,
                          section,
                        }));
                        await window.axios.put('/api/plots/bulk', { plots: sectionUpdates });
                      } catch (err: any) {
                        console.error('Failed to update plot sections after drag:', err?.response?.data || err);
                      }
                    }
                  } catch (err: any) {
                    console.error('Failed to update plot positions after drag:', err?.response?.data || err);
                    setPlots((prev) => revertUnconfirmedPositions(prev, finalPositionsMap, preDragPositionsForSave));
                    setSelectedPlots((prev) => revertUnconfirmedPositions(prev, finalPositionsMap, preDragPositionsForSave));
                    setSelectedPlot((p) => (p ? revertUnconfirmedPositions([p], finalPositionsMap, preDragPositionsForSave)[0] : p));
                    setSaveStatus({ message: apiErrorMessage(err, 'Could not save the new position — it has been reverted. Try again.') });
                  } finally {
                    // `finally`, not a trailing line: the section pass and the
                    // coordinate pass both sit between `markDirty` and here, and
                    // anything thrown in between — including the local block /
                    // section computation, which the inner catches do not cover —
                    // would otherwise strand these ids as permanently dirty and
                    // invisible to every later collaboration poll.
                    activeSelection.forEach((p) => markClean(p.id));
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
                  const isWalkwayNode = plot.lot_type === 'path' || plot.lot_type === 'entrance';

                  // Path tool, Connect sub-mode: clicking a node is the
                  // "connect these two" gesture, not a selection.
                  if (isWalkwayNode && isPathToolActive && pathMode === 'connect') {
                    ignoreMapClickRef.current = true;
                    void clickPathNodeToConnect(plot.id);
                    return;
                  }

                  // Path tool, Insert sub-mode: a node click has nothing to
                  // insert — swallow it so it cannot also select the node.
                  if (isWalkwayNode && isPathToolActive && pathMode === 'insert') {
                    ignoreMapClickRef.current = true;
                    return;
                  }

                  if (connectingNodeId) {
                    handlePlotClickForConnection(plot.id);
                    return;
                  }
                  setPlotContextMenu(null);
                  ignoreMapClickRef.current = true;
                  if (isDraggingRef.current) return;
                  const originalEvent = (e as any).originalEvent as MouseEvent | undefined;
                  const shiftDown = isShiftPressed || Boolean(originalEvent?.shiftKey);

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
          );
        });
        })()}

        {/* Block polygon drawing preview — vertices + edges + mouse preview */}
        {drawingVertices.length > 0 && (
          <>
            <Polyline
              positions={drawingVertices.map(([lat, lng]) => L.latLng(lat, lng))}
              pathOptions={{ color: '#facc15', weight: 2.5, dashArray: '6, 4' }}
              interactive={false}
            />
            {drawingVertices.length >= 3 && (
              <Polyline
                positions={[L.latLng(drawingVertices[drawingVertices.length - 1][0], drawingVertices[drawingVertices.length - 1][1]), L.latLng(drawingVertices[0][0], drawingVertices[0][1])]}
                pathOptions={{ color: '#facc15', weight: 1.5, dashArray: '4, 6', opacity: 0.5 }}
                interactive={false}
              />
            )}
            {drawingMouseLatLng && drawingVertices.length > 0 && (
              <Polyline
                positions={[L.latLng(drawingVertices[drawingVertices.length - 1][0], drawingVertices[drawingVertices.length - 1][1]), drawingMouseLatLng]}
                pathOptions={{ color: '#facc15', weight: 2, dashArray: '4, 4', opacity: 0.7 }}
                interactive={false}
              />
            )}
            {drawingVertices.map(([lat, lng], idx) => (
              <Marker
                key={`drawing-vertex-${idx}`}
                position={[lat, lng]}
                icon={L.divIcon({
                  className: 'drawing-vertex-dot',
                  html: `<div style="width: 10px; height: 10px; background: ${idx === 0 ? '#ef4444' : '#facc15'}; border: 2px solid white; border-radius: 50%; box-shadow: 0 1px 4px rgba(0,0,0,0.3); cursor: crosshair;"></div>`,
                  iconSize: [10, 10],
                  iconAnchor: [5, 5],
                })}
                interactive={false}
              />
            ))}
          </>
        )}

        {/* Reference Image Overlays */}
        {ws.shouldRender.referenceImages && referenceImages.filter((img) => img.visible).map((img) => (
          <RotatedImageOverlay
            key={img.id}
            image={img}
            isSelected={selectedRefImageId === img.id}
            onSelect={setSelectedRefImageId}
            onUpdate={handleUpdateReferenceImage}
            onDelete={handleDeleteReferenceImage}
            onDragStart={saveRefImageUndoSnapshot}
            onDragEnd={() => {}}
          />
        ))}

        </MapContainer></>)}
        mapControls={(<MapStatusBar
          showAvailable={showAvailable}
          showOccupied={showOccupied}
          activeTile={activeTile}
          onTileChange={setActiveTile}
        />)}

        toolbar={(<>
          {/* Draggable Helper Text */}
          <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-primary text-primary-fg text-[10px] px-2.5 py-1 rounded-full opacity-0 group-hover/toolbar:opacity-100 transition-opacity duration-200 pointer-events-none whitespace-nowrap shadow-md font-semibold max-md:hidden">
            Drag & drop or press [1-7] to equip tools | A=Select W=Pan
          </div>

          {/* Select Mode (always visible) */}
          <button
            onClick={() => ws.setSelectMode()}
            title="Select (A)"
            className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center relative max-md:p-2.5 max-md:shrink-0 ${
              ws.mode === 'select'
                ? 'bg-primary text-primary-fg shadow-sm scale-105'
                : 'text-muted-fg hover:text-foreground hover:bg-muted opacity-80 hover:opacity-100'
            }`}
          >
            <MousePointer2 size={18} className="pointer-events-none" />
          </button>

          {/* Pan Mode (always visible) */}
          <button
            onClick={() => ws.setPanMode()}
            title="Pan (W)"
            className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center relative max-md:p-2.5 max-md:shrink-0 ${
              ws.mode === 'pan'
                ? 'bg-primary text-primary-fg shadow-sm scale-105'
                : 'text-muted-fg hover:text-foreground hover:bg-muted opacity-80 hover:opacity-100'
            }`}
          >
            <Hand size={18} className="pointer-events-none" />
          </button>

          {/* Vertical Divider */}
          <div className="w-[1px] h-7 bg-border" />

          {/* Tool 1: Standard Plot (Rectangle Outline) */}
          {isToolEnabled('standard') && ws.isToolVisible('standard') && (
            <button
              onClick={() => ws.setActivePlacementTool('standard')}
              onDragStart={(e) => handleDragStart(e, 'standard')}
              draggable={true}
              title="Standard Plot Tool (Shortcut: Key [1])"
                className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative max-md:p-2.5 max-md:shrink-0 ${
                  ws.activePlacementTool === 'standard' && ws.mode === 'place'
                    ? 'bg-primary text-primary-fg shadow-sm scale-105'
                    : 'text-muted-fg hover:text-foreground hover:bg-muted opacity-80 hover:opacity-100'
                }`}
            >
              <div className="w-[18px] h-[30px] border-[1.5px] border-current rounded-[1.5px] bg-transparent pointer-events-none" />
              <span className="absolute -bottom-1 -right-1 bg-foreground text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-border pointer-events-none">
                1
              </span>
            </button>
          )}

          {/* Tool 2: Apartment Type Plot (Double Box with 2) */}
          {isToolEnabled('apartment') && ws.isToolVisible('apartment') && (
            <button
              onClick={() => ws.setActivePlacementTool('apartment')}
              onDragStart={(e) => handleDragStart(e, 'apartment')}
              draggable={true}
              title="Apartment Type Plot Tool (Shortcut: Key [2])"
                className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative max-md:p-2.5 max-md:shrink-0 ${
                  ws.activePlacementTool === 'apartment' && ws.mode === 'place'
                    ? 'bg-primary text-primary-fg shadow-sm scale-105'
                    : 'text-muted-fg hover:text-foreground hover:bg-muted opacity-80 hover:opacity-100'
                }`}
            >
              <div className="w-[18px] h-[30px] border-[1.5px] border-current rounded-[1.5px] bg-transparent p-[1.5px] flex items-center justify-center pointer-events-none">
                <div className="w-full h-full border border-current rounded-[1px] flex items-center justify-center">
                  <span className="font-sans font-extrabold text-[11px] text-current leading-none">2</span>
                </div>
              </div>
              <span className="absolute -bottom-1 -right-1 bg-foreground text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-border pointer-events-none">
                2
              </span>
            </button>
          )}

          {/* Tool 3: Ground Type Plot (Box with Diamond) */}
          {isToolEnabled('ground') && ws.isToolVisible('ground') && (
            <button
              onClick={() => ws.setActivePlacementTool('ground')}
              onDragStart={(e) => handleDragStart(e, 'ground')}
              draggable={true}
              title="Ground Type Plot Tool (Shortcut: Key [3])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative max-md:p-2.5 max-md:shrink-0 ${
                ws.activePlacementTool === 'ground' && ws.mode === 'place'
                  ? 'bg-primary text-primary-fg shadow-sm scale-105'
                  : 'text-muted-fg hover:text-foreground hover:bg-muted opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-[18px] h-[30px] border-[1.5px] border-current rounded-[1.5px] bg-transparent flex items-center justify-center pointer-events-none">
                <div className="w-2.5 h-2.5 border-[1.5px] border-current rotate-45 bg-transparent" />
              </div>
              <span className="absolute -bottom-1 -right-1 bg-foreground text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-border pointer-events-none">
                3
              </span>
            </button>
          )}

          {/* Vertical Divider — plots vs pathing */}
          <div className="w-[1px] h-7 bg-border" />

          {/* Tool 4: Entrance Node Circle */}
          {isToolEnabled('entrance') && ws.isToolVisible('entrance') && (
            <button
              onClick={() => ws.setActivePlacementTool('entrance')}
              onDragStart={(e) => handleDragStart(e, 'entrance')}
              draggable={true}
              title="Entrance Node Tool (Shortcut: Key [4])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative max-md:p-2.5 max-md:shrink-0 ${
                ws.activePlacementTool === 'entrance' && ws.mode === 'place'
                  ? 'bg-primary text-primary-fg shadow-sm scale-105'
                  : 'text-muted-fg hover:text-foreground hover:bg-muted opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-6 h-6 border-2 border-[#0d9488] rounded-full bg-transparent flex items-center justify-center pointer-events-none shadow-[0_0_6px_rgba(13,148,136,0.6)]">
                <div className="w-3.5 h-3.5 rounded-full bg-[#0d9488] flex items-center justify-center">
                  <DoorOpen className="w-2.5 h-2.5 text-white pointer-events-none" />
                </div>
              </div>
              <span className="absolute -bottom-1 -right-1 bg-foreground text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-border pointer-events-none">
                4
              </span>
            </button>
          )}

          {/* Tool 5: Path (click to add points to the walkway being drawn).
              Deliberately NOT drag-and-droppable: a drop would create a single
              isolated node with no routing edges — a graph vertex A* can never
              traverse. The Block tool is non-draggable for the same reason. */}
          {isToolEnabled('point') && ws.isToolVisible('point') && (
            <button
              onClick={() => { ws.setActivePlacementTool('point'); ws.setPlaceMode(); }}
              title="Path Tool — click the map to add points, Enter to finish (Shortcut: Key [5])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-pointer relative max-md:p-2.5 max-md:shrink-0 ${
                ws.activePlacementTool === 'point' && ws.mode === 'place'
                  ? 'bg-primary text-primary-fg shadow-sm scale-105'
                  : 'text-muted-fg hover:text-foreground hover:bg-muted opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-6 h-6 border-[1.5px] border-current rounded-full bg-transparent flex items-center justify-center pointer-events-none">
                <div className="w-3.5 h-3.5 rounded-full bg-[#009bb4]" />
              </div>
              <span className="absolute -bottom-1 -right-1 bg-foreground text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-border pointer-events-none">
                5
              </span>
            </button>
          )}

          {/* Vertical Divider — pathing vs polygon */}
          <div className="w-[1px] h-7 bg-border" />

          {/* Tool 6: Block Border Tool (click to activate, then click map to draw polygon vertices) */}
          {isToolEnabled('block') && ws.isToolVisible('block') && (
            <button
              onClick={() => { ws.setActivePlacementTool('block'); ws.setPlaceMode(); }}
              title="Block Border Tool — click map to place polygon vertices (Shortcut: Key [6])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-pointer relative max-md:p-2.5 max-md:shrink-0 ${
                ws.activePlacementTool === 'block' && ws.mode === 'place'
                  ? 'bg-primary text-primary-fg shadow-sm scale-105'
                  : 'text-muted-fg hover:text-foreground hover:bg-muted opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-[28px] h-[22px] border-2 border-dashed border-amber-500 rounded-[3px] bg-amber-500/20 flex items-center justify-center font-mono font-black text-[9px] text-amber-700 pointer-events-none">
                A-1
              </div>
              <span className="absolute -bottom-1 -right-1 bg-foreground text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-border pointer-events-none">
                6
              </span>
            </button>
          )}

          {/* Tool 7: Border Point Tool */}
          {isToolEnabled('border') && ws.isToolVisible('border') && (
            <button
              onClick={() => ws.setActivePlacementTool('border')}
              onDragStart={(e) => handleDragStart(e, 'border')}
              draggable={true}
              title="Border Tool (Shortcut: Key [7])"
              className={`p-2 rounded-xl transition-all duration-200 flex items-center justify-center cursor-grab active:cursor-grabbing relative max-md:p-2.5 max-md:shrink-0 ${
                ws.activePlacementTool === 'border' && ws.mode === 'place'
                  ? 'bg-primary text-primary-fg shadow-sm scale-105'
                  : 'text-muted-fg hover:text-foreground hover:bg-muted opacity-80 hover:opacity-100'
              }`}
            >
              <div className="w-6 h-6 border-[1.5px] border-current rounded-full bg-transparent flex items-center justify-center pointer-events-none">
                <div className="w-3.5 h-3.5 rounded-full bg-[#10b981]" />
              </div>
              <span className="absolute -bottom-1 -right-1 bg-foreground text-white font-mono text-[9px] font-extrabold px-1 rounded shadow-2xs border border-border pointer-events-none">
                7
              </span>
            </button>
          )}

          {/* Vertical Divider */}
          <div className="w-[1px] h-7 bg-border mx-1" />
        </>)}
      >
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
            const plotsInside = plots.filter((p) => p.lot_type !== 'block' && p.lot_type !== 'border' && isPointInBlockBox(p.lat || 0, p.lng || 0, activePlot, map, zoomLevel));
            const vertexCount = activePlot.polygon_vertices?.length ?? 0;
            const blockBorderId = activePlot.border_id ?? null;
            const assignedBorder = blockBorderId ? plots.find((p) => p.id === blockBorderId) : null;
            const cardWidth = 288;
            const blockLeftPos = Math.max(10, Math.min(plotContextMenu.x + 12, window.innerWidth - cardWidth - 16));
            const blockTopPos = Math.max(10, Math.min(plotContextMenu.y - 20, window.innerHeight - 460 - 16));
            return (
              <div
                onMouseDown={(e) => e.stopPropagation()}
                onMouseUp={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onContextMenu={(e) => e.preventDefault()}
                className="fixed z-[9999] w-72 bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-xl p-4 flex flex-col space-y-3.5 text-foreground transition-all duration-150"
                style={{
                  top: `${blockTopPos}px`,
                  left: `${blockLeftPos}px`,
                }}
              >
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <div className="flex items-center gap-2">
                    <div
                      className="w-3.5 h-3.5 rounded-sm border-2 border-dashed"
                      style={{ borderColor: activePlot.color || '#facc15', backgroundColor: `${activePlot.color || '#facc15'}40` }}
                    />
                    <h3 className="font-display font-bold text-sm text-foreground">
                      Block Settings ({activePlot.plot_number})
                    </h3>
                  </div>
                  <button
                    onClick={() => setPlotContextMenu(null)}
                    className="p-1 rounded-lg hover:bg-muted text-muted-fg hover:text-foreground cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-muted-fg uppercase tracking-wider">Block Number / Name</label>
                  <input
                    type="text"
                    value={activePlot.plot_number}
                    onChange={(e) => renameBlock(activePlot.id, e.target.value)}
                    placeholder="e.g. A-1, B-2"
                    className="w-full px-3 py-1.5 bg-muted border border-border rounded-xl text-xs font-bold text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30"
                  />
                  <p className="text-[10px] text-muted-fg font-medium">Plots inside will adopt this block text.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-muted-fg uppercase tracking-wider">Block Color Accent</label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {BLOCK_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          // A swatch click is one discrete edit, so it is one
                          // undo step. updatePlotField no longer snapshots.
                          saveToUndoStack();
                          updatePlotField(activePlot.id, { color: c });
                        }}
                        className={`w-6 h-6 rounded-full cursor-pointer transition-transform border-2 ${
                          (activePlot.color || '#facc15') === c ? 'scale-110 border-primary shadow-xs' : 'border-white hover:scale-105'
                        }`}
                        style={{ backgroundColor: c }}
                        title={`Select Color ${c}`}
                      />
                    ))}
                  </div>
                </div>

                <div className="bg-muted border border-border rounded-xl p-2.5 text-xs space-y-1">
                  <div className="flex justify-between items-center text-foreground font-semibold">
                    <span>Polygon Vertices:</span>
                    <span className="font-extrabold text-foreground">{vertexCount}</span>
                  </div>
                  <div className="flex justify-between items-center text-foreground font-semibold">
                    <span>Plots in Block:</span>
                    <span className="font-extrabold text-amber-900 px-2 py-0.5 bg-amber-200/80 rounded-full text-[11px]">
                      {plotsInside.length}
                    </span>
                  </div>
                  {assignedBorder && (
                    <div className="flex justify-between items-center text-foreground font-semibold">
                      <span>Inside Border:</span>
                      <span className="font-extrabold text-emerald-700 text-[11px]">{assignedBorder.plot_number}</span>
                    </div>
                  )}
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => {
                      duplicatePlot(activePlot);
                      setPlotContextMenu(null);
                    }}
                    className="flex-1 bg-muted hover:bg-border text-foreground font-bold py-2 rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-1"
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
                className="fixed z-[9999] w-60 bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-xl p-3.5 flex flex-col space-y-3 text-foreground transition-all duration-150"
                style={{
                  top: `${topPos}px`,
                  left: `${leftPos}px`,
                }}
              >
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-teal-500 animate-pulse" />
                    <h3 className="font-display font-bold text-xs text-foreground capitalize">
                      {activePlot.lot_type} Node #{activePlot.plot_number}
                    </h3>
                  </div>
                  <button
                    onClick={() => setPlotContextMenu(null)}
                    className="p-1 rounded-lg hover:bg-muted text-muted-fg hover:text-foreground cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {activePlot.lot_type === 'entrance' && (
                  <div>
                    <label className="block text-[11px] font-bold text-muted-fg mb-1">
                      Gate Name
                    </label>
                    <input
                      type="text"
                      defaultValue={activePlot.name || ''}
                      placeholder="e.g. Main Entrance"
                      onBlur={(e) => {
                        const value = e.target.value.trim();
                        if (value !== (activePlot.name || '')) {
                          // Blur is the commit point for this field, so the whole
                          // typed name is a single undo step.
                          saveToUndoStack();
                          updatePlotField(activePlot.id, { name: value || undefined });
                        }
                      }}
                      className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 focus:bg-card transition-all"
                    />
                    <p className="text-[10px] text-muted-fg mt-1">
                      Shown as the starting gate in the public map's pathfinding navigator.
                    </p>
                  </div>
                )}

                <button
                  onClick={() => {
                    setConnectingNodeId(activePlot.id);
                    setPlotContextMenu(null);
                  }}
                  className="w-full bg-primary hover:bg-primary-dark text-primary-fg font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                >
                  <Share2 size={14} className="w-3.5 h-3.5" />
                  <span>Drag Connect</span>
                </button>

                {/* Select / delete the whole pathway, not just this node. A
                    "path" is the connected chain, so acting on one dot must
                    act on the walkway it belongs to. */}
                {(activePlot.lot_type === 'path' || activePlot.lot_type === 'entrance') && (
                  <>
                    <button
                      onClick={() => {
                        selectPathChain(activePlot.id);
                        setPlotContextMenu(null);
                      }}
                      className="w-full bg-muted hover:bg-border text-foreground font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                    >
                      <MapPin size={14} className="w-3.5 h-3.5" />
                      <span>Select Pathway ({pathChainFor(activePlot.id).length} nodes)</span>
                    </button>

                    <button
                      onClick={() => {
                        const chainSize = pathChainFor(activePlot.id).length;
                        setDeleteConfirmState({
                          isOpen: true,
                          plotsToDelete: plots.filter((p) => pathChainFor(activePlot.id).includes(p.id)),
                          message: `Delete this pathway (${chainSize} node${chainSize === 1 ? '' : 's'}) and its routing connections?`,
                        });
                        setDeletePlotsConfirmWord('');
                        setPlotContextMenu(null);
                      }}
                      className="w-full bg-secondary hover:bg-secondary/85 text-secondary-fg font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                    >
                      <Unlink size={14} className="w-3.5 h-3.5" />
                      <span>Delete Pathway</span>
                    </button>

                    {/* Node-level graph editing: connect this node to another,
                        and remove just this node without guessing a reconnect. */}
                    <button
                      onClick={() => {
                        setPlotContextMenu(null);
                        ws.setPlaceMode();
                        ws.setActivePlacementTool('point');
                        changePathMode('connect');
                        void clickPathNodeToConnect(activePlot.id);
                      }}
                      className="w-full bg-primary hover:bg-primary-dark text-primary-fg font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                    >
                      <Share2 size={14} className="w-3.5 h-3.5" />
                      <span>Connect Nodes…</span>
                    </button>

                    <button
                      onClick={() => {
                        setPlotContextMenu(null);
                        void deletePathNode(activePlot.id, false);
                      }}
                      className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                    >
                      <Trash2 size={14} className="w-3.5 h-3.5" />
                      <span>
                        Delete Node ({neighborsOf(activePlot.id, pathEdges).length} segment
                        {neighborsOf(activePlot.id, pathEdges).length === 1 ? '' : 's'})
                      </span>
                    </button>

                    {degreeOf(activePlot.id, pathEdges) === 2 && (
                      <button
                        onClick={() => {
                          setPlotContextMenu(null);
                          void deletePathNode(activePlot.id, true);
                        }}
                        className="w-full bg-muted hover:bg-border text-foreground font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                      >
                        <Link2 size={14} className="w-3.5 h-3.5" />
                        <span>Delete Node &amp; Connect Neighbours</span>
                      </button>
                    )}
                  </>
                )}

                <button
                  onClick={() => {
                    setConnections((prev) => prev.filter((c) => c.fromId !== activePlot.id && c.toId !== activePlot.id));
                    setPlotContextMenu(null);
                  }}
                  className="w-full bg-muted hover:bg-border text-foreground font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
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
              className="fixed z-[9999] w-80 bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-xl p-4 flex flex-col space-y-3 text-foreground transition-all duration-150 max-h-[90vh] overflow-y-auto"
              style={{
                top: `${topPos}px`,
                left: `${leftPos}px`,
              }}
            >
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <div className="flex items-center gap-2">
                  <div className={`w-2.5 h-2.5 rounded-full ${activePlot.computed_status === 'available' ? 'bg-emerald-500 animate-pulse' : activePlot.computed_status === 'full' ? 'bg-red-500' : 'bg-rose-500'}`} />
                  <h3 className="font-display font-bold text-sm text-foreground">
                    Selected Lot #{activePlot.plot_number}
                  </h3>
                </div>
                <button
                  onClick={() => setPlotContextMenu(null)}
                  className="p-1 rounded-lg hover:bg-muted text-muted-fg hover:text-foreground cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Occupants Info — enhanced with contract status from occupying_contracts */}
              {activePlot.occupants && activePlot.occupants.length > 0 && (() => {
                const contractMap = new Map((activePlot.occupying_contracts ?? []).map(c => [c.id, c]));
                const contractStatusColor = (s?: string) => {
                  if (s === 'approved' || s === 'released') return 'text-emerald-700';
                  if (s === 'pending_approval') return 'text-amber-600';
                  return 'text-primary';
                };
                return (
                  <div className="bg-muted border border-border rounded-xl p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between font-bold text-foreground border-b border-border pb-1.5">
                      <span className="flex items-center gap-1.5">
                        <User className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Occupants</span>
                      </span>
                    </div>
                    <div className="space-y-1">
                      {activePlot.occupants.map((o, i) => {
                        const contract = o.contract_id ? contractMap.get(o.contract_id) : undefined;
                        return (
                          <div key={i} className="flex items-center gap-1 text-[11px]">
                            <span className="text-muted-fg">{i + 1}.</span>
                            <span className={o.label === 'Available' ? 'text-muted-fg italic' : 'font-bold text-emerald-800'}>
                              {o.label}
                            </span>
                            {contract && (
                              <span className={`text-[10px] ${contractStatusColor(contract.status)}`}>
                                ({(contract.status ?? '').replace(/_/g, ' ')})
                              </span>
                            )}
                            {o.contract_number && !contract && (
                              <span className="text-muted-fg">(Contract #{o.contract_number})</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Contracts & Deceased Records — read-only (sourced from contracts → deceased_records) */}
              {(() => {
                const cs = activePlot.computed_status;
                if (cs === 'available') return null;
                const linkedContracts = activePlot.occupying_contracts ?? [];
                const contractStatusColor = (s?: string) => {
                  if (s === 'approved' || s === 'released') return 'bg-emerald-100 text-emerald-800';
                  if (s === 'pending_approval') return 'bg-amber-100 text-amber-800';
                  if (s === 'cancelled') return 'bg-muted text-muted-fg';
                  return 'bg-primary/10 text-primary';
                };
                return (
                  <div className="bg-muted border border-border rounded-xl p-2.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground text-[11px] uppercase tracking-wider flex items-center gap-1">
                        <User className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Contracts &amp; Deceased</span>
                        <span className="text-[9px] font-normal text-muted-fg ml-1">({linkedContracts.length})</span>
                      </span>
                    </div>

                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {linkedContracts.length === 0 ? (
                        <p className="text-[11px] text-muted-fg italic">No deceased records linked.</p>
                      ) : linkedContracts.map((c) => (
                        <div key={c.id} className="bg-card border border-border rounded-lg p-2 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1 font-bold text-[11px] text-foreground">
                              <FileText className="w-3 h-3 text-muted-fg" />
                              {c.contract_number ?? c.id.slice(0, 8)}
                            </span>
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${contractStatusColor(c.status)}`}>
                              {(c.status ?? 'unknown').replace(/_/g, ' ')}
                            </span>
                          </div>
                          {c.deceased ? (
                            <div className="pl-4 space-y-0.5">
                              <p className="font-semibold text-emerald-800 text-[11px]">{c.deceased.full_name || 'Unknown'}</p>
                              {formatDate(c.deceased.date_of_birth) && (
                                <p className="text-[10px] text-muted-fg">Born: {formatDate(c.deceased.date_of_birth)}</p>
                              )}
                              {formatDate(c.deceased.date_of_death) && (
                                <p className="text-[10px] text-muted-fg">Died: {formatDate(c.deceased.date_of_death)}</p>
                              )}
                            </div>
                          ) : (
                            <p className="pl-4 text-[10px] text-muted-fg italic">No deceased record</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Direct Historical Deceased — contract-less, linked straight
                  to this plot. Shown regardless of computed_status, since an
                  unconfirmed imported one is still a real, legitimate
                  association even before it counts toward occupancy. */}
              {(activePlot.direct_deceased_records ?? []).length > 0 && (
                <div className="bg-muted border border-border rounded-xl p-2.5 space-y-2 text-xs">
                  <span className="font-bold text-foreground text-[11px] uppercase tracking-wider flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-amber-600" />
                    <span>Direct Historical Deceased</span>
                    <span className="text-[9px] font-normal text-muted-fg ml-1">({activePlot.direct_deceased_records!.length})</span>
                  </span>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                    {activePlot.direct_deceased_records!.map((d) => (
                      <div key={d.id} className="bg-card border border-border rounded-lg p-2">
                        <p className="font-semibold text-amber-800 text-[11px]">{d.full_name || 'Unknown'}</p>
                        {formatDate(d.date_of_death) && (
                          <p className="text-[10px] text-muted-fg">Died: {formatDate(d.date_of_death)}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-muted-fg font-medium">Cemetery:</span>
                  <span className="font-semibold text-foreground bg-muted px-2.5 py-0.5 rounded-full">
                    {cemeteries.find((c) => c.id === (activePlot.cemetery_id || DEFAULT_CEMETERY_ID))?.name ?? 'Unassigned'}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-fg font-medium">Block / Section:</span>
                  <span className="font-semibold text-foreground bg-muted px-2.5 py-0.5 rounded-full">{activePlot.section}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-fg font-medium">Lot Type:</span>
                  <span className="font-semibold text-foreground capitalize">{activePlot.lot_type}</span>
                </div>
                {/* Used/remaining breakdown — real backend numbers only.
                    Prefers the on-demand occupancy_summary (richer: also
                    distinguishes historically-confirmed draft contracts and
                    direct-vs-contract deceased counts) once it has loaded
                    for this exact plot; falls back to the bulk-loaded
                    occupant_count/remaining_capacity (also backend-computed,
                    just less granular) while that request is in flight. */}
                {(() => {
                  const liveSummary = inspectorOccupancySummary?.plotId === activePlot.id ? inspectorOccupancySummary.summary : null;
                  const used = liveSummary?.used_capacity ?? activePlot.occupant_count ?? 0;
                  const remaining = liveSummary?.remaining_capacity ?? activePlot.remaining_capacity ?? Math.max(0, activePlot.capacity - used);
                  return (
                    <>
                      <div className="flex justify-between items-center">
                        <span className="text-muted-fg font-medium">Capacity:</span>
                        <span className="font-semibold text-foreground">{activePlot.capacity} pax</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-muted-fg font-medium">Used / Allocated:</span>
                        <span className="font-semibold text-foreground">{used} pax</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-muted-fg font-medium">Remaining:</span>
                        <span className="font-semibold text-foreground">{remaining} pax</span>
                      </div>
                      {liveSummary && liveSummary.historically_confirmed_draft_count > 0 && (
                        <div className="flex justify-between items-center">
                          <span className="text-muted-fg font-medium text-[10px]">Historical (confirmed, unreleased):</span>
                          <span className="font-semibold text-amber-700 text-[10px]">{liveSummary.historically_confirmed_draft_count}</span>
                        </div>
                      )}
                      {liveSummary && liveSummary.deceased_count > used && (
                        <div className="flex justify-between items-center">
                          <span className="text-muted-fg font-medium text-[10px]">Total deceased on record:</span>
                          <span className="font-semibold text-foreground text-[10px]">{liveSummary.deceased_count}</span>
                        </div>
                      )}
                    </>
                  );
                })()}
                <div className="flex justify-between items-center">
                  <span className="text-muted-fg font-medium">Price:</span>
                  <span className="font-semibold text-foreground">{formatPeso(activePlot.price || 0)}</span>
                </div>
              </div>

              {/* Status (read-only — transitions are driven by RCC contracts/burials) */}
              <div className="pt-1 border-t border-border">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-bold text-muted-fg uppercase tracking-wider">Status</span>
                  {(() => {
                    const cs = activePlot.computed_status;
                    return (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        cs === 'available'
                          ? 'bg-emerald-100 text-emerald-800'
                          : cs === 'full'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}>
                        {cs === 'available' ? 'Available' : cs === 'full' ? 'Full' : 'Occupied'}
                      </span>
                    );
                  })()}
                </div>
              </div>

              {/* Quick Lot Type Control */}
              <div className="pt-1 border-t border-border">
                <div className="text-[10px] font-bold text-muted-fg uppercase tracking-wider mb-1">
                  Type
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => {
                      saveToUndoStack();
                      updatePlotField(activePlot.id, { lot_type: 'single' });
                    }}
                    className={`py-1 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                      activePlot.lot_type === 'single'
                        ? 'border-primary bg-primary/10 text-primary font-bold'
                        : 'border-border hover:bg-muted text-muted-fg'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-sm bg-[#00c853]" />
                    <span>Single</span>
                  </button>

                  <button
                    onClick={() => {
                      saveToUndoStack();
                      updatePlotField(activePlot.id, { lot_type: 'family' });
                    }}
                    className={`py-1 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                      activePlot.lot_type === 'family'
                        ? 'border-primary bg-primary/10 text-primary font-bold'
                        : 'border-border hover:bg-muted text-muted-fg'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-sm bg-[#00c853]" />
                    <span>Family</span>
                  </button>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap gap-1.5 border-t border-border">
                <button
                  onClick={() => {
                    duplicatePlot(activePlot);
                    setPlotContextMenu(null);
                  }}
                  className="flex-1 bg-muted hover:bg-border text-foreground font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer flex items-center justify-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Duplicate</span>
                </button>
                <button
                  onClick={() => {
                    setEditingPlotDetails(activePlot);
                    setPlotContextMenu(null);
                  }}
                  className="flex-1 bg-muted hover:bg-border text-foreground font-bold py-2 rounded-xl text-xs text-center transition-all cursor-pointer"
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

        {/* Custom Delete Confirmation Modal */}
        {deleteConfirmState?.isOpen && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-0 z-[10000] bg-foreground/40 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="bg-card rounded-lg max-w-sm w-full p-6 shadow-xl border border-border relative flex flex-col space-y-4 text-foreground">
              <div className="flex items-center gap-3 border-b border-border pb-3">
                <div className="w-10 h-10 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-base text-foreground">
                    Confirm Deletion
                  </h3>
                  <p className="text-xs text-muted-fg font-medium">
                    This action cannot be undone immediately.
                  </p>
                </div>
              </div>

              <p className="text-sm text-foreground font-semibold">
                {deleteConfirmState.message}
              </p>

              {/* Lot Number Badges Preview */}
              <div className="max-h-28 overflow-y-auto bg-muted border border-border/80 rounded-xl p-2.5 flex flex-wrap gap-1.5">
                {deleteConfirmState.plotsToDelete.map((p) => (
                  <span
                    key={p.id}
                    className="bg-card text-foreground px-2 py-0.5 rounded text-[11px] font-mono font-bold border border-border shadow-2xs"
                  >
                    #{p.plot_number}
                  </span>
                ))}
              </div>

              <label className="block text-[11px] font-semibold text-muted-fg mb-1.5">
                Type <span className="font-mono font-bold text-rose-600 select-none">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={deletePlotsConfirmWord}
                onChange={(e) => setDeletePlotsConfirmWord(e.target.value)}
                placeholder="Type DELETE"
                autoComplete="off"
                disabled={isConfirmingDelete}
                className="w-full bg-muted border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-fg focus:outline-none focus:border-rose-500 focus:bg-card transition-all disabled:opacity-60"
              />

              <div className="flex gap-2.5 pt-1">
                <button
                  onClick={() => {
                    setDeleteConfirmState(null);
                    setDeletePlotsConfirmWord('');
                  }}
                  disabled={isConfirmingDelete}
                  className="flex-1 bg-muted hover:bg-border text-foreground font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
                <button
                  onClick={executeDeleteConfirmed}
                  disabled={deletePlotsConfirmWord.trim().toUpperCase() !== 'DELETE' || isConfirmingDelete}
                  aria-busy={isConfirmingDelete}
                  className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold py-2.5 rounded-xl text-xs transition-all cursor-pointer shadow-md flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isConfirmingDelete ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Deleting…</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add Another Cemetery Modal */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/40 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-card rounded-lg max-w-xl w-full p-5 sm:p-7 shadow-xl border border-border relative font-body my-8"
            >
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-border">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shadow-md">
                    <Plus className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <div>
                    <h3 className="text-lg font-display font-bold text-foreground">Add a Cemetery</h3>
                    <p className="text-[11px] text-muted-fg">Configure name, cover image, location & fixed GIS pin</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowAddModal(false)}
                  className="p-1.5 text-muted-fg hover:text-muted-fg rounded-full hover:bg-muted transition-colors cursor-pointer"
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
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-foreground mb-1.5">
                        Cemetery Name *
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-muted-fg absolute left-3 top-3" />
                        <input
                          type="text"
                          placeholder="e.g. Solano Memorial Park"
                          value={newCemeteryNameInput}
                          onChange={(e) => setNewCemeteryNameInput(e.target.value)}
                          className="w-full bg-muted border border-border rounded-xl pl-9 pr-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 font-bold"
                          autoFocus
                        />
                      </div>
                    </div>
                  </div>

                  {/* Right 1 Col: Picture Upload Box */}
                  <div className="sm:col-span-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-foreground mb-1.5">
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
                          <div className="absolute inset-0 bg-foreground/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold gap-1">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Change</span>
                          </div>
                        </>
                      ) : (
                        <div className="text-center p-2 text-muted-fg group-hover:text-emerald-700">
                          <Camera className="w-5 h-5 mx-auto mb-1 text-emerald-600" />
                          <span className="text-[10px] font-bold block">Upload Photo</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Location / Address Input */}
                <div className="relative z-30">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-foreground mb-1.5">
                    Location / Address Search
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-muted-fg absolute left-3 top-3" />
                    <input
                      type="text"
                      placeholder="Search barangay, municipality or location..."
                      value={newLocationInput}
                      onChange={(e) => {
                        setNewLocationInput(e.target.value);
                      }}
                      className="w-full bg-muted border border-border rounded-xl pl-9 pr-9 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30"
                    />
                    {isSearchingLocation && (
                      <Loader2 className="w-4 h-4 text-emerald-600 animate-spin absolute right-3 top-3" />
                    )}
                  </div>

                  {/* Autocomplete Location Suggestions Dropdown */}
                  {locationSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-card border border-border rounded-xl shadow-xl z-[1000] max-h-48 overflow-y-auto divide-y divide-border">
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
                          className="p-2.5 text-xs text-foreground hover:bg-muted hover:text-foreground cursor-pointer flex items-start gap-2"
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
                    <label className="text-[11px] font-bold uppercase tracking-wider text-foreground flex items-center gap-1">
                      <Compass className="w-3.5 h-3.5 text-emerald-600" />
                      Set Target GIS Location Pin
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsLocationLocked(!isLocationLocked)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                        isLocationLocked
                          ? 'bg-primary text-primary-fg shadow-xs'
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
                  <div className="relative h-44 w-full rounded-lg overflow-hidden border border-border shadow-inner bg-muted">
                    <MapContainer
                      center={selectedLocationCoords || DEFAULT_MAP_CENTER}
                      zoom={16}
          zoomControl={false}
          attributionControl={false}
                      dragging={!isLocationLocked}
                      touchZoom={!isLocationLocked}
                      doubleClickZoom={!isLocationLocked}
                      scrollWheelZoom={!isLocationLocked}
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
                    <div className="absolute bottom-2 left-2 right-2 z-10 pointer-events-none flex items-center justify-between text-[10px] text-white bg-foreground/40 backdrop-blur-md px-2.5 py-1 rounded-lg border border-primary-fg/20">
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
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/90 hover:bg-primary-dark text-primary-fg text-[10px] font-bold shadow-md border border-primary-dark transition-colors">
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

              <div className="flex items-center justify-end gap-3 mt-6 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl border border-border text-xs font-bold text-muted-fg hover:bg-muted transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAddNewCemetery}
                  disabled={!newCemeteryNameInput.trim()}
                  className="px-5 py-2 bg-primary hover:bg-primary-dark text-primary-fg rounded-xl text-xs font-bold shadow-md shadow-primary/20 transition-all cursor-pointer disabled:opacity-50 flex items-center gap-2"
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
          <div className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-card rounded-lg max-w-sm w-full p-6 shadow-xl border border-border relative">
              <button
                onClick={() => {
                  setShowDeleteCemeteryPrompt(false);
                  setCemeteryToDelete(null);
                }}
                className="absolute top-4 right-4 p-2 text-muted-fg hover:text-foreground rounded-full hover:bg-muted transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-lg bg-destructive/10 text-destructive flex items-center justify-center shadow-md">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-lg text-foreground">
                    Delete Cemetery
                  </h3>
                  <p className="text-xs text-muted-fg">
                    This action cannot be undone.
                  </p>
                </div>
              </div>

              <p className="text-xs text-foreground mb-4 leading-relaxed">
                Are you sure you want to delete{' '}
                <span className="font-bold text-foreground">{cemeteryToDelete.name}</span>?
                All plots, boundaries, and data tied to this cemetery map will be permanently removed.
              </p>

              <label className="block text-[11px] font-semibold text-muted-fg mb-1.5">
                Type <span className="font-mono font-bold text-rose-600 select-none">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={deleteCemeteryConfirmWord}
                onChange={(e) => setDeleteCemeteryConfirmWord(e.target.value)}
                placeholder="Type DELETE"
                autoComplete="off"
                className="w-full bg-muted border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-fg focus:outline-none focus:border-rose-500 focus:bg-card transition-all mb-4"
              />

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  onClick={() => {
                    setShowDeleteCemeteryPrompt(false);
                    setDeleteCemeteryConfirmWord('');
                    setCemeteryToDelete(null);
                  }}
                  className="px-4 py-2.5 rounded-full text-xs font-semibold text-muted-fg hover:bg-muted transition-colors cursor-pointer"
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
          <div className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-card rounded-lg max-w-md w-full p-6 shadow-xl border border-border relative">
              <button
                onClick={() => setShowEditCemeteryModal(false)}
                className="absolute top-4 right-4 p-2 text-muted-fg hover:text-foreground rounded-full hover:bg-muted transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shadow-md">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-lg text-foreground">
                    Edit Cemetery Name
                  </h3>
                  <p className="text-xs text-muted-fg">
                    Update the official name of this cemetery map.
                  </p>
                </div>
              </div>

              <div className="space-y-4 text-xs my-4">
                <div>
                  <label className="block font-semibold text-foreground mb-1">
                    Cemetery Name *
                  </label>
                  <input
                    type="text"
                    value={editCemeteryNameInput}
                    onChange={(e) => setEditCemeteryNameInput(e.target.value)}
                    className="w-full bg-muted border border-border rounded-xl px-3.5 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 focus:bg-card transition-all text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  onClick={() => setShowEditCemeteryModal(false)}
                  className="px-4 py-2.5 rounded-full text-xs font-semibold text-muted-fg hover:bg-muted transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleUpdateCemeteryName}
                  disabled={!editCemeteryNameInput.trim()}
                  className="px-5 py-2.5 rounded-full text-xs font-bold text-primary-fg bg-primary hover:bg-primary-dark shadow-sm transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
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
          <div className="fixed inset-0 z-[60] bg-foreground/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-card rounded-lg max-w-sm w-full p-6 shadow-xl border border-border relative">
              <button
                onClick={() => {
                  setShowEditCemeteryConfirm(false);
                  setEditCemeteryConfirmWord('');
                  setEditCemeteryConfirmError('');
                }}
                className="absolute top-4 right-4 p-2 text-muted-fg hover:text-foreground rounded-full hover:bg-muted transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shadow-md">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-lg text-foreground">
                    Confirm Update
                  </h3>
                  <p className="text-xs text-muted-fg">
                    Type UPDATE to save your changes.
                  </p>
                </div>
              </div>

              {editCemeteryConfirmError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3.5 py-2.5 rounded-xl mb-4">
                  <span className="font-bold">Error:</span> {editCemeteryConfirmError}
                </div>
              )}

              <label className="block text-[11px] font-semibold text-muted-fg mb-1.5">
                Please type <span className="font-mono font-bold text-emerald-700 select-none">UPDATE</span> to confirm
              </label>
              <input
                type="text"
                value={editCemeteryConfirmWord}
                onChange={(e) => setEditCemeteryConfirmWord(e.target.value)}
                placeholder="Type UPDATE"
                autoComplete="off"
                className="w-full bg-muted border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-fg focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 focus:bg-card transition-all mb-4"
              />

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  onClick={() => {
                    setShowEditCemeteryConfirm(false);
                    setEditCemeteryConfirmWord('');
                    setEditCemeteryConfirmError('');
                  }}
                  className="px-4 py-2.5 rounded-full text-xs font-semibold text-muted-fg hover:bg-muted transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmUpdateCemeteryName}
                  className="px-5 py-2.5 rounded-full text-xs font-bold text-primary-fg bg-primary hover:bg-primary-dark shadow-sm transition-all cursor-pointer flex items-center gap-1.5"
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
          <div className="fixed inset-0 z-50 bg-foreground/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-card rounded-lg w-[95vw] max-w-[940px] h-fit max-h-[90vh] flex flex-col shadow-xl border border-border relative">
              <button
                onClick={() => setEditingPlotDetails(null)}
                className="absolute top-4 right-4 p-2 text-muted-fg hover:text-foreground rounded-full hover:bg-muted transition-colors cursor-pointer z-10"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3 px-6 pt-5 pb-3 border-b border-border shrink-0">
                <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shadow-xs">
                  <Settings className="w-5 h-5 stroke-[2]" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-base text-foreground">
                    Enter Lot Details
                  </h3>
                  <p className="text-xs text-muted-fg font-body">
                    Update specifications, coordinates, capacity, and pricing.
                  </p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-6 py-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-3.5 text-xs font-body">
                <div>
                  <label className="block font-bold text-foreground mb-1">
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
                    className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 focus:bg-card transition-all"
                  />
                </div>

                <div>
                  <label className="block font-bold text-foreground mb-1">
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
                    className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 focus:bg-card transition-all"
                  />
                </div>

                {editingPlotDetails.lot_type === 'entrance' && (
                  <div>
                    <label className="block font-bold text-foreground mb-1">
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
                      className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 focus:bg-card transition-all"
                    />
                    <p className="text-[10px] text-muted-fg mt-1">
                      Shown as the starting gate in the public map's pathfinding navigator.
                    </p>
                  </div>
                )}

                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Lot Kind <span className="font-normal text-muted-fg">(business)</span>
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingPlotDetails({
                          ...editingPlotDetails,
                          lot_kind: 'individual',
                          actual_width_m: 1,
                          actual_length_m: 2,
                        })
                      }
                      className={`py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        (editingPlotDetails.lot_kind || 'individual') === 'individual'
? 'border-primary bg-primary/10 text-primary font-bold'
                : 'border-border hover:bg-muted text-muted-fg'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-sm bg-[#00c853]" />
                      <span>Individual</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingPlotDetails({ ...editingPlotDetails, lot_kind: 'family' })
                      }
                      className={`py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        editingPlotDetails.lot_kind === 'family'
? 'border-primary bg-primary/10 text-primary font-bold'
                : 'border-border hover:bg-muted text-muted-fg'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-sm bg-[#00c853]" />
                      <span>Family</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Lot View / Structure
                  </label>
                  <select
                    value={editingPlotDetails.lot_view || editingPlotDetails.lot_type}
                    onChange={(e) => {
                      const view = e.target.value as 'single' | 'ground' | 'apartment';
                      // lot_view is purely visual — never touch lot_type or lot_kind.
                      setEditingPlotDetails({
                        ...editingPlotDetails,
                        lot_view: view,
                      });
                    }}
                    className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 focus:bg-card transition-all"
                  >
                    <option value="single">Single Lawn</option>
                    <option value="ground">Ground</option>
                    <option value="apartment">Apartment</option>
                  </select>
                </div>

                {(() => {
                  const view = editingPlotDetails.lot_view ?? editingPlotDetails.lot_type;
                  if (view === 'apartment') {
                    // Capacity is owned by the Stack Manager (per-stack x spaces).
                    const st = apartmentStacks && apartmentStacks.plotId === editingPlotDetails.id ? apartmentStacks : null;
                    const total = st ? st.count * (st.caps[0] ?? 8) : null;
                    return (
                      <div className="md:col-span-2 grid grid-cols-3 gap-3">
                        <div className="bg-muted border border-border rounded-xl px-3 py-2 text-center">
                          <p className="text-[9px] uppercase tracking-wider text-muted-fg font-bold">Spaces</p>
                          <p className="text-sm font-bold text-foreground">{st?.count ?? '—'}</p>
                        </div>
                        <div className="bg-muted border border-border rounded-xl px-3 py-2 text-center">
                          <p className="text-[9px] uppercase tracking-wider text-muted-fg font-bold">Cap / Stack</p>
                          <p className="text-sm font-bold text-foreground">{st?.caps[0] ?? 8}</p>
                        </div>
                        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-center">
                          <p className="text-[9px] uppercase tracking-wider text-emerald-600 font-bold">Total Cap.</p>
                          <p className="text-sm font-bold text-emerald-800">{total ?? '—'}</p>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <>
                      <div>
                        <label className="block font-bold text-foreground mb-1">
                          Capacity (Max Deceased)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={MAX_REGULAR_PLOT_CAPACITY}
                          step={1}
                          value={editingPlotDetails.capacity}
                          onChange={(e) =>
                            setEditingPlotDetails({
                              ...editingPlotDetails,
                              capacity: Math.max(1, Math.min(MAX_REGULAR_PLOT_CAPACITY, Math.trunc(Number(e.target.value) || 1))),
                            })
                          }
                          className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 focus:bg-card transition-all"
                        />
                        <p className="text-[10px] text-muted-fg mt-1">
                          Default {DEFAULT_REGULAR_PLOT_CAPACITY}; editable from 1 to {MAX_REGULAR_PLOT_CAPACITY}. Increasing capacity retries pending matches.
                        </p>
                      </div>
                      <div>
                        <label className="block font-bold text-foreground mb-1">
                          Current Occupants
                        </label>
                        <input
                          type="number"
                          value={editingPlotDetails.occupant_count ?? 0}
                          readOnly
                          className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-muted-fg cursor-not-allowed"
                        />
                      </div>
                    </>
                  );
                })()}

                <div className="col-span-2">
                  <label className="block font-bold text-foreground mb-1">
                    Status
                  </label>
                  {/* Read-only — plot availability is driven by RCC contracts/burials, not the map editor */}
                  <div className="flex items-center justify-between bg-muted border border-border rounded-xl px-3 py-2">
                    {(() => {
                      const cs = editingPlotDetails.computed_status;
                      return (
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                          cs === 'available'
                            ? 'bg-emerald-100 text-emerald-800'
                            : cs === 'full'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}>
                          {cs === 'available' ? 'Available' : cs === 'full' ? 'Full' : 'Occupied'}
                        </span>
                      );
                    })()}
                    <span className="text-[10px] text-muted-fg">Managed by contracts &amp; burials</span>
                  </div>
                </div>

                {(() => {
                  const view = editingPlotDetails.lot_view ?? editingPlotDetails.lot_type;
                  if (view === 'apartment') {
                    const st = apartmentStacks && apartmentStacks.plotId === editingPlotDetails.id
                      ? apartmentStacks
                      : null;
                    if (!st) return null;

                    const cap0 = st.caps[0] ?? 8;

                    return (
                      <div className="md:col-span-2 bg-emerald-50/60 border border-emerald-200 rounded-xl p-3.5 space-y-3 text-xs">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <span className="font-bold text-[11px] uppercase tracking-wider text-emerald-800 flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-emerald-600" />
                            Apartment Stack Positions
                            <span className="text-[9px] font-normal text-muted-fg ml-1">(read-only)</span>
                          </span>
                          <div className="flex items-center gap-4">
                            <span className="flex items-center gap-1.5 text-[10px] font-bold text-muted-fg uppercase">
                              Spaces / Stacks:
                              <span className="font-mono text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">{st.count}</span>
                            </span>
                            <span className="flex items-center gap-1.5 text-[10px] font-bold text-muted-fg uppercase">
                              Capacity per Stack:
                              <span className="font-mono text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">{cap0}</span>
                              <span className="normal-case font-medium text-muted-fg">deceased</span>
                            </span>
                          </div>
                        </div>

                        <p className="text-[10px] text-emerald-700/80 leading-snug">
                          Each stack is its own numbered, assignable space — priced as an individual lot by the ordinance.
                          Deceased names are sourced from contracts and shown read-only. Existing space numbers are never regenerated.
                        </p>

                        <div className="bg-card border border-emerald-200/80 rounded-xl divide-y divide-border max-h-56 overflow-y-auto">
                          {Array.from({ length: st.count }, (_, idx) => {
                            const spaceNo = st.spaceNumbers[idx]
                              ?? `${editingPlotDetails.plot_number}-${String(idx + 1).padStart(2, '0')}`;
                            const namesArr = st.names[idx] ?? [];
                            const occ = namesArr.filter((n) => (n ?? '').trim() !== '').length;
                            const cap = st.caps[idx] ?? 8;
                            const isOcc = occ > 0;
                            return (
                              <div key={spaceNo} className="px-3 py-2 space-y-1.5">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="shrink-0 font-mono font-bold text-[11px] text-emerald-900 w-24" title={`Stack ${idx + 1}`}>
                                    {spaceNo}
                                  </span>
                                  <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5">
                                    {namesArr.filter((n) => (n ?? '').trim() !== '').length > 0 ? (
                                      namesArr.filter((n) => (n ?? '').trim() !== '').map((val, si) => (
                                        <span key={si} className="inline-flex items-center h-8 max-w-full bg-emerald-100 border border-emerald-300 rounded-lg px-2 text-xs text-emerald-900">
                                          <span className="truncate" title={val ?? ''}>{val}</span>
                                        </span>
                                      ))
                                    ) : (
                                      <span className="text-[10px] text-muted-fg italic">No deceased assigned</span>
                                    )}
                                    {occ >= cap && (
                                      <span className="text-[9px] text-muted-fg italic">stack full</span>
                                    )}
                                  </div>
                                  <span className={`shrink-0 text-[10px] font-bold tabular-nums ${occ >= cap ? 'text-rose-600' : 'text-muted-fg'}`}>
                                    {occ} / {cap}
                                  </span>
                                  {isOcc ? (
                                    <span className="shrink-0 text-[9px] font-bold text-white bg-rose-500 px-2 py-0.5 rounded-full">OCCUPIED</span>
                                  ) : (
                                    <span className="shrink-0 text-[9px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">OPEN</span>
                                  )}
                                </div>
                                {namesArr.some((n) => (n ?? '').trim() !== '') && (
                                  <p className="pl-[6.5rem] text-[9px] text-muted-fg truncate" title={namesArr.filter((n) => n.trim() !== '').join(', ')}>
                                    {namesArr.filter((n) => n.trim() !== '').join(', ')}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 text-[10px] text-muted-fg pt-0.5">
                          {(() => {
                            const totalOccupied = st.names.reduce(
                              (sum, arr) => sum + (arr ?? []).filter((n) => n.trim() !== '').length, 0);
                            return (
                              <>
                                <span>Total capacity: <b className="text-foreground">{st.count * cap0}</b> deceased ({st.count} spaces × {cap0})</span>
                                <span>Total occupied: <b className={totalOccupied > 0 ? 'text-rose-600' : 'text-foreground'}>{totalOccupied}</b></span>
                              </>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  }

                  // Non-apartment views: show contracts with their deceased records.
                  const linkedContracts = editingPlotDetails.occupying_contracts ?? [];
                  const contractStatusColor = (s?: string) => {
                    if (s === 'approved' || s === 'released') return 'bg-emerald-100 text-emerald-800';
                    if (s === 'pending_approval') return 'bg-amber-100 text-amber-800';
                    if (s === 'cancelled') return 'bg-muted text-muted-fg';
                    return 'bg-primary/10 text-primary';
                  };
                  return (
                    <div className="col-span-2 bg-muted border border-border rounded-xl p-2.5 space-y-2 text-xs">
                      <span className="font-bold text-foreground text-[11px] uppercase tracking-wider flex items-center gap-1">
                        <User className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Contracts &amp; Deceased Records</span>
                        <span className="text-[9px] font-normal text-muted-fg ml-1">({linkedContracts.length})</span>
                      </span>
                      {linkedContracts.length === 0 ? (
                        <p className="text-[11px] text-muted-fg italic py-1">No contracts linked to this plot.</p>
                      ) : (
                        <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                          {linkedContracts.map((c) => (
                            <div key={c.id} className="bg-card border border-border rounded-lg p-2 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1 font-bold text-[11px] text-foreground">
                                  <FileText className="w-3 h-3 text-muted-fg" />
                                  {c.contract_number ?? c.id.slice(0, 8)}
                                </span>
                                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${contractStatusColor(c.status)}`}>
                                  {(c.status ?? 'unknown').replace(/_/g, ' ')}
                                </span>
                              </div>
                              {c.deceased ? (
                                <div className="pl-4 space-y-0.5">
                                  <p className="font-semibold text-emerald-800 text-[11px]">{c.deceased.full_name || 'Unknown'}</p>
                                  {formatDate(c.deceased.date_of_birth) && (
                                    <p className="text-[10px] text-muted-fg flex items-center gap-1">
                                      <Calendar className="w-2.5 h-2.5" />
                                      Born: {formatDate(c.deceased.date_of_birth)}
                                    </p>
                                  )}
                                  {formatDate(c.deceased.date_of_death) && (
                                    <p className="text-[10px] text-muted-fg flex items-center gap-1">
                                      <Calendar className="w-2.5 h-2.5" />
                                      Died: {formatDate(c.deceased.date_of_death)}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <p className="pl-4 text-[10px] text-muted-fg italic">No deceased record</p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Authoritative burial dimensions — independent of the map footprint */}
                <div className="md:col-span-2 bg-emerald-50/60 border border-emerald-200 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[11px] uppercase tracking-wider text-emerald-800">
                      Actual Burial Lot Dimensions
                    </span>
                    <span className="text-[10px] text-emerald-700 font-semibold">
                      Area: {(
                        Number(editingPlotDetails.actual_width_m || 0) *
                        Number(editingPlotDetails.actual_length_m || 0)
                      ).toFixed(2)} sq m
                    </span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
                    <div>
                      <label className="block font-bold text-foreground mb-1">Width (m)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={editingPlotDetails.actual_width_m ?? ''}
                        placeholder="e.g. 1"
                        onChange={(e) =>
                          setEditingPlotDetails({ ...editingPlotDetails, actual_width_m: e.target.value === '' ? undefined : Number(e.target.value) })
                        }
                        className="w-full bg-card border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-foreground mb-1">Length (m)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={editingPlotDetails.actual_length_m ?? ''}
                        placeholder="e.g. 2"
                        onChange={(e) =>
                          setEditingPlotDetails({ ...editingPlotDetails, actual_length_m: e.target.value === '' ? undefined : Number(e.target.value) })
                        }
                        className="w-full bg-card border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-foreground mb-1">Area (sq m)</label>
                      <div className="w-full bg-muted/80 border border-border rounded-xl px-3 py-2 text-muted-fg font-semibold">
                        {editingPlotDetails.actual_area_sqm != null ? Number(editingPlotDetails.actual_area_sqm).toFixed(2) : '—'}
                      </div>
                    </div>
                    <div>
                      <label className="block font-bold text-foreground mb-1">Ordinance Price</label>
                      <div className={`w-full border rounded-xl px-3 py-2 font-bold ${editingPlotDetails.ordinance_price ? 'bg-card border-emerald-300 text-emerald-800' : 'bg-muted/80 border-border text-muted-fg'}`}>
                        {editingPlotDetails.ordinance_price ? formatPeso(editingPlotDetails.ordinance_price) : '—'}
                      </div>
                      {editingPlotDetails.lot_kind === 'family' && (
                        <p className="text-[9px] text-muted-fg mt-1">Area × {ordinanceFees.contractYears} yrs × {formatPesoRate(ordinanceFees.familyPerSqm)}/sqm</p>
                      )}
                    </div>
                  </div>
                  <p className="text-[10px] text-emerald-700/80 leading-snug">
                    Business records for pricing, contracts &amp; permits. Resizing the plot on the map never changes these — price recalculates automatically from Kind + dimensions.
                  </p>

                  {editingPlotDetails.ordinance_reference && (
                    <p className="text-[10px] text-muted-fg italic">Ordinance snapshot: {formatPeso(editingPlotDetails.ordinance_price ?? 0)} — {editingPlotDetails.ordinance_reference}</p>
                  )}

                  <button
                    type="button"
                    disabled={isApplyingOrdinance}
                    onClick={async () => {
                      setIsApplyingOrdinance(true);
                      try {
                        const res = await window.axios.post('/api/plots/ordinance-price', {
                          lot_kind: editingPlotDetails.lot_kind || 'individual',
                          actual_width_m: editingPlotDetails.actual_width_m ?? null,
                          actual_length_m: editingPlotDetails.actual_length_m ?? null,
                        });
                        if (res.data?.success && res.data.data) {
                          const { price, reference, ordinance_id } = res.data.data;
                          setEditingPlotDetails((prev) => prev ? {
                            ...prev,
                            price,
                            ordinance_price: price,
                            ordinance_reference: reference,
                            ordinance_id: ordinance_id ?? null,
                          } : prev);
                        }
                      } catch (err: any) {
                        console.error('Failed to apply ordinance price:', err?.response?.data || err);
                      } finally {
                        setIsApplyingOrdinance(false);
                      }
                    }}
                    className="w-full py-2 rounded-xl bg-primary hover:bg-primary-dark disabled:bg-border text-primary-fg text-[11px] font-bold shadow-sm transition-colors cursor-pointer"
                  >
                    {isApplyingOrdinance ? 'Computing…' : 'Confirm Ordinance Snapshot'}
                  </button>
                </div>

                <div className="col-span-2">
                  <label className="block font-bold text-foreground mb-1">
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
                    className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 focus:bg-card transition-all"
                  />
                </div>
              </div>
              </div>

              <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border shrink-0 bg-card rounded-b-3xl">
                <button
                  onClick={() => setEditingPlotDetails(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-fg hover:bg-muted transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    try {
                      // Status is contract/burial-driven — never sent from the editor.
                      // Price comes from the applied ordinance snapshot (per kind).
                      // Deceased data is read-only (sourced from contracts → deceased_records).
                      const { status: _ignoredStatus, ...rawPayload } = editingPlotDetails;
                      const payload: Record<string, unknown> = {};
                      Object.entries(rawPayload).forEach(([k, v]) => {
                        if (v !== null && v !== undefined) payload[k] = v;
                      });
                      // This button is the commit point for every field in the
                      // modal, so the whole edit is one undo step.
                      saveToUndoStack();
                      await updatePlotField(editingPlotDetails.id, payload as unknown as Plot);
                      setEditingPlotDetails(null);
                    } catch (err: any) {
                      console.error('Failed to save lot details:', err?.response?.data || err);
                      alert(err?.response?.data?.error || 'Failed to save lot details.');
                    }
                  }}
                  className="bg-primary hover:bg-primary-dark text-primary-fg font-bold px-4 py-2 rounded-xl text-xs shadow-sm transition-colors cursor-pointer"
                >
                  Save Details
                </button>
              </div>
            </div>
          </div>
        )}
      </WorkspaceLayout>
    </div>
    </EngineerCollaborationProvider>
    </AdminPresenceProvider>
  );
};
