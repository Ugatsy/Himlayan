import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import type { Plot } from '@/types';

// Exercise the real Leaflet handler without mounting the map or starting a browser.
const source = ts.createSourceFile(
  'workspace.tsx',
  readFileSync(new URL('../Pages/Engineer/EngineerWorkspacePage.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX,
);
let handlerSource = '';
function findHandler(node: ts.Node): void {
  if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'dragend'
    && ts.isArrowFunction(node.initializer)
    && node.initializer.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)) {
    handlerSource = node.initializer.getText(source);
  }
  ts.forEachChild(node, findHandler);
}
findHandler(source);

describe('rapid marker drags', () => {
  it.each(['success', 'failure'])('does not clear a newer gesture when an older save ends with %s', async (outcome) => {
    let resolveSave: (value: unknown) => void = () => {};
    let rejectSave: (reason: Error) => void = () => {};
    const pending = new Promise((resolve, reject) => { resolveSave = resolve; rejectSave = reject; });
    const plot: Plot = {
      id: 'lot-a', plot_number: 'A-1', lot_type: 'single', section: 'A',
      capacity: 1, status: 'available', computed_status: 'available', lat: 1, lng: 1,
    };
    const dragStartLatLngRef = { current: { lat: 1, lng: 1 } as { lat: number; lng: number } | null };
    const dragStartPlotsPositionsRef = { current: { 'lot-a': { lat: 1, lng: 1 } } };
    const dragOtherMarkersRef = { current: [] };
    const dragLastGoodPosRef = { current: { lat: 1, lng: 1 } };
    const isDraggingRef = { current: true };
    const put = vi.fn(() => pending);
    const otherPlot = { ...plot, id: 'lot-b', lat: 9, lng: 9 };
    const context = {
      plot, plots: [plot], plotsRef: { current: [plot, otherPlot] }, selectedPlots: [],
      activeCemeteryId: 'cem-a', polygonCoords: [],
      dragStartLatLngRef, dragStartPlotsPositionsRef, dragOtherMarkersRef, dragLastGoodPosRef, isDraggingRef,
      cancelScheduledSetPlots: vi.fn(), getActiveBoundaryPolygon: () => [],
      syncBlockMembership: (plots: Plot[]) => ({ plots, sectionChanges: [] }),
      setPlots: vi.fn(), setSelectedPlots: vi.fn(), setSelectedPlot: vi.fn(),
      markDirty: vi.fn(), markClean: vi.fn(), tempIdSwapRef: { current: new Map() },
      isGisMarker: () => false, window: { axios: { put } },
      summarizeAutoMatchForEngineer: () => null, setSaveStatus: vi.fn(),
      apiErrorMessage: () => 'Save failed', console: { error: vi.fn() },
    };
    expect(handlerSource).not.toBe('');
    const compiled = ts.transpileModule(`return (${handlerSource});`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const handler = new Function(...Object.keys(context), compiled)(...Object.values(context)) as
      (event: { target: { getLatLng: () => { lat: number; lng: number } } }) => Promise<void>;
    const saving = handler({ target: { getLatLng: () => ({ lat: 2, lng: 2 }) } });
    expect(put).toHaveBeenCalledWith('/api/plots/bulk', {
      plots: [{ id: 'lot-a', lat: 2, lng: 2 }],
    });
    expect(context.plotsRef.current.find((p) => p.id === 'lot-b')).toBe(otherPlot);

    const nextStart = { lat: 3, lng: 3 };
    const nextPositions = { 'lot-a': nextStart };
    dragStartLatLngRef.current = nextStart;
    dragStartPlotsPositionsRef.current = nextPositions;
    isDraggingRef.current = true;
    if (outcome === 'success') resolveSave({ data: { data: { plots: [] } } });
    else rejectSave(new Error('Network failed'));
    await saving;

    expect(dragStartLatLngRef.current).toBe(nextStart);
    expect(dragStartPlotsPositionsRef.current).toBe(nextPositions);
    expect(isDraggingRef.current).toBe(true);
  });
});
