// Relativity worker (docs/contracts/relativity-ui-v1.md, ADR-0003). It owns its own lab.wasm
// instance and calls only the stateless wasm-v1.8 rel_* exports, so it never reads or writes Lab
// state. The logic is a plain factory so tests/e2e/relativity-unit.mjs can drive it in Node with
// the real lab.wasm; it only attaches to `self` inside a real worker.
// Erasable TypeScript only (no enums or parameter properties) so Node can run it directly.
// TASK-0076 adds the stateless wasm-v1.14 kerr_* exports for the spinning black hole section.
// TASK-0082 adds the ray-traced Kerr image (docs/contracts/kerr-image-v1.md) from the wasm-v1.15
// kerr_ray export, computed in row chunks so a newer image request can supersede it.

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

// ---------- Kerr image (wasm-v1.15 kerr_ray, TASK-0082, docs/contracts/kerr-image-v1.md) ----------

/** Grid sizes of the ray-traced image. The view asks for `coarseSize`, then `fineSize`. */
export const KERR_IMAGE = {
  minSize: 32,
  maxSize: 512,
  coarseSize: 64,
  fineSize: 256,
  /** Largest |α|, |β| kerr_ray accepts, in GM/c². */
  maxFovUnits: 1e3,
} as const;

/** kerr_ray outcomes (field 0). */
export const RAY_ESCAPED = 0;
export const RAY_CAPTURED = 1;
export const RAY_DISK = 2;

/** The wasm-v1.15 export, as the contract states it. */
export type KerrRay = (
  gm: number,
  spin: number,
  inclinationRad: number,
  alphaM: number,
  betaM: number,
  diskInM: number,
  diskOutM: number,
  field: number,
) => number;

export type KerrImageRequest = {
  gm: number;
  spin: number;
  inclinationRad: number;
  diskInM: number;
  diskOutM: number;
  size: number;
  fovM: number;
};

/**
 * Per pixel 4 floats, row-major from the top-left (β positive up): outcome, then (θ∞, φ∞) for an
 * escaped ray or (r, g) for a disk hit, then the equatorial crossing count. Unused = NaN.
 */
export type KerrImage = { size: number; fovM: number; fields: Float32Array };

/**
 * Screen coordinate of pixel column (or row) `i` of `size`: cell centres, so the grid covers
 * exactly [−fovM, fovM] and never samples α = β = 0. Rows count down from +fovM (β up).
 */
export const pixelAlpha = (i: number, size: number, fovM: number): number =>
  -fovM + ((i + 0.5) * 2 * fovM) / size;
export const pixelBeta = (row: number, size: number, fovM: number): number =>
  fovM - ((row + 0.5) * 2 * fovM) / size;

export const SUPERSEDED = "This image was replaced by a newer request.";
export const NO_KERR_RAY =
  "This lab.wasm has no kerr_ray export (wasm-v1.15), so the ray-traced image is not available. Rebuild lab.wasm (npm run build:wasm).";

/** Checks a kerrImage request against the contract and the page limits. Throws a sentence. */
export function checkKerrImage(req: KerrImageRequest, kerr: KerrExports): void {
  const { maxSpin, maxInclinationRad } = KERR_LIMITS;
  const { minSize, maxSize, maxFovUnits } = KERR_IMAGE;
  if (!isPositive(req.gm))
    throw new Error("The black hole mass must be a positive, finite number.");
  if (!inRange(req.spin, 0, maxSpin)) throw new Error(`The spin a* must be from 0 to ${maxSpin}.`);
  if (!inRange(req.inclinationRad, 0, maxInclinationRad)) {
    throw new Error("The inclination must be from 0° to 90°.");
  }
  if (!Number.isInteger(req.size) || req.size < minSize || req.size > maxSize) {
    throw new Error(
      `The image needs a whole number of pixels per side from ${minSize} to ${maxSize}.`,
    );
  }
  const unitM = req.gm / (299_792_458 * 299_792_458);
  if (!isPositive(req.fovM) || req.fovM > maxFovUnits * unitM) {
    throw new Error(`The field of view must be positive and at most ${maxFovUnits} GM/c².`);
  }
  if (req.diskOutM === 0 && !Number.isFinite(req.diskInM)) {
    throw new Error("With no disk the inner disk radius must still be a finite number.");
  }
  if (req.diskOutM !== 0) {
    const horizon = kerr.kerr_outer_horizon(req.gm, req.spin);
    if (!(isPositive(req.diskInM) && req.diskInM > horizon && req.diskOutM > req.diskInM)) {
      throw new Error(
        "The disk must start outside the outer horizon and end beyond its inner edge (outer radius 0 means no disk).",
      );
    }
    if (!Number.isFinite(req.diskOutM)) throw new Error("The disk's outer radius must be finite.");
  }
}

