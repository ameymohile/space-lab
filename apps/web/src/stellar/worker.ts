// "Life of a star" worker (TASK-0048). It owns its own lab.wasm instance and calls only the
// stateless wasm-v1.11 astro_* exports, so it never reads or writes Lab state. The logic is a plain
// factory so tests/e2e/stellar-unit.mjs can drive it in Node with the real lab.wasm; it only
// attaches to `self` inside a real worker (the pattern of relativity/worker.ts).
// Erasable TypeScript only (no enums or parameter properties) so Node can run it directly.

/** The wasm-v1.11 exports this worker uses. */
export type StellarExports = Readonly<{
  astro_ms: (massKg: number, z: number, ageS: number, field: number) => number;
  astro_end_state: (massKg: number) => number;
  astro_end_range: (edge: number) => number;
}>;

const STELLAR_EXPORTS = ["astro_ms", "astro_end_state", "astro_end_range"] as const;

/** Checks that an instance exposes every v1.11 export. Throws an Error naming what is missing. */
export function asStellarExports(exports: WebAssembly.Exports): StellarExports {
  const missing = STELLAR_EXPORTS.filter((name) => typeof exports[name] !== "function");
  if (missing.length > 0) {
    throw new Error(
      `The simulation engine is missing the stellar exports ${missing.join(", ")}. Rebuild lab.wasm (npm run build:wasm).`,
    );
  }
  return exports as unknown as StellarExports;
}

/** Newtonian G, CODATA 2018: the value astro-models and simulation-core use. */
export const G_SI = 6.674_3e-11;
/** M☉ = GM☉ / G with GM☉ from DE440, bit-identical to astro_models::SOLAR_MASS_KG. */
export const SOLAR_MASS_KG = 1.327_124_400_412_794_2e20 / G_SI;
/** IAU 2015 B3 nominal values (the astro-models constants). */
export const SOLAR_LUMINOSITY_W = 3.828e26;
export const SOLAR_RADIUS_M = 6.957e8;
/** The metallicity every generated star in the Lab uses (wasm-v1.7 PRESET_Z). */
export const METALLICITY = 0.02;
/** astro-models domain for main_sequence_star and end_state. */
export const MASS_RANGE_MSUN = { min: 0.1, max: 100 } as const;
/** Default and allowed sample counts for the track and the ZAMS line. */
export const SAMPLES = { track: 400, zams: 120, min: 2, max: 4096 } as const;

const FIELD = { l: 0, r: 1, t: 2, tau: 3, tMs: 4, cls: 5 } as const;

/** Contract end-state codes (wasm-v1.7 lab_end_state, v1.11 astro_end_state). */
export type EndCode = 1 | 2 | 3 | 4;

export type Overview = {
  massMsun: number;
  /** Main-sequence lifetime t_MS (s), Hurley et al. 2000 eqs. 4–7. */
  tMsS: number;
  /** Classification of L and R: 0 EmpiricalFit (0.5–50 M☉), 1 Approximation. */
  classCode: 0 | 1;
  /** Zero-age main-sequence values, from astro_ms at age 0. */
  zams: { lW: number; rM: number; tK: number };
  /** Kelvin–Helmholtz time GM²/(R L) at the ZAMS (s): an order of magnitude only. */
  tKhS: number;
  endCode: EndCode;
  /** Literature envelopes in M☉: [WD/NS low, WD/NS high, BH low, BH high]. */
  ranges: [number, number, number, number];
};

export type Point = { ageS: number; tau: number; lW: number; rM: number; tK: number };

export type Track = {
  ageS: Float64Array;
  tau: Float64Array;
  lW: Float64Array;
  rM: Float64Array;
  tK: Float64Array;
};

export type ZamsLine = { massMsun: Float64Array; lW: Float64Array; tK: Float64Array };

const isPositive = (x: number): boolean => Number.isFinite(x) && x > 0;

