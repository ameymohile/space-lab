// Shared snapshot and rendering contract (owner: orchestrator). See docs/contracts/.
// All values are SI copies made by the worker. Nothing here is authoritative state.
export type BodyKind = "star" | "planet" | "moon" | "small" | "blackHole";
/**
 * wasm-v1.5 `lab_derived` field 8: observed values, a zero-age main-sequence relation, or
 * (worker-v1.5, field 8 = 2) the Hurley et al. 2000 main-sequence evolution at the star's age.
 */
export type StellarProvenance = "observed" | "zeroAgeFit" | "evolved";
/** worker-v1.5 `lab_end_state` 1-4: the likely remnant of a single star (approximation). */
export type EndState =
  "whiteDwarf" | "whiteDwarfOrNeutronStar" | "neutronStar" | "neutronStarOrBlackHole";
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
  // wasm-v1.3 builder fields (worker-v1.3), filled for every body.
  kind: BodyKind;
  originId: number | null; // lab_body field 11: template id (builder bodies) or star-kind id (stars); null if none
  teffK: number | null; // stars only: effective temperature
  luminosityW: number | null; // stars only
  stellarProvenance: StellarProvenance | null; // stars only: where teffK and luminosityW come from
  // worker-v1.5 star age (wasm-v1.7), SI seconds.
  ageS: number | null; // lab_body field 13: generated main-sequence stars only (0 when new)
  msLifetimeS: number | null; // lab_body field 14: t_MS at the current mass; null outside 0.1-100 Msun
  endState: EndState | null; // lab_end_state; null when not applicable
  derived: DerivedValues;
}>;
/**
 * Display-only diagnostics from the current state (wasm-v1.3 `lab_derived`); NaN becomes null.
 * Never fed back into the simulation.
 */
export type DerivedValues = Readonly<{
  /**
   * Index of the host body (Hill-sphere rule, wasm-v1.5). Null for the dominant body, and for a
   * body that orbits a pair of stars (then `pair` is set; wasm-v1.16).
   */
  host: number | null;
  /**
   * wasm-v1.16: the two star indices (ascending) when the body orbits both stars of a bound pair;
   * the orbit values below are then about the pair's barycentre with their combined mass. Null
   * otherwise. Absent in snapshots from before v1.16, which consumers read as null.
   */
  pair: readonly [number, number] | null;
  semiMajorAxisM: number | null; // osculating, relative to the host (or pair); null if unbound
  eccentricity: number | null;
  periodS: number | null;
  equilibriumK: number | null; // summed flux from all stars, template albedo, f = 1/4; null for stars
  habitable: -1 | 0 | 1 | null; // -1 too hot, 0 within, 1 too cold (brightest star); null if not applicable
  albedo: number | null; // lab_derived field 9 (Bond albedo used for equilibriumK); null if absent or out of range
}>;
export type Snapshot = Readonly<{
  bodies: readonly Body[];
  elapsedS: number;
  energyDrift: number;
  momentumDrift: number;
  angularDrift: number;
  preset: number; // id of the preset this run was built from (worker-v1.2)
  epochJdTdb: number | null; // TDB Julian date at t = 0 for epoch presets; null for idealized ones
  runnable: boolean; // at least two bodies and a built system (wasm-v1.3); play is refused otherwise
  overlays: Overlays; // worker-v1.4 science overlays; empty arrays when nothing applies
  // worker-v1.7 fast time (wasm-v1.10).
  stepS: number; // the external integration step h in s used for the latest steps (3600 by default)
  achievedDaysPerS: number | null; // simulated days per wall second, 1 s moving average; null when paused or still measuring
  limit: RateLimit | null; // why the achieved rate falls short of the requested one; null when it does not
}>;
/**
 * worker-v1.7: "budget" means compute-limited (the worker's per-frame time budget is spent even at
 * the largest allowed step); "encounter" means h was lowered for a close pass.
 */
export type RateLimit = "budget" | "encounter";
/**
 * worker-v1.4 science overlays (wasm-v1.6), computed in the worker for every snapshot it posts.
 * Approximations for display only, never fed back. Entries with any NaN are dropped. Indices
 * refer to `Snapshot.bodies`; distances are metres, positions are in the snapshot frame.
 */
export type Overlays = Readonly<{
  /** Kopparapu et al. 2014 conservative habitable zone of every star with finite edges. */
  hz: readonly Readonly<{ star: number; innerM: number; outerM: number }>[];
  /** Fluid and rigid Roche limits about the primary, for each (host, non-stellar body) pair. */
  roche: readonly Readonly<{
    primary: number;
    satellite: number;
    fluidM: number;
    rigidM: number;
  }>[];
  /** L1..L5 for (host, body) pairs with mass ratio <= 0.1, at most 8 (largest secondaries first). */
  lagrange: readonly Readonly<{
    primary: number;
    secondary: number;
    /** L4/L5 linearly stable by Routh's criterion. */
    stable: boolean;
    points: readonly Vec3[];
  }>[];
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
  /** Controlled overlay toggles; when absent the Viewport keeps its own (HZ on). */
  overlays?: { hz: boolean; roche: boolean; lagrange: boolean };
  onOverlaysChange?: (overlays: { hz: boolean; roche: boolean; lagrange: boolean }) => void;
};
/** Which worker-v1.4 overlays are shown; saved as scenario-v2 `view.overlays`. */
export type OverlayToggles = Readonly<{ hz: boolean; roche: boolean; lagrange: boolean }>;
