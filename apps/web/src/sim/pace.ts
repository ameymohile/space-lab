// worker-v1.7 fast time: picks the external step h per rate and measures the achieved rate.
// Pure and clock-free so tests drive it with numbers. Erasable TypeScript only (Node runs it).
import type { RateLimit } from "../model";

/** The step ladder of worker-v1.7, in s: 1 h, 6 h, 1 d, 5 d, 30 d. */
export const STEP_LADDER_S = [3600, 21_600, 86_400, 432_000, 2_592_000] as const;
/** Wall time the planned steps of one ~33 ms frame may cost, in ms. */
export const FRAME_BUDGET_MS = 8;
/** A smaller step is taken again only when it fits this fraction of the budget (no flapping). */
export const STEP_DOWN_FRACTION = 0.7;
/** After an ENCOUNTER retry the lowered h is kept for this long, in ms of wall time. */
export const ENCOUNTER_HOLD_MS = 10_000;
/** Window of the achieved-rate moving average, and the shortest span it reports, in ms. */
export const ACHIEVED_WINDOW_MS = 1000;
export const ACHIEVED_MIN_SPAN_MS = 500;
/** Starting guess of wall ms per trial pair evaluation, replaced by measurement after one tick. */
export const DEFAULT_MS_PER_WORK = 5e-6;
/** Core bisects an interval at most 12 times (simulation-core MAX_SUBSTEP_DEPTH). */
const MAX_DEPTH = 12;

/**
 * Substeps core is expected to take per interval of h when the largest interval that passes its
 * guards is `dtStar` (s): the next power of two of h / dtStar, 1 when h fits or dtStar is unknown.
 */
export function substepsAt(hS: number, dtStarS: number): number {
  if (!(dtStarS > 0) || !Number.isFinite(dtStarS) || hS <= dtStarS) return 1;
  return 2 ** Math.min(MAX_DEPTH, Math.ceil(Math.log2(hS / dtStarS) - 1e-9));
}

/** Predicted wall ms of one frame (tickMs of wall clock) at `daysPerS` with step h. */
export function frameCostMs(
  hS: number,
  daysPerS: number,
  pairs: number,
  msPerWork: number,
  dtStarS: number,
  tickMs: number,
): number {
  const steps = ((daysPerS * 86_400) / hS) * (tickMs / 1000);
  // Same upper bound as the engine's work count: 4s - 2 trial force sweeps per interval.
  return steps * pairs * (4 * substepsAt(hS, dtStarS) - 2) * msPerWork;
}

/**
 * Index of the smallest ladder step, up to `maxIndex`, whose frame cost fits `budgetMs`. When none
 * fits, the cheapest one per simulated day (the smaller h within 10% of the cheapest): an orbit
 * that forces substeps makes a larger h no cheaper, only less accurate.
 */
export function smallestFitting(
  daysPerS: number,
  pairs: number,
  msPerWork: number,
  dtStarS: number,
  tickMs: number,
  maxIndex: number,
  budgetMs: number,
): number {
  const costs: number[] = [];
  for (let i = 0; i <= maxIndex; i++) {
    const h = STEP_LADDER_S[i] as number;
    const cost = frameCostMs(h, daysPerS, pairs, msPerWork, dtStarS, tickMs);
    if (cost <= budgetMs) return i;
    costs.push(cost);
  }
  const cheapest = Math.min(...costs);
  const index = costs.findIndex((c) => c <= 1.1 * cheapest);
  return index < 0 ? maxIndex : index;
}

export type TickReport = Readonly<{
  nowMs: number;
  /** Wall ms spent in step calls this tick. */
  ms: number;
  /** Sum of lab_last_work over the tick's step calls. */
  work: number;
  /** Largest lab_last_substeps and smallest lab_last_min_substep_s of the tick (null if none). */
  maxSubsteps: number;
  minSubstepS: number | null;
  /** True when planned steps were dropped because the tick's time budget ran out. */
  dropped: boolean;
  elapsedS: number;
}>;

/** Mutable pacing state owned by one worker runtime. */
export type Pace = {
  index: number;
  msPerWork: number;
  /** Largest interval core is known to accept without substeps, in s (Infinity if unknown). */
  dtStarS: number;
  /** Wall time until which h stays at or below `holdIndex` after an ENCOUNTER retry. */
  holdUntilMs: number;
  holdIndex: number;
  /** Wall times of ticks that dropped steps, within the achieved window. */
  drops: number[];
  samples: { t: number; e: number }[];
};

