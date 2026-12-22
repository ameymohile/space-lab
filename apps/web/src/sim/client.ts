// The UI's only handle on the simulation worker (docs/contracts/worker-v1.md).
import type { Command, WorkerEvent } from "./protocol";

export type SimClient = Readonly<{
  send: (cmd: Command) => void;
  dispose: () => void;
}>;

const WORKER_FAILED =
  "The simulation worker could not start. Choose Retry to try again. If it keeps failing, reload the page.";

/**
 * Creates the single module worker. The caller sends `init` to load the engine. If the worker
 * script itself fails, the client reports `halted` with code `load`; the next `init` (Retry)
 * replaces the failed worker with a new one.
 */
export function createSimClient(onEvent: (event: WorkerEvent) => void): SimClient {
  let disposed = false;
  let failed = false;

  const spawn = (): Worker => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<WorkerEvent>) => {
      if (!disposed) onEvent(event.data);
    };
    const fail = (event: Event): void => {
      event.preventDefault();
      if (disposed || failed) return;
      failed = true;
      onEvent({ type: "halted", code: "load", message: WORKER_FAILED });
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    return worker;
  };

  let worker = spawn();

  return {
    send: (cmd) => {
      if (disposed) return;
      if (failed && cmd.type === "init") {
        worker.terminate();
        failed = false;
        worker = spawn();
      }
      worker.postMessage(cmd);
    },
    dispose: () => {
      disposed = true;
      worker.terminate();
    },
  };
}
