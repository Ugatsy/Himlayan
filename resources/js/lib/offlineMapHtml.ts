/**
 * Standalone offline map generator for the public Memorial Map.
 *
 * "Download Offline Map" produces one self-contained `.html` file, built here in
 * the browser and handed to the page as a string. Keeping the template out of
 * the page component means the escaping rules live in exactly one place and can
 * be read without wading through React.
 *
 * Escaping, and why it is belt and braces:
 *
 *   - `escapeHtml` guards values interpolated into HTML text nodes.
 *   - `escapeJs` guards values interpolated into a `<script>` body. It escapes
 *     the three characters that can terminate a script element or open a tag,
 *     which is the only thing standing between a grave record and script
 *     injection in the downloaded file. The script element is deliberately NOT
 *     `type="text/plain"`, so this escaping is the defence rather than a
 *     belt-and-braces duplicate of one.
 *
 * Everything the generated file needs is passed in as data, including the
 * default map centre and zoom. An earlier version interpolated those two
 * constants by name, which produced a file that threw a ReferenceError on the
 * one path where they were needed.
 *
 * The generated file's route style deliberately matches the live map: a white
 * casing under a solid blue stroke. They previously diverged, which meant the
 * walk looked different the moment you opened the download.
 */

import type { LatLng } from './pathNetwork';
import { condenseSteps, describeStep, humanLabel } from './directionsCopy';
import { ROUTE_COLOR, ROUTE_CASING_COLOR, WALKWAY_COLOR } from '@/constants/geo';
import type { PathStep } from '@/types';

/** Everything the generated file needs. Nothing here is read from a global. */
export interface OfflineMapInput {
    /** Name shown in the header and on the destination marker. */
    deceasedName: string;
    /** Cemetery border ring, in placement order. Fewer than 3 points is ignored. */
    borderCoords: LatLng[];
    /** Gate the walk starts from, when the cemetery has one. */
    entranceCoords: LatLng | null;
    /** The route's full vertex list, in walk order. */
    routeCoords: LatLng[];
    /** Destination lot position. */
    targetCoords: LatLng;
    /** e.g. "Lot #A-01". */
    targetNumberLabel: string;
    /** e.g. "Section A". */
    sectionLabel: string;
    /** Name of the gate, when the caller resolved one. */
    gateLabel: string | null;
    /** Marker colour for the destination lot. */
    targetColor: string;
    /** Viewport centre used when there is nothing to frame. */
    defaultCenter: LatLng;
    /** Zoom used when there is nothing to frame. */
    defaultZoom: number;
    /**
     * The route as steps, used only for the human-readable step list in the
     * generated file. Geometry comes from `routeCoords`; this never contributes
     * a node id to the output.
     */
    routeSteps?: PathStep[];
}

/**
 * Escape a value for interpolation into HTML text.
 *
 * Preserved byte for byte from the original inline implementation.
 */
