// Worker message contract v1 (owner: orchestrator). See docs/contracts/worker-v1.md.
import type { Snapshot } from "../model";

/** Simulated days per real second offered by the UI (Hick-Hyman: keep the set small). */
export const RATES_DAYS_PER_S = [1, 5, 20, 60] as const;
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

/** Edits restart the run from t = 0. `id` correlates the reply. */
export type Command =
  | { type: "init" }
  | { type: "play" }
  | { type: "pause" }
  | { type: "setRate"; daysPerS: Rate }
  | { type: "reset"; id: number }
  | { type: "setMass"; id: number; index: number; massKg: number }
  | { type: "addPlanet"; id: number; orbitM: number; massKg: number }
  | { type: "removeBody"; id: number; index: number };

export type FailureCode = "invalid" | "encounter" | "numerical" | "notReady" | "load";

export type WorkerEvent =
  /** First event after a successful init. Followed by a snapshot. */
  | { type: "ready"; limits: Limits }
  /** Sent after init, every accepted edit, and at most ~30 Hz while running. */
  | { type: "snapshot"; snapshot: Snapshot; running: boolean; rate: Rate }
  /** Edit outcome. On rejection the previous run continues unchanged. */
  | { type: "edit"; id: number; ok: true }
  | { type: "edit"; id: number; ok: false; code: FailureCode; message: string }
  /** The run stopped itself (encounter/numerical) at the last valid snapshot, or loading failed. */
  | { type: "halted"; code: FailureCode; message: string };
