// Wormhole worker (TASK-0059, ADR-0003 pattern). HYPOTHETICAL physics: the Ellis wormhole.
// It owns its own lab.wasm instance and calls only the stateless wh_* exports, so it never reads
// or writes Lab state. The logic is a plain factory so tests/e2e/wormhole-unit.mjs can drive it
// in Node with the real lab.wasm; it only attaches to `self` inside a real worker.
// Erasable TypeScript only (no enums or parameter properties) so Node can run it directly.

/** The wh_* exports this worker uses (crates/simulation-wasm/src/wormhole.rs). */
export type WhExports = Readonly<{
  wh_crosses: (b0M: number, bM: number) => number;
  wh_turning_point: (b0M: number, bM: number) => number;
  wh_deflection: (b0M: number, bM: number, sideOut: number) => number;
  wh_deflection_error: (b0M: number, bM: number, sideOut: number) => number;
  wh_throat_circumference: (b0M: number) => number;
  wh_radius: (b0M: number, lM: number) => number;
  wh_embedding_z: (b0M: number, lM: number) => number;
  wh_trip_time: (halfLengthM: number, speedMS: number) => number;
  wh_trip_proper_time: (halfLengthM: number, speedMS: number) => number;
  wh_radial_tidal: (b0M: number, lM: number, speedMS: number, lengthM: number) => number;
  wh_lateral_tidal: (b0M: number, lM: number, speedMS: number, lengthM: number) => number;
}>;

const WH_EXPORTS = [
  "wh_crosses",
  "wh_turning_point",
  "wh_deflection",
  "wh_deflection_error",
  "wh_throat_circumference",
  "wh_radius",
  "wh_embedding_z",
  "wh_trip_time",
  "wh_trip_proper_time",
  "wh_radial_tidal",
  "wh_lateral_tidal",
] as const;

/** Checks that an instance exposes every wh_* export. Throws an Error naming what is missing. */
export function asWhExports(exports: WebAssembly.Exports): WhExports {
  const missing = WH_EXPORTS.filter((name) => typeof exports[name] !== "function");
  if (missing.length > 0) {
    throw new Error(
      `The simulation engine is missing the wormhole exports ${missing.join(", ")}. Rebuild lab.wasm (npm run build:wasm).`,
    );
  }
  return exports as unknown as WhExports;
}

/** ABI values of side_out. */
export const THIS_SIDE = 0;
export const OTHER_SIDE = 1;

/**
 * Table layout (docs/models/RELATIVITY.md, "Wormhole lensing table"). The deflection depends only
 * on q = b/b₀, so one table serves every throat size.
 * - This side (q > 1): q = 1 + e^u, u uniform from ln(1e-6) to ln(1e4 − 1); stores α.
 * - Other side (q < 1): q = 1 − e^u, u uniform from ln(1e-6) to 0 (q = 0 at the last sample);
 *   stores the azimuth swept, sweep = α + π.
 */
export const WORMHOLE_TABLE = {
  defaultSamples: 512,
  minSamples: 2,
  maxSamples: 16_384,
  minOffset: 1e-6,
  maxQ: 1e4,
} as const;

export type WormholeTable = {
  thisQ: Float64Array;
  thisAlphaRad: Float64Array;
  thisErrorRad: Float64Array;
  otherQ: Float64Array;
  otherSweepRad: Float64Array;
  otherErrorRad: Float64Array;
};

/** q at sample i of n on this side: exactly 1 + 1e-6 first and 1e4 last. */
export function thisSideQ(i: number, n: number): number {
  const { minOffset, maxQ } = WORMHOLE_TABLE;
  if (i <= 0) return 1 + minOffset;
  if (i >= n - 1) return maxQ;
  const u0 = Math.log(minOffset);
  const u1 = Math.log(maxQ - 1);
  return 1 + Math.exp(u0 + ((u1 - u0) * i) / (n - 1));
}