function escapeHtml(name: string): string {
  return name.replace(
    /[<>&"']/g,
    (ch) =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[ch] as string,
  );
}

/**
 * Serialize a value for interpolation into a `<script>` body.
 *
 * Preserved byte for byte from the original inline implementation: JSON, then
 * the three characters that could close the element or start a tag.
 */
function escapeJs(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

/** Leaflet markup for the destination lot marker, matching the live map shape. */
const LOT_PIN_ICON = (color: string) =>
  `<div style="background-color:${color}; border:2px solid #ffffff; border-radius:3px 3px 12px 12px; width:24px; height:34px; box-shadow:0 0 12px ${color}; position:relative;"><div style="position:absolute; left:50%; top:50%; width:8px; height:8px; margin:-4px 0 0 -4px; background:#ffffff; border-radius:50%;"></div></div>`;

/** Leaflet markup for the gate marker, matching the live map gate colours. */
const GATE_ICON_HTML =
  '<div style="background-color:#0d9488; border-radius:50%; border:2.5px solid #f59e0b; box-shadow:0 0 10px #f59e0b, 0 0 5px #0d9488; width:22px; height:22px; display:flex; align-items:center; justify-content:center;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14"/><path d="M2 20h20"/><path d="M14 12v.01"/></svg></div>';

/**
 * Route stroke colours and weights.
 *
 * Read from geo.ts rather than repeated, so the downloaded file's route cannot
 * drift from the live map's. The same constants style the live overlay.
 */
const ROUTE_CASING = { color: ROUTE_CASING_COLOR, weight: 11, opacity: 0.9 };
const ROUTE_STROKE = { color: ROUTE_COLOR, weight: 6, opacity: 1 };

/** Colour of the walkway network, matching the live map's base layer. */
const WALKWAY_LEGEND_SWATCH = WALKWAY_COLOR;

/**
 * Build the offline map document.
 *
 * Returns a complete HTML document. The caller is responsible for turning it
 * into a Blob and triggering the download.
 */
export function buildOfflineMapHtml(input: OfflineMapInput): string {
  const {
    deceasedName,
    borderCoords,
    entranceCoords,
    routeCoords,
    targetCoords,
    targetNumberLabel,
    sectionLabel,
    gateLabel,
    targetColor,
    defaultCenter,
    defaultZoom,
    routeSteps = [],
  } = input;

  const borderJson = escapeJs(borderCoords);
  const routeJson = escapeJs(routeCoords);
  const targetJson = escapeJs([targetCoords[0], targetCoords[1]]);
  const entranceJson = entranceCoords
    ? escapeJs([entranceCoords[0], entranceCoords[1]])
    : 'null';
  const nameJson = escapeJs(deceasedName);
  const targetNumberJson = escapeJs(targetNumberLabel);
  const sectionJson = escapeJs(sectionLabel);
  const colorJson = escapeJs(targetColor);
  // Passed as data rather than interpolated by name, so the generated file has
  // no undefined identifiers in the empty-route fallback path.
  const defaultCenterJson = escapeJs([defaultCenter[0], defaultCenter[1]]);
  const defaultZoomJson = escapeJs(defaultZoom);

  const hasBorder = borderCoords.length >= 3;
  const hasRoute = routeCoords.length >= 2;
  const hasEntrance = entranceCoords !== null;

  const legendBorder = hasBorder
    ? '<div><span class="swatch" style="background:#14b8a6;"></span> Cemetery Border</div>'
    : '';
  const legendEntrance = hasEntrance
    ? '<div><span class="dot" style="background:#0d9488; border:2px solid #f59e0b;"></span> Entrance</div>'
    : '';
  const legendRoute = hasRoute
    ? `<div><span style="width:18px; height:11px; background:${escapeJs(ROUTE_COLOR)}; border:2px solid #ffffff; border-radius:5px; display:inline-block;"></span> Walking Route</div>`
    : '';
  // The network is green on the live map, so the downloaded file labels it the
  // same way rather than calling the whole network "the walking path" and
  // leaving the visitor to guess what the rest of the green is.
  const legendWalkway = hasRoute
    ? `<div><span style="width:18px; height:6px; background:${escapeJs(
        WALKWAY_LEGEND_SWATCH,
      )}; border-radius:3px; display:inline-block;"></span> Walkway Network</div>`
    : '';

  // Condensed, for the same reason the live list is: a file listing thirty
  // identical rows is no more useful offline than on screen. `step.label` is
  // already the finished sentence, so it is used as-is; `describeStep` is only a
  // fallback for a caller that passes raw, undecorated steps.
  const printableSteps = condenseSteps(routeSteps);

  const stepListHtml = hasRoute
    ? `<div class="steps">
      <div class="steps-title">Walking directions</div>
      <ol>${printableSteps
        .map((step, index) => {
          // `nodeLabel` being present means the caller already built a sentence in
          // `label`. Absent means these are raw steps straight off the router, so
          // the sentence is built here. Either way it comes from the same
          // function, so the two paths cannot word the same step differently.
          const sentence =
            step.nodeLabel !== undefined
              ? step.label ?? describeStep(step, index, gateLabel)
              : describeStep(step, index, gateLabel);
          const landmark = humanLabel(step.nodeLabel ?? null);
          return `<li><span class="step-num">${index + 1}</span><span>${escapeHtml(
            sentence,
          )}${
            step.distanceFromPrevious > 0
              ? `<span class="step-dist">Walk ${escapeHtml(String(step.distanceFromPrevious))} meters</span>`
              : ''
          }${
            landmark && !sentence.includes(landmark)
              ? `<span class="step-where">via ${escapeHtml(landmark)}</span>`
              : ''
          }</span></li>`;
        })
        .join('')}</ol>
    </div>`
    : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Himlayan Memorial Park - Offline Map</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { height: 100%; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    body { background: #f8fafc; color: #0f172a; }
    #map { z-index: 1; }
    .header { position: absolute; top: 12px; left: 12px; right: 12px; z-index: 1000; background: rgba(6,78,59,0.95); color: #fff; border-radius: 14px; padding: 12px 16px; box-shadow: 0 6px 18px rgba(0,0,0,0.25); pointer-events: none; }
    .header h1 { margin: 0; font-size: 15px; letter-spacing: 0.3px; }
    .header p { margin: 3px 0 0; font-size: 11px; color: #a7f3d0; }
    .legend { position: absolute; bottom: 18px; left: 12px; z-index: 1000; background: rgba(255,255,255,0.95); border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; font-size: 11px; color: #0f172a; box-shadow: 0 4px 14px rgba(0,0,0,0.12); }
    .legend div { display: flex; align-items: center; gap: 8px; margin: 4px 0; }
    .dot { width: 12px; height: 12px; border-radius: 50%; display: inline-block; }
    .swatch { width: 12px; height: 12px; border-radius: 2px; display: inline-block; }
    .steps { position: absolute; bottom: 18px; right: 12px; z-index: 1000; max-width: 260px; max-height: 45vh; overflow-y: auto; background: rgba(255,255,255,0.97); border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 14px; box-shadow: 0 4px 14px rgba(0,0,0,0.12); }
    .steps-title { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #1e3a8a; margin-bottom: 8px; }
    .steps ol { margin: 0; padding: 0; list-style: none; }
    .steps li { display: flex; gap: 8px; align-items: flex-start; font-size: 11px; line-height: 1.35; margin-bottom: 8px; }
    .step-num { flex: 0 0 18px; height: 18px; border-radius: 999px; background: #dbeafe; border: 1px solid #93c5fd; color: #1e3a8a; font-size: 10px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
    .step-dist { display: block; color: #64748b; font-size: 10px; }
    .step-where { display: block; color: #0f766e; font-size: 10px; font-weight: 600; }
    @media (max-width: 520px) {
      .steps { left: 12px; right: 12px; bottom: 18px; max-width: none; max-height: 34vh; }
      .legend { display: none; }
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>Himlayan Memorial Park &mdash; Offline Map</h1>
    <p>${escapeHtml(deceasedName)} &bull; ${escapeHtml(sectionLabel)} &bull; ${escapeHtml(
      targetNumberLabel,
    )}</p>
  </div>
  <div id="map"></div>
  <div class="legend">
    <div><span class="swatch" style="background:${escapeHtml(targetColor)}; border:1px solid #fff;"></span> <strong>${escapeHtml(
      deceasedName,
    )}</strong> Grave Box</div>
    ${legendEntrance}
    ${legendBorder}
    ${legendWalkway}
    ${legendRoute}
  </div>
  ${stepListHtml}
  <script>
    (function () {
      var border = ${borderJson};
      var route = ${routeJson};
      var target = ${targetJson};
      var entrance = ${entranceJson};
      var name = ${nameJson};
      var lotNumber = ${targetNumberJson};
      var section = ${sectionJson};
      var color = ${colorJson};
      var defaultCenter = ${defaultCenterJson};
      var defaultZoom = ${defaultZoomJson};

      var points = [];
      if (target) points.push(L.latLng(target[0], target[1]));
      if (entrance) points.push(L.latLng(entrance[0], entrance[1]));
      if (border.length >= 3) border.forEach(function (c) { points.push(L.latLng(c[0], c[1])); });
      if (route.length >= 2) route.forEach(function (c) { points.push(L.latLng(c[0], c[1])); });

      var map = L.map('map');
      if (points.length > 0) {
        map.fitBounds(L.latLngBounds(points).pad(0.15));
      } else {
        map.setView(defaultCenter, defaultZoom);
      }

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 24,
        maxNativeZoom: 19
      }).addTo(map);

      if (border.length >= 3) {
        L.polygon(border, { color: '#0d9488', weight: 3, fillColor: '#14b8a6', fillOpacity: 0.12, dashArray: '6, 6' }).addTo(map);
      }

      if (entrance) {
        var entranceIcon = L.divIcon({
          className: '',
          html: ${escapeJs(GATE_ICON_HTML)},
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        });
        L.marker(entrance, { icon: entranceIcon }).addTo(map).bindPopup('<strong>Entrance</strong><br/>Start your walk here.');
      }

      // White casing under a solid blue stroke, matching the live map so the
      // walk reads the same in both places.
      if (route.length >= 2) {
        L.polyline(route, { color: ${escapeJs(ROUTE_CASING.color)}, weight: ${
          ROUTE_CASING.weight
        }, opacity: ${ROUTE_CASING.opacity}, lineCap: 'round', lineJoin: 'round' }).addTo(map);
        L.polyline(route, { color: ${escapeJs(ROUTE_STROKE.color)}, weight: ${
          ROUTE_STROKE.weight
        }, opacity: ${ROUTE_STROKE.opacity}, lineCap: 'round', lineJoin: 'round' }).addTo(map);
      }

      if (target) {
        var boxIcon = L.divIcon({
          className: '',
          html: ${escapeJs(LOT_PIN_ICON(targetColor))},
          iconSize: [24, 34],
          iconAnchor: [12, 34],
          zIndexOffset: 1000
        });
        var m = L.marker(target, { icon: boxIcon }).addTo(map);
        m.bindPopup('<strong>' + name + '</strong><br/>' + section + '<br/>' + lotNumber);
        m.openPopup();
      }
    })();
  </script>
</body>
</html>`;
}
