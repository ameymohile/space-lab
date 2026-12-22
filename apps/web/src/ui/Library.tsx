// Library: save, list, load, duplicate, rename, delete, export and import scenario-v2 recipes,
// plus autosave and "Restore last session" (TASK-0023). Storage and parsing live in
// ../persistence; this file only drives them. Replay goes through the worker (./replay.ts).
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  exportScenario,
  importScenario,
  MAX_EDITS,
  MAX_NAME_CHARS,
  type NameRule,
  nameRuleIssue,
  parseScenario,
  recipeFromHistory,
  type Scenario,
  type ScenarioView,
  withoutDirectionControls,
} from "../persistence/scenario";
import {
  type OddKey,
  type ScenarioList,
  type ScenarioStore,
  StoreError,
  scenarioStore,
} from "../persistence/store";
import { ConfirmDialog, StableInput } from "./bits";
import { describeEdit, type ReplayOutcome, replay, replayOps, replaySteps } from "./replay";
import {
  MERGED_REASON,
  mergeAllowsSave,
  mergeCheckParts,
  type Recipe,
  recipeEditCount,
  type Sim,
  savedMerge,
} from "./useSim";

export const LIBRARY_HEADING_ID = "library-heading";
const STATUS_ID = "library-status";
const APP_VERSION = __APP_VERSION__;
const AUTOSAVE_NAME = "Last session";

/** A status sentence: plain text, with each learner-supplied name kept apart (CLAUDE-0092 L10). */
type Message = readonly (string | { name: string })[];
/**
 * `rev`: TASK-0105, a status that describes the run (the end of a load) holds the recipe revision
 * it describes, and is cleared once the run moves on (an edit, an undo, a reset). `null` until the
 * render that shows it, when the load's edits are in the recipe.
 */
type Status = { message: Message; error: boolean; rev?: number | null } | null;
/** `undo`: the replay rebuilds the run for Undo (TASK-0074), not a library load. */
type Replay = { name: string; step: number; steps: number; undo?: boolean } | null;
type StoreState = { ok: true } | { ok: false; reason: string } | null;

export type LibraryDeps = {
  sim: Sim;
  /** Display name for a preset id. */
  presetName: (id: number) => string;
  /** The view to record with a save (selection, size mode, guides). */
  view: () => ScenarioView;
  applyView: (view: ScenarioView) => void;
  /** Whether a load may start now (paused, nothing pending), ignoring the library itself. */
  canLoad: boolean;
  loadReason: string | null;
  /** Loading discards a changed or advanced run, so ask first. */
  confirmLoad: boolean;
  /**
   * Called as a load starts, before it is announced: ends anything the load would invalidate
   * (a canvas placement) and returns a sentence for the loading message, or null.
   */
  beforeLoad?: () => string | null;
  store?: ScenarioStore;
};

/**
 * Builds a status Message from a template: a value placed directly between “ and ” in the template
 * is a name, everything else is text. The structure comes from the template, never from parsing
 * the result, so a ” inside a name cannot end its isolation early (CLAUDE-0092 L10).
 */
function named(strings: TemplateStringsArray, ...values: (string | number)[]): Message {
  const parts: (string | { name: string })[] = [strings[0] ?? ""];
  values.forEach((value, i) => {
    const after = strings[i + 1] ?? "";
    const isName = (strings[i] ?? "").endsWith("“") && after.startsWith("”");
    parts.push(isName ? { name: String(value) } : String(value), after);
  });
  return parts;
}

const messageText = (message: Message): string =>
  message.map((part) => (typeof part === "string" ? part : part.name)).join("");

/**
 * TASK-0098 (scenario-v2 "Undo: library load"): after a load's replay, makes it one undo step
 * back to `prior`. A partial load keeps the steps it applied, so Redo loads exactly those again.
 * Exported for Undo's redo of a load.
 */
export function markLoad(sim: Sim, prior: Recipe, scenario: Scenario, outcome: ReplayOutcome) {
  if (!outcome.ok && outcome.applied === 0) return;
  // A partial load applied no view, so Redo of it applies none either (TASK-0105). Nor does it
  // build the run its recorded collision describes (TASK-0108).
  const { view: _view, expectedMerge: _merge, ...withoutView } = scenario;
  const applied = outcome.ok
    ? scenario
    : { ...withoutView, edits: scenario.edits.slice(0, outcome.applied - 1) };
  const rev = prior.rev + (outcome.ok ? outcome.steps : outcome.applied);
  sim.markLoad(prior, rev, scenario.name, applied);
  // TASK-0108: once the run plays, check the collision the scenario recorded.
  if (outcome.ok && scenario.expectedMerge) sim.expectMerge(rev, scenario.expectedMerge);
}

