// Relativity worker (docs/contracts/relativity-ui-v1.md, ADR-0003). It owns its own lab.wasm
// instance and calls only the stateless wasm-v1.8 rel_* exports, so it never reads or writes Lab
// state. The logic is a plain factory so tests/e2e/relativity-unit.mjs can drive it in Node with
// the real lab.wasm; it only attaches to `self` inside a real worker.
// Erasable TypeScript only (no enums or parameter properties) so Node can run it directly.
// TASK-0076 adds the stateless wasm-v1.14 kerr_* exports for the spinning black hole section.

import { asKerrExports, type KerrExports } from "../sim/abi";

/** The wasm-v1.8 exports this worker uses. */
export type RelExports = Readonly<{
  rel_lorentz: (beta: number) => number;
  rel_doppler: (beta: number, cosTheta: number) => number;
  rel_aberration_cos: (beta: number, cosTheta: number) => number;
  rel_deflection: (rsM: number, bM: number) => number;
  rel_deflection_error: (rsM: number, bM: number) => number;
  rel_closest_approach: (rsM: number, bM: number) => number;
  rel_static_rate: (rsM: number, rM: number) => number;
  rel_orbit_rate: (rsM: number, rM: number) => number;
  rel_redshift: (rsM: number, rM: number) => number;
  rel_radial_tidal: (gm: number, rM: number, lengthM: number) => number;
  rel_spaghettification_radius: (gm: number, lengthM: number, maxAccel: number) => number;
  rel_isco: (rsM: number) => number;
  rel_photon_sphere: (rsM: number) => number;
  rel_critical_b: (rsM: number) => number;
  rel_schwarzschild_radius: (gm: number) => number;
}>;

const REL_EXPORTS = [
  "rel_lorentz",
  "rel_doppler",
  "rel_aberration_cos",
  "rel_deflection",
  "rel_deflection_error",
  "rel_closest_approach",
  "rel_static_rate",
  "rel_orbit_rate",
  "rel_redshift",
  "rel_radial_tidal",
  "rel_spaghettification_radius",
  "rel_isco",
  "rel_photon_sphere",
  "rel_critical_b",
  "rel_schwarzschild_radius",
] as const;

/** Checks that an instance exposes every v1.8 export. Throws an Error naming what is missing. */
export function asRelExports(exports: WebAssembly.Exports): RelExports {
  const missing = REL_EXPORTS.filter((name) => typeof exports[name] !== "function");
  if (missing.length > 0) {
    throw new Error(
      `The simulation engine is missing the relativity exports ${missing.join(", ")}. Rebuild lab.wasm (npm run build:wasm).`,
    );
  }
  return exports as unknown as RelExports;
}

/** Table bounds and sizes (docs/models/RELATIVITY.md, "Deflection table"). */
export const DEFLECTION_TABLE = {
  /** Default sample count; the measured interpolation error in RELATIVITY.md is for this value. */
  defaultSamples: 512,
  minSamples: 2,
  maxSamples: 16_384,
  /** Smallest b/b_c − 1. */
  minOffset: 1e-6,
  /** Largest b/b_c. */
  maxBOverBc: 1e4,
} as const;

export type DeflectionTable = {
  bOverBc: Float64Array;
  alphaRad: Float64Array;
  errorRad: Float64Array;
};

/**
 * b/b_c at sample i of n: uniform in u = ln(b/b_c − 1) from ln(1e-6) to ln(1e4 − 1), so the
 * first sample is exactly 1 + 1e-6 and the last exactly 1e4. α ≈ −u + const near b_c, which
 * is why the spacing is logarithmic in the offset rather than in b itself.
 */
export function tableBOverBc(i: number, n: number): number {
  const { minOffset, maxBOverBc } = DEFLECTION_TABLE;
  if (i <= 0) return 1 + minOffset;
  if (i >= n - 1) return maxBOverBc;
  const u0 = Math.log(minOffset);
  const u1 = Math.log(maxBOverBc - 1);
  return 1 + Math.exp(u0 + ((u1 - u0) * i) / (n - 1));
}

const isPositive = (x: number): boolean => Number.isFinite(x) && x > 0;

