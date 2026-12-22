// Typed wrapper over the lab.wasm exports (docs/contracts/wasm-v1.md). Only the worker uses it.
// Erasable TypeScript only (no enums or parameter properties) so Node can run it directly in tests.
import type {
  Body,
  BodyKind,
  DerivedValues,
  EndState,
  Overlays,
  Snapshot,
  StellarProvenance,
  Vec3,
} from "../model";
import type { AgeClamped, BuilderOption, FailureCode, Limits, Merge, Preset } from "./protocol";

/** Status codes returned by mutating exports. */
export const Status = { ok: 0, invalid: 1, encounter: 2, numerical: 3, notReady: 4 } as const;

/** The raw exports of lab.wasm v1. Indices are u32 on the Wasm side. */
export type LabExports = Readonly<{
  memory: WebAssembly.Memory;
  lab_reset: () => number;
  lab_set_mass: (index: number, massKg: number) => number;
  lab_add_planet: (orbitM: number, massKg: number) => number;
  lab_remove_body: (index: number) => number;
  lab_step: (count: number) => number;
  lab_steps_taken: () => number;
  lab_body_count: () => number;
  lab_body: (index: number, field: number) => number;
  lab_name_ptr: (index: number) => number;
  lab_name_len: (index: number) => number;
  lab_elapsed_s: () => number;
  lab_energy_drift: () => number;
  lab_momentum_drift: () => number;
  lab_angular_drift: () => number;
  lab_limit: (kind: number) => number;
  lab_preset_count: () => number;
  lab_preset_name_ptr: (id: number) => number;
  lab_preset_name_len: (id: number) => number;
  lab_load_preset: (id: number) => number;
  lab_epoch_jd_tdb: () => number;
  // wasm-v1.3 builder and derived observables
  lab_runnable: () => number;
  lab_add_star: (kind: number, xM: number, yM: number, vx: number, vy: number) => number;
  lab_add_companion: (kind: number, host: number, separationM: number) => number;
  lab_add_body: (template: number, host: number, orbitM: number, massKg: number) => number;
  lab_set_state: (
    index: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
  ) => number;
  lab_template_count: () => number;
  lab_template_name_ptr: (t: number) => number;
  lab_template_name_len: (t: number) => number;
  lab_template_limit: (t: number, which: number) => number;
  lab_star_kind_count: () => number;
  lab_star_kind_name_ptr: (k: number) => number;
  lab_star_kind_name_len: (k: number) => number;
  lab_derived: (index: number, field: number) => number;
  // wasm-v1.4 encounters
  lab_merge_count: () => number;
  lab_merge: (i: number, field: number) => number;
  lab_merge_name_ptr: (i: number) => number;
  lab_merge_name_len: (i: number) => number;
  lab_last_substeps: () => number;
  lab_last_min_substep_s: () => number;
  // wasm-v1.5
  lab_star_kind_limit: (k: number, which: number) => number;
  // wasm-v1.6 overlays and builder metadata
  lab_template_default: (t: number) => number;
  lab_star_kind_default: (k: number) => number;
  lab_hz_edges: (star: number, edge: number) => number;
  lab_roche_limit: (primary: number, satellite: number, rigid: number) => number;
  lab_lagrange: (primary: number, secondary: number, point: number, axis: number) => number;
  lab_lagrange_stable: (primary: number, secondary: number) => number;
  // wasm-v1.7 star age and end state
  lab_set_star_age: (index: number, ageS: number) => number;
  lab_star_age_clamped: () => number;
  lab_end_state: (index: number) => number;
  // wasm-v1.9 replace a star
  lab_replace_star: (index: number, kind: number) => number;
  // wasm-v1.10 fast time
  lab_set_step_s: (hS: number) => number;
  lab_step_s: () => number;
  lab_last_work: () => number;
}>;

const FUNCTION_EXPORTS = [
  "lab_reset",
  "lab_set_mass",
  "lab_add_planet",
  "lab_remove_body",
  "lab_step",
  "lab_steps_taken",
  "lab_body_count",
  "lab_body",
  "lab_name_ptr",
  "lab_name_len",
  "lab_elapsed_s",
  "lab_energy_drift",
  "lab_momentum_drift",
  "lab_angular_drift",
  "lab_limit",
  "lab_preset_count",
  "lab_preset_name_ptr",
  "lab_preset_name_len",
  "lab_load_preset",
  "lab_epoch_jd_tdb",
  "lab_runnable",
  "lab_add_star",
  "lab_add_companion",
  "lab_add_body",
  "lab_set_state",
  "lab_template_count",
  "lab_template_name_ptr",
  "lab_template_name_len",
  "lab_template_limit",
  "lab_star_kind_count",
  "lab_star_kind_name_ptr",
  "lab_star_kind_name_len",
  "lab_derived",
  "lab_merge_count",
  "lab_merge",
  "lab_merge_name_ptr",
  "lab_merge_name_len",
  "lab_last_substeps",
  "lab_last_min_substep_s",
  "lab_star_kind_limit",
  "lab_template_default",
  "lab_star_kind_default",
  "lab_hz_edges",
  "lab_roche_limit",
  "lab_lagrange",
  "lab_lagrange_stable",
  "lab_set_star_age",
  "lab_star_age_clamped",
  "lab_end_state",
  "lab_replace_star",
  "lab_set_step_s",
  "lab_step_s",
  "lab_last_work",
] as const;

