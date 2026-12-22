// The UI's handle on the stellar worker (TASK-0048). Every value comes from crates/astro-models
// through the stateless wasm-v1.11 astro_* exports. Nothing here writes Lab state. Errors reject
// with a sentence the UI can show directly. Modelled on relativity/engine.ts.
import type { Overview, Point, StellarReply, StellarRequest, Track, ZamsLine } from "./worker";

export type StellarEngine = {
  overview(massMsun: number): Promise<Overview>;
  point(massMsun: number, ageS: number): Promise<Point>;
  track(massMsun: number, samples: number): Promise<Track>;
  zams(samples: number): Promise<ZamsLine>;
  dispose(): void;
};

const WORKER_FAILED = "The stellar worker stopped unexpectedly. Reload the page to start it again.";
const WORKER_UNAVAILABLE = "The stellar worker could not be created in this browser.";
const DISPOSED = "The stellar engine was closed.";

/** Distributes a request without its `id`, so each op keeps its own fields. */
type Body = StellarRequest extends infer R
  ? R extends StellarRequest
    ? Omit<R, "id">
    : never
  : never;

type Pending = { resolve: (value: unknown) => void; reject: (err: Error) => void };

/** Spawns stellar/worker.ts, loads lab.wasm in it and resolves once it is ready. */
export async function createStellarEngine(): Promise<StellarEngine> {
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

  worker.onmessage = (event: MessageEvent<StellarReply>) => {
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
        worker.postMessage({ ...body, id } as StellarRequest);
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
    overview: (massMsun) => call({ op: "overview", massMsun }),
    point: (massMsun, ageS) => call({ op: "point", massMsun, ageS }),
    track: (massMsun, samples) => call({ op: "track", massMsun, samples }),
    zams: (samples) => call({ op: "zams", samples }),
    dispose: () => shutdown(DISPOSED),
  };
}