/** Builds α(b) by tracing every sample through rel_deflection. Throws a readable Error. */
export function buildDeflectionTable(
  rel: RelExports,
  rsM: number,
  samples: number,
): DeflectionTable {
  const { minSamples, maxSamples } = DEFLECTION_TABLE;
  if (!isPositive(rsM)) {
    throw new Error("The Schwarzschild radius must be a positive, finite number of metres.");
  }
  if (!Number.isInteger(samples) || samples < minSamples || samples > maxSamples) {
    throw new Error(
      `The deflection table needs a whole number of samples from ${minSamples} to ${maxSamples}.`,
    );
  }
  const bc = rel.rel_critical_b(rsM);
  if (!isPositive(bc)) throw new Error("The critical impact parameter could not be computed.");
  const bOverBc = new Float64Array(samples);
  const alphaRad = new Float64Array(samples);
  const errorRad = new Float64Array(samples);
  for (let i = 0; i < samples; i += 1) {
    const x = tableBOverBc(i, samples);
    const alpha = rel.rel_deflection(rsM, x * bc);
    const error = rel.rel_deflection_error(rsM, x * bc);
    if (!(isPositive(alpha) && Number.isFinite(error) && error >= 0)) {
      throw new Error(
        `The light ray at b = ${x} b_c could not be traced (deflection ${alpha}). Try a different black hole size.`,
      );
    }
    bOverBc[i] = x;
    alphaRad[i] = alpha;
    errorRad[i] = error;
  }
  return { bOverBc, alphaRad, errorRad };
}

export type Clock = { staticRate: number; orbitRate: number | null; redshift: number };
export type Landmarks = { rsM: number; photonSphereM: number; iscoM: number; criticalBM: number };

export function clock(rel: RelExports, rsM: number, rM: number): Clock {
  if (!isPositive(rsM)) {
    throw new Error("The Schwarzschild radius must be a positive, finite number of metres.");
  }
  const staticRate = rel.rel_static_rate(rsM, rM);
  const redshift = rel.rel_redshift(rsM, rM);
  if (!(isPositive(staticRate) && isPositive(redshift))) {
    throw new Error(
      "Clock rates exist only outside the event horizon. Choose a radius larger than the Schwarzschild radius.",
    );
  }
  const orbit = rel.rel_orbit_rate(rsM, rM);
  return { staticRate, orbitRate: isPositive(orbit) ? orbit : null, redshift };
}

export function tidal(rel: RelExports, gm: number, rM: number, lengthM: number): number {
  const a = rel.rel_radial_tidal(gm, rM, lengthM);
  if (!isPositive(a)) {
    throw new Error("The tidal acceleration needs a positive mass, radius and body length.");
  }
  return a;
}

export function spaghettificationRadius(
  rel: RelExports,
  gm: number,
  lengthM: number,
  maxAccel: number,
): number {
  const r = rel.rel_spaghettification_radius(gm, lengthM, maxAccel);
  if (!isPositive(r)) {
    throw new Error(
      "The spaghettification radius needs a positive mass, body length and acceleration limit.",
    );
  }
  return r;
}

export function landmarks(rel: RelExports, rsM: number): Landmarks {
  const out = {
    rsM,
    photonSphereM: rel.rel_photon_sphere(rsM),
    iscoM: rel.rel_isco(rsM),
    criticalBM: rel.rel_critical_b(rsM),
  };
  if (![out.rsM, out.photonSphereM, out.iscoM, out.criticalBM].every(isPositive)) {
    throw new Error("The Schwarzschild radius must be a positive, finite number of metres.");
  }
  return out;
}

// ---------- Kerr (wasm-v1.14, TASK-0076) ----------

/** Limits of the Kerr view. The engine accepts a* < 1; the page stops at Thorne's 0.998. */
export const KERR_LIMITS = {
  maxSpin: 0.998,
  maxInclinationRad: Math.PI / 2,
  minShadowPoints: 3,
  maxShadowPoints: 16_384,
  defaultShadowPoints: 256,
} as const;

/** Everything the Kerr section shows, in SI units (m, rad/s), straight from the kerr_* exports. */
export type KerrView = {
  gm: number;
  spin: number;
  inclinationRad: number;
  /** GM/c² in metres, as half of rel_schwarzschild_radius(gm): the page's length unit. */
  unitM: number;
  outerHorizonM: number;
  /** 0 at a* = 0 (the limiting root; Schwarzschild has no inner horizon). */
  innerHorizonM: number;
  /** Outer boundary of the ergosphere at the equator (θ = π/2). */
  ergosphereM: number;
  photonProM: number;
  photonRetroM: number;
  iscoProM: number;
  iscoRetroM: number;
  efficiencyPro: number;
  efficiencyRetro: number;
  dragRadiusM: number;
  /** ZAMO dφ/dt at dragRadiusM on the equator; null at or inside the outer horizon. */
  frameDraggingRadS: number | null;
  /** b_c of the non-spinning hole with the same mass (rel_critical_b), for comparison. */
  schwarzschildShadowM: number;
  /** Bardeen α and β of each shadow vertex, counterclockwise from the right; join last to first. */
  shadowAlphaM: Float64Array;
  shadowBetaM: Float64Array;
};