export function createPace(): Pace {
  return {
    index: 0,
    msPerWork: DEFAULT_MS_PER_WORK,
    dtStarS: Number.POSITIVE_INFINITY,
    holdUntilMs: Number.NEGATIVE_INFINITY,
    holdIndex: STEP_LADDER_S.length - 1,
    drops: [],
    samples: [],
  };
}

/** Forgets the run (an edit rebuilt it at the default h). The measured machine speed is kept. */
export function resetPace(p: Pace): void {
  p.index = 0;
  p.dtStarS = Number.POSITIVE_INFINITY;
  p.holdUntilMs = Number.NEGATIVE_INFINITY;
  p.holdIndex = STEP_LADDER_S.length - 1;
  restartMeter(p);
}

/** Starts a fresh achieved-rate window (play, a rate change, an edit). */
export function restartMeter(p: Pace): void {
  p.drops = [];
  p.samples = [];
}

export const stepOf = (p: Pace): number => STEP_LADDER_S[p.index] as number;

/** Chooses the ladder index for the next frame; returns it (and stores it in `p.index`). */
export function chooseStep(
  p: Pace,
  daysPerS: number,
  pairs: number,
  nowMs: number,
  tickMs: number,
): number {
  const maxIndex = nowMs < p.holdUntilMs ? p.holdIndex : STEP_LADDER_S.length - 1;
  const args = [daysPerS, pairs, p.msPerWork, p.dtStarS, tickMs, maxIndex] as const;
  const fit = smallestFitting(...args, FRAME_BUDGET_MS);
  const current = Math.min(p.index, maxIndex);
  p.index =
    fit >= current
      ? fit
      : Math.min(current, smallestFitting(...args, FRAME_BUDGET_MS * STEP_DOWN_FRACTION));
  return p.index;
}

/** Records an ENCOUNTER retry at ladder index `index` (already applied to the engine). */
export function holdAfterEncounter(p: Pace, index: number, nowMs: number): void {
  p.index = index;
  p.holdIndex = index;
  p.holdUntilMs = nowMs + ENCOUNTER_HOLD_MS;
}

/** Folds one tick's measurements into the pacing state and the achieved-rate window. */
export function observe(p: Pace, r: TickReport): void {
  const h = stepOf(p);
  if (r.work >= 1000 && r.ms >= 0 && Number.isFinite(r.ms)) {
    p.msPerWork = 0.7 * p.msPerWork + 0.3 * (r.ms / r.work);
  }
  // Core halves until the guards pass, so the largest passing interval lies in [min, 2 min):
  // take the geometric middle.
  if (r.maxSubsteps > 1 && r.minSubstepS !== null) p.dtStarS = r.minSubstepS * Math.SQRT2;
  else if (r.maxSubsteps === 1 && p.dtStarS < h) p.dtStarS = Number.POSITIVE_INFINITY;
  const since = r.nowMs - ACHIEVED_WINDOW_MS;
  if (r.dropped) p.drops.push(r.nowMs);
  p.drops = p.drops.filter((t) => t >= since);
  p.samples.push({ t: r.nowMs, e: r.elapsedS });
  // Keep one sample at or before the window start so the span covers the full window.
  while (p.samples.length > 2 && (p.samples[1] as { t: number }).t <= since) p.samples.shift();
}

/** Simulated days per wall second over the window; null until it spans ACHIEVED_MIN_SPAN_MS. */
export function achievedDaysPerS(p: Pace): number | null {
  const first = p.samples[0];
  const last = p.samples.at(-1);
  if (!first || !last || last.t - first.t < ACHIEVED_MIN_SPAN_MS) return null;
  return (last.e - first.e) / 86_400 / ((last.t - first.t) / 1000);
}

/**
 * Why the achieved rate falls short of `daysPerS` (below 90%): a recent ENCOUNTER retry, or steps
 * dropped at the tick budget. Null when it does not fall short, or no cause was seen (for example
 * a throttled background tab).
 */
export function limitOf(p: Pace, daysPerS: number, nowMs: number): RateLimit | null {
  const achieved = achievedDaysPerS(p);
  if (achieved === null || achieved >= 0.9 * daysPerS) return null;
  if (nowMs < p.holdUntilMs) return "encounter";
  return p.drops.length > 0 ? "budget" : null;
}
