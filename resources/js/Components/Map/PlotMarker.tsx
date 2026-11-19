import React, { useMemo } from 'react';
import { Marker } from 'react-leaflet';
import L from 'leaflet';
import type { Plot } from '@/types';
import { cachedPlotIcon } from '@/lib/plotIcon';
import { FALLBACK_PLOT_LAT, FALLBACK_PLOT_LNG } from '@/constants/geo';

/**
 * Props that decide whether a marker has to be touched again.
 *
 * `onOpen` must be referentially stable — the page wraps it in `useCallback`.
 * If it is not, this component re-renders on every page render and the memo
 * below is worth nothing, because the whole point is that a keystroke in the
 * search box changes none of these.
 */
interface PlotMarkerProps {
    plot: Plot;
    zoomLevel: number;
    showAvailable: boolean;
    showOccupied: boolean;
    /** Public map passes false (no hit-testing); the Cemetery Admin embed passes true. */
    interactive: boolean;
    onOpen?: (plot: Plot) => void;
}

/**
 * One plot marker, isolated behind `React.memo`.
 *
 * The public map draws up to 10 000 of these, and every prop it receives is
 * derived from state that a search keystroke does not touch. React therefore
 * bails out of this subtree without diffing it, and — crucially — without
 * react-leaflet's update effects running. Those effects are where the cost was:
 *
 * - `position` compared by identity → `marker.setLatLng()` on every render
 * - `icon` compared by identity → `marker.setIcon()`, which destroys and
 *   recreates the marker's DOM node
 * - `eventHandlers` compared by identity → `off()` + `on()` per listener
 *
 * Each of those is memoised here, so they only change when their inputs do.
 */
function PlotMarker({ plot, zoomLevel, showAvailable, showOccupied, interactive, onOpen }: PlotMarkerProps) {
    const position = useMemo<[number, number]>(
        () => [plot.lat || FALLBACK_PLOT_LAT, plot.lng || FALLBACK_PLOT_LNG],
        [plot.lat, plot.lng],
    );

    const icon = useMemo(
        () => cachedPlotIcon(plot, zoomLevel, showAvailable, showOccupied),
        [plot, zoomLevel, showAvailable, showOccupied],
    );

    const eventHandlers = useMemo(() => {
        if (!interactive || !onOpen) return undefined;
        return {
            click: () => onOpen(plot),
            contextmenu: (e: L.LeafletMouseEvent) => {
                L.DomEvent.stopPropagation(e.originalEvent);
                onOpen(plot);
            },
        };
    }, [interactive, onOpen, plot]);

    return <Marker position={position} icon={icon} interactive={interactive} eventHandlers={eventHandlers} />;
}

export default React.memo(PlotMarker);
