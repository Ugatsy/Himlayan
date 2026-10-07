import type { FC } from 'react';
import L from 'leaflet';

/**
 * The cemetery gate, in both forms the app draws it: a Leaflet marker on the
 * maps, and a swatch in the legend.
 *
 * The two used to be written out separately in each surface that needed them —
 * the public map drew a blue "G" square, the legend drew a teal disc with an
 * amber ring, and the engineer workspace drew the disc again at its own size —
 * so nothing kept them in agreement and the legend ended up describing a marker
 * the public map was not drawing. Both forms are now built from the constants
 * below, which is what makes them impossible to drift apart: change a colour
 * here and the marker, the swatch and the downloaded offline map follow.
 *
 * The design itself is the one the engineer workspace and the offline map have
 * always used: a teal disc (`GATE_FILL`) ringed in amber (`GATE_RING`) with a
 * white door glyph — a gate reads as an entrance, which is what a visitor is
 * being told to walk through.
 */

/** Disc fill: the teal the entrance has always used. */
export const GATE_FILL = '#0d9488';

/** Ring around the disc: the amber accent that reads as "entrance". */
export const GATE_RING = '#f59e0b';

/** Outline the engineer workspace puts on a selected node. */
export const GATE_SELECTED_OUTLINE = 'outline: 2px solid #3b82f6; z-index: 1000;';

/**
 * Door glyph paths, in the 24×24 view box the marker's SVG uses.
 *
 * Shared by the marker's HTML and the legend's React swatch so the little door
 * is the same drawing in both rather than two paths that happen to match today.
 */
export const GATE_DOOR_PATHS: readonly string[] = [
    'M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14',
    'M2 20h20',
    'M14 12v.01',
];

const escapeHtml = (value: string): string =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

export interface GateIconOptions {
    /** Diameter of the disc, in px. */
    size: number;
    /**
     * Size of the marker's whole box, in px, and therefore its tap target.
     *
     * Defaults to `size`, which is what the engineer workspace wants: its gate
     * nodes are sized from real-world metres at the current zoom and must not
     * grow. A surface whose gate is a fixed decorative marker passes a larger
     * `hitSize` so the box can be tapped on a phone while the disc stays small.
     */
    hitSize?: number;
    /** Door glyph size, in px. Defaults to 55% of the disc, as always drawn. */
    glyph?: number;
    rotation?: number;
    /** Adds the workspace's blue selection outline. */
    selected?: boolean;
    /** Leaflet wrapper class. Required: without it the default white box shows. */
    className: string;
    /** Plain text; escaped here. */
    title?: string;
}

/** Inner markup of a gate marker: the disc and its door, centred in the box. */
export const gateIconHtml = (options: GateIconOptions): string => {
    const {
        size,
        hitSize = size,
        glyph = Math.round(size * 0.55),
        rotation = 0,
        selected = false,
        title,
    } = options;
    const outline = selected ? GATE_SELECTED_OUTLINE : '';
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    const door = GATE_DOOR_PATHS.map((d) => `<path d="${d}"/>`).join('');

    return `<div${titleAttr} style="width:${hitSize}px;height:${hitSize}px;display:flex;align-items:center;justify-content:center;"><div style="background-color:${GATE_FILL};border-radius:50%;border:2.5px solid ${GATE_RING};box-shadow:0 0 10px ${GATE_RING}, 0 0 5px ${GATE_FILL};cursor:pointer;display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;transform:rotate(${rotation}deg);${outline}"><svg width="${glyph}" height="${glyph}" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${door}</svg></div></div>`;
};

/** A gate marker, anchored on the centre of its box. */
export const createGateIcon = (options: GateIconOptions): L.DivIcon => {
    const box = options.hitSize ?? options.size;
    return L.divIcon({
        className: options.className,
        html: gateIconHtml(options),
        iconSize: [box, box],
        iconAnchor: [box / 2, box / 2],
    });
};

/**
 * The legend's Gate swatch.
 *
 * Colours come from the same constants the marker's HTML does, so the legend
 * cannot describe a gate the map is not drawing; only the door glyph is written
 * as JSX, because the strip is React and the marker is a Leaflet HTML string.
 */
export const GateSwatch: FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
    <span
        className={`${className} rounded-full border-2 flex items-center justify-center shrink-0`}
        style={{ backgroundColor: GATE_FILL, borderColor: GATE_RING }}
        aria-hidden="true"
    >
        <svg
            width="7"
            height="7"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#ffffff"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {GATE_DOOR_PATHS.map((d) => (
                <path key={d} d={d} />
            ))}
        </svg>
    </span>
);

export default createGateIcon;