function massKg(massMsun: number): number {
  const { min, max } = MASS_RANGE_MSUN;
  if (!(Number.isFinite(massMsun) && massMsun >= min && massMsun <= max)) {
    throw new Error(`Choose an initial mass from ${min} to ${max} solar masses.`);
  }
  return massMsun * SOLAR_MASS_KG;
}

function checkSamples(samples: number): void {
  if (!Number.isInteger(samples) || samples < SAMPLES.min || samples > SAMPLES.max) {
    throw new Error(`Use a whole number of samples from ${SAMPLES.min} to ${SAMPLES.max}.`);
  }
}

export function endRanges(astro: StellarExports): [number, number, number, number] {
  const r = [0, 1, 2, 3].map((edge) => astro.astro_end_range(edge));
  const [a, b, c, d] = r;
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined ||
    !r.every(isPositive)
  ) {
    throw new Error("The end-state mass ranges could not be read from the engine.");
  }
  return [a, b, c, d];
}

export function overview(astro: StellarExports, massMsun: number): Overview {
  const kg = massKg(massMsun);
  const ms = (field: number) => astro.astro_ms(kg, METALLICITY, 0, field);
  const tMsS = ms(FIELD.tMs);
  const zams = { lW: ms(FIELD.l), rM: ms(FIELD.r), tK: ms(FIELD.t) };
  const cls = ms(FIELD.cls);
  const endCode = astro.astro_end_state(kg);
  if (![tMsS, zams.lW, zams.rM, zams.tK].every(isPositive) || !(cls === 0 || cls === 1)) {
    throw new Error(`The main-sequence model could not evaluate a star of ${massMsun} M☉.`);
  }
  if (!(endCode >= 1 && endCode <= 4)) {
    throw new Error(`The end-state model could not classify a star of ${massMsun} M☉.`);
  }
  return {
    massMsun,
    tMsS,
    classCode: cls,
    zams,
    tKhS: (G_SI * kg * kg) / (zams.rM * zams.lW),
    endCode: endCode as EndCode,
    ranges: endRanges(astro),
  };
}

/** The star at one age, 0 ≤ ageS ≤ t_MS. Ages past t_MS are refused with a sentence. */
export function point(astro: StellarExports, massMsun: number, ageS: number): Point {
  const kg = massKg(massMsun);
  const tMs = astro.astro_ms(kg, METALLICITY, 0, FIELD.tMs);
  if (!(Number.isFinite(ageS) && ageS >= 0)) {
    throw new Error("The age must be zero or a positive number of seconds.");
  }
  if (ageS > tMs) {
    throw new Error(
      "That age is past the end of the main sequence, which this lab does not compute.",
    );
  }
  const f = (field: number) => astro.astro_ms(kg, METALLICITY, ageS, field);
  const p = { ageS, tau: f(FIELD.tau), lW: f(FIELD.l), rM: f(FIELD.r), tK: f(FIELD.t) };
  if (![p.lW, p.rM, p.tK].every(isPositive) || !(p.tau >= 0 && p.tau <= 1)) {
    throw new Error(`The main-sequence model could not evaluate this star at that age.`);
  }
  return p;
}

/** The main-sequence track at `samples` ages uniform from 0 to exactly t_MS. */
export function track(astro: StellarExports, massMsun: number, samples: number): Track {
  checkSamples(samples);
  const kg = massKg(massMsun);
  const tMs = astro.astro_ms(kg, METALLICITY, 0, FIELD.tMs);
  if (!isPositive(tMs)) throw new Error(`No main-sequence lifetime for ${massMsun} M☉.`);
  const out: Track = {
    ageS: new Float64Array(samples),
    tau: new Float64Array(samples),
    lW: new Float64Array(samples),
    rM: new Float64Array(samples),
    tK: new Float64Array(samples),
  };
  for (let i = 0; i < samples; i += 1) {
    const ageS = i === samples - 1 ? tMs : (tMs * i) / (samples - 1);
    const p = point(astro, massMsun, ageS);
    out.ageS[i] = ageS;
    out.tau[i] = p.tau;
    out.lW[i] = p.lW;
    out.rM[i] = p.rM;
    out.tK[i] = p.tK;
  }
  return out;
}

