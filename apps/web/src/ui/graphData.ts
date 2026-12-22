// TASK-0060 graphs over time: pure data side (no React, no DOM), unit-tested in graphs-unit.mjs.
// A ring buffer of display-only samples copied from snapshots the UI already receives, plus axis
// tick generation. Nothing here feeds back into the simulation.
import type { Snapshot } from "../model";

/** Samples kept per series; older ones are overwritten. */
export const CAPACITY = 2000;
/** At most one sample per this many milliseconds of wall time (4 Hz). */
export const MIN_SAMPLE_MS = 250;
/** Annotations kept (merges and step-size changes); older ones are dropped. */
export const MAX_NOTES = 64;
const AU_M = 1.495978707e11;
const DAY_S = 86_400;

/** Per-body columns, aligned slot for slot with the shared time ring. NaN = no value. */
type Columns = { a: Float64Array; e: Float64Array; r: Float64Array };

export type Note = Readonly<{ day: number; kind: "merge" | "step"; text: string }>;

/** One sample as read back (oldest first). Values are AU, dimensionless, AU, |ΔE/E₀|; NaN = none. */
export type Sample = { day: number; a: number; e: number; r: number; drift: number };

/**
 * Fixed-capacity ring of samples. Every array is preallocated at construction or when a body is
 * first seen after a clear, so pushing a snapshot allocates nothing.
 */
export class GraphRing {
  readonly capacity: number;
  readonly day: Float64Array;
  readonly drift: Float64Array;
  readonly step: Float64Array;
  private readonly cols = new Map<string, Columns>();
  /** Index of the oldest sample, and how many are held. */
  private start = 0;
  private count = 0;
  private lastElapsed = Number.NaN;
  private lastStep = Number.NaN;
  notes: Note[] = [];

  constructor(capacity = CAPACITY) {
    this.capacity = capacity;
    this.day = new Float64Array(capacity);
    this.drift = new Float64Array(capacity);
    this.step = new Float64Array(capacity);
  }

  get length(): number {
    return this.count;
  }

  /** Drops every sample, note and body column (a rebuild: edit, Reset, load). */
  clear(): void {
    this.start = 0;
    this.count = 0;
    this.lastElapsed = Number.NaN;
    this.lastStep = Number.NaN;
    this.cols.clear();
    this.notes = [];
  }

  /** Physical slot of the i-th oldest sample. */
  slot(i: number): number {
    return (this.start + i) % this.capacity;
  }

  private columns(name: string): Columns {
    let c = this.cols.get(name);
    if (!c) {
      c = {
        a: new Float64Array(this.capacity).fill(Number.NaN),
        e: new Float64Array(this.capacity).fill(Number.NaN),
        r: new Float64Array(this.capacity).fill(Number.NaN),
      };
      this.cols.set(name, c);
    }
    return c;
  }

  /** The columns of a body, or undefined if it was never sampled since the last clear. */
  body(name: string): Columns | undefined {
    return this.cols.get(name);
  }

