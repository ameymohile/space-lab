// Galaxy encounter worker (docs/contracts/galaxy-v1.md, TASK-0057). It owns its own lab.wasm
// instance and calls only the gal_* exports, whose state is separate from the solar-system Lab.
// The logic is a plain factory so tests/e2e/galaxy-unit.mjs can drive it in Node with the real
// lab.wasm; it only attaches to `self` inside a real worker (the pattern of relativity/worker.ts).
// Erasable TypeScript only (no enums or parameter properties) so Node can run it directly.

/** The galaxy-v1 exports this worker uses. */
export type GalaxyExports = Readonly<{
  memory: WebAssembly.Memory;
  gal_reset: (
    m1: number,
    m2: number,
    rPeriKpc: number,
    e: number,
    incl1Deg: number,
    incl2Deg: number,
    nPerDisk: number,
    diskRKpc: number,
    softeningKpc: number,
    seed: number,
  ) => number;
  gal_step: (n: number, dtMyr: number) => number;
  gal_time_myr: () => number;
  gal_count: () => number;
  gal_centre: (i: number, axis: number) => number;
  gal_positions_ptr: () => number;
  gal_energy_drift: () => number;
}>;

const GALAXY_EXPORTS = [
  "gal_reset",
  "gal_step",
  "gal_time_myr",
  "gal_count",
  "gal_centre",
  "gal_positions_ptr",
  "gal_energy_drift",
] as const;

/** Checks that an instance exposes every galaxy-v1 export. Throws an Error naming what is missing. */
export function asGalaxyExports(exports: WebAssembly.Exports): GalaxyExports {
  const missing: string[] = GALAXY_EXPORTS.filter((name) => typeof exports[name] !== "function");
  if (!(exports.memory instanceof WebAssembly.Memory)) missing.push("memory");
  if (missing.length > 0) {
    throw new Error(
      `The simulation engine is missing the galaxy exports ${missing.join(", ")}. Rebuild lab.wasm (npm run build:wasm).`,
    );
  }
  return exports as unknown as GalaxyExports;
}

/**
 * Parameter limits, the same values as crates/simulation-wasm/src/galaxy.rs (GALAXY.md,
 * "Limits"). tests/e2e/galaxy-unit.mjs checks every edge against lab.wasm, so they cannot drift.
 */
export const GALAXY_LIMITS = {
  massMsun: { min: 1e6, max: 1e14 },
  rPeriKpc: { min: 0.1, max: 1e5 },
  e: { min: 0, max: 10 },
  inclDeg: { min: -360, max: 360 },
  nPerDisk: { min: 1, max: 5000 },
  diskRKpc: { min: 0.1, max: 200 },
  softeningKpc: { min: 0, max: 100 },
  stepsPerCall: { min: 0, max: 10_000 },
  /** dt must be greater than 0 and at most max. */
  dtMyr: { max: 10 },
} as const;

/** G in kpc³ M☉⁻¹ Myr⁻² (galaxy-v1; derivation in GALAXY.md). */
export const G_KPC_MSUN_MYR = 4.498_502_15e-12;

/** gal_reset arguments. Masses in M☉, lengths in kpc, angles in degrees. */
export type GalaxyParams = {
  m1: number;
  m2: number;
  rPeriKpc: number;
  /** Orbit eccentricity: 1 parabolic, > 1 hyperbolic, < 1 bound. */
  e: number;
  /** Disk tilt relative to the orbital plane: 0 prograde in-plane, 180 retrograde. */
  incl1Deg: number;
  incl2Deg: number;
  nPerDisk: number;
  diskRKpc: number;
  softeningKpc: number;
  seed: number;
};

export type Vec3 = [number, number, number];

export type GalaxySnapshot = {
  timeMyr: number;
  /** f32 xyz triples in kpc, disk-1 particles first (2 × nPerDisk particles). Transferred. */
  positions: Float32Array;
  centres: [Vec3, Vec3];
  /** (E − E₀) / (K₀ + |U₀|) of the two centres: a sanity diagnostic. */
  drift: number;
};

const STATUS_TEXT: Record<number, string> = {
  1: "The encounter rejected an argument outside its documented limits.",
  2: "The encounter stopped at a close encounter.",
  3: "The encounter stopped because a value stopped being finite; the last good state is kept. Try a smaller time step or more softening.",
  4: "No encounter has been set up yet. Reset it first.",
};

function check(status: number): void {
  if (status !== 0) {
    throw new Error(STATUS_TEXT[status] ?? `The encounter returned the unknown status ${status}.`);
  }
}

const inRange = (x: number, lo: number, hi: number): boolean =>
  Number.isFinite(x) && x >= lo && x <= hi;

