import L from 'leaflet';
import type { Plot } from '@/types';
import { gateIconHtml } from '@/lib/gateIcon';
import { FALLBACK_PLOT_LAT, pixelsPerMeter } from '@/constants/geo';

/**
 * The public map's plot markers, as DivIcons.
 *
 * The factory itself is pure: it builds a fresh `L.DivIcon` on every call, which
 * is what react-leaflet compares against the previous `icon` prop. A new object
 * means `marker.setIcon()`, and `setIcon` tears down the marker's DOM node and
 * recreates it — so calling this inline in a render loop with 10 000 plots
 * rebuilds 10 000 DOM nodes per render, on every keystroke of the "Find a loved
 * one" search. `cachedPlotIcon` below exists to break that link.
 *
 * Keep this in step with the legend swatches in `MapStatusBar` and with the
 * engineer workspace's own `createPlotIcon`, or a lot will render one colour on
 * the map and another in the key.
 */

/** Default real-world footprint (meters) per lot type, mirroring the engineer workspace. */
const defaultMeterSize = (lotType: Plot['lot_type']): { w: number; h: number } => {
    if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') return { w: 2, h: 2 };
    if (lotType === 'block') return { w: 30, h: 20 };
    return { w: 2.5, h: 3 };
};

export const createPlotIcon = (
    plot: Plot,
    zoomLevel: number = 16,
    showAvailable: boolean = true,
    showOccupied: boolean = true,
): L.DivIcon => {
    const { computed_status, lot_type: lotType, lot_view: lotView, width, height, rotation } = plot;
    const status = computed_status;
    let color = showAvailable ? '#00c853' : '#94a3b8'; // Green (available) or neutral gray
    if (status === 'occupied' && showOccupied) color = '#ff1744'; // Red
    else if (status === 'full' && showOccupied) color = '#f59e0b'; // Amber

    // Width/height are real-world meters; scale to screen px at the plot's
    // latitude so the footprint stays geographically accurate when zooming.
    const scale = pixelsPerMeter(plot.lat ?? FALLBACK_PLOT_LAT, zoomLevel);

    const baseW = width || defaultMeterSize(lotType).w;
    const baseH = height || defaultMeterSize(lotType).h;
    const r = rotation || 0;

    let w = baseW * scale;
    let h = baseH * scale;

    // Keep path, border, and entrance nodes tappable on small screens.
    if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') {
        w = Math.max(w, 10);
        h = Math.max(h, 10);
    }

    const styleStr = `width: ${w}px; height: ${h}px; transform: rotate(${r}deg);`;

    // lot_view is the single source of truth for burial lot visuals.
    // lot_type is only used for infrastructure markers (path/border/entrance)
    // which have no lot_view.
    const view = lotView ?? lotType;

    if (lotType === 'entrance') {
        const entW = Math.max(w, 24);
        const entH = Math.max(h, 24);
        return L.divIcon({
            className: 'custom-plot-marker',
            html: gateIconHtml({
                size: entW,
                hitSize: entW,
                rotation: r,
                className: 'custom-plot-marker',
                title: plot.name || 'Main Entrance Node',
            }),
            iconSize: [entW, entH],
            iconAnchor: [entW / 2, entH / 2],
        });
    } else if (lotType === 'path') {
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: #14b8a6; border-radius: 50%; border: 2.5px solid #0f766e; box-shadow: 0 0 8px #14b8a6; cursor: pointer; ${styleStr}"></div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    } else if (lotType === 'border') {
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: #10b981; border-radius: 50%; border: 2.5px solid #047857; box-shadow: 0 0 8px #10b981; cursor: pointer; ${styleStr}"></div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    } else if (view === 'apartment') {
        // Show the number of stack positions, not deceased capacity.
        const stackLabel = plot.stacks_count != null ? String(plot.stacks_count) : '';
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 3px; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 10px; color: white; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}">${stackLabel}</div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    } else if (view === 'ground') {
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 3px; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}"><div style="width: 6px; height: 6px; border: 1.5px solid white; transform: rotate(45deg);"></div></div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    } else {
        // single / default — standard rectangle
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 2px; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}"></div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    }
};

/**
 * Entries a single plot can hold before the cache is dropped.
 *
 * Sized for the real payload rather than a round number: the public map asks
 * for up to 10 000 plots, and each one needs an entry per zoom level it is
 * viewed at. A limit below the dataset size would evict constantly and rebuild
 * every icon on every render, which is the exact cost this cache removes. A
 * DivIcon is a few hundred bytes of HTML string, so a full cache stays in the
 * low megabytes.
 */
const ICON_CACHE_LIMIT = 30000;

/**
 * Icon cache, keyed on everything `createPlotIcon` actually reads.
 *
 * Deliberately a module-level Map rather than a component `useMemo`: the key is
 * derived from the plot record and the two visibility flags, so it is reusable
 * across mounts (navigating away and back) and across the page's many renders.
 * The engineer workspace keeps its own cache for the same reason.
 *
 * Eviction is a wholesale clear rather than LRU: an LRU would need a linked
 * list plus per-hit bookkeeping on a hot path, and the failure mode of clearing
 * is one slow render — the same render every uncached caller pays anyway.
 */
const iconCache = new Map<string, L.DivIcon>();

/** Stable identity for a plot's icon inputs, without stringifying the record. */
const iconKey = (
    plot: Plot,
    zoomLevel: number,
    showAvailable: boolean,
    showOccupied: boolean,
): string =>
    [
        plot.id,
        zoomLevel,
        showAvailable ? 1 : 0,
        showOccupied ? 1 : 0,
        plot.computed_status,
        plot.lot_type,
        plot.lot_view ?? '',
        plot.width ?? '',
        plot.height ?? '',
        plot.rotation ?? '',
        plot.stacks_count ?? '',
        plot.name ?? '',
        plot.lat ?? '',
    ].join('|');

/**
 * `createPlotIcon`, memoised on the plot's visual inputs.
 *
 * The same inputs always yield the same DivIcon instance, which is what lets
 * react-leaflet skip `marker.setIcon()`. Return this from a render; never call
 * `createPlotIcon` directly there.
 */
export const cachedPlotIcon = (
    plot: Plot,
    zoomLevel: number = 16,
    showAvailable: boolean = true,
    showOccupied: boolean = true,
): L.DivIcon => {
    const key = iconKey(plot, zoomLevel, showAvailable, showOccupied);
    const hit = iconCache.get(key);
    if (hit) return hit;

    const icon = createPlotIcon(plot, zoomLevel, showAvailable, showOccupied);
    if (iconCache.size >= ICON_CACHE_LIMIT) iconCache.clear();
    iconCache.set(key, icon);
    return icon;
};

/** Drop every cached icon — for tests and for anything that swaps the palette. */
export const clearPlotIconCache = (): void => {
    iconCache.clear();
};
