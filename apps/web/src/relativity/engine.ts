// The UI's handle on the relativity worker (docs/contracts/relativity-ui-v1.md, ADR-0003).
// Every value comes from crates/relativity through the stateless wasm-v1.8 rel_* exports and,
// for the Kerr section (TASK-0076), the wasm-v1.14 kerr_* exports and (TASK-0082) the wasm-v1.15
// kerr_ray export. Tests inject a kerr_ray mock through createRelRuntime's `load` (worker.ts); no
// mock is part of this module or the shipped bundle.
// Nothing here writes Lab state. Errors reject with a sentence the UI can show directly.
import type {
  Clock,
  DeflectionTable,
  KerrImage,
  KerrView,
  Landmarks,
  RelReply,
  RelRequest,
} from "./worker";

export type { KerrImage, KerrView } from "./worker";
export {
  DEFLECTION_TABLE,
  KERR_IMAGE,
  KERR_LIMITS,
  NO_KERR_RAY,
  pixelAlpha,
  pixelBeta,
  SUPERSEDED,
  tableBOverBc,
} from "./worker";

export type RelEngine = {
  /**
   * α(b) traced at `samples` points (DEFLECTION_TABLE.defaultSamples = 512 is the documented
   * default). b/b_c runs from 1 + 1e-6 to 1e4, uniform in ln(b/b_c − 1); α = +Infinity is never
   * inside the table, and b/b_c below 1 means captured. errorRad is the tracer's estimate.
   */
  deflectionTable(rsM: number, samples: number): Promise<DeflectionTable>;
  /** dτ/dt static and on a circular geodesic (null inside the photon sphere), and z to infinity. */
  clock(rsM: number, rM: number): Promise<Clock>;
  /** Radial tidal acceleration difference 2GM·L/r³ (m/s²). */
  tidal(gm: number, rM: number, lengthM: number): Promise<number>;
  /** r at which the radial tidal difference across lengthM reaches maxAccel (m). */
  spaghettificationRadius(gm: number, lengthM: number, maxAccel: number): Promise<number>;
  landmarks(rsM: number): Promise<Landmarks>;
  /**
   * Kerr horizons, ergosphere, light rings, ISCOs, efficiencies, equatorial frame dragging at
   * dragRadiusM (null at or inside the outer horizon) and the distant shadow at `points` vertices.
   * spin in [0, KERR_LIMITS.maxSpin], inclination in [0, π/2] rad.
   */
  kerr(
    gm: number,
    spin: number,
    inclinationRad: number,
    dragRadiusM: number,
    points: number,
  ): Promise<KerrView>;
  /**
   * Ray-traced image grid (docs/contracts/kerr-image-v1.md, "Worker message"): `size`² pixels over
   * [−fovM, fovM] in α and β, cell-centred, row-major from the top-left. diskOutM = 0 means no
   * disk. A newer kerrImage request makes an older one still tracing reject with SUPERSEDED; a
   * lab.wasm without kerr_ray rejects with NO_KERR_RAY.
   */
  kerrImage(
    gm: number,
    spin: number,
    inclinationRad: number,
    diskInM: number,
    diskOutM: number,
    size: number,
    fovM: number,
  ): Promise<KerrImage>;
  dispose(): void;
};

const WORKER_FAILED =
  "The relativity worker stopped unexpectedly. Reload the page to start it again.";
const WORKER_UNAVAILABLE = "The relativity worker could not be created in this browser.";
const DISPOSED = "The relativity engine was closed.";

/** Distributes a request without its `id`, so each op keeps its own fields. */
type Body = RelRequest extends infer R ? (R extends RelRequest ? Omit<R, "id"> : never) : never;

type Pending = { resolve: (value: unknown) => void; reject: (err: Error) => void };

/** Spawns relativity/worker.ts, loads lab.wasm in it and resolves once it is ready. */
export async function createRelEngine(): Promise<RelEngine> {
  let worker: Worker;
  try {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  } catch {
    throw new Error(WORKER_UNAVAILABLE);
  }
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let closed: string | null = null;

  const shutdown = (reason: string): void => {
    if (closed !== null) return;
    closed = reason;
    worker.terminate();
    const waiting = [...pending.values()];
    pending.clear();
    for (const p of waiting) p.reject(new Error(reason));
  };

  worker.onmessage = (event: MessageEvent<RelReply>) => {
    const reply = event.data;
    const p = pending.get(reply.id);
    if (p === undefined) return;
    pending.delete(reply.id);
    if (reply.ok) p.resolve(reply.value);
    else p.reject(new Error(reply.message));
  };
  worker.onerror = (event: Event) => {
    event.preventDefault();
    shutdown(WORKER_FAILED);
  };
  worker.onmessageerror = () => shutdown(WORKER_FAILED);

  const call = <T>(body: Body): Promise<T> => {
    if (closed !== null) return Promise.reject(new Error(closed));
    const id = nextId;
    nextId += 1;
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      try {
        worker.postMessage({ ...body, id } as RelRequest);
      } catch {
        shutdown(WORKER_FAILED);
      }
    });
  };

  try {
    await call<null>({ op: "init" });
  } catch (err) {
    shutdown(WORKER_FAILED);
    throw err;
  }

  return {
    deflectionTable: (rsM, samples) => call({ op: "deflectionTable", rsM, samples }),
    clock: (rsM, rM) => call({ op: "clock", rsM, rM }),
    tidal: (gm, rM, lengthM) => call({ op: "tidal", gm, rM, lengthM }),
    spaghettificationRadius: (gm, lengthM, maxAccel) =>
      call({ op: "spaghettificationRadius", gm, lengthM, maxAccel }),
    landmarks: (rsM) => call({ op: "landmarks", rsM }),
    kerr: (gm, spin, inclinationRad, dragRadiusM, points) =>
      call({ op: "kerr", gm, spin, inclinationRad, dragRadiusM, points }),
    kerrImage: (gm, spin, inclinationRad, diskInM, diskOutM, size, fovM) =>
      call({ op: "kerrImage", gm, spin, inclinationRad, diskInM, diskOutM, size, fovM }),
    dispose: () => shutdown(DISPOSED),
  };
}
