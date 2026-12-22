// Worker message contract v1 (owner: orchestrator). See docs/contracts/worker-v1.md.
import type { Snapshot, Vec3 } from "../model";

/**
 * Simulated days per real second offered by the UI (worker-v1.7): 1, 5, 20 and 60 days, then
 * 1 year (365.25 days) to 1 million years per second in decades.
 */
export const RATES_DAYS_PER_S = [
  1, 5, 20, 60, 365.25, 3652.5, 36525, 365250, 3652500, 36525000, 365250000,
] as const;
export type Rate = (typeof RATES_DAYS_PER_S)[number];

export type Limits = Readonly<{
  massScaleMin: number;
  massScaleMax: number;
  addOrbitMinM: number;
  addOrbitMaxM: number;
  addMassMinKg: number;
  addMassMaxKg: number;
  stepS: number;
  maxStepsPerCall: number;
}>;

/** A starting system offered by lab.wasm (worker-v1.2). */
export type Preset = Readonly<{
  id: number;
  name: string;
  /** TDB Julian date at t = 0 for epoch presets (observed vectors); null for idealized ones. */
  epochJdTdb: number | null;
}>;

/**
 * A body template (wasm-v1.3 `lab_template_*`) or star kind (`lab_star_kind_*`, limits from
 * wasm-v1.5 `lab_star_kind_limit`) offered by the builder. Masses in kg, read from Rust.
 */
export type BuilderOption = Readonly<{
  id: number;
  name: string;
  minKg: number;
  maxKg: number;
  /** Templates: the mass used when `addBody` has `massKg: null`. Stars: the mass a new star gets. */
  defaultKg: number;
}>;

/** One merge reported by `lab_merge` (wasm-v1.4). Names are read right after the step call. */
export type Merge = Readonly<{ survivor: string; absorbed: string; timeS: number }>;

/** Edits restart the run from t = 0. `id` correlates the reply. */
export type Command =
  | { type: "init" }
  | { type: "play" }
  | { type: "pause" }
  | { type: "setRate"; daysPerS: Rate }
  | { type: "reset"; id: number }
  | { type: "setMass"; id: number; index: number; massKg: number }
  | { type: "addPlanet"; id: number; orbitM: number; massKg: number }
  | { type: "removeBody"; id: number; index: number }
  /** Builds preset `preset` from t = 0 and makes it current; `reset` then restores it. */
  | { type: "loadPreset"; id: number; preset: number }
  // worker-v1.3 builder edits. Same rules as the others (paused or halted only; then a t = 0
  // snapshot). Positions in m, velocities in m/s; z is ignored by addStar.
  | { type: "addStar"; id: number; kind: number; positionM: Vec3; velocityMS: Vec3 }
  | { type: "addCompanion"; id: number; kind: number; host: number; separationM: number }
  /** `massKg: null` uses the template default. */
  | {
      type: "addBody";
      id: number;
      template: number;
      host: number;
      orbitM: number;
      massKg: number | null;
    }
  | { type: "setState"; id: number; index: number; positionM: Vec3; velocityMS: Vec3 }
  /** worker-v1.5: sets a generated main-sequence star's age in s (wasm-v1.7 lab_set_star_age). */
  | { type: "setStarAge"; id: number; index: number; ageS: number }
  /**
   * worker-v1.6: turns star `index` into star kind `kind` with the same mass, position and
   * velocity (wasm-v1.9 lab_replace_star). Kind 5 is a black hole named "<name> (black hole)".
   */
  | { type: "replaceStar"; id: number; index: number; kind: number };

/**
 * worker-v1.5 `lab_star_age_clamped` after a committed mass edit or merging step: an aged star's
 * age was clamped to its new main-sequence lifetime, or reset to 0 outside the model's mass range.
 */
export type AgeClamped = "clamped" | "reset";

export type FailureCode = "invalid" | "encounter" | "numerical" | "notReady" | "load";

export type WorkerEvent =
  /** First event after a successful init. Followed by a snapshot. */
  | {
      type: "ready";
      limits: Limits;
      presets: readonly Preset[];
      templates: readonly BuilderOption[];
      starKinds: readonly BuilderOption[];
    }
  /** Sent after init, every accepted edit, and at most ~30 Hz while running. */
  | { type: "snapshot"; snapshot: Snapshot; running: boolean; rate: Rate }
  /** Bodies merged on contact. Sent before the snapshot in which the merge first appears. */
  | { type: "merged"; merges: readonly Merge[]; ageClamped?: AgeClamped }
  /** Edit outcome. On rejection the previous run continues unchanged. */
  | { type: "edit"; id: number; ok: true; ageClamped?: AgeClamped }
  | { type: "edit"; id: number; ok: false; code: FailureCode; message: string }
  /**
   * The run stopped itself (encounter/numerical) at the last valid snapshot, loading failed, or
   * (code notReady) play was refused or the run stopped because fewer than two bodies remain.
   */
  | { type: "halted"; code: FailureCode; message: string };
