import { describe, expect, it } from 'vitest';
import { PATH_MIN_SEGMENT_METERS, PATH_NODE_SNAP_METERS } from '../constants/geo';
import { snapToExistingNode, validateDraftChain, validateSplit, type PathVertex } from './pathNetwork';

const vertices: PathVertex[] = [
  { id: 'start', lat: 16.518, lng: 121.1806, nodeType: 'path', isAccessible: true },
  { id: 'end', lat: 16.5181, lng: 121.1806, nodeType: 'path', isAccessible: true },
];
const edges = [{ id: 'edge', fromId: 'start', toId: 'end' }];

describe('close walkway nodes', () => {
  it('keeps a point about 0.67 m away separate while snapping near duplicates', () => {
    expect(snapToExistingNode([16.518006, 121.1806], vertices, PATH_NODE_SNAP_METERS)).toBeNull();
    expect(snapToExistingNode([16.518002, 121.1806], vertices, PATH_NODE_SNAP_METERS)?.id).toBe('start');
  });

  it('accepts short draft segments and rejects near duplicates', () => {
    expect(validateDraftChain([[16.518, 121.1806], [16.518006, 121.1806]], PATH_MIN_SEGMENT_METERS)).toBeNull();
    expect(validateDraftChain([[16.518, 121.1806], [16.518002, 121.1806]], PATH_MIN_SEGMENT_METERS)).not.toBeNull();
  });

  it('uses the same half-meter minimum when inserting a node', () => {
    expect(validateSplit('edge', [16.518006, 121.1806], vertices, edges)).toBeNull();
    expect(validateSplit('edge', [16.518002, 121.1806], vertices, edges)).toBe('degenerate-split');
  });
});