/** A status sentence with each name in <bdi> (scenario-v1 displayed-name safety). */
function renderMessage(message: Message): ReactNode[] {
  // Keyed by where the name starts in the sentence, which is unique within one message.
  let at = 0;
  return message.map((part) => {
    const start = at;
    if (typeof part === "string") {
      at += part.length;
      return part;
    }
    at += part.name.length + 1;
    return <bdi key={start}>{part.name}</bdi>;
  });
}

/** A name for an aria-label string: no direction controls, even from an older save (L9, M2). */
const ariaName = withoutDirectionControls;

/** How the Library names an unreadable row: its id, or a safe label for an odd key (L4). */
const unreadableName = (id: number | OddKey): string =>
  typeof id === "number" ? `${id}` : id.label;

const errorText = (error: unknown): string =>
  error instanceof StoreError ? error.message : "Local storage failed unexpectedly.";

/** A download name from untrusted scenario text: letters, digits, dashes only. */
export function fileName(name: string): string {
  const base = name
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "scenario"}.json`;
}

function download(scenario: Scenario, rule: NameRule): void {
  const url = URL.createObjectURL(exportScenario(scenario, rule));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName(scenario.name);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function summary(scenario: Scenario, presetName: (id: number) => string): string {
  const changes = scenario.edits.map(describeEdit);
  const head = `${presetName(scenario.preset)}, ${plural(changes.length, "change")}`;
  const text = changes.length ? `${head}: ${changes.join(", ")}` : head;
  return scenario.expectedMerge ? `${text}; records a collision` : text;
}

/** State and actions shared by the Library panel and the restore banner. */
export function useLibrary(deps: LibraryDeps) {
  const store = deps.store ?? scenarioStore;
  const { sim } = deps;
  const { recipe } = sim.state;
  const [storeState, setStoreState] = useState<StoreState>(null);
  const [list, setList] = useState<ScenarioList>({ saved: [], unreadable: [] });
  const [offer, setOffer] = useState<Scenario | null>(null);
  const [progress, setProgress] = useState<Replay>(null);
  const [status, setStatus] = useState<Status>(null);
  const [askLoad, setAskLoad] = useState<Scenario | null>(null);
  // Listing manual saves says nothing about whether the recovery slot is safe to write.
  const [checkedStore, setCheckedStore] = useState<ScenarioStore | null>(null);
  /**
   * Why autosave is not writing (CODEX-APP-M1c #2, #4), shown until it writes again. "unreadable":
   * the slot holds a save this build cannot open (a newer version), kept until the learner lets
   * autosave replace it. "readFailed": storage could not verify the slot. "recipe": this run
   * cannot be a scenario (for example over 64 changes).
   */
  const [autosaveOff, setAutosaveOff] = useState<{
    kind: "unreadable" | "readFailed" | "recipe";
    reason: string;
  } | null>(null);
  const autosaveOffRef = useRef(autosaveOff);
  autosaveOffRef.current = autosaveOff;
  const live = useRef(true);
  // STATE-M1c #4: after a failed replay, autosave holds off until the user's next successful
  // edit, so the partial run never replaces the session being restored. "failed" becomes the
  // recipe rev of the partial run when the autosave effect next runs.
  const autosaveHeld = useRef<"failed" | number | null>(null);
  const revRef = useRef(recipe.rev);
  revRef.current = recipe.rev;
  // CLAUDE-0069 L2: a failed autosave is reported unless a newer one has already succeeded.
  const autosaveGen = useRef(0);
  const autosaveOkGen = useRef(0);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const replaying = progress !== null;
  const replayingRef = useRef(replaying);
  replayingRef.current = replaying;
  const storeOk = storeState?.ok === true;

  const say = useCallback(
    (text: string | Message, error = false, aboutRun = false) => {
      const message = typeof text === "string" ? [text] : text;
      setStatus(aboutRun ? { message, error, rev: null } : { message, error });
      sim.announce(messageText(message));
    },
    [sim.announce],
  );

  // TASK-0105 (WALKTHROUGH-0100 L4): "Loaded “…”" is true of the run it describes only; once
  // the run moves on (an edit, an undo of the load, a reset) the line is cleared, not left stale.
  useEffect(() => {
    if (status?.rev === undefined || replaying) return;
    if (status.rev === null) setStatus({ ...status, rev: recipe.rev });
    else if (status.rev !== recipe.rev) setStatus(null);
  }, [status, recipe.rev, replaying]);

  const refresh = useCallback(async () => {
    try {
      const next = await store.list();
      if (!live.current) return;
      setList(next);
      setStoreState({ ok: true });
    } catch (error) {
      if (live.current) setStoreState({ ok: false, reason: errorText(error) });
    }
  }, [store]);

  // Startup: probe storage, list saves, and offer the autosaved session if it holds changes.
  useEffect(() => {
    live.current = true;
    let cancelled = false;
    void (async () => {
      await refresh();
      if (cancelled) return;
      try {
        const saved = await store.getAutosave();
        if (cancelled) return;
        if (saved && (saved.edits.length > 0 || saved.preset !== 0)) {
          // CLAUDE-0069 L1: edits made while the read was pending wait for the next change, so
          // the slot still holds the session the banner offers.
          if (autosaveHeld.current === null) autosaveHeld.current = revRef.current;
          setOffer(saved);
        }
        setCheckedStore(store);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof StoreError && error.code === "invalid") {
          setStatus({ message: [error.message], error: true });
          // Hold autosave, so the first edit does not overwrite a save from a newer version.
          setAutosaveOff({ kind: "unreadable", reason: error.message });
        } else {
          setAutosaveOff({
            kind: "readFailed",
            reason: `${errorText(error)} Reload the page to check the autosave again.`,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
      live.current = false;
    };
  }, [refresh, store]);

  // HCI-M1b N14: the restore banner is announced once, with the ready message if the engine is
  // already ready (one combined message, so neither replaces the other unheard), else alone.
  const offered = useRef(false);
  const engineReady = sim.state.phase !== "loading" && sim.state.snapshot !== null;
  const lastSaid = sim.state.announcement.text;
  useEffect(() => {
    if (!offer || !engineReady || offered.current) return;
    offered.current = true;
    const note = "A previous session can be restored from the banner above the view.";
    sim.announce(lastSaid.startsWith("Simulation ready.") ? `${lastSaid} ${note}` : note);
  }, [offer, engineReady, lastSaid, sim.announce]);

  /** The current recipe as a scenario, or the reason it cannot be one. */
  const current = useCallback(
    (name: string): { ok: true; value: Scenario } | { ok: false; message: string } => {
      const { recipe: r } = depsRef.current.sim.state;
      if (!mergeAllowsSave(r)) return { ok: false, message: MERGED_REASON };
      if (recipeEditCount(r) > MAX_EDITS) {
        return {
          ok: false,
          message: `This run has more than ${MAX_EDITS} changes, the most a scenario can hold. Reset to save again.`,
        };
      }
      const view = { ...depsRef.current.view() };
      const bodies = depsRef.current.sim.latestSnapshot()?.bodies ?? [];
      if (view.selected && !bodies.some((b) => b.name === view.selected)) delete view.selected;
      // TASK-0038: the edit log (builder edits, star ages, preset loads) becomes a v2 recipe.
      // TASK-0108: with the collision a load should see again, if the run has one.
      const expectedMerge = savedMerge(r);
      return recipeFromHistory(
        {
          name,
          createdAt: new Date().toISOString(),
          appVersion: APP_VERSION,
          preset: r.preset,
          view,
          ...(expectedMerge ? { expectedMerge } : {}),
        },
        r.history,
      );
    },
    [],
  );

  // Autosave after each successful edit (recipe.rev), never during a replay (saved at its end),
  // and never before the first edit, so startup cannot overwrite the session it offers back.
  // TASK-0108: a merge (or a check that contradicts a loaded record) changes what `current`
  // saves at the same revision; the hold rules below still apply to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: firstMerge and check change the saved recipe
  useEffect(() => {
    if (recipe.rev === 0) {
      // Retry starts a new revision sequence. A failed replay held the old engine's revision.
      autosaveHeld.current = null;
      if (autosaveOffRef.current?.kind === "recipe") setAutosaveOff(null);
      return;
    }
    if (replaying || recipe.editedAfterMerge) return;
    if (autosaveHeld.current === "failed") autosaveHeld.current = recipe.rev;
    if (autosaveHeld.current === recipe.rev) return;
    autosaveHeld.current = null;
    if (!storeOk || checkedStore !== store) return;
    const off = autosaveOffRef.current;
    const scenario = current(AUTOSAVE_NAME);
    if (!scenario.ok) {
      // Fail visibly: a persistent notice, said once when it starts or its reason changes.
      if (off?.reason !== scenario.message) {
        setAutosaveOff({ kind: "recipe", reason: scenario.message });
        const said = depsRef.current.sim.state.announcement.text;
        depsRef.current.sim.announce(`${said} Autosave is off: ${scenario.message}`.trim());
      }
      return;
    }
    // The transaction can finish after a later edit has already posted its own warning, so a
    // stale success leaves the notice alone. A failure is still reported (CLAUDE-0069 L2).
    let stale = false;
    const gen = ++autosaveGen.current;
    store.saveAutosave(scenario.value).then(
      () => {
        autosaveOkGen.current = Math.max(autosaveOkGen.current, gen);
        if (!stale) setAutosaveOff((now) => (now?.kind === "recipe" ? null : now));
      },
      (error: unknown) => {
        if (!live.current || autosaveOkGen.current > gen) return;
        setStatus({ message: [`Autosave failed. ${errorText(error)}`], error: true });
      },
    );
    return () => {
      stale = true;
    };
  }, [
    recipe.rev,
    recipe.editedAfterMerge,
    recipe.firstMerge,
    recipe.check,
    replaying,
    storeOk,
    checkedStore,
    current,
    store,
  ]);

  /**
   * Replays a recipe through the worker with the library's replay state: autosave waits for the
   * end (it is skipped while `replaying`), and a failed replay holds autosave until the next
   * successful edit (STATE-M1c #4). Returns null if the library unmounted meanwhile.
   */
  const rebuild = useCallback(
    async (scenario: Scenario, label: { name: string; undo?: boolean }) => {
      const steps = replaySteps(scenario);
      setProgress({ ...label, step: 0, steps });
      const outcome: ReplayOutcome = await replay(
        scenario,
        replayOps(depsRef.current.sim),
        (step) => {
          if (live.current) setProgress({ ...label, step, steps });
        },
        () => !live.current,
      );
      if (!live.current) return null;
      setProgress(null);
      if (!outcome.ok) autosaveHeld.current = "failed";
      return outcome;
    },
    [],
  );

  const runLoad = useCallback(
    async (scenario: Scenario) => {
      const d = depsRef.current;
      const steps = replaySteps(scenario);
      setOffer(null);
      const note = d.beforeLoad?.() ?? null;
      say(named`${note ? `${note} ` : ""}Loading “${scenario.name}”, ${plural(steps, "step")}.`);
      const prior = d.sim.state.recipe;
      const outcome = await rebuild(scenario, { name: scenario.name });
      if (!outcome) return;
      // TASK-0098: the load is one undo step back to `prior`, as far as it applied.
      markLoad(depsRef.current.sim, prior, scenario, outcome);
      if (outcome.ok) {
        if (scenario.view) depsRef.current.applyView(scenario.view);
        const check = scenario.expectedMerge
          ? " It recorded a collision; play the run to check that it happens again."
          : "";
        say(named`Loaded “${scenario.name}”. Run restarted at day 0, paused.${check}`, false, true);
      } else {
        // The engine's "The run is unchanged." describes the refused step only; with earlier
        // steps applied the run has changed, so say what the run holds instead.
        const reason = outcome.message.replace(/\s*The run is unchanged\.$/, "");
        const kept =
          outcome.applied === 0
            ? "The previous run is unchanged."
            : `That step was not applied. The run holds the first ${outcome.applied} of ${outcome.steps} steps, paused at day 0. Autosave is paused until your next change.`;
        say(`Stopped at step ${outcome.step} of ${outcome.steps}. ${reason} ${kept}`, true, true);
      }
      // A banner that started the load is gone; keep focus somewhere meaningful.
      if (!document.activeElement || document.activeElement === document.body) {
        document.getElementById(STATUS_ID)?.focus();
      }
    },
    [say, rebuild],
  );

  const requestLoad = useCallback(
    (scenario: Scenario) => {
      if (depsRef.current.confirmLoad) setAskLoad(scenario);
      else void runLoad(scenario);
    },
    [runLoad],
  );

  const guard = useCallback(
    async (action: () => Promise<string | Message>) => {
      try {
        const text = await action();
        await refresh();
        if (live.current) say(text);
        return true;
      } catch (error) {
        if (live.current) say(errorText(error), true);
        return false;
      }
    },
    [refresh, say],
  );

  return {
    store,
    storeState,
    list,
    offer,
    progress,
    replaying,
    status,
    askLoad,
    setAskLoad,
    autosaveOff,
    /** CODEX-APP-M1c #4: the learner lets autosave replace the save it cannot open. */
    allowAutosave: () => {
      // Permission applies to the next change, even if edits already happened during startup.
      autosaveHeld.current = recipe.rev;
      setCheckedStore(store);
      setAutosaveOff(null);
      say("Autosave is on. The unreadable autosave is replaced after your next change.");
    },
    dismissOffer: () => {
      setOffer(null);
      say("Last session dismissed. It is replaced after your next change.");
    },
    current,
    say,
    /** Applies a scenario's saved view (Undo's redo of a load, TASK-0105). */
    applyView: (view: ScenarioView) => depsRef.current.applyView(view),
    guard,
    rebuild,
    refresh,
    runLoad,
    requestLoad,
    /** Why a load cannot start right now, or null; read at call time, not at render. */
    loadBlockedNow: (): string | null => {
      if (replayingRef.current) return "A scenario is loading.";
      const d = depsRef.current;
      return d.canLoad ? null : (d.loadReason ?? "Try again in a moment.");
    },
    /** `rule` "stored": a saved row, exported as stored even if its name predates the rule (M2). */
    exportScenario: (scenario: Scenario, rule: NameRule = "current") => {
      try {
        download(scenario, rule);
        const issue = rule === "stored" && nameRuleIssue(scenario.name) !== null;
        const note = issue ? " Rename the save before importing the file again." : "";
        say(named`Exported “${scenario.name}” as ${fileName(scenario.name)}.${note}`);
      } catch (error) {
        say(error instanceof Error ? error.message : "Export failed.", true);
      }
    },
  };
}

export type LibraryState = ReturnType<typeof useLibrary>;

/** Startup offer to replay the autosaved session. Rendered near the top of the stage. */
export function RestoreBanner({ lib, deps }: { lib: LibraryState; deps: LibraryDeps }) {
  if (!lib.offer) return null;
  const offer = lib.offer;
  const disabled = !deps.canLoad || lib.replaying;
  return (
    <section className="lib-banner" aria-label="Last session">
      <p>
        Your last session was saved automatically:{" "}
        <span className="lib-summary">{summary(offer, deps.presetName)}</span>.
      </p>
      <div className="form-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={disabled}
          aria-describedby={disabled && deps.loadReason ? "restore-why" : undefined}
          onClick={() => lib.requestLoad(offer)}
        >
          Restore last session
        </button>
        <button type="button" className="btn" onClick={lib.dismissOffer}>
          Dismiss
        </button>
      </div>
      {disabled && deps.loadReason && (
        <p id="restore-why" className="hint gate">
          {deps.loadReason}
        </p>
      )}
    </section>
  );
}

function RenameForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (name: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const uid = useId();
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = await onSave(name);
    if (problem) {
      setError(problem);
      field.current?.focus();
    }
  };
  return (
    <form
      className="edit-form"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <label htmlFor={`${uid}-name`} className="field-label">
        New name (1 to {MAX_NAME_CHARS} characters)
      </label>
      <input
        id={`${uid}-name`}
        ref={field}
        className="field"
        value={name}
        maxLength={MAX_NAME_CHARS * 2}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${uid}-err`}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
      />
      <p id={`${uid}-err`} className="field-error">
        {error ?? ""}
      </p>
      <div className="form-actions">
        <button type="submit" className="btn btn-small">
          Save name
        </button>
        <button type="button" className="btn btn-small" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The Library panel. */
