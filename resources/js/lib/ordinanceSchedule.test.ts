import { describe, expect, it } from 'vitest';
import { addOrdinance, removePeriod, rowsFromFees, setStartYear, toPayload, validate, type PeriodRow } from './ordinanceSchedule';

const row = (over: Partial<PeriodRow>): PeriodRow => ({
  id: 1, start_year: null, max_year: null, label: '', indAnnual: 20, indDecade: 200, famAnnual: 8, ...over,
});

const schedule: PeriodRow[] = [
  row({ id: 1, label: 'Before 2002', max_year: 2001 }),
  row({ id: 2, label: '2002 - 2013', start_year: 2002, max_year: 2013, indAnnual: 70 }),
  row({ id: 3, label: '2013 - Present', start_year: 2013, max_year: null, indAnnual: 200, indDecade: 2000, famAnnual: 80 }),
];

describe('ordinance schedule', () => {
  it('adds "<this year> - Present" and closes the old one the year before, clearing its stale label', () => {
    const next = addOrdinance(schedule, 2026);

    expect(next).toHaveLength(4);
    expect(next[2]).toMatchObject({ id: 3, max_year: 2025, label: '' });
    expect(next[3]).toMatchObject({ id: null, start_year: 2026, max_year: null, indAnnual: 200, famAnnual: 80 });
    expect(validate(next)).toBeNull();
  });

  it('starts the new ordinance next year when the one in force already began this year', () => {
    const next = addOrdinance([row({ id: 9, start_year: 2026, max_year: null })], 2026);
    expect(next[0].max_year).toBe(2026);
    expect(next[1].start_year).toBe(2027);
  });

  it('moves the previous Year To along when an unsaved ordinance changes its Year From', () => {
    const next = setStartYear(addOrdinance(schedule, 2026), 3, 2028);
    expect(next[2].max_year).toBe(2027);
    expect(validate(next)).toBeNull();
  });

  it('puts the previous ordinance back in force when the current one is removed', () => {
    const next = removePeriod(addOrdinance(schedule, 2026), 3);
    expect(next[2].max_year).toBeNull();
    expect(validate(next)).toBeNull();
  });

  it('allows a shared boundary year but rejects overlaps, gaps in force and inverted years', () => {
    expect(validate(schedule)).toBeNull();
    expect(validate(schedule.map((r) => (r.id === 3 ? { ...r, start_year: 2010 } : r))))
      .toBe('"2013 - Present" starts in 2010, but the previous ordinance runs until 2013.');
    expect(validate(schedule.map((r) => ({ ...r, max_year: null })))).toMatch(/Exactly one/);
    expect(validate(schedule.map((r) => (r.id === 2 ? { ...r, start_year: 2020 } : r)))).toMatch(/is after Year To/);
  });

  it('loads built-in defaults as unsaved rows and sends blank labels for the server to name', () => {
    const rows = rowsFromFees({
      is_saved: false,
      individual_rates: [{ ordinance_id: 5, max_year: null, start_year: 2013, annual: 200, decade: 2000 }],
      family_rates: [{ max_year: null, annual: 80 }],
    });
    expect(rows[0]).toMatchObject({ id: null, famAnnual: 80 });
    expect(toPayload(rows).periods[0]).toMatchObject({ id: null, name: '', end_year: null, family_rate_per_sqm: 80 });
  });
});
