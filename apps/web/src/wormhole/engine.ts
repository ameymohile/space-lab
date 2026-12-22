// The UI's handle on the wormhole worker (TASK-0059). HYPOTHETICAL physics: every value comes
// from crates/relativity/src/wormhole.rs through the stateless wh_* exports. Nothing here writes
// Lab state. Errors reject with a sentence the UI can show directly.
import type { Profile, Throat, Trip, WhReply, WhRequest, WormholeTable } from "./worker";

export type { Profile, Throat, Trip, WormholeTable } from "./worker";
export { OTHER_SIDE, THIS_SIDE, WORMHOLE_TABLE } from "./worker";

export type WhEngine = {
  /** Deflection table in q = b/b₀ (layout in worker.ts and RELATIVITY.md). */
  table(samples: number): Promise<WormholeTable>;
  throat(b0M: number, observerLM: number): Promise<Throat>;
  profile(b0M: number, lMaxM: number, n: number): Promise<Profile>;
  trip(b0M: number, halfLengthM: number, speedMS: number, lengthM: number): Promise<Trip>;
  dispose(): void;
};

const WORKER_FAILED =
  "The wormhole worker stopped unexpectedly. Reload the page to start it again.";
const WORKER_UNAVAILABLE = "The wormhole worker could not be created in this browser.";
const DISPOSED = "The wormhole engine was closed.";

type Body = WhRequest extends infer R ? (R extends WhRequest ? Omit<R, "id"> : never) : never;
type Pending = { resolve: (value: unknown) => void; reject: (err: Error) => void };

/** Spawns wormhole/worker.ts, loads lab.wasm in it and resolves once it is ready. */
export async function createWhEngine(): Promise<WhEngine> {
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

  worker.onmessage = (event: MessageEvent<WhReply>) => {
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
        worker.postMessage({ ...body, id } as WhRequest);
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
    table: (samples) => call({ op: "table", samples }),
    throat: (b0M, observerLM) => call({ op: "throat", b0M, observerLM }),
    profile: (b0M, lMaxM, n) => call({ op: "profile", b0M, lMaxM, n }),
    trip: (b0M, halfLengthM, speedMS, lengthM) =>
      call({ op: "trip", b0M, halfLengthM, speedMS, lengthM }),
    dispose: () => shutdown(DISPOSED),
  };
}