/** Checks that an instance exposes every v1 export. Throws an Error naming what is missing. */
export function asLabExports(exports: WebAssembly.Exports): LabExports {
  const missing: string[] = FUNCTION_EXPORTS.filter((name) => typeof exports[name] !== "function");
  if (!(exports.memory instanceof WebAssembly.Memory)) missing.push("memory");
  if (missing.length > 0) {
    throw new Error(`The simulation engine is missing required exports: ${missing.join(", ")}.`);
  }
  return exports as unknown as LabExports;
}

/** Stateless wasm-v1.14 and v1.15 (`kerr_ray`) functions, independent of the solar lab's lifecycle. */
type KerrDirection = 1 | -1;
export type KerrExports = Readonly<{
  kerr_outer_horizon: (gm: number, spin: number) => number;
  kerr_inner_horizon: (gm: number, spin: number) => number;
  kerr_ergosphere: (gm: number, spin: number, thetaRad: number) => number;
  kerr_photon_orbit: (gm: number, spin: number, sign: KerrDirection) => number;
  kerr_isco: (gm: number, spin: number, sign: KerrDirection) => number;
  kerr_efficiency: (spin: number, sign: KerrDirection) => number;
  kerr_orbital_omega: (gm: number, spin: number, rM: number, sign: KerrDirection) => number;
  kerr_frame_dragging: (gm: number, spin: number, rM: number, thetaRad: number) => number;
  kerr_shadow: (
    gm: number,
    spin: number,
    inclinationRad: number,
    n: number,
    index: number,
    axis: 0 | 1,
  ) => number;
  /**
   * docs/contracts/kerr-image-v1.md. Field 0 outcome (0 escaped, 1 captured, 2 disk),
   * 1–2 θ∞ and φ∞ (escaped), 3 disk radius in m, 4 redshift g (disk), 5 crossings.
   * diskOutM = 0 means no disk. Reading several fields of one ray in a row traces once.
   */
  kerr_ray?: (
    gm: number,
    spin: number,
    inclinationRad: number,
    alphaM: number,
    betaM: number,
    diskInM: number,
    diskOutM: number,
    field: KerrRayField,
  ) => number;
}>;

export type KerrRayField = 0 | 1 | 2 | 3 | 4 | 5;
export const KerrRayOutcome = { escaped: 0, captured: 1, disk: 2 } as const;

const KERR_EXPORTS = [
  "kerr_outer_horizon",
  "kerr_inner_horizon",
  "kerr_ergosphere",
  "kerr_photon_orbit",
  "kerr_isco",
  "kerr_efficiency",
  "kerr_orbital_omega",
  "kerr_frame_dragging",
  "kerr_shadow",
  // kerr_ray (v1.15) is optional here: an older lab.wasm still serves the v1.14 readouts, and the
  // relativity worker checks kerr_ray itself so only the ray-traced image fails (TASK-0082).
] as const satisfies readonly (keyof KerrExports)[];

export function asKerrExports(exports: WebAssembly.Exports): KerrExports {
  const missing = KERR_EXPORTS.filter((name) => typeof exports[name] !== "function");
  if (missing.length > 0) {
    throw new Error(`The simulation engine is missing Kerr exports: ${missing.join(", ")}.`);
  }
  return exports as unknown as KerrExports;
}

export type Operation =
  | "reset"
  | "setMass"
  | "addPlanet"
  | "removeBody"
  | "loadPreset"
  | "addStar"
  | "addCompanion"
  | "addBody"
  | "setState"
  | "setStarAge"
  | "replaceStar"
  | "step"
  | "setStepS";

export type Outcome = { ok: true } | { ok: false; code: FailureCode; message: string };

const INVALID_MESSAGES: Record<Operation, string> = {
  reset: "The default system could not be built. Reload the page to try again.",
  setMass:
    "That mass is outside the allowed range for this body, or the body does not exist. The run is unchanged.",
  addPlanet:
    "Nova could not be added. Check that the orbit and mass are within the stated limits and that no planet has been added already. The run is unchanged.",
  removeBody:
    "That body cannot be removed. Catalog systems must keep the Sun or its remnant and at least one other body. The run is unchanged.",
  loadPreset: "That starting system does not exist. The run is unchanged.",
  addStar:
    "That star could not be added. Check the star type, that the position and velocity are numbers, and that the system has fewer than 16 bodies. The run is unchanged.",
  addCompanion:
    "That companion star could not be added. The host must be a star you added, the separation must be wider than both stars, and the system must have fewer than 16 bodies. The run is unchanged.",
  addBody:
    "That body could not be added. Check that the mass is within the stated range, that the orbit is wider than the host and the body, and that the system has fewer than 16 bodies. The run is unchanged.",
  setState:
    "That body's starting position or velocity cannot be changed. Only bodies you added can be moved, and not in the JPL Horizons system. The run is unchanged.",
  setStarAge:
    "Only generated main-sequence stars can be aged, from 0 up to their main-sequence lifetime. The run is unchanged.",
  replaceStar:
    "That star cannot be replaced. Only a star can be swapped, and its mass must be within the new star type's limits. The run is unchanged.",
  step: "The simulation refused the step request. Pause and reset to start again.",
  setStepS: "That step size is outside 60 seconds to 30 days. The run is unchanged.",
};

