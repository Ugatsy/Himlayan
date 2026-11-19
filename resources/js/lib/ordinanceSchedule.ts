/**
 * Pure rules for the Cemetery Admin Ordinance schedule editor. The server
 * (OrdinanceController::assertValidSchedule) is the authority; validate()
 * mirrors it so the clerk sees the problem before typing the confirm word.
 */

/** One ordinance period as the editor holds it. `id` null = not saved yet. */
export interface PeriodRow {
  id: number | null;
  start_year: number | null;
  /** "Year To"; null = Present (the ordinance in force). */
  max_year: number | null;
  label: string;
  indAnnual: number;
  indDecade: number;
  famAnnual: number;
}

interface RateRow {
  ordinance_id?: number | null;
  max_year: number | null;
  start_year?: number | null;
  label?: string | null;
  annual: number;
  decade?: number | null;
}

export interface OrdinanceFees {
  is_saved?: boolean;
  individual_rates?: RateRow[];
  family_rates?: RateRow[];
}

/** Mirrors App\Models\Ordinance::periodLabel(). */
export function periodLabel(start: number | null, end: number | null): string {
  if (end === null) return start === null ? 'Current' : `${start} - Present`;
  return start === null ? `Up to ${end}` : `${start} - ${end}`;
}

/** Chronological: oldest first, the ordinance in force last. */
export function sortPeriods(rows: PeriodRow[]): PeriodRow[] {
  return [...rows].sort((a, b) => (a.max_year ?? Infinity) - (b.max_year ?? Infinity));
}

/** The two per-lot-type rate tables from GET /api/ordinance, zipped into one row per period. */
export function rowsFromFees(fees: OrdinanceFees): PeriodRow[] {
  const family = fees.family_rates ?? [];
  return sortPeriods((fees.individual_rates ?? []).map((r, i) => ({
    id: fees.is_saved === false ? null : (r.ordinance_id ?? null),
    start_year: r.start_year ?? null,
    max_year: r.max_year,
    label: r.label ?? '',
    indAnnual: Number(r.annual ?? 0),
    indDecade: Number(r.decade ?? Number(r.annual ?? 0) * 10),
    famAnnual: Number((family.find((f) => f.max_year === r.max_year) ?? family[i])?.annual ?? 0),
  })));
}

/** A label written for an open period ("2013 - Present") goes stale once it is closed. */
const closedLabel = (label: string): string => (/present\s*$/i.test(label) ? '' : label);

/**
 * Enact a new ordinance: it starts this year (or the year after the one in
 * force, if that already started this year), runs to Present, and the
 * previous Present period is closed the year before. Rates start from the
 * previous ordinance's so the clerk edits rather than retypes.
 */
export function addOrdinance(rows: PeriodRow[], currentYear: number): PeriodRow[] {
  const sorted = sortPeriods(rows);
  const open = sorted.find((r) => r.max_year === null);
  const start = Math.max(currentYear, (open?.start_year ?? currentYear - 1) + 1);

  const closed = sorted.map((r) => (r === open ? { ...r, max_year: start - 1, label: closedLabel(r.label) } : r));
  return [...closed, {
    id: null,
    start_year: start,
    max_year: null,
    label: '',
    indAnnual: open?.indAnnual ?? 0,
    indDecade: open?.indDecade ?? 0,
    famAnnual: open?.famAnnual ?? 0,
  }];
}

/**
 * Change a period's Year From. For an unsaved ordinance in force, the period
 * before it follows along (closes the year before the new start), so the two
 * never overlap or leave a gap while the clerk is still deciding the year.
 */
export function setStartYear(rows: PeriodRow[], index: number, start: number | null): PeriodRow[] {
  const next = rows.map((r, i) => (i === index ? { ...r, start_year: start } : r));
  const row = next[index];
  const prev = next[index - 1];
  if (row.id === null && row.max_year === null && start !== null && prev !== undefined) {
    next[index - 1] = { ...prev, max_year: Math.max(start - 1, prev.start_year ?? start - 1) };
  }
  return next;
}

/** Removing the ordinance in force puts the previous one back in force. */
export function removePeriod(rows: PeriodRow[], index: number): PeriodRow[] {
  const removed = rows[index];
  const next = rows.filter((_, i) => i !== index);
  if (removed.max_year === null && next.length > 0) {
    const last = next.length - 1;
    next[last] = { ...next[last], max_year: null };
  }
  return next;
}

/** First problem with the schedule, or null. Same rules and wording as the server. */
export function validate(rows: PeriodRow[]): string | null {
  const sorted = sortPeriods(rows);
  const name = (r: PeriodRow): string => r.label.trim() || periodLabel(r.start_year, r.max_year);

  if (sorted.filter((r) => r.max_year === null).length !== 1) {
    return 'Exactly one ordinance must be in force (Year To = Present).';
  }
  const years = sorted.flatMap((r) => (r.max_year === null ? [] : [r.max_year]));
  if (new Set(years).size !== years.length) return 'Two ordinances cannot end in the same year.';

  let previousEnd: number | null = null;
  for (const r of sorted) {
    if (r.start_year !== null && r.max_year !== null && r.start_year > r.max_year) {
      return `"${name(r)}": Year From (${r.start_year}) is after Year To (${r.max_year}).`;
    }
    if (r.start_year !== null && previousEnd !== null && r.start_year < previousEnd) {
      return `"${name(r)}" starts in ${r.start_year}, but the previous ordinance runs until ${previousEnd}.`;
    }
    if (r.max_year === null && r.start_year === null && sorted.length > 1) {
      return 'The ordinance in force needs a Year From.';
    }
    previousEnd = r.max_year;
  }
  return null;
}

/** Body for PUT /api/ordinance. A blank label lets the server name the period from its years. */
export function toPayload(rows: PeriodRow[]): { periods: Array<Record<string, number | string | null>> } {
  return {
    periods: sortPeriods(rows).map((r) => ({
      id: r.id,
      name: r.label.trim(),
      start_year: r.start_year,
      end_year: r.max_year,
      individual_rate_per_year: r.indAnnual,
      individual_decade_rate: r.indDecade > 0 ? r.indDecade : null,
      family_rate_per_sqm: r.famAnnual,
    })),
  };
}
