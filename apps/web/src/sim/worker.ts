// Simulation worker, protocol v1 (docs/contracts/worker-v1.md). The only caller of lab.wasm.
// The runtime is a plain factory so tests can drive it in Node with fake timers and a fake loader;
// it only attaches to `self` when it is running inside a real worker.
import type { Snapshot } from "../model";
import {
  accrue,
  asLabExports,
  createLab,
  type Lab,
  type Outcome,
  planTick,
  TICK_BUDGET_MS,
  TICK_MS,
} from "./abi";
import {
  achievedDaysPerS,
  chooseStep,
  createPace,
  holdAfterEncounter,
  limitOf,
  observe,
  resetPace,
  restartMeter,
  STEP_LADDER_S,
} from "./pace";
import {
  type AgeClamped,
  type BuilderOption,
  type Command,
  type Limits,
  type Merge,
  type Preset,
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
const NOT_RUNNABLE = "Add at least two bodies to run.";
const MERGED_TO_ONE =
  "Only one body is left after a merge, so the run stopped. Add another body to run again.";
const NOT_LOADED = "The simulation is not ready yet. Wait for it to load, then try again.";

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createRuntime(deps: RuntimeDeps): Runtime {
  let lab: Lab | null = null;
  let limits: Limits | null = null;
  let presets: readonly Preset[] = [];
  let templates: readonly BuilderOption[] = [];
  let starKinds: readonly BuilderOption[] = [];
  let loading = false;
  let running = false;
  let rate: Rate = RATES_DAYS_PER_S[0];
  let carry = 0;
  let lastTick = 0;
  let timer: unknown = null;
  /** The most recent snapshot that passed validation. Re-sent when a later read is invalid. */
  let lastGood: Snapshot | null = null;
  /** A running-state change (rate) not yet announced; the next tick sends one snapshot for it. */
  let announce = false;
  /** Set after a step failure; cleared by any successful edit. Play is refused while set. */
  let halt: { code: "encounter" | "numerical"; message: string } | null = null;
  /** worker-v1.7: the step ladder position, measured speed and the achieved-rate window. */
  const pace = createPace();

  const stopTimer = (): void => {
    if (timer !== null) deps.clearInterval(timer);
    timer = null;
  };

  const sendSnapshot = (base: Snapshot): void => {
    const now = deps.now();
    // worker-v1.7: the achieved rate and its limit only describe a running clock.
    const snapshot: Snapshot = running
      ? { ...base, achievedDaysPerS: achievedDaysPerS(pace), limit: limitOf(pace, rate, now) }
      : { ...base, achievedDaysPerS: null, limit: null };
    lastGood = snapshot;
    announce = false;
    deps.post({ type: "snapshot", snapshot, running, rate });
  };

  /** Moves the engine to the ladder step `index`; on refusal the engine keeps its current h. */
  const applyStep = (current: Lab, index: number): boolean => {
    const hS = STEP_LADDER_S[index] as number;
    const before = current.stepS();
    if (before === hS) return true;
    if (!current.setStepS(hS).ok) return false;
    // The fractional carry is in steps of the old h.
    carry = (carry * before) / hS;
    return true;
  };

  /** Stops the run and reports a failure, after re-sending the last good state as paused. */
  const stop = (code: "encounter" | "numerical", text: string, current: Snapshot | null): void => {
    stopTimer();
    running = false;
    carry = 0;
    halt = { code, message: text };
    const shown = current ?? lastGood;
    if (shown) sendSnapshot(shown);
    deps.post({ type: "halted", code, message: text });
  };

  const INVALID_STATE =
    "The simulation state contains an invalid value, so the run was stopped at the last valid state. Reset to start again.";

  /** A trap (Rust panic, out-of-bounds) leaves the instance unusable: drop it and offer Retry. */
  const fatal = (err: unknown): void => {
    stopTimer();
    running = false;
    lab = null;
    limits = null;
    lastGood = null;
    deps.post({
      type: "halted",
      code: "load",
      message: `The simulation engine stopped unexpectedly (${message(err)}). Choose Retry to reload it.`,
    });
  };

  /** Sends the current state, or halts (keeping the last good snapshot) if it is invalid. */
  const report = (current: Lab): void => {
    const snapshot = current.snapshot();
    if (snapshot) sendSnapshot(snapshot);
    else stop("numerical", INVALID_STATE, null);
  };

  const init = async (): Promise<void> => {
    if (lab !== null && limits !== null) {
      // Idempotent: a repeated init re-announces the current state.
      deps.post({ type: "ready", limits, presets, templates, starKinds });
      try {
        report(lab);
      } catch (err) {
        fatal(err);
      }
      return;
    }
    if (loading) return;
    loading = true;
    try {
      const fresh = createLab(asLabExports(await deps.load()));
      const reset = fresh.reset();
      if (!reset.ok) throw new Error(reset.message);
      const freshLimits = fresh.limits();
      const freshPresets = fresh.listPresets(); // ends with preset 0 loaded at t = 0
      const builder = fresh.listBuilder(); // reads only (wasm-v1.6 defaults)
      const snapshot = fresh.snapshot();
      if (!snapshot) throw new Error("The default system contains an invalid value.");
      lab = fresh;
      limits = freshLimits;
      presets = freshPresets;
      templates = builder.templates;
      starKinds = builder.starKinds;
      running = false;
      carry = 0;
      halt = null;
      resetPace(pace);
      deps.post({ type: "ready", limits: freshLimits, presets: freshPresets, ...builder });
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
    const current = lab;
    try {
      // worker-v1.7: pick h for this frame from the measured cost, then plan whole steps of it.
      const pairs = ((n) => (n * (n - 1)) / 2)(lastGood?.bodies.length ?? 2);
      const wanted = chooseStep(pace, rate, pairs, now, TICK_MS);
      if (!applyStep(current, wanted)) {
        pace.index = Math.max(0, (STEP_LADDER_S as readonly number[]).indexOf(current.stepS()));
      }
      let stepS = current.stepS();
      const plan = planTick(carry, rate, stepS, now - lastTick);
      lastTick = now;
      carry = plan.carry;
      if (plan.steps === 0) {
        observe(pace, {
          nowMs: now,
          ms: 0,
          work: 0,
          maxSubsteps: 0,
          minSubstepS: null,
          dropped: false,
          elapsedS: current.elapsedS(),
        });
        if (announce) report(current);
        return;
      }
      // The engine may commit fewer steps than asked once its work budget is spent (wasm-v1.4):
      // that is not an error, so keep calling until the plan is done, the tick's time budget is
      // spent, or fewer than two bodies remain. Any rest is dropped (the run falls behind).
      const merges: Merge[] = [];
      // worker-v1.5: lab_step resets the age outcome on every call, so keep the strongest code
      // seen after any call in this tick ("reset" outranks "clamped"). CODEX-APP-M1c #3.
      let tickAgeClamped: AgeClamped | null = null;
      let remaining = plan.steps;
      let failure: Outcome | null = null;
      let work = 0;
      let maxSubsteps = 0;
      let minSubstepS: number | null = null;
      while (remaining > 0) {
        const {
          outcome,
          taken,
          merges: found,
        } = current.step(Math.min(remaining, limits.maxStepsPerCall));
        merges.push(...found);
        if (found.length > 0) {
          const code = current.ageClamped();
          if (code === "reset" || (code === "clamped" && tickAgeClamped === null))
            tickAgeClamped = code;
        }
        remaining -= taken;
        work += current.lastWork() || 0;
        const sub = current.substeps();
        maxSubsteps = Math.max(maxSubsteps, sub.max);
        if (sub.minS !== null) minSubstepS = Math.min(minSubstepS ?? sub.minS, sub.minS);
        if (!outcome.ok) {
          // worker-v1.7: an unresolvable pass at a large h is retried at the next lower h, which
          // is then kept for ENCOUNTER_HOLD_MS. Only a failure at 3600 s halts the run.
          if (outcome.code === "encounter" && pace.index > 0) {
            const leftS = remaining * stepS + carry * stepS;
            let index = pace.index;
            let lowered = false;
            while (index > 0 && !lowered) {
              index -= 1;
              lowered = current.setStepS(STEP_LADDER_S[index] as number).ok;
            }
            if (lowered) {
              holdAfterEncounter(pace, index, deps.now());
              stepS = current.stepS();
              remaining = Math.floor(leftS / stepS);
              carry = leftS / stepS - remaining;
              if (!current.runnable() || deps.now() - now >= TICK_BUDGET_MS) break;
              continue;
            }
          }
          failure = outcome;
          break;
        }
        if (taken === 0 || !current.runnable() || deps.now() - now >= TICK_BUDGET_MS) break;
      }
      observe(pace, {
        nowMs: deps.now(),
        ms: deps.now() - now,
        work,
        maxSubsteps,
        minSubstepS,
        // Compute-limited: planned steps were left over, or the tick overran its time budget.
        dropped:
          failure === null &&
          current.runnable() &&
          (remaining > 0 || deps.now() - now >= TICK_BUDGET_MS),
        elapsedS: current.elapsedS(),
      });
      if (merges.length > 0) {
        // worker-v1.5: a merge can clamp or reset an aged star's age (max code over the tick).
        const ageClamped = tickAgeClamped;
        deps.post({ type: "merged", merges, ...(ageClamped ? { ageClamped } : {}) });
      }
      if (failure && !failure.ok) {
        // Committed steps before the failure are kept by the ABI; report that last valid state.
        const code = failure.code === "encounter" ? "encounter" : "numerical";
        stop(code, failure.message, current.snapshot());
        return;
      }
      if (!current.runnable()) {
        // A merge left one body: stop like a pause, then say why. Play stays refused until an
        // edit makes the system runnable again, so no halt flag is needed.
        stopTimer();
        running = false;
        carry = 0;
        report(current);
        if (lab !== null) deps.post({ type: "halted", code: "notReady", message: MERGED_TO_ONE });
        return;
      }
      report(current);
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
    try {
      if (!lab.runnable()) {
        deps.post({ type: "halted", code: "notReady", message: NOT_RUNNABLE });
        return;
      }
    } catch (err) {
      fatal(err);
      return;
    }
    running = true;
    carry = 0;
    lastTick = deps.now();
    restartMeter(pace);
    timer = deps.setInterval(tick, TICK_MS);
    try {
      report(lab);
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
      report(lab);
    } catch (err) {
      fatal(err);
    }
  };

  const setRate = (daysPerS: Rate): void => {
    if (!RATES_DAYS_PER_S.includes(daysPerS)) return;
    if (running && limits !== null) {
      if (daysPerS === rate) return; // Nothing changes; the next tick reports as usual.
      // The old rate applies up to now; the new rate only from now on. The next tick runs the
      // accrued steps under the usual per-tick cap and announces the new rate once.
      const now = deps.now();
      carry = accrue(carry, rate, lab?.stepS() ?? limits.stepS, now - lastTick);
      lastTick = now;
      rate = daysPerS;
      announce = true;
      // worker-v1.7: the achieved rate is measured afresh for the new request.
      restartMeter(pace);
      return;
    }
    // While paused, always acknowledge with one snapshot, even for the current rate.
    rate = daysPerS;
    if (lab === null) return;
    try {
      report(lab);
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
      const snapshot = current.snapshot();
      if (!snapshot) {
        // The rebuilt state is unusable: never report success for it.
        halt = { code: "numerical", message: INVALID_STATE };
        deps.post({
          type: "edit",
          id,
          ok: false,
          code: "numerical",
          message: "The new starting conditions produced an invalid value. Reset to start again.",
        });
        deps.post({ type: "halted", ...halt });
        return;
      }
      halt = null;
      // wasm-v1.10: the rebuilt run starts at the default h, so pacing starts over.
      resetPace(pace);
      // worker-v1.5: only a mass edit can clamp or reset an aged star's age; 0 is omitted.
      const ageClamped = current.ageClamped();
      deps.post({ type: "edit", id, ok: true, ...(ageClamped ? { ageClamped } : {}) });
      sendSnapshot(snapshot);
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
      case "loadPreset":
        return edit(cmd.id, (l) => l.loadPreset(cmd.preset));
      case "addStar":
        return edit(cmd.id, (l) => l.addStar(cmd.kind, cmd.positionM, cmd.velocityMS));
      case "addCompanion":
        return edit(cmd.id, (l) => l.addCompanion(cmd.kind, cmd.host, cmd.separationM));
      case "addBody":
        return edit(cmd.id, (l) => l.addBody(cmd.template, cmd.host, cmd.orbitM, cmd.massKg));
      case "setState":
        return edit(cmd.id, (l) => l.setState(cmd.index, cmd.positionM, cmd.velocityMS));
      case "setStarAge":
        return edit(cmd.id, (l) => l.setStarAge(cmd.index, cmd.ageS));
      case "replaceStar":
        return edit(cmd.id, (l) => l.replaceStar(cmd.index, cmd.kind));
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
