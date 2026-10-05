import { Pane, Polyline, Marker } from 'react-leaflet';
import L from 'leaflet';
import type { LatLng } from '@/lib/pathNetwork';
import { ROUTE_COLOR, ROUTE_CASING_COLOR } from '@/constants/geo';

/**
 * Leaflet z-index bands, as named constants.
 *
 * Leaflet's own panes sit at fixed values (tiles 200, overlay 400, markers 600,
 * popups 700), so a component that wants to sit between two of them has to
 * hard-code a number. Naming them here keeps the intent readable: the route
 * line is above ordinary overlays but below markers, and the route's own
 * endpoints are above everything the map draws itself.
 */
const ROUTE_LINE_PANE_Z = 450;
const ROUTE_MARKER_PANE_Z = 650;

/** Gold used for the gate badge. Matches the gold accent on the public pages. */
const GATE_BADGE_FILL = '#c9a24d';
/** Navy used for the lot pin, matching the public record card. */
const LOT_PIN_FILL = '#0b1535';

/** Pixel size of the gate badge. */
const GATE_BADGE_PX = 26;
/** Pixel size of the lot pin, including the tail that anchors it on the grave. */
const LOT_PIN_W = 30;
const LOT_PIN_H = 40;

/** Escape a value interpolated into the marker's HTML. */
function escapeHtml(value: string): string {
  return value.replace(
    /[<>&"']/g,
    (ch) =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[ch] as string,
  );
}

/**
 * Cap a label chip so a long gate name cannot cover the route.
 *
 * The chip is a map annotation, not a paragraph, so it is truncated rather than
 * wrapped. The full name stays in the marker's accessible title.
 */
function chipText(value: string, maxChars: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1)}…`;
}

interface RouteEndpoint {
    lat: number;
    lng: number;
    label?: string | null;
    number?: string | null;
}

interface MapRouteOverlayProps {
    positions: LatLng[];
    /** Where the walk starts. Null when the route has no resolved gate. */
    gate: RouteEndpoint | null;
    /** Where the walk ends. Null when no lot is selected. */
    lot: RouteEndpoint | null;
}

/**
 * The walking route: its line, and the two ends of it.
 *
 * The line is a white casing under a solid blue stroke. The casing is what makes
 * a route legible where it crosses the teal walkway network it follows, because
 * both are lines of similar weight and would otherwise read as one ambiguous
 * stroke. The stroke is solid rather than dashed deliberately: a dash pattern is
 * read as "you have not walked this part yet", which is not true of a route that
 * has already been computed and is being described.
 *
 * Endpoints are markers rather than line decorations, because the visitor is
 * told to start at one and stop at the other, and the two need to look like
 * different kinds of place. The gate is gold and reads as an entrance. The lot
 * is a navy pin with the lot number on it, which is the shape the rest of the
 * app already uses for "this is a grave".
 *
 * Both markers are `interactive={false}`. They carry no popup and no click
 * behaviour, and leaving them non-interactive means the line and the lot markers
 * underneath still receive pointer events as normal.
 */
const MapRouteOverlay: React.FC<MapRouteOverlayProps> = ({ positions, gate, lot }) => {
  if (positions.length < 2) return null;

  const gateChip = gate?.label ? chipText(gate.label, 18) : 'Gate';
  const lotChip = lot?.number ? chipText(lot.number, 12) : null;

  const gateIcon = L.divIcon({
    className: 'himlayan-route-gate',
    html: `
      <div style="display:flex;align-items:center;gap:6px;white-space:nowrap;">
        <div style="
          width:${GATE_BADGE_PX}px;height:${GATE_BADGE_PX}px;border-radius:50%;
          background:${GATE_BADGE_FILL};border:2px solid #ffffff;
          display:flex;align-items:center;justify-content:center;
          font:800 ${Math.round(GATE_BADGE_PX * 0.44)}px/1 system-ui,sans-serif;
          color:#0b1535;box-shadow:0 2px 6px rgba(11,21,53,0.35);
        ">G</div>
        <div style="
          background:rgba(255,255,255,0.95);border:1px solid #e2e8f0;
          border-radius:999px;padding:2px 7px;
          font:600 10px/1.2 system-ui,sans-serif;color:#0b1535;
        ">${escapeHtml(gateChip)}</div>
      </div>
    `,
    // The chip extends to the right of the badge, so the icon box has to cover
    // both or the browser will clip the div.
    iconSize: [GATE_BADGE_PX + 78, GATE_BADGE_PX],
    iconAnchor: [GATE_BADGE_PX / 2, GATE_BADGE_PX / 2],
  });

  const lotIcon = L.divIcon({
    className: 'himlayan-route-lot',
    html: `
      <div style="position:relative;width:${LOT_PIN_W}px;height:${LOT_PIN_H}px;">
        <svg width="${LOT_PIN_W}" height="${LOT_PIN_H}" viewBox="0 0 30 40" aria-hidden="true">
          <path
            d="M15 39 C15 39 28 23.5 28 14 A13 13 0 0 0 2 14 C2 23.5 15 39 15 39 Z"
            fill="${LOT_PIN_FILL}" stroke="#ffffff" stroke-width="2"
          />
        </svg>
        <div style="
          position:absolute;left:0;right:0;top:6px;text-align:center;
          font:700 10px/1 system-ui,sans-serif;color:#ffffff;
        ">${escapeHtml(lotChip ?? '')}</div>
      </div>
    `,
    iconSize: [LOT_PIN_W, LOT_PIN_H],
    // Anchored at the tip so the pin points at the grave rather than hovering
    // over it.
    iconAnchor: [LOT_PIN_W / 2, LOT_PIN_H],
  });

  return (
    <>
      {/* The route, drawn OVER the green network rather than instead of it. The
          vertices are the same walkway nodes, so this reads as the network
          recoloured blue along the walked path rather than as a separate line
          floating above an unrelated one. The white casing is what keeps it
          legible at the crossings, where green and blue meet. */}
      <Pane name="route-line" style={{ zIndex: ROUTE_LINE_PANE_Z }}>
        <Polyline
          positions={positions}
          pathOptions={{
            color: ROUTE_CASING_COLOR,
            weight: 11,
            opacity: 0.9,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
        <Polyline
          positions={positions}
          pathOptions={{
            color: ROUTE_COLOR,
            weight: 6,
            opacity: 1,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
      </Pane>

      <Pane name="route-markers" style={{ zIndex: ROUTE_MARKER_PANE_Z }}>
        {gate && (
          <Marker
            position={[gate.lat, gate.lng]}
            icon={gateIcon}
            interactive={false}
            keyboard={false}
            alt={gate.label?.trim() || 'Gate'}
            title={gate.label?.trim() || 'Gate'}
          />
        )}
        {lot && (
          <Marker
            position={[lot.lat, lot.lng]}
            icon={lotIcon}
            interactive={false}
            keyboard={false}
            alt={lot.number ? `Lot ${lot.number}` : 'Destination lot'}
            title={lot.number ? `Lot ${lot.number}` : 'Destination lot'}
          />
        )}
      </Pane>
    </>
  );
};

export default MapRouteOverlay;