const inRange = (x: number, lo: number, hi: number): boolean =>
  Number.isFinite(x) && x >= lo && x <= hi;

/** Calls every kerr_* export the view needs. Throws a readable Error on bad input or NaN. */
export function kerrView(
  rel: RelExports,
  kerr: KerrExports,
  gm: number,
  spin: number,
  inclinationRad: number,
  dragRadiusM: number,
  points: number,
): KerrView {
  const { maxSpin, maxInclinationRad, minShadowPoints, maxShadowPoints } = KERR_LIMITS;
  if (!isPositive(gm)) throw new Error("The black hole mass must be a positive, finite number.");
  if (!inRange(spin, 0, maxSpin)) throw new Error(`The spin a* must be from 0 to ${maxSpin}.`);
  if (!inRange(inclinationRad, 0, maxInclinationRad)) {
    throw new Error("The inclination must be from 0° to 90°.");
  }
  if (!isPositive(dragRadiusM)) throw new Error("The frame-dragging radius must be positive.");
  if (!Number.isInteger(points) || points < minShadowPoints || points > maxShadowPoints) {
    throw new Error(
      `The shadow needs a whole number of points from ${minShadowPoints} to ${maxShadowPoints}.`,
    );
  }
  const equator = Math.PI / 2;
  const rsM = rel.rel_schwarzschild_radius(gm);
  const view = {
    gm,
    spin,
    inclinationRad,
    unitM: rsM / 2,
    outerHorizonM: kerr.kerr_outer_horizon(gm, spin),
    innerHorizonM: kerr.kerr_inner_horizon(gm, spin),
    ergosphereM: kerr.kerr_ergosphere(gm, spin, equator),
    photonProM: kerr.kerr_photon_orbit(gm, spin, 1),
    photonRetroM: kerr.kerr_photon_orbit(gm, spin, -1),
    iscoProM: kerr.kerr_isco(gm, spin, 1),
    iscoRetroM: kerr.kerr_isco(gm, spin, -1),
    efficiencyPro: kerr.kerr_efficiency(spin, 1),
    efficiencyRetro: kerr.kerr_efficiency(spin, -1),
    dragRadiusM,
    frameDraggingRadS: null as number | null,
    schwarzschildShadowM: rel.rel_critical_b(rsM),
  };
  const positive = [
    view.unitM,
    view.outerHorizonM,
    view.ergosphereM,
    view.photonProM,
    view.photonRetroM,
    view.iscoProM,
    view.iscoRetroM,
    view.efficiencyPro,
    view.efficiencyRetro,
    view.schwarzschildShadowM,
  ];
  if (!positive.every(isPositive) || !(view.innerHorizonM >= 0)) {
    throw new Error(`The Kerr quantities could not be computed for a* = ${spin}.`);
  }
  if (dragRadiusM > view.outerHorizonM) {
    const omega = kerr.kerr_frame_dragging(gm, spin, dragRadiusM, equator);
    if (!(Number.isFinite(omega) && omega >= 0)) {
      throw new Error("The frame-dragging rate could not be computed at that radius.");
    }
    view.frameDraggingRadS = omega;
  }
  const shadowAlphaM = new Float64Array(points);
  const shadowBetaM = new Float64Array(points);
  for (let j = 0; j < points; j += 1) {
    const a = kerr.kerr_shadow(gm, spin, inclinationRad, points, j, 0);
    const b = kerr.kerr_shadow(gm, spin, inclinationRad, points, j, 1);
    if (!(Number.isFinite(a) && Number.isFinite(b))) {
      throw new Error(`Shadow point ${j} could not be computed for a* = ${spin}.`);
    }
    shadowAlphaM[j] = a;
    shadowBetaM[j] = b;
  }
  return { ...view, shadowAlphaM, shadowBetaM };
}

