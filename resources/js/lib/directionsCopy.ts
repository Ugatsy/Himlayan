/**
 * Turn-by-turn copy for the public map's walking route.
 *
 * The routing service returns the geometry of every walkway node on the route
 * plus whatever human name that node happens to carry. Most nodes carry none:
 * a cemetery walkway is a chain of junctions, and only a handful are named
 * ("Main Gate", "Chapel Corner"). This module turns that mixed list into
 * sentences a visitor can follow, and into a shorter list for display.
 *
 * Two invariants hold here:
 *
 *   1. A node id is never shown. Ids like `pn-f7d6712c-8b1a-4c02-9f77-...`
 *      are internal identifiers with no meaning to a visitor, so anything that
 *      matches an id shape is treated as having no label at all.
 *   2. Nothing here touches the DOM, the network, or any global state. These
 *      are pure functions over a step list, so the same copy is produced on the
 *      live map, inside the step pager, and in the generated offline map file.
 *
 * Coordinate convention is unchanged: every position is `[lat, lng]`.
 */

import type { PathStep } from '@/types';

/**
 * Node-id prefixes the walkway network uses, plus a bare UUID shape.
 *
 * Checked against the whole candidate label, not a substring, so a genuine
 * name that merely contains a hyphen ("Gate-2 South") is still treated as a
 * name. The trailing character class requires at least 8 hex-ish characters,
 * which is long enough to clear every real label in the data.
 */
const ID_LIKE_PATTERNS: RegExp[] = [
  /^(pn|path|node)-[0-9a-f-]{8,}$/i,
  /^[0-9a-f]{8}-[0-9a-f]{4}-/i,
];

/** Prefix marking the synthetic final step from the walkway onto the lot. */
const APPROACH_PREFIX = 'approach-';

/**
 * Sentence used for a stretch of walkway with no named node on it.
 *
 * Shared by `describeStep` and `condenseSteps` so a merged row reads exactly
 * like the individual rows it replaces.
 */
export const UNNAMED_WALK_SENTENCE = 'Continue along the walkway';

/**
 * The node's own name, before any sentence was built from it.
 *
 * `PathStep.label` may already hold a full sentence by the time a step reaches
 * this module, which would make every step look "named" and stop anything from
 * merging. `nodeLabel` is the untouched server value, so namedness can always
 * be judged from the underlying data rather than from prose.
 */
function sourceLabel(step: PathStep): string | null {
  return step.nodeLabel !== undefined ? step.nodeLabel ?? null : step.label ?? null;
}

/**
 * True when a step's `nodeId` is the synthetic step onto the visitor's lot,
 * rather than a real walkway node. Those steps are created by the page, not by
 * the routing service, and already carry their own sentence.
 */
function isApproachStep(step: PathStep): boolean {
  return step.nodeId.startsWith(APPROACH_PREFIX);
}

/**
 * True when a label is absent, blank, or is really a node id.
 *
 * Kept separate from `humanLabel` so the display layer can reason about
 * "has no usable name" without re-deriving the id heuristic.
 */
export function hasHumanLabel(raw?: string | null): boolean {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') return false;
  return !ID_LIKE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * The usable human name for a step, or null when there is not one.
 *
 * An id-shaped value counts as no label at all, so callers never have to
 * remember to filter ids out at the render site.
 */
export function humanLabel(raw?: string | null): string | null {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') return null;
  if (ID_LIKE_PATTERNS.some((pattern) => pattern.test(trimmed))) return null;
  return trimmed;
}

/**
 * The sentence shown for one step of the route.
 *
 * Three cases, in the order a visitor meets them:
 *   - the first step names the gate the walk starts from,
 *   - the final approach step keeps the page's own "Walk onto Lot #..." copy,
 *   - everything in between names the next landmark, or describes the plain
 *     fact of continuing when the walkway node has no name.
 *
 * `index` is the step's position in the route, so the caller must pass the
 * uncondensed index: a merged display step still reads as a mid-route step.
 */
export function describeStep(step: PathStep, index: number, gateLabel: string | null): string {
  const named = humanLabel(sourceLabel(step));

  if (index === 0) {
    return `Start at ${gateLabel || named || 'the main gate'}`;
  }

  // The approach step already reads as a complete instruction ("Walk onto Lot
  // #4"). Rewriting it would lose the lot number the page put there.
  if (isApproachStep(step)) {
    return humanLabel(step.label) ?? 'Walk onto the lot';
  }

  return named ? `Continue to ${named}` : UNNAMED_WALK_SENTENCE;
}

/**
 * Condense a route into the steps worth showing a visitor.
 *
 * A walk across a cemetery can cross dozens of unlabelled junctions, and a list
 * of thirty identical "Continue along the walkway" rows tells the visitor
 * nothing. This collapses each run of unlabelled middle steps into one row that
 * carries the total distance of the run, so the list reads as: leave the gate,
 * walk this far, reach this landmark, step onto the lot.
 *
 * Rules, and why each one:
 *   - The first step is never merged. It is the gate, which is the one point on
 *     the route the visitor must start from.
 *   - An approach step is never merged, and never absorbs the step before it,
 *     because it changes the meaning of what follows it.
 *   - A named step is never merged into a run either. The run closes at the last
 *     unnamed node and the named node stays its own row, so the row that
 *     announces a landmark is not also carrying the walk up to it.
 *   - A merged run keeps the LAST node's id and position, so the row points at
 *     where the visitor ends up rather than where the run started.
 *   - Distances are summed, so the condensed list still totals the walk.
 *
 * This is for DISPLAY ONLY. The route line must keep using every vertex from
 * the original list, or the drawn path would cut corners the walk does not.
 */
export function condenseSteps(steps: PathStep[]): PathStep[] {
  if (steps.length === 0) return [];

  const condensed: PathStep[] = [];

  /** Index in `steps` of the first step of the run being accumulated. */
  let runStart = -1;

  const flushRun = (endIndex: number): void => {
    if (runStart === -1) return;
    // The run closes on its last member, so the row points at the destination
    // of the run and carries the whole distance walked to reach it. The first
    // member's own leg is included, since that is the distance from the
    // previously emitted row to the start of this run.
    const last = steps[endIndex];
    const runDistance = steps
      .slice(runStart, endIndex + 1)
      .reduce((total, step) => total + (step.distanceFromPrevious || 0), 0);

    condensed.push({
      ...last,
      nodeLabel: null,
      label: UNNAMED_WALK_SENTENCE,
      distanceFromPrevious: runDistance,
      kind: 'walk',
    });
    runStart = -1;
  };

  steps.forEach((step, index) => {
    const mergeable = index > 0 && !hasHumanLabel(sourceLabel(step)) && !isApproachStep(step);

    if (mergeable) {
      if (runStart === -1) runStart = index;
      return;
    }

    // A named or approach step ends any run in progress before it is emitted.
    // Its `label` passes through untouched, because it may already be a finished
    // sentence built by the page and rewriting prose here would fight whoever
    // wrote it. The one exception is an id-shaped label, which is never allowed
    // through: a caller that passed raw router output would otherwise have the
    // id printed on the map.
    flushRun(index - 1);
    condensed.push({
      ...step,
      label: hasHumanLabel(step.label)
        ? step.label
        : humanLabel(sourceLabel(step)) ?? UNNAMED_WALK_SENTENCE,
      kind: index === 0 ? 'gate' : isApproachStep(step) ? 'approach' : 'walk',
    });
  });

  flushRun(steps.length - 1);

  return condensed;
}