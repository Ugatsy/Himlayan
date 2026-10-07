/**
 * Render counters for the map verification scripts.
 *
 * The mobile sheet has one hard requirement that cannot be seen in a
 * screenshot: dragging it must not re-render the page or report a new inset
 * until it settles. A screenshot cannot show that, so the page bumps
 * `memorialMapRender` and the sheet bumps `sheetHeightReport` on every
 * `onHeightChange`, and the Playwright check reads the two counters from
 * `window.__hmlCounters` before, during and after a drag.
 *
 * Deliberately tiny and unconditional: it runs in production too, where the
 * cost is one integer increment per render, and guarding it on `import.meta.env`
 * would silently disable the only instrumentation the check has.
 */
type Counters = Record<string, number>;

const counters: Counters = {};

const publish = (): void => {
    if (typeof window === 'undefined') return;
    (window as Window & { __hmlCounters?: Counters }).__hmlCounters = counters;
};

/** Add one to a named counter. */
export const bumpCounter = (name: string): void => {
    counters[name] = (counters[name] ?? 0) + 1;
    publish();
};