/** Messages from engine.ts. `id` pairs a request with its reply. */
export type RelRequest =
  | { id: number; op: "init" }
  | { id: number; op: "deflectionTable"; rsM: number; samples: number }
  | { id: number; op: "clock"; rsM: number; rM: number }
  | { id: number; op: "tidal"; gm: number; rM: number; lengthM: number }
  | { id: number; op: "spaghettificationRadius"; gm: number; lengthM: number; maxAccel: number }
  | { id: number; op: "landmarks"; rsM: number }
  | {
      id: number;
      op: "kerr";
      gm: number;
      spin: number;
      inclinationRad: number;
      dragRadiusM: number;
      points: number;
    };

export type RelReply =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; message: string };

export type RelRuntimeDeps = Readonly<{
  /** Fetches and instantiates lab.wasm. Rejects with a readable Error. */
  load: () => Promise<WebAssembly.Exports>;
  /** Posts a reply, transferring the listed buffers. */
  post: (reply: RelReply, transfer: ArrayBuffer[]) => void;
}>;

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Request handler. Every request after a failed or missing `init` is answered with an error. */
export function createRelRuntime(deps: RelRuntimeDeps): (req: RelRequest) => Promise<void> {
  let rel: RelExports | null = null;
  let raw: WebAssembly.Exports | null = null;
  let kerr: KerrExports | null = null;
  let loading: Promise<WebAssembly.Exports> | null = null;

  const answer = (req: RelRequest): { value: unknown; transfer: ArrayBuffer[] } => {
    if (rel === null) throw new Error("The relativity engine has not loaded yet.");
    switch (req.op) {
      case "init":
        return { value: null, transfer: [] };
      case "deflectionTable": {
        const t = buildDeflectionTable(rel, req.rsM, req.samples);
        return {
          value: t,
          transfer: [t.bOverBc.buffer, t.alphaRad.buffer, t.errorRad.buffer] as ArrayBuffer[],
        };
      }
      case "clock":
        return { value: clock(rel, req.rsM, req.rM), transfer: [] };
      case "tidal":
        return { value: tidal(rel, req.gm, req.rM, req.lengthM), transfer: [] };
      case "spaghettificationRadius":
        return {
          value: spaghettificationRadius(rel, req.gm, req.lengthM, req.maxAccel),
          transfer: [],
        };
      case "landmarks":
        return { value: landmarks(rel, req.rsM), transfer: [] };
      case "kerr": {
        // Checked here, not at init, so an engine without v1.14 fails only this section.
        kerr ??= asKerrExports(raw ?? {});
        const v = kerrView(
          rel,
          kerr,
          req.gm,
          req.spin,
          req.inclinationRad,
          req.dragRadiusM,
          req.points,
        );
        return {
          value: v,
          transfer: [v.shadowAlphaM.buffer, v.shadowBetaM.buffer] as ArrayBuffer[],
        };
      }
    }
  };

  return async (req) => {
    try {
      if (req.op === "init" && rel === null) {
        loading ??= deps.load();
        try {
          const exports = await loading;
          rel = asRelExports(exports);
          raw = exports;
        } catch (err) {
          loading = null;
          throw err;
        }
      }
      const { value, transfer } = answer(req);
      deps.post({ id: req.id, ok: true, value }, transfer);
    } catch (err) {
      deps.post({ id: req.id, ok: false, message: message(err) }, []);
    }
  };
}

/** The subset of DedicatedWorkerGlobalScope used here (see sim/worker.ts for why it is local). */
type WorkerScope = {
  postMessage: (reply: RelReply, transfer: ArrayBuffer[]) => void;
  onmessage: ((event: MessageEvent<RelRequest>) => void) | null;
  location: { href: string };
};

async function fetchLab(url: URL): Promise<WebAssembly.Exports> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error("The file lab.wasm could not be downloaded.");
  }
  if (!response.ok) {
    throw new Error(`The file lab.wasm could not be downloaded (HTTP ${response.status}).`);
  }
  try {
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
    return instance.exports;
  } catch (err) {
    throw new Error(`The file lab.wasm is not a valid simulation engine (${message(err)}).`);
  }
}

const inWorker =
  typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === "function";

if (inWorker) {
  const scope = globalThis as unknown as WorkerScope;
  const wasmUrl = new URL(`${import.meta.env.BASE_URL}lab.wasm`, scope.location.href);
  const handle = createRelRuntime({
    load: () => fetchLab(wasmUrl),
    post: (reply, transfer) => scope.postMessage(reply, transfer),
  });
  scope.onmessage = (event) => {
    void handle(event.data);
  };
}
