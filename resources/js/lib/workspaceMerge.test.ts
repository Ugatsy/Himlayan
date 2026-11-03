import { describe, expect, it } from 'vitest';
import { mergeServerPlots, mergeSavedPlot, mergeCemeteryGisMarkers, revertUnconfirmedPositions } from './workspaceMerge';
import type { Plot } from '@/types';

/** Minimal valid Plot, overridable per test. */
function makePlot(overrides: Partial<Plot> & { id: string }): Plot {
  return {
    plot_number: overrides.id,
    section: 'A',
    lot_type: 'single',
    capacity: 1,
    status: 'available',
    computed_status: 'available',
    ...overrides,
  };
}

const CEMETERY = 'cem-a';
const OTHER_CEMETERY = 'cem-b';

describe('mergeServerPlots', () => {
  it('keeps an edit made after a poll started even when its save already finished', () => {
    const before = makePlot({ id: 'plot-1', cemetery_id: CEMETERY, lat: 16 });
    const edited = { ...before, lat: 17 };
    const result = mergeServerPlots([edited], [before], {
      cemeteryId: CEMETERY,
      localAtRequest: new Map([[before.id, before]]),
    });
    expect(result[0]).toBe(edited);
  });

  it('does not let a stale server response restore a plot that is being deleted', () => {
    // The optimistic delete has already removed it from local state; the
    // server poll that lands mid-flight still has the row, because its
    // DELETE has not committed yet. Without the deletingIds guard this is
    // exactly the race that resurrected a deleted plot.
    const prev: Plot[] = [];
    const server: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY })];

    const result = mergeServerPlots(prev, server, {
      cemeteryId: CEMETERY,
      deletingIds: new Set(['plot-1']),
    });

    expect(result.find((p) => p.id === 'plot-1')).toBeUndefined();
  });

  it('still lets a co-engineers legitimate change land for a plot that is not being deleted', () => {
    const local = makePlot({ id: 'plot-1', cemetery_id: CEMETERY, lat: 14.6, lng: 121.0 });
    const prev: Plot[] = [local];
    const server: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY, lat: 14.601, lng: 121.001 })];

    const result = mergeServerPlots(prev, server, {
      cemeteryId: CEMETERY,
      deletingIds: new Set(['some-other-plot']),
    });

    const merged = result.find((p) => p.id === 'plot-1');
    expect(merged?.lat).toBe(14.601);
    expect(merged?.lng).toBe(121.001);
  });

  it('keeps a pending-create plot even though the server does not know about it yet', () => {
    const optimistic = makePlot({ id: 'plot-new-temp', cemetery_id: CEMETERY, plot_number: 'DRAFT' });
    const prev: Plot[] = [optimistic];
    const server: Plot[] = []; // server has not persisted the create yet

    const result = mergeServerPlots(prev, server, {
      cemeteryId: CEMETERY,
      pendingIds: new Set(['plot-new-temp']),
    });

    expect(result.find((p) => p.id === 'plot-new-temp')).toBe(optimistic);
  });

  it('keeps a dirty local edit instead of the stale server copy', () => {
    const localEdit = makePlot({ id: 'plot-1', cemetery_id: CEMETERY, notes: 'local unsaved note' });
    const prev: Plot[] = [localEdit];
    const server: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY, notes: 'stale server note' })];

    const result = mergeServerPlots(prev, server, {
      cemeteryId: CEMETERY,
      dirtyIds: new Set(['plot-1']),
    });

    expect(result.find((p) => p.id === 'plot-1')?.notes).toBe('local unsaved note');
  });

  it('deleting takes priority even if the same id were somehow also marked pending or dirty', () => {
    const prev: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY })];
    const server: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY })];

    const result = mergeServerPlots(prev, server, {
      cemeteryId: CEMETERY,
      pendingIds: new Set(['plot-1']),
      dirtyIds: new Set(['plot-1']),
      deletingIds: new Set(['plot-1']),
    });

    expect(result.find((p) => p.id === 'plot-1')).toBeUndefined();
  });

  it('leaves plots from a different cemetery scope completely untouched', () => {
    const otherCemeteryPlot = makePlot({ id: 'plot-other', cemetery_id: OTHER_CEMETERY, notes: 'untouched' });
    const prev: Plot[] = [
      otherCemeteryPlot,
      makePlot({ id: 'plot-1', cemetery_id: CEMETERY }),
    ];
    const server: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY, notes: 'updated' })];

    const result = mergeServerPlots(prev, server, {
      cemeteryId: CEMETERY,
      deletingIds: new Set(['plot-other']), // even if (wrongly) marked deleting elsewhere
    });

    expect(result.find((p) => p.id === 'plot-other')).toBe(otherCemeteryPlot);
  });

  it('returns the same array reference when nothing actually changed', () => {
    const prev: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY, lat: 14.6, lng: 121.0 })];
    const server: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY, lat: 14.6, lng: 121.0 })];

    const result = mergeServerPlots(prev, server, { cemeteryId: CEMETERY });

    expect(result).toBe(prev);
  });

  it('does not return the same reference when a deleting plot is actually dropped', () => {
    const prev: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY })];
    const server: Plot[] = [makePlot({ id: 'plot-1', cemetery_id: CEMETERY })];

    const result = mergeServerPlots(prev, server, {
      cemeteryId: CEMETERY,
      deletingIds: new Set(['plot-1']),
    });

    expect(result).not.toBe(prev);
    expect(result).toHaveLength(0);
  });
});

