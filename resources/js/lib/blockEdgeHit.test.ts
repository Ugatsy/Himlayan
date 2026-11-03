import { describe, expect, it } from 'vitest';
import { blockEdgeHit } from './blockEdgeHit';

const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];

describe('block border hit testing', () => {
  it('accepts clicks exactly on an edge and snaps nearby clicks onto it', () => {
    expect(blockEdgeHit({ x: 50, y: 0 }, square)).toEqual({ index: 0, point: { x: 50, y: 0 } });
    expect(blockEdgeHit({ x: 50, y: -9 }, square)).toEqual({ index: 0, point: { x: 50, y: 0 } });
  });

  it('includes the closing edge and leaves the interior available for dragging', () => {
    expect(blockEdgeHit({ x: 2, y: 50 }, square)).toEqual({ index: 3, point: { x: 0, y: 50 } });
    expect(blockEdgeHit({ x: 50, y: 50 }, square)).toBeNull();
    expect(blockEdgeHit({ x: 50, y: -10 }, square)).toBeNull();
  });

  it('handles empty outlines and repeated vertices', () => {
    expect(blockEdgeHit({ x: 0, y: 0 }, [])).toBeNull();
    expect(blockEdgeHit({ x: 0, y: 0 }, [square[0], square[0]])).toEqual({ index: 0, point: square[0] });
  });
});
