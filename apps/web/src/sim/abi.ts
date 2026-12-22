// Typed wrapper over the lab.wasm exports (docs/contracts/wasm-v1.md). Only the worker uses it.
// Erasable TypeScript only (no enums or parameter properties) so Node can run it directly in tests.
import type { Body, Snapshot, Vec3 } from "../model";
import type { FailureCode, Limits, Preset } from "./protocol";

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

export type Operation = "reset" | "setMass" | "addPlanet" | "removeBody" | "loadPreset" | "step";

export type Outcome = { ok: true } | { ok: false; code: FailureCode; message: string };

const INVALID_MESSAGES: Record<Operation, string> = {
  reset: "The default system could not be built. Reload the page to try again.",
  setMass:
    "That mass is outside the allowed range for this body, or the body does not exist. The run is unchanged.",
  addPlanet:
    "Nova could not be added. Check that the orbit and mass are within the stated limits and that no planet has been added already. The run is unchanged.",
  removeBody:
    "That body cannot be removed. The Sun must stay, and at least two bodies must remain. The run is unchanged.",
  loadPreset: "That starting system does not exist. The run is unchanged.",
  step: "The simulation refused the step request. Pause and reset to start again.",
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

const notInteger: Outcome = {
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

/** Number of `lab_body` fields in v1. */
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
} as const;

export type Lab = Readonly<{
  reset: () => Outcome;
  setMass: (index: number, massKg: number) => Outcome;
  addPlanet: (orbitM: number, massKg: number) => Outcome;
  removeBody: (index: number) => Outcome;
  /** Advances up to `count` fixed steps. Returns the outcome and how many steps committed. */
  step: (count: number) => { outcome: Outcome; taken: number };
  /** Builds preset `id` from t = 0 and makes it current. Atomic: INVALID leaves the run as is. */
  loadPreset: (id: number) => Outcome;
  /**
   * Lists every preset with its epoch. The epoch is only readable while a preset is loaded, so
   * this loads each one in turn and finishes by loading preset 0 (the startup default). Call it
   * only at init. Throws a readable Error if any preset fails to build.
   */
  listPresets: () => Preset[];
  limits: () => Limits;
  /** A fresh snapshot, or null if the body count or any value is invalid (nothing is allocated
   * for an out-of-range count). */
  snapshot: () => Snapshot | null;
}>;

/** Body count bounds of v1: the Sun plus at least one planet, and a small fixed ceiling. */
export const MIN_BODIES = 2;
export const MAX_BODIES = 16;
/** Ceiling on presets read at init, so a corrupt count cannot drive an unbounded loop. */
export const MAX_PRESETS = 16;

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

  const body = (index: number): Body => {
    const bodyName = name(index);
    const catalog = x.lab_body(index, FIELD.catalogMass);
    return {
      name: bodyName,
      massKg: x.lab_body(index, FIELD.mass),
      radiusM: x.lab_body(index, FIELD.radius),
      positionM: vec(index, FIELD.px),
      velocityMS: vec(index, FIELD.vx),
      orbitM: x.lab_body(index, FIELD.orbit),
      catalogMassKg: Number.isNaN(catalog) ? null : catalog,
      generated: bodyName === "Nova" || Number.isNaN(catalog),
    };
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
    step: (count) => {
      if (!isIndex(count)) return { outcome: outcome(Status.invalid, "step"), taken: 0 };
      const status = x.lab_step(count);
      return { outcome: outcome(status, "step"), taken: x.lab_steps_taken() >>> 0 };
    },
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
      if (!Number.isInteger(count) || count < MIN_BODIES || count > MAX_BODIES) return null;
      const bodies: Body[] = [];
      for (let i = 0; i < count; i++) bodies.push(body(i));
      const snapshot: Snapshot = {
        bodies,
        elapsedS: x.lab_elapsed_s(),
        energyDrift: x.lab_energy_drift(),
        momentumDrift: x.lab_momentum_drift(),
        angularDrift: x.lab_angular_drift(),
        preset,
        epochJdTdb: epoch(),
      };
      return isValidSnapshot(snapshot) ? snapshot : null;
    },
  };
}

/**
 * True when the snapshot is usable: 2–16 bodies, every scientific value and drift finite,
 * masses and radii positive, elapsed time non-negative, and catalog mass null or positive finite.
 */
export function isValidSnapshot(s: Snapshot): boolean {
  const finite = (n: number): boolean => Number.isFinite(n);
  const positive = (n: number): boolean => Number.isFinite(n) && n > 0;
  return (
    s.bodies.length >= MIN_BODIES &&
    s.bodies.length <= MAX_BODIES &&
    finite(s.elapsedS) &&
    s.elapsedS >= 0 &&
    finite(s.energyDrift) &&
    finite(s.momentumDrift) &&
    finite(s.angularDrift) &&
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
        (b.catalogMassKg === null || positive(b.catalogMassKg)),
    )
  );
}

/** Wall-clock tick period of the running loop, in ms. */
export const TICK_MS = 33;
/** Hard ceiling on steps per tick so the worker stays responsive (worker-v1). */
export const TICK_STEP_CEILING = 2000;
/** Longest wall-clock gap one tick may account for. Longer gaps (a throttled tab) are dropped. */
export const MAX_TICK_GAP_MS = 250;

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
 * many steps run, never their size. The fractional remainder carries into the next tick. If the
 * cap bites, the whole-step backlog is dropped and the run falls behind wall clock instead of
 * catching up later.
 */
export function planTick(
  carry: number,
  daysPerS: number,
  stepS: number,
  elapsedMs: number,
  maxStepsPerCall: number,
): { steps: number; carry: number } {
  const cap = Math.max(0, Math.floor(Math.min(maxStepsPerCall, TICK_STEP_CEILING)));
  const due = accrue(carry, daysPerS, stepS, elapsedMs);
  const whole = Math.floor(due);
  return { steps: Math.min(whole, cap), carry: due - whole };
}