describe('mergeSavedPlot', () => {
  it('accepts server-normalized fields while preserving newer geometry and notes', () => {
    const attempted = makePlot({ id: 'plot-1', lat: 16, notes: 'old' });
    const local = { ...attempted, lat: 17, notes: 'new' };
    const saved = { ...attempted, block_id: 'block-b', updated_at: '2026-11-03' };
    expect(mergeSavedPlot(local, saved, attempted)).toEqual({
      ...saved, lat: 17, notes: 'new',
    });
  });

  it('accepts all saved fields when the plot has not been edited again', () => {
    const attempted = makePlot({ id: 'plot-1', lat: 16 });
    const saved = { ...attempted, lat: 16.001, block_id: 'block-b' };
    expect(mergeSavedPlot(attempted, saved, attempted)).toEqual(saved);
  });
});

describe('mergeCemeteryGisMarkers', () => {
  it('replaces the switched-to cemeterys border/block/path markers with the freshly fetched set', () => {
    const stale = makePlot({ id: 'border-1', lot_type: 'border', cemetery_id: CEMETERY, lat: 1, lng: 1 });
    const prev: Plot[] = [stale];
    const fresh: Plot[] = [makePlot({ id: 'border-1', lot_type: 'border', cemetery_id: CEMETERY, lat: 2, lng: 2 })];

    const result = mergeCemeteryGisMarkers(prev, fresh, { cemeteryId: CEMETERY });

    expect(result).toHaveLength(1);
    expect(result[0].lat).toBe(2);
  });

  it('drops a border/block/path marker that no longer exists on the server', () => {
    const removed = makePlot({ id: 'block-gone', lot_type: 'block', cemetery_id: CEMETERY });
    const prev: Plot[] = [removed];

    const result = mergeCemeteryGisMarkers(prev, [], { cemeteryId: CEMETERY });

    expect(result.find((p) => p.id === 'block-gone')).toBeUndefined();
  });

  it('never touches ordinary burial plots, even ones in the same cemetery', () => {
    const regularPlot = makePlot({ id: 'plot-1', lot_type: 'single', cemetery_id: CEMETERY });
    const prev: Plot[] = [regularPlot];

    const result = mergeCemeteryGisMarkers(prev, [], { cemeteryId: CEMETERY });

    expect(result.find((p) => p.id === 'plot-1')).toBe(regularPlot);
  });

  it('never touches another cemeterys border/block/path markers', () => {
    const otherCemeteryBorder = makePlot({ id: 'border-other', lot_type: 'border', cemetery_id: OTHER_CEMETERY });
    const prev: Plot[] = [otherCemeteryBorder];

    const result = mergeCemeteryGisMarkers(prev, [], { cemeteryId: CEMETERY });

    expect(result.find((p) => p.id === 'border-other')).toBe(otherCemeteryBorder);
  });

  it('keeps a pending-create marker the fresh fetch does not know about yet', () => {
    const pendingBlock = makePlot({ id: 'block-new-temp', lot_type: 'block', cemetery_id: CEMETERY });
    const prev: Plot[] = [pendingBlock];

    const result = mergeCemeteryGisMarkers(prev, [], {
      cemeteryId: CEMETERY,
      pendingIds: new Set(['block-new-temp']),
    });

    expect(result.find((p) => p.id === 'block-new-temp')).toBe(pendingBlock);
  });

  it('keeps a locally-dirty marker the fresh fetch does not yet reflect', () => {
    const dirtyBorder = makePlot({ id: 'border-1', lot_type: 'border', cemetery_id: CEMETERY, lat: 9 });
    const prev: Plot[] = [dirtyBorder];

    const result = mergeCemeteryGisMarkers(prev, [], {
      cemeteryId: CEMETERY,
      dirtyIds: new Set(['border-1']),
    });

    expect(result.find((p) => p.id === 'border-1')?.lat).toBe(9);
  });

  it('returns the same array reference when nothing actually changed', () => {
    const marker = makePlot({ id: 'border-1', lot_type: 'border', cemetery_id: CEMETERY, lat: 1, lng: 1 });
    const prev: Plot[] = [marker];
    const fresh: Plot[] = [makePlot({ id: 'border-1', lot_type: 'border', cemetery_id: CEMETERY, lat: 1, lng: 1 })];

    const result = mergeCemeteryGisMarkers(prev, fresh, { cemeteryId: CEMETERY });

    expect(result).toBe(prev);
  });
});