/** Maps an ABI status to a protocol outcome with a sentence the UI can show directly. */
export function outcome(status: number, op: Operation): Outcome {
  switch (status) {
    case Status.ok:
      return { ok: true };
    case Status.invalid:
      return { ok: false, code: "invalid", message: INVALID_MESSAGES[op] };
    case Status.encounter:
      return {
        ok: false,
        code: "encounter",
        message:
          op === "step"
            ? "Two bodies came too close for the fixed time step to stay accurate, so the run stopped at the last valid state. Reset or change the starting conditions to run again."
            : "These starting conditions put two bodies too close together. The run is unchanged.",
      };
    case Status.numerical:
      return {
        ok: false,
        code: "numerical",
        message:
          op === "step"
            ? "The calculation produced an invalid number, so the run stopped at the last valid state. Reset or change the starting conditions to run again."
            : "These starting conditions produced an invalid number. The run is unchanged.",
      };
    case Status.notReady:
      return {
        ok: false,
        code: "notReady",
        message: "The simulation is not ready yet. Wait for it to load, then try again.",
      };
    default:
      return {
        ok: false,
        code: "numerical",
        message: `The simulation engine returned an unknown status (${status}). Reset to start again.`,
      };
  }
}

const notInteger: Outcome & { ok: false } = {
  ok: false,
  code: "invalid",
  message: "That body does not exist. The run is unchanged.",
};
const notFinite: Outcome = {
  ok: false,
  code: "invalid",
  message: "Enter a number. The run is unchanged.",
};

const isIndex = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= 0xffff_ffff;

/** `lab_body` field numbers (v1, plus 10 kind and 11 template or star-kind id from v1.3, 12 the
 * builder flag from v1.6). */
const FIELD = {
  mass: 0,
  radius: 1,
  px: 2,
  py: 3,
  pz: 4,
  vx: 5,
  vy: 6,
  vz: 7,
  orbit: 8,
  catalogMass: 9,
  kind: 10,
  originId: 11,
  generated: 12,
  age: 13,
  msLifetime: 14,
} as const;

/** `lab_derived` field numbers (wasm-v1.3, field 8 from v1.5, field 9 albedo from TASK-0034, 10-11 v1.16). */
const DERIVED = {
  host: 0,
  semiMajorAxis: 1,
  eccentricity: 2,
  period: 3,
  equilibrium: 4,
  habitable: 5,
  luminosity: 6,
  teff: 7,
  provenance: 8,
  albedo: 9,
  pairFirst: 10,
  pairSecond: 11,
} as const;
/** wasm-v1.16: `lab_derived` field 0 when the host is a pair of stars (fields 10, 11). */
const PAIR_HOST = -1;

/** `lab_body` field 10, in order. */
const KINDS: readonly BodyKind[] = ["star", "planet", "moon", "small", "blackHole"];
/** `lab_derived` field 8, in order. */
const PROVENANCE: readonly StellarProvenance[] = ["observed", "zeroAgeFit", "evolved"];
/** `lab_end_state` 1-4, in order (0 is "not applicable", read as null). */
const END_STATES: readonly EndState[] = [
  "whiteDwarf",
  "whiteDwarfOrNeutronStar",
  "neutronStar",
  "neutronStarOrBlackHole",
];
/** `lab_star_age_clamped` 1-2 (0, kept, is omitted). */
const AGE_CLAMPED: readonly AgeClamped[] = ["clamped", "reset"];
/** Builder star kinds that can be aged (wasm-v1.7: kinds 0-3; 4 is the present-day Sun). */
const AGEABLE_KINDS = 4;
/** Julian year of 365.25 days, for the Gyr in readable messages. */
export const SECONDS_PER_GYR = 1e9 * 365.25 * 86_400;
const gyrText = (s: number): string => String(Number((s / SECONDS_PER_GYR).toPrecision(4)));

/** Field 11 is a small non-negative integer id; anything else (NaN: no template) is null. */
const originIdOf = (v: number): number | null => (isIndex(v) ? v : null);
/** Field 9 may not exist yet (TASK-0034): NaN or a value outside [0, 1] reads as null. */
const albedoOf = (v: number): number | null => (Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);

const endStateOf = (v: number): EndState | null =>
  v === 0 || Number.isNaN(v) ? null : (END_STATES[v - 1] as EndState);

/** A non-finite value becomes null (contract: NaN becomes null). */
const orNull = (v: number): number | null => (Number.isFinite(v) ? v : null);

