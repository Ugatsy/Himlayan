import { describe, expect, it } from 'vitest';
import { lotOccupantNames } from './NavigatorDetailsTab';
import type { Plot } from '@/types';

/** Minimal valid Plot, overridable per test. */
function makePlot(overrides: Partial<Plot>): Plot {
    return {
        id: 'plot-1',
        plot_number: 'A-01',
        section: 'A',
        lot_type: 'single',
        capacity: 1,
        status: 'available',
        computed_status: 'available',
        ...overrides,
    };
}

describe('lotOccupantNames', () => {
    it('lists every non-Available occupant for an ordinary (non-apartment) lot', () => {
        const plot = makePlot({
            occupants: [{ label: 'Maria Santos' }, { label: 'Juan Santos' }, { label: 'Available' }],
        });

        expect(lotOccupantNames(plot, 'Maria Santos')).toEqual(['Maria Santos', 'Juan Santos']);
    });

    it('narrows an apartment lot to only the deceased sharing the same stack section', () => {
        const plot = makePlot({
            lot_view: 'apartment',
            occupying_contracts: [
                { id: 'c1', section: 'A', deceased: { full_name: 'Niche A Person 1' } },
                { id: 'c2', section: 'A', deceased: { full_name: 'Niche A Person 2' } },
                { id: 'c3', section: 'B', deceased: { full_name: 'Unrelated Niche B Person' } },
            ],
        });

        expect(lotOccupantNames(plot, 'Niche A Person 1')).toEqual([
            'Niche A Person 1',
            'Niche A Person 2',
        ]);
    });

    it('also draws apartment occupants from direct (contract-less) deceased records', () => {
        const plot = makePlot({
            lot_view: 'apartment',
            direct_deceased_records: [
                { id: 'd1', full_name: 'Direct A', first_name: null, last_name: null, date_of_birth: null, date_of_death: null, data_status: null, is_verified: true, section: 'C' },
                { id: 'd2', full_name: 'Direct Other', first_name: null, last_name: null, date_of_birth: null, date_of_death: null, data_status: null, is_verified: true, section: 'D' },
            ],
        });

        expect(lotOccupantNames(plot, 'Direct A')).toEqual(['Direct A']);
    });

    it('returns nothing for an apartment lot when the displayed name cannot be placed in any stack', () => {
        const plot = makePlot({
            lot_view: 'apartment',
            occupying_contracts: [{ id: 'c1', section: 'A', deceased: { full_name: 'Someone Else' } }],
        });

        expect(lotOccupantNames(plot, 'Unmatched Name')).toEqual([]);
    });
});
