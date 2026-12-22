// Shared snapshot and rendering contract (owner: orchestrator). See docs/contracts/.
// All values are SI copies made by the worker. Nothing here is authoritative state.
export type BodyKind = "star" | "planet" | "moon" | "small" | "blackHole";
export type Vec3 = readonly [number, number, number];
export type Body = Readonly<{
  name: string;
  massKg: number;
  radiusM: number;
  positionM: Vec3;
  velocityMS: Vec3;
  orbitM: number; // starting distance from the body's host star (0 for the frame-origin star), for reference guides
  catalogMassKg: number | null; // seed value from docs/DATA_SOURCES.md; null for generated bodies
  generated: boolean; // true for user-added bodies (e.g. Nova)
  // wasm-v1.3 builder fields; optional until the worker fills them (TASK-0007 follow-up).
  kind?: BodyKind;
  teffK?: number | null; // stars only: effective temperature
  luminosityW?: number | null; // stars only
}>;
export type Snapshot = Readonly<{
  bodies: readonly Body[];
  elapsedS: number;
  energyDrift: number;
  momentumDrift: number;
  angularDrift: number;
  preset: number; // id of the preset this run was built from (worker-v1.2)
  epochJdTdb: number | null; // TDB Julian date at t = 0 for epoch presets; null for idealized ones
}>;
/** Builder placement mode (optional). Positions are SI metres in the snapshot frame, z = 0 plane. */
export type Placement = Readonly<{
  /** What is being placed, for the preview label, e.g. "Super-Earth". */
  label: string;
  /** Index of the host body for the circular-orbit snap and preview conic, or null for free placement. */
  host: number | null;
  /** Host gravitational parameter G(M_host + m) in m^3/s^2, for the preview only. */
  muM3S2: number | null;
  /** Called when the user commits a placement (click, or drag release which also sets velocity). */
  onPlace: (positionM: Vec3, velocityMS: Vec3) => void;
  onCancel: () => void;
}>;
export type ViewportProps = {
  snapshot: Snapshot;
  selected: number;
  onSelect: (index: number) => void;
  trueScale: boolean;
  guides: boolean;
  placement?: Placement;
};