export type Lab = Readonly<{
  reset: () => Outcome;
  setMass: (index: number, massKg: number) => Outcome;
  addPlanet: (orbitM: number, massKg: number) => Outcome;
  removeBody: (index: number) => Outcome;
  /**
   * Advances up to `count` fixed steps. Returns the outcome, how many steps committed (fewer than
   * `count` with an OK outcome when the engine's work budget is spent) and the merges of the call,
   * with names resolved right after it.
   */
  step: (count: number) => { outcome: Outcome; taken: number; merges: Merge[] };
  /** True when at least two bodies exist and a system is built (`lab_runnable`). */
  runnable: () => boolean;
  /**
   * wasm-v1.10: sets the external step h (60 s to 30 d) for later steps without resetting the run.
   * ENCOUNTER when the current state cannot start an interval of that length.
   */
  setStepS: (hS: number) => Outcome;
  /** wasm-v1.10: the current external step h in s. */
  stepS: () => number;
  /** Elapsed simulated time in s (`lab_elapsed_s`), for the achieved-rate meter. */
  elapsedS: () => number;
  /** wasm-v1.10: trial pair evaluations used by the most recent step call (upper bound). */
  lastWork: () => number;
  addStar: (kind: number, positionM: Vec3, velocityMS: Vec3) => Outcome;
  addCompanion: (kind: number, host: number, separationM: number) => Outcome;
  /** `massKg` null uses the template default. */
  addBody: (template: number, host: number, orbitM: number, massKg: number | null) => Outcome;
  setState: (index: number, positionM: Vec3, velocityMS: Vec3) => Outcome;
  /**
   * worker-v1.5: sets a generated main-sequence star's age (s) and rebuilds from t = 0. INVALID
   * gets a reason read from the body (not a builder star, past t_MS, outside the mass range).
   */
  setStarAge: (index: number, ageS: number) => Outcome;
  /**
   * worker-v1.6: turns star `index` into star kind `kind` (0-5) with the same mass, position and
   * velocity, and rebuilds from t = 0 (wasm-v1.9). INVALID gets a reason read from the body.
   */
  replaceStar: (index: number, kind: number) => Outcome;
  /** What the last committed edit or step did to an aged star's age; null when kept. */
  ageClamped: () => AgeClamped | null;
  /** Substep statistics of the most recent step call (wasm-v1.4). */
  substeps: () => { max: number; minS: number | null };
  /**
   * Lists templates and star kinds with mass limits and defaults (`lab_template_default`,
   * `lab_star_kind_default`, wasm-v1.6). Reads only; the run is untouched. Throws a readable
   * Error on any failure.
   */
  listBuilder: () => { templates: BuilderOption[]; starKinds: BuilderOption[] };
  /** Builds preset `id` from t = 0 and makes it current. Atomic: INVALID leaves the run as is. */
  loadPreset: (id: number) => Outcome;
  /**
   * Lists every preset with its epoch. The epoch is only readable while a preset is loaded, so
   * this loads each one in turn and finishes by loading preset 0 (the startup default). Call it
   * only at init. Throws a readable Error if any preset fails to build.
   */
  listPresets: () => Preset[];
  limits: () => Limits;
  /** A fresh snapshot with its overlays (worker-v1.4), or null if the body count or any value is
   * invalid (nothing is allocated for an out-of-range count). */
  snapshot: () => Snapshot | null;
}>;

/** Fewest bodies a runnable system has (wasm-v1.3: fewer are allowed while building, not run). */
export const MIN_BODIES = 2;
export const MAX_BODIES = 16;
/** Ceiling on presets read at init, so a corrupt count cannot drive an unbounded loop. */
export const MAX_PRESETS = 16;
/** Ceiling on templates and star kinds read at init. */
export const MAX_OPTIONS = 64;
/** Most Lagrange pairs computed per snapshot (worker-v1.4), largest secondaries first. */
export const MAX_LAGRANGE_PAIRS = 8;
/** Largest secondary-to-primary mass ratio for which Lagrange points are computed. */
export const LAGRANGE_MAX_RATIO = 0.1;

/**
 * Wraps validated exports. Range limits stay in Rust (the single source of truth): this layer
 * only rejects values that cannot cross the ABI meaningfully (non-integer index, NaN, ±∞).
 */
