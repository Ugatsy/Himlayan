import { useMediaQuery } from './useMediaQuery';
import { DESKTOP_BREAKPOINT_PX, MD_BREAKPOINT_PX } from '@/constants/geo';

/**
 * True at Tailwind's `lg` breakpoint and above, where the pathfinding navigator
 * is a docked side panel rather than a bottom sheet.
 *
 * The width comes from geo.ts so the breakpoint is stated once. It is written as
 * `lg` rather than `1024px` for the same reason: the desktop branch of the
 * navigator has to agree with the `lg:` classes on the map wrapper and the
 * attribution offset.
 */
export function useIsDesktop(): boolean {
  return useMediaQuery(`(min-width: ${DESKTOP_BREAKPOINT_PX}px)`);
}

/**
 * False strictly below Tailwind's `md` breakpoint.
 *
 * Inverted because what callers actually care about is "is the public bottom tab
 * bar on screen": it is `md:hidden`, so it exists only below MD_BREAKPOINT_PX.
 * Naming the flag after the bar rather than after the breakpoint keeps the call
 * sites readable and stops someone re-deriving the inversion later.
 */
export function useHasBottomTabBar(): boolean {
  return !useMediaQuery(`(min-width: ${MD_BREAKPOINT_PX}px)`);
}