  /**
   * Records one snapshot. Returns false (and records nothing) when the simulated clock has not
   * moved since the last sample, e.g. while paused. A step size different from the previous
   * sample's adds a "step" note.
   */
  push(s: Snapshot): boolean {
    if (s.elapsedS === this.lastElapsed) return false;
    const k = this.count < this.capacity ? this.slot(this.count) : this.start;
    if (this.count < this.capacity) this.count += 1;
    else this.start = (this.start + 1) % this.capacity;
    const day = s.elapsedS / DAY_S;
    this.day[k] = day;
    const drift = Math.abs(s.energyDrift);
    this.drift[k] = Number.isFinite(drift) ? drift : Number.NaN;
    this.step[k] = s.stepS;
    // Bodies absorbed by a merge keep their column and read NaN from here on.
    for (const c of this.cols.values()) {
      c.a[k] = Number.NaN;
      c.e[k] = Number.NaN;
      c.r[k] = Number.NaN;
    }
    const bodies = s.bodies;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b) continue;
      const c = this.columns(b.name);
      const d = b.derived;
      c.a[k] = d.semiMajorAxisM === null ? Number.NaN : d.semiMajorAxisM / AU_M;
      c.e[k] = d.eccentricity ?? Number.NaN;
      const host = d.host === null ? undefined : bodies[d.host];
      if (host) {
        const dx = b.positionM[0] - host.positionM[0];
        const dy = b.positionM[1] - host.positionM[1];
        const dz = b.positionM[2] - host.positionM[2];
        c.r[k] = Math.sqrt(dx * dx + dy * dy + dz * dz) / AU_M;
      }
    }
    if (!Number.isNaN(this.lastStep) && s.stepS !== this.lastStep) {
      this.note({ day, kind: "step", text: `Step size changed to ${stepWords(s.stepS)}` });
    }
    this.lastElapsed = s.elapsedS;
    this.lastStep = s.stepS;
    return true;
  }

  /** Adds an annotation, dropping the oldest past MAX_NOTES or older than the oldest sample. */
  note(n: Note): void {
    this.notes.push(n);
    const oldest = this.count > 0 ? (this.day[this.start] ?? 0) : n.day;
    this.notes = this.notes.filter((x) => x.day >= oldest).slice(-MAX_NOTES);
  }

  /** The i-th oldest sample of a body (allocates; for tables, CSV and the readout only). */
  sample(i: number, name: string): Sample {
    const k = this.slot(i);
    const c = this.cols.get(name);
    return {
      day: this.day[k] ?? Number.NaN,
      a: c?.a[k] ?? Number.NaN,
      e: c?.e[k] ?? Number.NaN,
      r: c?.r[k] ?? Number.NaN,
      drift: this.drift[k] ?? Number.NaN,
    };
  }

  /** Index (oldest = 0) of the sample nearest a simulated day; -1 when empty. */
  nearest(day: number): number {
    let best = -1;
    let gap = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.count; i++) {
      const g = Math.abs((this.day[this.slot(i)] ?? 0) - day);
      if (g < gap) {
        gap = g;
        best = i;
      }
    }
    return best;
  }
}

/** Whether enough wall time has passed since the last sample (4 Hz cap). */
export function dueForSample(nowMs: number, lastMs: number): boolean {
  return !(nowMs - lastMs < MIN_SAMPLE_MS);
}

function stepWords(stepS: number): string {
  if (stepS < DAY_S) {
    const h = Number((stepS / 3600).toPrecision(3));
    return `${h} ${h === 1 ? "hour" : "hours"}`;
  }
  const d = Number((stepS / DAY_S).toPrecision(3));
  return `${d} ${d === 1 ? "day" : "days"}`;
}

// ---------- Axes ----------

export type Ticks = Readonly<{ min: number; max: number; step: number; values: number[] }>;

/**
 * "Nice" linear ticks (1, 2, 5 × 10ⁿ) covering [lo, hi] with about `target` intervals. The
 * returned min/max are the outer ticks, so the axis ends on labelled values. A zero or tiny span
 * is widened around its value so a constant series still gets a readable axis.
 */
export function niceTicks(lo: number, hi: number, target = 4): Ticks {
  if (!Number.isFinite(lo) || !Number.isFinite(hi))
    return { min: 0, max: 1, step: 1, values: [0, 1] };
  if (hi < lo) [lo, hi] = [hi, lo];
  let span = hi - lo;
  const scale = Math.max(Math.abs(lo), Math.abs(hi));
  if (span <= scale * 1e-12 || span === 0) {
    const pad = scale > 0 ? scale * 1e-6 : 1;
    lo -= pad;
    hi += pad;
    span = hi - lo;
  }
  const raw = span / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
  const min = Math.floor(lo / step + 1e-9) * step;
  const max = Math.ceil(hi / step - 1e-9) * step;
  const values: number[] = [];
  const n = Math.round((max - min) / step);
  for (let i = 0; i <= n; i++) values.push(roundTo(min + i * step, step));
  return { min: values[0] ?? min, max: values.at(-1) ?? max, step, values };
}