/** q at sample i of n on the other side: exactly 1 − 1e-6 first and 0 last. */
export function otherSideQ(i: number, n: number): number {
  const { minOffset } = WORMHOLE_TABLE;
  if (i <= 0) return 1 - minOffset;
  if (i >= n - 1) return 0;
  const u0 = Math.log(minOffset);
  return 1 - Math.exp(u0 - (u0 * i) / (n - 1));
}

const isPositive = (x: number): boolean => Number.isFinite(x) && x > 0;

/** Traces every sample through wh_deflection with b₀ = 1. Throws a readable Error. */
export function buildWormholeTable(wh: WhExports, samples: number): WormholeTable {
  const { minSamples, maxSamples } = WORMHOLE_TABLE;
  if (!Number.isInteger(samples) || samples < minSamples || samples > maxSamples) {
    throw new Error(
      `The deflection table needs a whole number of samples from ${minSamples} to ${maxSamples}.`,
    );
  }
  const t: WormholeTable = {
    thisQ: new Float64Array(samples),
    thisAlphaRad: new Float64Array(samples),
    thisErrorRad: new Float64Array(samples),
    otherQ: new Float64Array(samples),
    otherSweepRad: new Float64Array(samples),
    otherErrorRad: new Float64Array(samples),
  };
  for (let i = 0; i < samples; i += 1) {
    const q = thisSideQ(i, samples);
    const alpha = wh.wh_deflection(1, q, THIS_SIDE);
    const error = wh.wh_deflection_error(1, q, THIS_SIDE);
    if (!(isPositive(alpha) && Number.isFinite(error) && error >= 0)) {
      throw new Error(`The light ray at b = ${q} b₀ could not be traced (deflection ${alpha}).`);
    }
    t.thisQ[i] = q;
    t.thisAlphaRad[i] = alpha;
    t.thisErrorRad[i] = error;
    const p = otherSideQ(i, samples);
    const through = wh.wh_deflection(1, p, OTHER_SIDE);
    const throughError = wh.wh_deflection_error(1, p, OTHER_SIDE);
    if (!(Number.isFinite(through) && Number.isFinite(throughError) && throughError >= 0)) {
      throw new Error(`The light ray at b = ${p} b₀ could not be traced (deflection ${through}).`);
    }
    t.otherQ[i] = p;
    t.otherSweepRad[i] = through + Math.PI;
    t.otherErrorRad[i] = throughError;
  }
  return t;
}

export type Throat = { b0M: number; circumferenceM: number; observerRadiusM: number };

/** Throat size and the areal radius of an observer at proper distance lM. */
export function throat(wh: WhExports, b0M: number, observerLM: number): Throat {
  const circumferenceM = wh.wh_throat_circumference(b0M);
  const observerRadiusM = wh.wh_radius(b0M, observerLM);
  if (!(isPositive(circumferenceM) && isPositive(observerRadiusM))) {
    throw new Error("The throat radius must be a positive, finite number of metres.");
  }
  return { b0M, circumferenceM, observerRadiusM };
}

export type Profile = { lM: Float64Array; rM: Float64Array; zM: Float64Array };

/** The embedding profile at n points, l uniform from −lMax to +lMax. */
export function profile(wh: WhExports, b0M: number, lMaxM: number, n: number): Profile {
  if (!isPositive(b0M) || !isPositive(lMaxM)) {
    throw new Error("The throat radius and profile extent must be positive, finite lengths.");
  }
  if (!Number.isInteger(n) || n < 2 || n > 4096) {
    throw new Error("The profile needs a whole number of points from 2 to 4096.");
  }
  const out = { lM: new Float64Array(n), rM: new Float64Array(n), zM: new Float64Array(n) };
  for (let i = 0; i < n; i += 1) {
    const l = -lMaxM + (2 * lMaxM * i) / (n - 1);
    const r = wh.wh_radius(b0M, l);
    const z = wh.wh_embedding_z(b0M, l);
    if (!(isPositive(r) && Number.isFinite(z))) {
      throw new Error("The embedding profile could not be computed.");
    }
    out.lM[i] = l;
    out.rM[i] = r;
    out.zM[i] = z;
  }
  return out;
}

