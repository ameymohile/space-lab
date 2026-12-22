// The UI's only handle on the simulation worker (docs/contracts/worker-v1.md).
import type { Command, WorkerEvent } from "./protocol";

export type SimClient = Readonly<{
  send: (cmd: Command) => void;
  dispose: () => void;
}>;

const WORKER_FAILED =
  "The simulation worker stopped unexpectedly. Choose Retry to start it again. If it keeps failing, reload the page.";
const WORKER_UNAVAILABLE =
  "The simulation worker could not be created in this browser. Choose Retry to try again. If it keeps failing, reload the page.";
const EDIT_LOST = "The simulation worker stopped before this change was applied. Choose Retry.";

type Instance = { worker: Worker | null; failed: boolean };

/**
 * Creates the single module worker. The caller sends `init` to load the engine.
 *
 * Fatal failures (the Worker constructor throwing, an `error` or `messageerror` event) are
 * reported once as `halted` with code `load`. Before that, every edit still awaiting its reply is
 * settled as `edit` with `ok: false, code: "load"`. Events from a failed or disposed instance are
 * ignored, and commands other than `init` are dropped (edits are settled the same way) until the
 * next `init`, which replaces the failed worker with a new one.
 */
export function createSimClient(onEvent: (event: WorkerEvent) => void): SimClient {
  let disposed = false;
  /** Edit ids sent to the current instance that have no `edit` reply yet. */
  const pending = new Set<number>();
  let current: Instance;

  const emit = (event: WorkerEvent): void => {
    if (!disposed) onEvent(event);
  };

  const fail = (instance: Instance, message: string): void => {
    if (disposed || instance !== current || instance.failed) return;
    instance.failed = true;
    instance.worker?.terminate();
    const lost = [...pending];
    pending.clear();
    for (const id of lost) emit({ type: "edit", id, ok: false, code: "load", message: EDIT_LOST });
    emit({ type: "halted", code: "load", message });
  };

  const spawn = (): Instance => {
    const instance: Instance = { worker: null, failed: false };
    let worker: Worker;
    try {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    } catch {
      // Report after the caller has its client object, never during construction.
      queueMicrotask(() => fail(instance, WORKER_UNAVAILABLE));
      return instance;
    }
    instance.worker = worker;
    worker.onmessage = (event: MessageEvent<WorkerEvent>) => {
      if (disposed || instance !== current || instance.failed) return;
      const data = event.data;
      if (data.type === "edit") pending.delete(data.id);
      onEvent(data);
    };
    worker.onerror = (event: Event) => {
      event.preventDefault();
      fail(instance, WORKER_FAILED);
    };
    worker.onmessageerror = () => fail(instance, WORKER_FAILED);
    return instance;
  };

  current = spawn();

  return {
    send: (cmd) => {
      if (disposed) return;
      if (current.failed) {
        if (cmd.type === "init") {
          pending.clear();
          current = spawn();
        } else {
          if ("id" in cmd) {
            const id = cmd.id;
            queueMicrotask(() =>
              emit({ type: "edit", id, ok: false, code: "load", message: EDIT_LOST }),
            );
          }
          return;
        }
      }
      if ("id" in cmd) pending.add(cmd.id);
      const worker = current.worker;
      if (worker === null) return; // Construction failed; the queued failure settles `pending`.
      try {
        worker.postMessage(cmd);
      } catch {
        fail(current, WORKER_FAILED);
      }
    },
    dispose: () => {
      disposed = true;
      pending.clear();
      current.worker?.terminate();
    },
  };
}