export function Library({ lib, deps }: { lib: LibraryState; deps: LibraryDeps }) {
  const uid = useId();
  const [name, setName] = useState("My experiment");
  const [nameError, setNameError] = useState<string | null>(null);
  const onName = useCallback((e: { target: HTMLInputElement }) => {
    setName(e.target.value);
    setNameError(null);
  }, []);
  const [importError, setImportError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [askDelete, setAskDelete] = useState<{ id: number | OddKey; name: string } | null>(null);
  const storeReason = lib.storeState && !lib.storeState.ok ? lib.storeState.reason : null;
  const storeOk = lib.storeState?.ok === true;
  const loadBlocked = !deps.canLoad || lib.replaying;
  const loadWhy = lib.replaying ? "A scenario is loading." : deps.loadReason;
  // STATE-M1c #2, TASK-0108: a run with an edit after a merge cannot be saved or exported until
  // a reset or preset load. With no edit after it, the save records the merge.
  const { recipe } = deps.sim.state;
  const mergedWhy = mergeAllowsSave(recipe) ? null : MERGED_REASON;
  const mergeSaveable = recipe.merged && mergedWhy === null;
  const mergeCheck = mergeCheckParts(recipe);
  // CLAUDE-0093 L3: after a load, Undo replays the replaced edits (TASK-0085), except after a
  // collision, which replay cannot reproduce. Elapsed time never comes back.
  const undoBringsBack = deps.sim.state.recipe.history.length > 0 && !deps.sim.state.recipe.merged;
  const focus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

  /** HCI-M1b N3: a refusal is shown at the field, focused there, and announced once. */
  const refuse = (lead: string, message: string) => {
    setNameError(message);
    document.getElementById(`${uid}-name`)?.focus();
    deps.sim.announce(`${lead} ${message}`);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const scenario = lib.current(name);
    if (!scenario.ok) {
      refuse("Not saved.", scenario.message);
      return;
    }
    setNameError(null);
    await lib.guard(async () => {
      await lib.store.put(scenario.value);
      return named`Saved “${scenario.value.name}” to your library.`;
    });
  };

  const exportCurrent = () => {
    const scenario = lib.current(name);
    if (scenario.ok) lib.exportScenario(scenario.value);
    else refuse("Not exported.", scenario.message);
  };

  const importRef = useRef<(input: HTMLInputElement) => Promise<void>>(async () => {});
  const onFile = useCallback(
    (e: { currentTarget: HTMLInputElement }) => void importRef.current(e.currentTarget),
    [],
  );
  importRef.current = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = ""; // the same file can be chosen again
    if (!file) return;
    const result = await importScenario(file);
    if (!result.ok) {
      setImportError(result.message);
      deps.sim.announce(`Import failed. ${result.message}`); // shown beside the button
      return;
    }
    setImportError(null);
    if (!storeOk) {
      // STATE-M1c #7: the direct load passes the same gate as the Load buttons, read after the
      // await so it reflects the app as it is now.
      const blocked = lib.loadBlockedNow();
      if (blocked !== null) {
        lib.say(
          named`Read “${result.value.name}”, but it cannot load now. ${blocked} Local storage is unavailable, so import it again to load it.`,
          true,
        );
        return;
      }
      lib.say(
        named`Read “${result.value.name}”. Local storage is unavailable, so it loads directly.`,
      );
      lib.requestLoad(result.value);
      return;
    }
    await lib.guard(async () => {
      await lib.store.put(result.value);
      return named`Imported “${result.value.name}” into your library.`;
    });
  };

  const rename = async (id: number, scenario: Scenario, next: string): Promise<string | null> => {
    const checked = parseScenario({ ...scenario, name: next });
    if (!checked.ok) return checked.message;
    const done = await lib.guard(async () => {
      await lib.store.put(checked.value, id);
      return named`Renamed to “${next}”.`;
    });
    if (done) {
      setRenaming(null);
      focus(`lib-rename-${id}`);
    }
    return null;
  };

  const { saved, unreadable } = lib.list;
  const progress = lib.progress;

  return (
    <section className="editor library" aria-labelledby={LIBRARY_HEADING_ID}>
      <h2 id={LIBRARY_HEADING_ID} className="lib-heading" tabIndex={-1}>
        Library
      </h2>
      <p className="hint">
        A saved scenario is a recipe: the starting system and the changes you applied, replayed from
        day 0. Positions and elapsed time are not stored.
      </p>
      {storeReason && (
        <p className="hint gate" id={`${uid}-store`}>
          {storeReason} Saving, the saved list and autosave are off. Export and import still work.
        </p>
      )}

      <form className="edit-form" onSubmit={save}>
        <label htmlFor={`${uid}-name`} className="field-label">
          Scenario name (1 to {MAX_NAME_CHARS} characters)
        </label>
        <StableInput
          id={`${uid}-name`}
          className="field"
          value={name}
          maxLength={MAX_NAME_CHARS * 2}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={`${uid}-name-err`}
          onChange={onName}
        />
        <p id={`${uid}-name-err`} className="field-error">
          {nameError ?? ""}
        </p>
        <div className="form-actions">
          <button
            type="submit"
            className="btn"
            disabled={!storeOk || mergedWhy !== null}
            aria-describedby={
              mergedWhy ? `${uid}-merged` : storeReason ? `${uid}-store` : undefined
            }
          >
            Save current experiment
          </button>
          <button
            type="button"
            className="btn"
            disabled={mergedWhy !== null}
            aria-describedby={mergedWhy ? `${uid}-merged` : undefined}
            onClick={exportCurrent}
          >
            Export current as JSON
          </button>
          {/* biome-ignore lint/a11y/noLabelWithoutControl: StableInput renders a native input in the label */}
          <label className="btn lib-file">
            <StableInput
              type="file"
              className="sr-only"
              accept="application/json,.json"
              aria-describedby={`${uid}-import-err`}
              onChange={onFile}
            />
            Import JSON file…
          </label>
        </div>
        {mergedWhy && (
          <p className="hint gate" id={`${uid}-merged`}>
            {mergedWhy} Autosave is off until then.
          </p>
        )}
        {mergeSaveable && (
          <p className="hint">
            This run includes a collision. Saving records it, and loading the save checks that it
            happens again. A change to the run now makes it unsaveable until Reset.
          </p>
        )}
        {lib.autosaveOff && !mergedWhy && storeOk && (
          <div className="hint gate lib-autosave-off" id={`${uid}-autosave-off`}>
            {lib.autosaveOff.kind === "unreadable" ? (
              <>
                <p>
                  Autosave is off: the autosaved session cannot be opened by this version, so it is
                  kept. Open it with the newer Space Lab that saved it, or let autosave replace it.
                </p>
                <button type="button" className="btn btn-small" onClick={lib.allowAutosave}>
                  Let autosave replace it
                </button>
              </>
            ) : (
              <p>Autosave is off: {lib.autosaveOff.reason}</p>
            )}
          </div>
        )}
        <p id={`${uid}-import-err`} className="field-error">
          {importError ? `Import failed. ${importError}` : ""}
        </p>
      </form>

      {progress && (
        <div className="lib-progress">
          <label htmlFor={`${uid}-progress`} className="field-label">
            {progress.undo ? (
              "Undoing"
            ) : (
              <>
                Loading “<bdi>{progress.name}</bdi>”
              </>
            )}
            : step {Math.max(progress.step, 1)} of {progress.steps}
          </label>
          <progress id={`${uid}-progress`} max={progress.steps} value={progress.step} />
        </div>
      )}
      {mergeCheck && <p className="hint lib-merge-check">{renderMessage(mergeCheck)}</p>}
      <p
        id={STATUS_ID}
        className={lib.status?.error ? "field-error lib-status" : "hint lib-status"}
        tabIndex={-1}
      >
        {renderMessage(lib.status?.message ?? [])}
      </p>

      {storeOk && (
        <>
          <h3>Saved scenarios</h3>
          {saved.length === 0 && unreadable.length === 0 && (
            <p className="hint">Nothing saved yet.</p>
          )}
          {loadBlocked && loadWhy && saved.length > 0 && (
            <p className="hint gate" id={`${uid}-load-why`}>
              {loadWhy}
            </p>
          )}
          <ul className="lib-list" aria-label="Saved scenarios">
            {saved.map(({ id, scenario }) => {
              // CLAUDE-0092 M2: a save from before the displayed-name rule loads, exports and
              // renames; saving it again (rename, duplicate) needs a name that meets the rule.
              const nameIssue = nameRuleIssue(scenario.name);
              const label = ariaName(scenario.name);
              return (
                <li key={id} id={`lib-row-${id}`} className="lib-row">
                  <p className="lib-name">
                    <bdi>{scenario.name}</bdi>
                  </p>
                  <p className="hint">{summary(scenario, deps.presetName)}</p>
                  {nameIssue && (
                    <p className="hint gate" id={`lib-name-note-${id}`}>
                      Saved by an earlier version: its name contains a text-direction control or
                      line break, which Space Lab no longer saves. It still loads and exports.
                      Rename it to save or duplicate it.
                    </p>
                  )}
                  {renaming === id ? (
                    <RenameForm
                      initial={nameIssue ? withoutDirectionControls(scenario.name) : scenario.name}
                      onSave={(next) => rename(id, scenario, next)}
                      onCancel={() => {
                        setRenaming(null);
                        focus(`lib-rename-${id}`);
                      }}
                    />
                  ) : (
                    <div className="form-actions">
                      <button
                        type="button"
                        className="btn btn-small"
                        disabled={loadBlocked}
                        aria-describedby={loadBlocked && loadWhy ? `${uid}-load-why` : undefined}
                        onClick={() => lib.requestLoad(scenario)}
                        aria-label={`Load ${label}`}
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        aria-describedby={nameIssue ? `lib-name-note-${id}` : undefined}
                        onClick={() =>
                          void lib.guard(async () => {
                            const copy = [...`${scenario.name} (copy)`]
                              .slice(0, MAX_NAME_CHARS)
                              .join("");
                            // The store refuses it too; this says what to do instead.
                            if (nameIssue) {
                              throw new StoreError(
                                "invalid",
                                `Not duplicated. ${nameIssue.replace(/ Choose a new name to save it\.$/, "")} Rename it first.`,
                              );
                            }
                            await lib.store.duplicate(id, copy);
                            return named`Duplicated as “${copy}”.`;
                          })
                        }
                        aria-label={`Duplicate ${label}`}
                      >
                        Duplicate
                      </button>
                      <button
                        type="button"
                        id={`lib-rename-${id}`}
                        className="btn btn-small"
                        onClick={() => setRenaming(id)}
                        aria-label={`Rename ${label}`}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => lib.exportScenario(scenario, "stored")}
                        aria-label={`Export ${label}`}
                      >
                        Export
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => setAskDelete({ id, name: scenario.name })}
                        aria-label={`Delete ${label}`}
                      >
                        Delete…
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
            {unreadable.map(({ id, message }) => (
              <li key={typeof id === "number" ? id : id.token} className="lib-row">
                <p className="lib-name">Unreadable save {unreadableName(id)}</p>
                <p className="field-error">{message}</p>
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() =>
                      setAskDelete({ id, name: `unreadable save ${unreadableName(id)}` })
                    }
                  >
                    Delete…
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <ConfirmDialog
        open={askDelete !== null}
        title={
          <>
            Delete “<bdi>{askDelete?.name ?? ""}</bdi>”?
          </>
        }
        label={`Delete “${ariaName(askDelete?.name ?? "")}”?`}
        confirmLabel="Delete"
        onClose={() => setAskDelete(null)}
        onConfirm={() => {
          const target = askDelete;
          if (!target) return;
          void lib
            .guard(async () => {
              await lib.store.delete(target.id);
              return named`Deleted “${target.name}”.`;
            })
            .then(() => focus(LIBRARY_HEADING_ID));
        }}
      >
        <p>The saved recipe is removed from this browser. This cannot be undone.</p>
        <p>The current run is not affected.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={lib.askLoad !== null}
        title={
          <>
            Load “<bdi>{lib.askLoad?.name ?? ""}</bdi>”?
          </>
        }
        label={`Load “${ariaName(lib.askLoad?.name ?? "")}”?`}
        confirmLabel="Load and restart"
        onClose={() => lib.setAskLoad(null)}
        onConfirm={() => {
          if (lib.askLoad) void lib.runLoad(lib.askLoad);
        }}
      >
        <p>
          Your current run and its changes are replaced. The scenario is replayed from day 0 and
          stays paused.
          {undoBringsBack ? " Undo can bring your changes back afterwards, at day 0." : ""}
        </p>
        <p>If a step is rejected, loading stops there with an explanation.</p>
      </ConfirmDialog>
    </section>
  );
}