export type Trip = {
  staticS: number;
  travellerS: number;
  radialTidal: number;
  lateralTidalThroat: number;
  lateralTidalStart: number;
};

/** A radial trip from l = −L to +L at speed v, and the tides on a body of length lengthM. */
export function trip(
  wh: WhExports,
  b0M: number,
  halfLengthM: number,
  speedMS: number,
  lengthM: number,
): Trip {
  const out = {
    staticS: wh.wh_trip_time(halfLengthM, speedMS),
    travellerS: wh.wh_trip_proper_time(halfLengthM, speedMS),
    radialTidal: wh.wh_radial_tidal(b0M, 0, speedMS, lengthM),
    lateralTidalThroat: wh.wh_lateral_tidal(b0M, 0, speedMS, lengthM),
    lateralTidalStart: wh.wh_lateral_tidal(b0M, halfLengthM, speedMS, lengthM),
  };
  if (!Object.values(out).every((x) => Number.isFinite(x) && x >= 0)) {
    throw new Error(
      "The trip needs a positive throat radius, distance and body length, and a speed below the speed of light.",
    );
  }
  return out;
}

/** Messages from engine.ts. `id` pairs a request with its reply. */
export type WhRequest =
  | { id: number; op: "init" }
  | { id: number; op: "table"; samples: number }
  | { id: number; op: "throat"; b0M: number; observerLM: number }
  | { id: number; op: "profile"; b0M: number; lMaxM: number; n: number }
  | {
      id: number;
      op: "trip";
      b0M: number;
      halfLengthM: number;
      speedMS: number;
      lengthM: number;
    };

export type WhReply =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; message: string };

export type WhRuntimeDeps = Readonly<{
  load: () => Promise<WebAssembly.Exports>;
  post: (reply: WhReply, transfer: ArrayBuffer[]) => void;
}>;

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Request handler. Every request after a failed or missing `init` is answered with an error. */
export function createWhRuntime(deps: WhRuntimeDeps): (req: WhRequest) => Promise<void> {
  let wh: WhExports | null = null;
  let loading: Promise<WhExports> | null = null;

  const answer = (req: WhRequest): { value: unknown; transfer: ArrayBuffer[] } => {
    if (wh === null) throw new Error("The wormhole engine has not loaded yet.");
    switch (req.op) {
      case "init":
        return { value: null, transfer: [] };
      case "table": {
        const t = buildWormholeTable(wh, req.samples);
        return {
          value: t,
          transfer: Object.values(t).map((a) => a.buffer) as ArrayBuffer[],
        };
      }
      case "throat":
        return { value: throat(wh, req.b0M, req.observerLM), transfer: [] };
      case "profile": {
        const p = profile(wh, req.b0M, req.lMaxM, req.n);
        return { value: p, transfer: [p.lM.buffer, p.rM.buffer, p.zM.buffer] as ArrayBuffer[] };
      }
      case "trip":
        return {
          value: trip(wh, req.b0M, req.halfLengthM, req.speedMS, req.lengthM),
          transfer: [],
        };
    }
  };

  return async (req) => {
    try {
      if (req.op === "init" && wh === null) {
        loading ??= deps.load().then(asWhExports);
        try {
          wh = await loading;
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

type WorkerScope = {
  postMessage: (reply: WhReply, transfer: ArrayBuffer[]) => void;
  onmessage: ((event: MessageEvent<WhRequest>) => void) | null;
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
  const handle = createWhRuntime({
    load: () => fetchLab(wasmUrl),
    post: (reply, transfer) => scope.postMessage(reply, transfer),
  });
  scope.onmessage = (event) => {
    void handle(event.data);
  };
}
