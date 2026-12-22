// Simulation worker, protocol v1 (docs/contracts/worker-v1.md). The only caller of lab.wasm.
// The runtime is a plain factory so tests can drive it in Node with fake timers and a fake loader;
// it only attaches to `self` when it is running inside a real worker.
import type { Snapshot } from "../model";
import {
  asLabExports,
  createLab,
  isFiniteSnapshot,
  type Lab,
  type Outcome,
  planTick,
  TICK_MS,
} from "./abi";
import {
  type Command,
  type Limits,
  RATES_DAYS_PER_S,
  type Rate,
  type WorkerEvent,
} from "./protocol";

export type RuntimeDeps = Readonly<{
  /** Fetches and instantiates lab.wasm, resolving to its exports. Rejects with a readable Error. */
  load: () => Promise<WebAssembly.Exports>;
  post: (event: WorkerEvent) => void;
  now: () => number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
}>;

export type Runtime = Readonly<{
  handle: (cmd: Command) => Promise<void>;
  /** Runs one tick immediately. Exposed for tests; the interval calls the same function. */
  tick: () => void;
}>;

const PAUSE_FIRST = "Pause before editing.";
const NOT_LOADED = "The simulation is not ready yet. Wait for it to load, then try again.";

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createRuntime(deps: RuntimeDeps): Runtime {
  let lab: Lab | null = null;
  let limits: Limits | null = null;
  let loading = false;
  let running = false;
  let rate: Rate = RATES_DAYS_PER_S[0];
  let carry = 0;
  let lastTick = 0;
  let timer: unknown = null;
  /** Set after a step failure; cleared by any successful edit. Play is refused while set. */
  let halt: { code: "encounter" | "numerical"; message: string } | null = null;

  const stopTimer = (): void => {
    if (timer !== null) deps.clearInterval(timer);
    timer = null;
  };

  const sendSnapshot = (snapshot: Snapshot): void => {
    deps.post({ type: "snapshot", snapshot, running, rate });
  };

  /** A trap (Rust panic, out-of-bounds) leaves the instance unusable: drop it and offer Retry. */
  const fatal = (err: unknown): void => {
    stopTimer();
    running = false;
    lab = null;
    limits = null;
    deps.post({
      type: "halted",
      code: "load",
      message: `The simulation engine stopped unexpectedly (${message(err)}). Choose Retry to reload it.`,
    });
  };

  /** Reads a snapshot. Returns null (after halting) if the state is not finite. */
  const readSnapshot = (current: Lab): Snapshot | null => {
    const snapshot = current.snapshot();
    if (isFiniteSnapshot(snapshot)) return snapshot;
    stopTimer();
    running = false;
    halt = {
      code: "numerical",
      message:
        "The simulation state contains an invalid number, so it was stopped. Reset to start again.",
    };
    deps.post({ type: "halted", ...halt });
    return null;
  };

  const init = async (): Promise<void> => {
    if (lab !== null && limits !== null) {
      // Idempotent: a repeated init re-announces the current state.
      deps.post({ type: "ready", limits });
      const snapshot = readSnapshot(lab);
      if (snapshot) sendSnapshot(snapshot);
      return;
    }
    if (loading) return;
    loading = true;
    try {
      const fresh = createLab(asLabExports(await deps.load()));
      const reset = fresh.reset();
      if (!reset.ok) throw new Error(reset.message);
      const freshLimits = fresh.limits();
      const snapshot = fresh.snapshot();
      if (!isFiniteSnapshot(snapshot)) {
        throw new Error("The default system contains an invalid number.");
      }
      lab = fresh;
      limits = freshLimits;
      running = false;
      halt = null;
      deps.post({ type: "ready", limits: freshLimits });
      sendSnapshot(snapshot);
    } catch (err) {
      deps.post({
        type: "halted",
        code: "load",
        message: `The simulation engine could not be loaded. ${message(err)} Choose Retry to try again.`,
      });
    } finally {
      loading = false;
    }
  };

  const tick = (): void => {
    if (!running || lab === null || limits === null) return;
    const now = deps.now();
    const plan = planTick(carry, rate, limits.stepS, now - lastTick, limits.maxStepsPerCall);
    lastTick = now;
    carry = plan.carry;
    if (plan.steps === 0) return;
    const current = lab;
    try {
      const { outcome } = current.step(plan.steps);
      if (outcome.ok) {
        const snapshot = readSnapshot(current);
        if (snapshot) sendSnapshot(snapshot);
        return;
      }
      // Committed steps before the failure are kept by the ABI; report that last valid state.
      stopTimer();
      running = false;
      carry = 0;
      const code = outcome.code === "encounter" ? "encounter" : "numerical";
      halt = { code, message: outcome.message };
      const snapshot = current.snapshot();
      if (isFiniteSnapshot(snapshot)) sendSnapshot(snapshot);
      deps.post({ type: "halted", code, message: outcome.message });
    } catch (err) {
      fatal(err);
    }
  };

  const play = (): void => {
    if (lab === null || running) return;
    if (halt) {
      deps.post({ type: "halted", ...halt });
      return;
    }
    running = true;
    carry = 0;
    lastTick = deps.now();
    timer = deps.setInterval(tick, TICK_MS);
    try {
      const snapshot = readSnapshot(lab);
      if (snapshot) sendSnapshot(snapshot);
    } catch (err) {
      fatal(err);
    }
  };

  const pause = (): void => {
    if (lab === null) return;
    stopTimer();
    running = false;
    carry = 0;
    try {
      const snapshot = readSnapshot(lab);
      if (snapshot) sendSnapshot(snapshot);
    } catch (err) {
      fatal(err);
    }
  };

  const setRate = (daysPerS: Rate): void => {
    if (!RATES_DAYS_PER_S.includes(daysPerS)) return;
    rate = daysPerS;
    if (lab === null) return;
    try {
      const snapshot = readSnapshot(lab);
      if (snapshot) sendSnapshot(snapshot);
    } catch (err) {
      fatal(err);
    }
  };

  const edit = (id: number, apply: (current: Lab) => Outcome): void => {
    if (lab === null) {
      deps.post({ type: "edit", id, ok: false, code: "notReady", message: NOT_LOADED });
      return;
    }
    if (running) {
      deps.post({ type: "edit", id, ok: false, code: "invalid", message: PAUSE_FIRST });
      return;
    }
    const current = lab;
    try {
      const result = apply(current);
      if (!result.ok) {
        deps.post({ type: "edit", id, ok: false, code: result.code, message: result.message });
        return;
      }
      halt = null;
      deps.post({ type: "edit", id, ok: true });
      const snapshot = readSnapshot(current);
      if (snapshot) sendSnapshot(snapshot);
    } catch (err) {
      fatal(err);
    }
  };

  const handle = async (cmd: Command): Promise<void> => {
    switch (cmd.type) {
      case "init":
        return init();
      case "play":
        return play();
      case "pause":
        return pause();
      case "setRate":
        return setRate(cmd.daysPerS);
      case "reset":
        return edit(cmd.id, (l) => l.reset());
      case "setMass":
        return edit(cmd.id, (l) => l.setMass(cmd.index, cmd.massKg));
      case "addPlanet":
        return edit(cmd.id, (l) => l.addPlanet(cmd.orbitM, cmd.massKg));
      case "removeBody":
        return edit(cmd.id, (l) => l.removeBody(cmd.index));
    }
  };

  return { handle, tick };
}

/**
 * The subset of DedicatedWorkerGlobalScope used here. Declared locally instead of pulling in
 * lib "webworker", which conflicts with lib "dom" in the single tsconfig program.
 */
type WorkerScope = {
  postMessage: (event: WorkerEvent) => void;
  onmessage: ((event: MessageEvent<Command>) => void) | null;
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
  const runtime = createRuntime({
    load: () => fetchLab(wasmUrl),
    post: (event) => scope.postMessage(event),
    now: () => performance.now(),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
  });
  scope.onmessage = (event) => {
    void runtime.handle(event.data);
  };
}
