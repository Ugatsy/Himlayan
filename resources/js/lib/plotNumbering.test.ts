import { describe, expect, it } from 'vitest';
import { nextDuplicatePlotNumber } from './plotNumbering';

describe('duplicate apartment numbering', () => {
  it('advances the structure while keeping the stack section last', () => {
    expect(nextDuplicatePlotNumber('NMC-NICHES-1A', new Set())).toBe('NMC-NICHES-2A');
    expect(nextDuplicatePlotNumber('NMC-NICHES-1LOWER', new Set())).toBe('NMC-NICHES-2LOWER');
  });

  it('skips numbers taken by previous copies in the same batch', () => {
    const existing = new Set(['NMC-NICHES-2A']);
    const first = nextDuplicatePlotNumber('NMC-NICHES-1A', existing);
    existing.add(first);
    expect(first).toBe('NMC-NICHES-3A');
    expect(nextDuplicatePlotNumber('NMC-NICHES-1A', existing)).toBe('NMC-NICHES-4A');
  });

  it('keeps ordinary lot numbering and avoids repeated copy names', () => {
    expect(nextDuplicatePlotNumber('BLOCK-10', new Set(['BLOCK-11']))).toBe('BLOCK-12');
    expect(nextDuplicatePlotNumber('Unnumbered', new Set(['Unnumbered-copy']))).toBe('Unnumbered-copy-copy');
  });

  it('skips apartment structures whose first section differs from the source', () => {
    const existing = new Set(['NMC-NICHES-1A', 'NMC-NICHES-2B', 'nmc-niches-3LOWER']);
    expect(nextDuplicatePlotNumber('NMC-NICHES-1A', existing)).toBe('NMC-NICHES-4A');
  });
});