export function createLab(x: LabExports): Lab {
  const decoder = new TextDecoder("utf-8", { fatal: false });

  /** Reads a UTF-8 string from static memory. A fresh view each time: memory.grow detaches. */
  const text = (ptr: number, len: number): string => {
    const p = ptr >>> 0;
    const n = len >>> 0;
    if (n === 0 || n > 256 || p + n > x.memory.buffer.byteLength) return "";
    return decoder.decode(new Uint8Array(x.memory.buffer, p, n));
  };
  const name = (index: number): string => text(x.lab_name_ptr(index), x.lab_name_len(index));
  const epoch = (): number | null => {
    const jd = x.lab_epoch_jd_tdb();
    return Number.isNaN(jd) ? null : jd;
  };
  /** The current preset. Only this wrapper calls lab_load_preset, so it can track it. */
  let preset = 0;

  const vec = (index: number, first: number): Vec3 => [
    x.lab_body(index, first),
    x.lab_body(index, first + 1),
    x.lab_body(index, first + 2),
  ];

  const derived = (index: number, field: number): number => x.lab_derived(index, field);

  /** Host and habitable status are categorical: out-of-domain values are kept as NaN so the
   * snapshot fails validation instead of handing the UI a bad index. */
  const derivedValues = (index: number): DerivedValues => {
    const host = derived(index, DERIVED.host);
    const habitable = derived(index, DERIVED.habitable);
    // wasm-v1.16: the pair sentinel becomes host null plus the two star indices. Any other value,
    // or a sentinel with bad indices, is kept so the snapshot fails validation.
    const pair: readonly [number, number] | null =
      host === PAIR_HOST
        ? [derived(index, DERIVED.pairFirst), derived(index, DERIVED.pairSecond)]
        : null;
    return {
      host: Number.isNaN(host) || pair !== null ? null : host,
      pair,
      semiMajorAxisM: orNull(derived(index, DERIVED.semiMajorAxis)),
      eccentricity: orNull(derived(index, DERIVED.eccentricity)),
      periodS: orNull(derived(index, DERIVED.period)),
      equilibriumK: orNull(derived(index, DERIVED.equilibrium)),
      habitable: Number.isNaN(habitable) ? null : (habitable as -1 | 0 | 1),
      albedo: albedoOf(derived(index, DERIVED.albedo)),
    };
  };

  const body = (index: number): Body => {
    const bodyName = name(index);
    const catalog = x.lab_body(index, FIELD.catalogMass);
    const provenance = derived(index, DERIVED.provenance);
    return {
      name: bodyName,
      massKg: x.lab_body(index, FIELD.mass),
      radiusM: x.lab_body(index, FIELD.radius),
      positionM: vec(index, FIELD.px),
      velocityMS: vec(index, FIELD.vx),
      orbitM: x.lab_body(index, FIELD.orbit),
      catalogMassKg: Number.isNaN(catalog) ? null : catalog,
      generated: x.lab_body(index, FIELD.generated) === 1,
      // An unknown kind stays undefined at runtime so validation rejects the snapshot.
      kind: KINDS[x.lab_body(index, FIELD.kind)] as BodyKind,
      originId: originIdOf(x.lab_body(index, FIELD.originId)),
      teffK: orNull(derived(index, DERIVED.teff)),
      luminosityW: orNull(derived(index, DERIVED.luminosity)),
      stellarProvenance: Number.isNaN(provenance)
        ? null
        : (PROVENANCE[provenance] as StellarProvenance),
      ageS: orNull(x.lab_body(index, FIELD.age)),
      msLifetimeS: orNull(x.lab_body(index, FIELD.msLifetime)),
      // 0 (not applicable) is null; an unknown code stays undefined so validation rejects it.
      endState: endStateOf(x.lab_end_state(index)),
      derived: derivedValues(index),
    };
  };

  /** Why lab_set_star_age said INVALID, from what the body reports (wasm-v1.7 statuses). */
  const starAgeRefusal = (index: number, ageS: number): string => {
    const unchanged = "The run is unchanged.";
    if (index >= x.lab_body_count()) return notInteger.message;
    const kind = KINDS[x.lab_body(index, FIELD.kind)];
    const starKind = x.lab_body(index, FIELD.originId);
    const builderStar =
      kind === "star" &&
      x.lab_body(index, FIELD.generated) === 1 &&
      isIndex(starKind) &&
      starKind < AGEABLE_KINDS;
    if (!builderStar) {
      return `Only generated main-sequence stars can be aged. The present-day Sun uses observed values, and a black hole is already a stellar remnant. ${unchanged}`;
    }
    const lifetime = x.lab_body(index, FIELD.msLifetime);
    if (!Number.isFinite(lifetime)) {
      return `This star's mass is outside the model's mass range (0.1 to 100 solar masses), so it cannot be aged. ${unchanged}`;
    }
    if (ageS < 0) return `Enter an age of 0 or more. ${unchanged}`;
    if (ageS > lifetime) {
      return `Older than this star's main-sequence lifetime (${gyrText(lifetime)} Gyr). Choose an age from 0 to ${gyrText(lifetime)} Gyr. ${unchanged}`;
    }
    return INVALID_MESSAGES.setStarAge;
  };

  /** Why lab_replace_star said INVALID (wasm-v1.9): not a star, or outside the kind's limits. */
  const replaceRefusal = (index: number, kind: number): string => {
    const unchanged = "The run is unchanged.";
    if (index >= x.lab_body_count()) return notInteger.message;
    const bodyKind = KINDS[x.lab_body(index, FIELD.kind)];
    if (bodyKind !== "star" && bodyKind !== "blackHole") {
      return `Only a star can be replaced, and ${name(index) || "that body"} is not one. ${unchanged}`;
    }
    if (kind >= x.lab_star_kind_count()) return `That star type does not exist. ${unchanged}`;
    const mass = x.lab_body(index, FIELD.mass);
    const min = x.lab_star_kind_limit(kind, 0);
    const max = x.lab_star_kind_limit(kind, 1);
    if (Number.isFinite(min) && Number.isFinite(max) && (mass < min || mass > max)) {
      const kindName = text(x.lab_star_kind_name_ptr(kind), x.lab_star_kind_name_len(kind));
      return `This star's mass is outside the ${kindName || "new type"}'s limits. ${unchanged}`;
    }
    return INVALID_MESSAGES.replaceStar;
  };

  const merges = (): Merge[] => {
    const count = x.lab_merge_count();
    if (!Number.isInteger(count) || count < 0 || count > MAX_BODIES) return [];
    const list: Merge[] = [];
    for (let i = 0; i < count; i++) {
      // Field 0 follows the lineage to the end of the call, even across multiple
      // intervals. Field 1 ends the interval containing this particular merge.
      const finalIndex = x.lab_merge(i, 0);
      list.push({
        survivor: (isIndex(finalIndex) && name(finalIndex)) || "An unnamed body",
        absorbed: text(x.lab_merge_name_ptr(i), x.lab_merge_name_len(i)) || "An unnamed body",
        timeS: x.lab_merge(i, 1),
      });
    }
    return list;
  };

  const vec3 = (v: Vec3): boolean => v.length === 3 && v.every(Number.isFinite);

  /** Reads `count` named options, failing loudly on a corrupt count or bad limits. */
  const options = (
    what: string,
    count: number,
    read: (id: number) => { name: string; minKg: number; maxKg: number; defaultKg: number },
  ): BuilderOption[] => {
    if (!Number.isInteger(count) || count < 1 || count > MAX_OPTIONS) {
      throw new Error(`The simulation engine reported ${count} ${what}s.`);
    }
    const list: BuilderOption[] = [];
    for (let id = 0; id < count; id++) {
      const o = read(id);
      const ok =
        [o.minKg, o.maxKg, o.defaultKg].every((v) => Number.isFinite(v) && v > 0) &&
        o.minKg <= o.defaultKg &&
        o.defaultKg <= o.maxKg;
      if (!ok) throw new Error(`The simulation engine reported invalid masses for ${what} ${id}.`);
      list.push({ id, ...o, name: o.name || `${what} ${id}` });
    }
    return list;
  };

  /**
   * Science overlays for a validated body list (worker-v1.4). Pairs are (derived.host, body).
   * Any entry with a non-finite value is dropped, never sent.
   */
  const overlays = (bodies: readonly Body[]): Overlays => {
    const hz: Overlays["hz"][number][] = [];
    const roche: Overlays["roche"][number][] = [];
    const lagrange: Overlays["lagrange"][number][] = [];
    bodies.forEach((b, star) => {
      if (b.kind !== "star") return;
      const innerM = x.lab_hz_edges(star, 0);
      const outerM = x.lab_hz_edges(star, 1);
      if (Number.isFinite(innerM) && Number.isFinite(outerM)) hz.push({ star, innerM, outerM });
    });
    const pairs: { primary: number; secondary: number; ratio: number }[] = [];
    bodies.forEach((b, satellite) => {
      const primary = b.derived.host;
      if (primary === null) return;
      const host = bodies[primary] as Body;
      if (b.kind !== "star" && b.kind !== "blackHole") {
        const fluidM = x.lab_roche_limit(primary, satellite, 0);
        const rigidM = x.lab_roche_limit(primary, satellite, 1);
        if (Number.isFinite(fluidM) && Number.isFinite(rigidM)) {
          roche.push({ primary, satellite, fluidM, rigidM });
        }
      }
      const ratio = b.massKg / host.massKg;
      if (ratio <= LAGRANGE_MAX_RATIO) pairs.push({ primary, secondary: satellite, ratio });
    });
    // Largest secondaries first (stable sort: ties keep body order), then the cap.
    pairs.sort(
      (a, c) => (bodies[c.secondary] as Body).massKg - (bodies[a.secondary] as Body).massKg,
    );
    for (const { primary, secondary } of pairs.slice(0, MAX_LAGRANGE_PAIRS)) {
      const points: Vec3[] = [];
      for (let point = 1; point <= 5; point++) {
        points.push([
          x.lab_lagrange(primary, secondary, point, 0),
          x.lab_lagrange(primary, secondary, point, 1),
          x.lab_lagrange(primary, secondary, point, 2),
        ]);
      }
      if (!points.every((p) => p.every(Number.isFinite))) continue;
      const stable = x.lab_lagrange_stable(primary, secondary) === 1;
      lagrange.push({ primary, secondary, stable, points });
    }
    return { hz, roche, lagrange };
  };

  return {
    reset: () => outcome(x.lab_reset(), "reset"),
    setMass: (index, massKg) => {
      if (!isIndex(index)) return notInteger;
      if (!Number.isFinite(massKg)) return notFinite;
      return outcome(x.lab_set_mass(index, massKg), "setMass");
    },
    addPlanet: (orbitM, massKg) => {
      if (!Number.isFinite(orbitM) || !Number.isFinite(massKg)) return notFinite;
      return outcome(x.lab_add_planet(orbitM, massKg), "addPlanet");
    },
    loadPreset: (id) => {
      if (!isIndex(id)) return outcome(Status.invalid, "loadPreset");
      const result = outcome(x.lab_load_preset(id), "loadPreset");
      if (result.ok) preset = id;
      return result;
    },
    listPresets: () => {
      const count = x.lab_preset_count();
      if (!Number.isInteger(count) || count < 1 || count > MAX_PRESETS) {
        throw new Error(`The simulation engine reported ${count} starting systems.`);
      }
      const presets: Preset[] = [];
      for (let id = 0; id < count; id++) {
        const status = x.lab_load_preset(id);
        if (status !== Status.ok) {
          throw new Error(`Starting system ${id} could not be built (status ${status}).`);
        }
        const jd = epoch();
        if (jd !== null && !Number.isFinite(jd)) {
          throw new Error(`Starting system ${id} reported an invalid epoch.`);
        }
        presets.push({
          id,
          name: text(x.lab_preset_name_ptr(id), x.lab_preset_name_len(id)) || `System ${id}`,
          epochJdTdb: jd,
        });
      }
      if (x.lab_load_preset(0) !== Status.ok) {
        throw new Error("The default starting system could not be rebuilt.");
      }
      preset = 0;
      return presets;
    },
    removeBody: (index) => {
      if (!isIndex(index)) return notInteger;
      return outcome(x.lab_remove_body(index), "removeBody");
    },
    listBuilder: () => {
      const starKinds = options("star type", x.lab_star_kind_count(), (k) => ({
        name: text(x.lab_star_kind_name_ptr(k), x.lab_star_kind_name_len(k)),
        minKg: x.lab_star_kind_limit(k, 0),
        maxKg: x.lab_star_kind_limit(k, 1),
        defaultKg: x.lab_star_kind_default(k),
      }));
      const templates = options("body template", x.lab_template_count(), (t) => ({
        name: text(x.lab_template_name_ptr(t), x.lab_template_name_len(t)),
        minKg: x.lab_template_limit(t, 0),
        maxKg: x.lab_template_limit(t, 1),
        defaultKg: x.lab_template_default(t),
      }));
      return { templates, starKinds };
    },
    step: (count) => {
      if (!isIndex(count))
        return { outcome: outcome(Status.invalid, "step"), taken: 0, merges: [] };
      const status = x.lab_step(count);
      return {
        outcome: outcome(status, "step"),
        taken: x.lab_steps_taken() >>> 0,
        merges: merges(),
      };
    },
    runnable: () => x.lab_runnable() === 1,
    setStepS: (hS) => {
      if (!Number.isFinite(hS)) return outcome(Status.invalid, "setStepS");
      return outcome(x.lab_set_step_s(hS), "setStepS");
    },
    stepS: () => x.lab_step_s(),
    elapsedS: () => x.lab_elapsed_s(),
    lastWork: () => x.lab_last_work(),
    addStar: (kind, positionM, velocityMS) => {
      if (!isIndex(kind)) return outcome(Status.invalid, "addStar");
      if (!vec3(positionM) || !vec3(velocityMS)) return notFinite;
      const [px, py] = positionM;
      const [vx, vy] = velocityMS;
      return outcome(x.lab_add_star(kind, px, py, vx, vy), "addStar");
    },
    addCompanion: (kind, host, separationM) => {
      if (!isIndex(kind) || !isIndex(host)) return outcome(Status.invalid, "addCompanion");
      if (!Number.isFinite(separationM)) return notFinite;
      return outcome(x.lab_add_companion(kind, host, separationM), "addCompanion");
    },
    addBody: (template, host, orbitM, massKg) => {
      if (!isIndex(template) || !isIndex(host)) return outcome(Status.invalid, "addBody");
      if (!Number.isFinite(orbitM) || (massKg !== null && !Number.isFinite(massKg))) {
        return notFinite;
      }
      return outcome(x.lab_add_body(template, host, orbitM, massKg ?? Number.NaN), "addBody");
    },
    setState: (index, positionM, velocityMS) => {
      if (!isIndex(index)) return notInteger;
      if (!vec3(positionM) || !vec3(velocityMS)) return notFinite;
      return outcome(x.lab_set_state(index, ...positionM, ...velocityMS), "setState");
    },
    setStarAge: (index, ageS) => {
      if (!isIndex(index)) return notInteger;
      if (!Number.isFinite(ageS)) return notFinite;
      const result = outcome(x.lab_set_star_age(index, ageS), "setStarAge");
      if (result.ok || result.code !== "invalid") return result;
      return { ...result, message: starAgeRefusal(index, ageS) };
    },
    replaceStar: (index, kind) => {
      if (!isIndex(index)) return notInteger;
      if (!isIndex(kind)) return outcome(Status.invalid, "replaceStar");
      const result = outcome(x.lab_replace_star(index, kind), "replaceStar");
      if (result.ok || result.code !== "invalid") return result;
      return { ...result, message: replaceRefusal(index, kind) };
    },
    ageClamped: () => {
      const code = x.lab_star_age_clamped();
      return code === 1 || code === 2 ? (AGE_CLAMPED[code - 1] as AgeClamped) : null;
    },
    substeps: () => ({
      max: x.lab_last_substeps() >>> 0,
      minS: orNull(x.lab_last_min_substep_s()),
    }),
    limits: () => {
      const l: Limits = {
        massScaleMin: x.lab_limit(0),
        massScaleMax: x.lab_limit(1),
        addOrbitMinM: x.lab_limit(2),
        addOrbitMaxM: x.lab_limit(3),
        addMassMinKg: x.lab_limit(4),
        addMassMaxKg: x.lab_limit(5),
        stepS: x.lab_limit(6),
        maxStepsPerCall: x.lab_limit(7),
      };
      const bad = Object.entries(l).filter(([, v]) => !Number.isFinite(v) || v <= 0);
      if (bad.length > 0) {
        throw new Error(
          `The simulation engine reported invalid limits: ${bad.map(([k]) => k).join(", ")}.`,
        );
      }
      return l;
    },
    snapshot: () => {
      const count = x.lab_body_count();
      const runnable = x.lab_runnable() === 1;
      if (!Number.isInteger(count) || count < 0 || count > MAX_BODIES) return null;
      if (runnable && count < MIN_BODIES) return null;
      const bodies: Body[] = [];
      for (let i = 0; i < count; i++) bodies.push(body(i));
      const base: Snapshot = {
        bodies,
        elapsedS: x.lab_elapsed_s(),
        energyDrift: x.lab_energy_drift(),
        // Ratios over a zero baseline (every body starting at rest, or a purely radial approach)
        // are undefined rather than invalid: shown as NaN. Body states stay strictly checked.
        momentumDrift: undefinedAsNaN(x.lab_momentum_drift()),
        angularDrift: undefinedAsNaN(x.lab_angular_drift()),
        preset,
        epochJdTdb: epoch(),
        runnable,
        overlays: { hz: [], roche: [], lagrange: [] },
        // worker-v1.7: the worker fills the achieved rate and its limit for running snapshots.
        stepS: x.lab_step_s(),
        achievedDaysPerS: null,
        limit: null,
      };
      // Overlays are read only for a valid state, so every index and mass they use is sound.
      if (!isValidSnapshot(base)) return null;
      const snapshot: Snapshot = { ...base, overlays: overlays(bodies) };
      return snapshot;
    },
  };
}

