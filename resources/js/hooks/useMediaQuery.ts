import { useEffect, useState } from 'react';

/**
 * Track a CSS media query.
 *
 * The public map needs to know which layout it is in for two different reasons,
 * and neither can be answered by a Tailwind class alone: the navigator renders
 * a genuinely different component on either side of the breakpoint (a bottom
 * sheet vs. a docked panel), and the route fit needs a pixel number to reserve
 * space with, which cannot be expressed as a class on a Leaflet container.
 *
 * The initial value is read synchronously during the first render rather than
 * being set to false and corrected in an effect. Without that, the sheet would
 * briefly render as a desktop panel on a phone, the map would fit its route
 * before knowing how much room to leave, and both would visibly correct
 * themselves a frame later.
 *
 * There is no SSR in this app (`createRoot`, not `hydrateRoot`), but the
 * `typeof window` guard keeps the hook safe if that ever changes.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const list = window.matchMedia(query);

    // Re-read on subscribe: the viewport can cross the breakpoint between the
    // render that set the initial state and this effect running.
    setMatches(list.matches);

    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);

    // Safari below 14 only has the deprecated addListener/removeListener pair.
    if (typeof list.addEventListener === 'function') {
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    }

    list.addListener(onChange);
    return () => list.removeListener(onChange);
  }, [query]);

  return matches;
}