/**
 * Which way the phone's top edge points, in degrees clockwise from north, from
 * the device compass. iOS reports it directly (`webkitCompassHeading`); Android
 * Chrome reports an absolute `alpha` (counter-clockwise) on
 * `deviceorientationabsolute`. Desktops and phones without a magnetometer never
 * fire, so callers must treat "no heading" as normal.
 */
type CompassEvent = Pick<DeviceOrientationEvent, 'alpha' | 'absolute'> & { webkitCompassHeading?: number };

/** Compass heading of the top of the screen, or null when the event carries none. */
export function headingFromEvent(e: CompassEvent, screenAngle: number): number | null {
    let h: number | null = null;
    if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading)) h = e.webkitCompassHeading;
    else if (e.absolute && e.alpha !== null && Number.isFinite(e.alpha)) h = 360 - e.alpha;
    if (h === null) return null;
    return (((h + screenAngle) % 360) + 360) % 360;
}

/**
 * Ease an unwrapped display angle toward a 0-360 target along the short way
 * round, so the arrow never spins a full turn when crossing north.
 */
export function easeAngle(shown: number | null, target: number, factor = 0.3): number {
    if (shown === null) return target;
    const diff = ((((target - shown) % 360) + 540) % 360) - 180;
    return shown + diff * factor;
}

/** Subscribe to compass headings; returns the unsubscribe function. */
export function watchHeading(onHeading: (deg: number) => void): () => void {
    if (typeof window === 'undefined') return () => undefined;
    const type = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    const handle = (e: Event): void => {
        const h = headingFromEvent(e as DeviceOrientationEvent & { webkitCompassHeading?: number }, window.screen.orientation?.angle ?? 0);
        if (h !== null) onHeading(h);
    };
    window.addEventListener(type, handle);
    return () => window.removeEventListener(type, handle);
}

/**
 * iOS 13+ only delivers orientation events after a permission prompt, which
 * must be raised from a user tap — call this synchronously in the click handler.
 */
export function requestCompassPermission(): void {
    if (typeof DeviceOrientationEvent === 'undefined') return;
    const ctor = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
    if (typeof ctor.requestPermission === 'function') void ctor.requestPermission().catch(() => undefined);
}