/** Throws a readable Error naming the first parameter outside GALAXY_LIMITS. */
export function validateParams(p: GalaxyParams): void {
  const L = GALAXY_LIMITS;
  const fail = (what: string, lo: number, hi: number, unit: string): never => {
    throw new Error(`Choose ${what} from ${lo} to ${hi}${unit}.`);
  };
  if (!inRange(p.m1, L.massMsun.min, L.massMsun.max))
    fail("the first galaxy's mass", L.massMsun.min, L.massMsun.max, " solar masses");
  if (!inRange(p.m2, L.massMsun.min, L.massMsun.max))
    fail("the second galaxy's mass", L.massMsun.min, L.massMsun.max, " solar masses");
  if (!inRange(p.rPeriKpc, L.rPeriKpc.min, L.rPeriKpc.max))
    fail("a pericentre distance", L.rPeriKpc.min, L.rPeriKpc.max, " kpc");
  if (!inRange(p.e, L.e.min, L.e.max)) fail("an eccentricity", L.e.min, L.e.max, "");
  if (!inRange(p.incl1Deg, L.inclDeg.min, L.inclDeg.max))
    fail("the first disk's tilt", L.inclDeg.min, L.inclDeg.max, " degrees");
  if (!inRange(p.incl2Deg, L.inclDeg.min, L.inclDeg.max))
    fail("the second disk's tilt", L.inclDeg.min, L.inclDeg.max, " degrees");
  if (!(Number.isInteger(p.nPerDisk) && inRange(p.nPerDisk, L.nPerDisk.min, L.nPerDisk.max)))
    fail("a whole number of particles per disk", L.nPerDisk.min, L.nPerDisk.max, "");
  if (!inRange(p.diskRKpc, L.diskRKpc.min, L.diskRKpc.max))
    fail("a disk radius", L.diskRKpc.min, L.diskRKpc.max, " kpc");
  if (!inRange(p.softeningKpc, L.softeningKpc.min, L.softeningKpc.max))
    fail("a softening length", L.softeningKpc.min, L.softeningKpc.max, " kpc");
  if (!(Number.isInteger(p.seed) && inRange(p.seed, 0, 2 ** 32 - 1)))
    fail("a whole-number seed", 0, 2 ** 32 - 1, "");
}

/** Copies the current state out of linear memory (the view dies at the next gal_* call). */
export function snapshot(gal: GalaxyExports): GalaxySnapshot {
  const count = gal.gal_count();
  const ptr = gal.gal_positions_ptr();
  if (count === 0 || ptr === 0) throw new Error(STATUS_TEXT[4]);
  const positions = new Float32Array(gal.memory.buffer, ptr, 3 * count).slice();
  const centre = (i: number): Vec3 => [
    gal.gal_centre(i, 0),
    gal.gal_centre(i, 1),
    gal.gal_centre(i, 2),
  ];
  return {
    timeMyr: gal.gal_time_myr(),
    positions,
    centres: [centre(0), centre(1)],
    drift: gal.gal_energy_drift(),
  };
}

export function reset(gal: GalaxyExports, p: GalaxyParams): GalaxySnapshot {
  validateParams(p);
  check(
    gal.gal_reset(
      p.m1,
      p.m2,
      p.rPeriKpc,
      p.e,
      p.incl1Deg,
      p.incl2Deg,
      p.nPerDisk,
      p.diskRKpc,
      p.softeningKpc,
      p.seed,
    ),
  );
  return snapshot(gal);
}

export function step(gal: GalaxyExports, n: number, dtMyr: number): GalaxySnapshot {
  const L = GALAXY_LIMITS;
  if (!(Number.isInteger(n) && inRange(n, L.stepsPerCall.min, L.stepsPerCall.max))) {
    throw new Error(
      `Choose a whole number of steps from ${L.stepsPerCall.min} to ${L.stepsPerCall.max}.`,
    );
  }
  if (!(Number.isFinite(dtMyr) && dtMyr > 0 && dtMyr <= L.dtMyr.max)) {
    throw new Error(`Choose a time step greater than 0 and at most ${L.dtMyr.max} Myr.`);
  }
  check(gal.gal_step(n, dtMyr));
  return snapshot(gal);
}

/** Messages from engine.ts. `id` pairs a request with its reply. */
export type GalaxyRequest =
  | { id: number; op: "init" }
  | { id: number; op: "reset"; params: GalaxyParams }
  | { id: number; op: "step"; n: number; dtMyr: number };

export type GalaxyReply =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; message: string };

export type GalaxyRuntimeDeps = Readonly<{
  /** Fetches and instantiates lab.wasm. Rejects with a readable Error. */
  load: () => Promise<WebAssembly.Exports>;
  /** Posts a reply, transferring the listed buffers. */
  post: (reply: GalaxyReply, transfer: ArrayBuffer[]) => void;
}>;

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Request handler. Every request after a failed or missing `init` is answered with an error. */
export function createGalaxyRuntime(
  deps: GalaxyRuntimeDeps,
): (req: GalaxyRequest) => Promise<void> {
  let gal: GalaxyExports | null = null;
  let loading: Promise<GalaxyExports> | null = null;

  const answer = (req: GalaxyRequest): { value: unknown; transfer: ArrayBuffer[] } => {
    if (gal === null) throw new Error("The galaxy engine has not loaded yet.");
    switch (req.op) {
      case "init":
        return { value: null, transfer: [] };
      case "reset": {
        const s = reset(gal, req.params);
        return { value: s, transfer: [s.positions.buffer as ArrayBuffer] };
      }
      case "step": {
        const s = step(gal, req.n, req.dtMyr);
        return { value: s, transfer: [s.positions.buffer as ArrayBuffer] };
      }
    }
  };

  return async (req) => {
    try {
      if (req.op === "init" && gal === null) {
        loading ??= deps.load().then(asGalaxyExports);
        try {
          gal = await loading;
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
  postMessage: (reply: GalaxyReply, transfer: ArrayBuffer[]) => void;
  onmessage: ((event: MessageEvent<GalaxyRequest>) => void) | null;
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
  const handle = createGalaxyRuntime({
    load: () => fetchLab(wasmUrl),
    post: (reply, transfer) => scope.postMessage(reply, transfer),
  });
  scope.onmessage = (event) => {
    void handle(event.data);
  };
}