/** Removes binary noise (0.30000000000000004) relative to the tick step. */
function roundTo(v: number, step: number): number {
  const d = Math.max(0, -Math.floor(Math.log10(step)) + 1);
  return Number(v.toFixed(Math.min(d, 20)));
}

/** Decimal places a tick label needs for this step. */
export function tickDecimals(step: number): number {
  if (!(step > 0)) return 0;
  const d = -Math.floor(Math.log10(step) + 1e-9);
  return Math.max(0, Math.min(d, 15));
}

export type LogTicks = Readonly<{ minExp: number; maxExp: number; exps: number[] }>;

/**
 * Decade ticks for a log axis over the positive values in [lo, hi]. The axis spans whole decades.
 * More than `maxTicks` decades are thinned to every 2nd, 3rd... decade. Non-positive or missing
 * input falls back to 10⁻¹⁶ to 10⁰ (round-off to order one, the range a drift can take).
 */
export function logTicks(lo: number, hi: number, maxTicks = 6): LogTicks {
  if (!(lo > 0) || !(hi > 0) || !Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 1e-16;
    hi = 1;
  }
  if (hi < lo) [lo, hi] = [hi, lo];
  let minExp = Math.floor(Math.log10(lo) + 1e-9);
  let maxExp = Math.ceil(Math.log10(hi) - 1e-9);
  if (maxExp <= minExp) maxExp = minExp + 1;
  // Thin to every k-th decade, aligned to multiples of k so labels read 10⁻¹², 10⁻⁹, 10⁻⁶...
  // Alignment can add a tick, so k grows until the count fits.
  const lo10 = minExp;
  const hi10 = maxExp;
  let every = Math.max(1, Math.ceil((hi10 - lo10) / Math.max(1, maxTicks - 1)));
  for (;;) {
    minExp = Math.floor(lo10 / every) * every;
    maxExp = Math.ceil(hi10 / every) * every;
    if ((maxExp - minExp) / every + 1 <= Math.max(2, maxTicks)) break;
    every += 1;
  }
  const exps: number[] = [];
  for (let x = minExp; x <= maxExp; x += every) exps.push(x);
  return { minExp, maxExp, exps };
}

/** Finite min and max of `get(i)` over i in [0, n); null when none are finite (or > 0 for log). */
export function extent(
  n: number,
  get: (i: number) => number,
  positiveOnly = false,
): [number, number] | null {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    const v = get(i);
    if (!Number.isFinite(v) || (positiveOnly && !(v > 0))) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return lo <= hi ? [lo, hi] : null;
}

// ---------- CSV ----------

export const CSV_HEADER =
  "day,semi_major_axis_au,eccentricity,distance_from_host_au,abs_energy_drift,event";

const csvNum = (v: number) => (Number.isFinite(v) ? String(v) : "");
const csvText = (s: string) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

/**
 * Every held sample of one body as CSV, oldest first, with a header line. An annotation is written
 * on the first sample at or after its time. Empty cells mean "no value" (unbound, no host, or a
 * body no longer present).
 */
export function toCsv(ring: GraphRing, name: string): string {
  const lines = [CSV_HEADER];
  let n = 0;
  const notes = [...ring.notes].sort((p, q) => p.day - q.day);
  for (let i = 0; i < ring.length; i++) {
    const s = ring.sample(i, name);
    const events: string[] = [];
    while (n < notes.length && (notes[n]?.day ?? 0) <= s.day) events.push(notes[n++]?.text ?? "");
    lines.push(
      [
        csvNum(s.day),
        csvNum(s.a),
        csvNum(s.e),
        csvNum(s.r),
        csvNum(s.drift),
        csvText(events.join("; ")),
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