const undefinedAsNaN = (v: number): number => (Number.isFinite(v) ? v : Number.NaN);

const nullOrFinite = (v: number | null): boolean => v === null || Number.isFinite(v);
const nullOrPositive = (v: number | null): boolean => v === null || (Number.isFinite(v) && v > 0);

/**
 * wasm-v1.16: a pair host is two distinct, ascending star (or black hole) indices, and then the
 * single host is null. A missing `pair` (a pre-v1.16 snapshot or a test double) reads as null.
 */
function validPair(d: DerivedValues, bodies: readonly Body[]): boolean {
  const pair = d.pair ?? null;
  if (pair === null) return true;
  const starlike = (i: number) =>
    Number.isInteger(i) &&
    i >= 0 &&
    i < bodies.length &&
    (bodies[i]?.kind === "star" || bodies[i]?.kind === "blackHole");
  return (
    d.host === null &&
    pair.length === 2 &&
    starlike(pair[0]) &&
    starlike(pair[1]) &&
    pair[0] < pair[1]
  );
}

/**
 * True when the snapshot is usable: 0–16 bodies (at least 2 when runnable), every state value
 * finite, masses and radii positive, elapsed time non-negative, catalog mass null or positive
 * finite, a known kind, and derived values in their domains (including the v1.16 pair host). Energy drift must be finite while
 * runnable (NaN is allowed only when not runnable); momentum and angular drift may be NaN (an
 * undefined ratio) but never infinite.
 */
