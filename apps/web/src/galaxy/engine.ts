// The UI's handle on the galaxy worker (docs/contracts/galaxy-v1.md, TASK-0057). Every value comes
// from the restricted N-body model in crates/simulation-wasm/src/galaxy.rs through the gal_*
// exports. Nothing here touches the solar-system Lab. Errors reject with a sentence the UI can show.
import type { GalaxyParams, GalaxyReply, GalaxyRequest, GalaxySnapshot } from "./worker";

export type { GalaxyParams, GalaxySnapshot, Vec3 } from "./worker";
export { G_KPC_MSUN_MYR, GALAXY_LIMITS } from "./worker";

/** Label the UI must show with any view of this model (galaxy-v1). */
export const GALAXY_MODEL_LABEL =
  "Restricted N-body approximation (Toomre & Toomre 1972): no dark-matter halo dynamics, no self-gravity of the disks, no gas";

export type GalaxyEngine = {
  /** Builds a new encounter from t = 0 and resolves with its initial state. */
  reset(params: GalaxyParams): Promise<GalaxySnapshot>;
  /** Advances n fixed steps of dtMyr (n ≤ 10000, 0 < dtMyr ≤ 10) and resolves with the state. */
  step(n: number, dtMyr: number): Promise<GalaxySnapshot>;
  dispose(): void;
};

const WORKER_FAILED = "The galaxy worker stopped unexpectedly. Reload the page to start it again.";
const WORKER_UNAVAILABLE = "The galaxy worker could not be created in this browser.";
const DISPOSED = "The galaxy engine was closed.";

/** Distributes a request without its `id`, so each op keeps its own fields. */
type Body = GalaxyRequest extends infer R
  ? R extends GalaxyRequest
    ? Omit<R, "id">
    : never
  : never;

type Pending = { resolve: (value: unknown) => void; reject: (err: Error) => void };

/** Spawns galaxy/worker.ts, loads lab.wasm in it and resolves once it is ready. */
export async function createGalaxyEngine(): Promise<GalaxyEngine> {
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

  worker.onmessage = (event: MessageEvent<GalaxyReply>) => {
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
        worker.postMessage({ ...body, id } as GalaxyRequest);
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
    reset: (params) => call({ op: "reset", params }),
    step: (n, dtMyr) => call({ op: "step", n, dtMyr }),
    dispose: () => shutdown(DISPOSED),
  };
}
