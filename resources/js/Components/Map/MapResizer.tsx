import { useEffect } from 'react';
import { useMap } from 'react-leaflet';

/**
 * Milliseconds to wait after the last resize event before telling Leaflet.
 *
 * A window resize fires continuously while a window is dragged, and every
 * `invalidateSize()` re-reads the container size and repositions the panes and
 * the tile layer, so an undebounced listener makes the map visibly stutter.
 */
const RESIZE_DEBOUNCE_MS = 150;

/**
 * Keeps the Leaflet map's internal size in step with its container.
 *
 * Leaflet measures its container once at creation and then caches the result.
 * Anything that changes the container's size afterwards, without a window
 * resize, leaves the map rendering into the wrong area: tiles stop short of the
 * edge and drags land at the wrong coordinates. The public map has three such
 * sources.
 *
 *   1. Mount. The container is measured during the first layout pass, which can
 *      happen before fonts and images have settled.
 *   2. Window resize, including an orientation change, where the visual
 *      viewport height changes but no resize event is guaranteed on every
 *      mobile browser.
 *   3. The navigator. Below `lg` it is an absolutely positioned overlay rather
 *      than a sibling that reflows the map, so the container does not change
 *      size, but the bottom sheet's own height change is worth a final call
 *      once it has settled. At `lg` and above it is a docked sibling, so
 *      opening or collapsing it changes the container's width — which is why
 *      the ResizeObserver below matters more than the sheet alone did.
 *
 * A ResizeObserver on the container covers the general case, including the sheet
 * and any future overlay, which is why the window listeners are a belt-and-
 * braces duplicate rather than the only source.
 */
const MapResizer: React.FC = () => {
  const map = useMap();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const invalidate = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => map.invalidateSize(), RESIZE_DEBOUNCE_MS);
    };

    // One immediate call so a map created against a not-yet-settled container
    // is correct from the first frame rather than after the first resize.
    map.invalidateSize();

    window.addEventListener('resize', invalidate);
    window.addEventListener('orientationchange', invalidate);

    const container = map.getContainer();
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(invalidate) : null;
    observer?.observe(container);

    return () => {
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener('resize', invalidate);
      window.removeEventListener('orientationchange', invalidate);
      observer?.disconnect();
    };
  }, [map]);

  return null;
};

export default MapResizer;