export function isValidSnapshot(s: Snapshot): boolean {
  const finite = (n: number): boolean => Number.isFinite(n);
  const positive = (n: number): boolean => Number.isFinite(n) && n > 0;
  const finiteOrNaN = (n: number): boolean => finite(n) || Number.isNaN(n);
  const n = s.bodies.length;
  return (
    typeof s.runnable === "boolean" &&
    n >= (s.runnable ? MIN_BODIES : 0) &&
    n <= MAX_BODIES &&
    finite(s.elapsedS) &&
    s.elapsedS >= 0 &&
    finite(s.stepS) &&
    s.stepS > 0 &&
    (s.runnable ? finite(s.energyDrift) : finiteOrNaN(s.energyDrift)) &&
    finiteOrNaN(s.momentumDrift) &&
    finiteOrNaN(s.angularDrift) &&
    Number.isInteger(s.preset) &&
    s.preset >= 0 &&
    (s.epochJdTdb === null || finite(s.epochJdTdb)) &&
    s.bodies.every(
      (b) =>
        positive(b.massKg) &&
        positive(b.radiusM) &&
        finite(b.orbitM) &&
        b.positionM.length === 3 &&
        b.velocityMS.length === 3 &&
        b.positionM.every(finite) &&
        b.velocityMS.every(finite) &&
        (b.catalogMassKg === null || positive(b.catalogMassKg)) &&
        KINDS.includes(b.kind) &&
        nullOrPositive(b.teffK) &&
        nullOrPositive(b.luminosityW) &&
        (b.stellarProvenance === null || PROVENANCE.includes(b.stellarProvenance)) &&
        (b.ageS === null || (Number.isFinite(b.ageS) && b.ageS >= 0)) &&
        nullOrPositive(b.msLifetimeS) &&
        (b.endState === null || END_STATES.includes(b.endState)) &&
        (b.derived.host === null ||
          (Number.isInteger(b.derived.host) && b.derived.host >= 0 && b.derived.host < n)) &&
        validPair(b.derived, s.bodies) &&
        nullOrFinite(b.derived.semiMajorAxisM) &&
        nullOrFinite(b.derived.eccentricity) &&
        nullOrFinite(b.derived.periodS) &&
        nullOrFinite(b.derived.equilibriumK) &&
        (b.derived.habitable === null || [-1, 0, 1].includes(b.derived.habitable)),
    )
  );
}