export type TraceControl = Readonly<{
  /** Lets other messages run; called between rows once `sliceMs` has passed. */
  pause: () => Promise<void>;
  /** True once a newer image request has arrived: tracing stops with SUPERSEDED. */
  cancelled: () => boolean;
  sliceMs?: number;
}>;

/**
 * Traces every pixel through `ray`. Validate with checkKerrImage first. A pixel's fields are read
 * consecutively (0, then 1–2 or 3–4, then 5): kerr_ray caches its last input set, so this costs one
 * trace per pixel (kerr-image-v1 clarifications).
 */
export async function traceKerrImage(
  ray: KerrRay,
  req: KerrImageRequest,
  control: TraceControl,
): Promise<KerrImage> {
  const { gm, spin, inclinationRad: inc, diskInM, diskOutM, size, fovM } = req;
  const fields = new Float32Array(size * size * 4).fill(Number.NaN);
  const slice = control.sliceMs ?? 12;
  let since = performance.now();
  for (let row = 0; row < size; row += 1) {
    if (performance.now() - since > slice) {
      await control.pause();
      since = performance.now();
    }
    if (control.cancelled()) throw new Error(SUPERSEDED);
    const beta = pixelBeta(row, size, fovM);
    for (let col = 0; col < size; col += 1) {
      const alpha = pixelAlpha(col, size, fovM);
      const at = (row * size + col) * 4;
      const field = (f: number) => ray(gm, spin, inc, alpha, beta, diskInM, diskOutM, f);
      const outcome = field(0);
      if (outcome !== RAY_ESCAPED && outcome !== RAY_CAPTURED && outcome !== RAY_DISK) continue;
      fields[at] = outcome;
      if (outcome === RAY_ESCAPED) {
        fields[at + 1] = field(1);
        fields[at + 2] = field(2);
      } else if (outcome === RAY_DISK) {
        fields[at + 1] = field(3);
        fields[at + 2] = field(4);
      }
      fields[at + 3] = field(5);
    }
  }
  return { size, fovM, fields };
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
    }
  | ({ id: number; op: "kerrImage" } & KerrImageRequest);

export type RelReply =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; message: string };

export type RelRuntimeDeps = Readonly<{
  /** Fetches and instantiates lab.wasm. Rejects with a readable Error. */
  load: () => Promise<WebAssembly.Exports>;
  /** Posts a reply, transferring the listed buffers. */
  post: (reply: RelReply, transfer: ArrayBuffer[]) => void;
  /** Yields to the event loop between image rows (default: a zero-delay timeout). */
  pause?: () => Promise<void>;
}>;

const yieldToEvents = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Request handler. Every request after a failed or missing `init` is answered with an error. */
export function createRelRuntime(deps: RelRuntimeDeps): (req: RelRequest) => Promise<void> {
  let rel: RelExports | null = null;
  let raw: WebAssembly.Exports | null = null;
  let kerr: KerrExports | null = null;
  let loading: Promise<WebAssembly.Exports> | null = null;
  /**
   * id of the newest valid kerrImage request; an older one still tracing stops with SUPERSEDED.
   * Set only after validation, so a rejected request never cancels a good one (CLAUDE-0093 L5).
   */
  let newestImage = 0;

  const image = async (req: { id: number } & KerrImageRequest): Promise<KerrImage> => {
    if (rel === null) throw new Error("The relativity engine has not loaded yet.");
    kerr ??= asKerrExports(raw ?? {});
    const ray = (raw as { kerr_ray?: unknown } | null)?.kerr_ray;
    if (typeof ray !== "function") throw new Error(NO_KERR_RAY);
    checkKerrImage(req, kerr);
    newestImage = req.id;
    return traceKerrImage(ray as KerrRay, req, {
      pause: deps.pause ?? yieldToEvents,
      cancelled: () => newestImage !== req.id,
    });
  };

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
      case "kerrImage":
        throw new Error("kerrImage is answered asynchronously.");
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
      if (req.op === "kerrImage") {
        const img = await image(req);
        deps.post({ id: req.id, ok: true, value: img }, [img.fields.buffer as ArrayBuffer]);
        return;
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