/** The zero-age main sequence at `samples` masses, uniform in log M from 0.1 to 100 M☉. */
export function zamsLine(astro: StellarExports, samples: number): ZamsLine {
  checkSamples(samples);
  const { min, max } = MASS_RANGE_MSUN;
  const out: ZamsLine = {
    massMsun: new Float64Array(samples),
    lW: new Float64Array(samples),
    tK: new Float64Array(samples),
  };
  for (let i = 0; i < samples; i += 1) {
    // Exact end points, so both domain edges are inside.
    const m = i === 0 ? min : i === samples - 1 ? max : min * (max / min) ** (i / (samples - 1));
    const kg = massKg(m);
    const l = astro.astro_ms(kg, METALLICITY, 0, FIELD.l);
    const t = astro.astro_ms(kg, METALLICITY, 0, FIELD.t);
    if (!(isPositive(l) && isPositive(t))) {
      throw new Error(`The zero-age main sequence could not be evaluated at ${m} M☉.`);
    }
    out.massMsun[i] = m;
    out.lW[i] = l;
    out.tK[i] = t;
  }
  return out;
}

/** Messages from engine.ts. `id` pairs a request with its reply. */
export type StellarRequest =
  | { id: number; op: "init" }
  | { id: number; op: "overview"; massMsun: number }
  | { id: number; op: "point"; massMsun: number; ageS: number }
  | { id: number; op: "track"; massMsun: number; samples: number }
  | { id: number; op: "zams"; samples: number };

export type StellarReply =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; message: string };

export type StellarRuntimeDeps = Readonly<{
  /** Fetches and instantiates lab.wasm. Rejects with a readable Error. */
  load: () => Promise<WebAssembly.Exports>;
  /** Posts a reply, transferring the listed buffers. */
  post: (reply: StellarReply, transfer: ArrayBuffer[]) => void;
}>;

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Request handler. Every request after a failed or missing `init` is answered with an error. */
export function createStellarRuntime(
  deps: StellarRuntimeDeps,
): (req: StellarRequest) => Promise<void> {
  let astro: StellarExports | null = null;
  let loading: Promise<StellarExports> | null = null;

  const answer = (req: StellarRequest): { value: unknown; transfer: ArrayBuffer[] } => {
    if (astro === null) throw new Error("The stellar engine has not loaded yet.");
    switch (req.op) {
      case "init":
        return { value: null, transfer: [] };
      case "overview":
        return { value: overview(astro, req.massMsun), transfer: [] };
      case "point":
        return { value: point(astro, req.massMsun, req.ageS), transfer: [] };
      case "track": {
        const t = track(astro, req.massMsun, req.samples);
        return {
          value: t,
          transfer: [
            t.ageS.buffer,
            t.tau.buffer,
            t.lW.buffer,
            t.rM.buffer,
            t.tK.buffer,
          ] as ArrayBuffer[],
        };
      }
      case "zams": {
        const z = zamsLine(astro, req.samples);
        return {
          value: z,
          transfer: [z.massMsun.buffer, z.lW.buffer, z.tK.buffer] as ArrayBuffer[],
        };
      }
    }
  };

  return async (req) => {
    try {
      if (req.op === "init" && astro === null) {
        loading ??= deps.load().then(asStellarExports);
        try {
          astro = await loading;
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
  postMessage: (reply: StellarReply, transfer: ArrayBuffer[]) => void;
  onmessage: ((event: MessageEvent<StellarRequest>) => void) | null;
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
  const handle = createStellarRuntime({
    load: () => fetchLab(wasmUrl),
    post: (reply, transfer) => scope.postMessage(reply, transfer),
  });
  scope.onmessage = (event) => {
    void handle(event.data);
  };
}