/** Wall-clock tick period of the running loop, in ms. */
export const TICK_MS = 33;
/**
 * Hard wall-clock budget for the steps-taken loop within one tick (worker-v1.3). The worker keeps
 * calling lab_step in chunks of at most maxStepsPerCall until the planned steps are done or this
 * much time has passed; the rest is dropped and the run falls behind wall clock. worker-v1.7 picks
 * h so the planned steps should cost about FRAME_BUDGET_MS (pace.ts), well inside this.
 */
export const TICK_BUDGET_MS = 25;
/** Longest wall-clock gap one tick may account for. Longer gaps (a throttled tab) are dropped. */
export const MAX_TICK_GAP_MS = 250;
/**
 * Sanity ceiling on the steps one tick plans (worker-v1.7 replaces the old 2000-step cap with the
 * time budget). 1 Myr/s at h = 30 d over the 250 ms gap clamp is about 3.0e6 steps.
 */
export const TICK_STEP_CEILING = 5_000_000;

/**
 * Adds the steps due at `daysPerS` over `elapsedMs` of wall clock to `carry`. The gap is clamped
 * to [0, MAX_TICK_GAP_MS]. Used on its own when the rate changes mid-tick, so the old rate applies
 * up to the command time and the new one only after it.
 */
export function accrue(carry: number, daysPerS: number, stepS: number, elapsedMs: number): number {
  const dtS = Math.min(Math.max(elapsedMs, 0), MAX_TICK_GAP_MS) / 1000;
  const due = carry + ((daysPerS * 86_400) / stepS) * dtS;
  return Number.isFinite(due) && due >= 0 ? due : 0;
}

/**
 * Plans one tick of the running loop. Steps are always `stepS` long: a slow tick only lowers how
 * many steps run, never their size. The fractional remainder carries into the next tick. Steps the
 * tick cannot finish within its time budget are dropped by the caller (the run falls behind wall
 * clock instead of catching up later).
 */
export function planTick(
  carry: number,
  daysPerS: number,
  stepS: number,
  elapsedMs: number,
): { steps: number; carry: number } {
  const due = accrue(carry, daysPerS, stepS, elapsedMs);
  const whole = Math.floor(due);
  return { steps: Math.min(whole, TICK_STEP_CEILING), carry: due - whole };
}