describe('revertUnconfirmedPositions', () => {
  it('reverts a plot back to its pre-drag position after a failed save', () => {
    const plots: Plot[] = [makePlot({ id: 'plot-1', lat: 14.601, lng: 121.001 })]; // the failed, now-optimistic position
    const attempted = new Map([['plot-1', { lat: 14.601, lng: 121.001 }]]);
    const original = { 'plot-1': { lat: 14.6, lng: 121.0 } };

    const result = revertUnconfirmedPositions(plots, attempted, original);

    expect(result[0].lat).toBe(14.6);
    expect(result[0].lng).toBe(121.0);
  });

  it('does not revert a plot that a newer successful save already moved again', () => {
    // A second drag succeeded and moved the plot on to a third position
    // before this failed attempt's catch block ran.
    const plots: Plot[] = [makePlot({ id: 'plot-1', lat: 14.701, lng: 121.101 })];
    const attempted = new Map([['plot-1', { lat: 14.601, lng: 121.001 }]]); // the failed attempt's target
    const original = { 'plot-1': { lat: 14.6, lng: 121.0 } };

    const result = revertUnconfirmedPositions(plots, attempted, original);

    expect(result[0].lat).toBe(14.701);
    expect(result[0].lng).toBe(121.101);
  });

  it('leaves a plot untouched if it was never part of the failed attempt', () => {
    const untouched = makePlot({ id: 'plot-2', lat: 10, lng: 10 });
    const plots: Plot[] = [untouched];
    const attempted = new Map([['plot-1', { lat: 14.601, lng: 121.001 }]]);
    const original = { 'plot-1': { lat: 14.6, lng: 121.0 } };

    const result = revertUnconfirmedPositions(plots, attempted, original);

    expect(result[0]).toBe(untouched);
  });

  it('reverts every plot in a multi-select drag independently', () => {
    const plots: Plot[] = [
      makePlot({ id: 'plot-1', lat: 14.611, lng: 121.011 }),
      makePlot({ id: 'plot-2', lat: 14.621, lng: 121.021 }),
    ];
    const attempted = new Map([
      ['plot-1', { lat: 14.611, lng: 121.011 }],
      ['plot-2', { lat: 14.621, lng: 121.021 }],
    ]);
    const original = {
      'plot-1': { lat: 14.61, lng: 121.01 },
      'plot-2': { lat: 14.62, lng: 121.02 },
    };

    const result = revertUnconfirmedPositions(plots, attempted, original);

    expect(result[0].lat).toBe(14.61);
    expect(result[1].lat).toBe(14.62);
  });
});
