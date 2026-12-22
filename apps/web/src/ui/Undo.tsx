// Undo and redo of experiment edits (TASK-0074, roadmap M2). A run is a scenario-v2 recipe: the
// preset plus the ordered edits in the edit log (useSim `recipe`). Undo replays the recipe
// without its last step through the library's replay path (./replay.ts), so the run restarts at
// day 0; Redo sends the undone edits again. No worker or wasm change: both are ordinary edits.
//
// TASK-0085: one undo step per learner action. The log's UI-only `steps` group the edits one
// action produced (a canvas placement's addBody and setState), and `before` keeps what the
// latest Reset or change of starting system replaced, so those undo as one step each too.
// TASK-0098: a library load (or import) is one step as well: Undo restores the log before it in
// one replay, and Redo loads the recipe again (scenario-v2 "Undo: library load").
//
// The redo stack belongs to the edit-log revision it was made at. Any other change (a new edit,
// Reset, a preset or library load, Retry) moves the revision on and the stack is dropped.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type HistoryEntry,
  SCENARIO_SCHEMA,
  SCENARIO_VERSION,
  type Scenario,
  type ScenarioEdit,
} from "../persistence/scenario";
import { routeFor } from "../routes";
import { daysText, elapsedDays } from "./format";
import { type LibraryState, markLoad } from "./Library";
import { describeEdit, replayOps, runEdit } from "./replay";
import { type PriorRecipe, type Recipe, recipeEditCount, type Sim } from "./useSim";

export const UNDO_BUTTON_ID = "undo-button";
export const REDO_BUTTON_ID = "redo-button";
const UNDO_WHY_ID = "undo-why";
const REDO_WHY_ID = "redo-why";
const UNDO_NOTE_ID = "undo-note";
const UNDO_CONFIRM_ID = "undo-confirm";
const UNDO_WITHDRAWN_ID = "undo-withdrawn";

export const NOTHING_TO_UNDO = "Nothing to undo.";
export const NOTHING_TO_REDO = "Nothing to redo.";
/** HCI-0080 L3: one line when neither button has anything to do. */
export const NOTHING_EITHER = "Nothing to undo or redo yet.";
/** scenario-v2 known limit: a merged run cannot be rebuilt by replaying its edits. */
export const MERGED_UNDO =
  "Undo and redo are off: this run includes a collision, which replaying the changes can't reproduce. Reset or load a system to use them again.";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? "");
const MOD = MAC ? "Cmd" : "Ctrl";

type Boundary = PriorRecipe["cause"];
/**
 * One undone learner action: the edits it recorded, or a Reset, change of starting system or
 * library load.
 */
type Step = Readonly<{ kind: "edits"; edits: readonly ScenarioEdit[] }> | Boundary;
/**
 * A button label (CLAUDE-0092 L10): text parts and learner-supplied names, which the bar shows
 * in <bdi>. Built from fixed parts, never by parsing the text.
 */
export type UndoLabel = readonly (string | Readonly<{ name: string }>)[];
const labelText = (label: UndoLabel): string =>
  label.map((part) => (typeof part === "string" ? part : part.name)).join("");
type Redo = Readonly<{ steps: readonly Step[]; rev: number }>;
/**
 * HCI-0080 M6: the shortcut's standing question. CLAUDE-0093 L1: `paused` when arming paused a
 * running run; `said` once it has been announced (after that pause has landed, so the day is
 * the one the run stopped at).
 */
type Armed = Readonly<{
  kind: "undo" | "redo";
  keys: string;
  rev: number;
  paused: boolean;
  said: boolean;
}>;

/** The last undo step of the log and the recipe that remains without it. */
type Undoable = {
  step: Step;
  /** The remaining recipe's log, its undo steps and the boundary before it. */
  preset: number;
  history: readonly HistoryEntry[];
  steps: readonly number[];
  before: PriorRecipe | null;
  /** Set when the remaining recipe cannot be rebuilt (its run had a collision). */
  refused: string | null;
};

function lastStep(recipe: Recipe): Undoable | null {
  const { history, steps } = recipe;
  const prior = recipe.before;
  // TASK-0098: the log's first entries up to the load's own edit count are the library load's
  // (fewer if a later undo stopped part way), and undo with it as one step.
  const loadOwns =
    prior?.cause.kind === "load" && history.length <= prior.cause.scenario.edits.length;
  if (history.length === 0 || loadOwns) {
    if (!prior) return null;
    const what =
      prior.cause.kind === "reset"
        ? "the reset"
        : prior.cause.kind === "load"
          ? "the library load"
          : "the change of starting system";
    return {
      step: prior.cause,
      preset: prior.preset,
      history: prior.history,
      steps: prior.steps,
      before: prior.before,
      refused: prior.merged
        ? `Can't undo ${what}: the run before it included a collision, which replaying the changes can't reproduce.`
        : null,
    };
  }
  const id = steps.at(-1);
  let keep = history.length - 1;
  while (keep > 0 && steps[keep - 1] === id) keep--;
  const edits = history
    .slice(keep)
    .filter((e): e is ScenarioEdit => e.type !== "loadPreset" && e.type !== "reset");
  if (edits.length === 0) return null;
  return {
    step: { kind: "edits", edits },
    preset: recipe.preset,
    history: history.slice(0, keep),
    steps: steps.slice(0, keep),
    before: recipe.before,
    refused: null,
  };
}

/** The scenario a log stands for, without parseScenario's 64-edit cap (CODEX-0074 M1). */
function scenarioOf(preset0: number, history: readonly HistoryEntry[]): Scenario {
  let preset = preset0;
  let edits: ScenarioEdit[] = [];
  for (const entry of history) {
    if (entry.type === "loadPreset") {
      preset = entry.preset;
      edits = [];
    } else if (entry.type === "reset") edits = [];
    else edits.push(entry);
  }
  return {
    schema: SCENARIO_SCHEMA,
    version: SCENARIO_VERSION,
    name: "Undo",
    createdAt: new Date(0).toISOString(),
    appVersion: __APP_VERSION__,
    preset: preset as Scenario["preset"],
    edits,
  };
}

export type UndoDeps = {
  sim: Sim;
  lib: LibraryState;
  /** Why no edit may start now (loading, a change or experiment in progress), or null. */
  blocked: string | null;
  /** Ends what a rebuild invalidates (a canvas placement); returns a sentence for it, or null. */
  beforeRebuild: () => string | null;
};

export type UndoView = {
  /** CODEX-0074 L4: the last undo or redo failure, shown until the next change. */
  error: string | null;
  /**
   * HCI-0080 M6: the shortcut's "press again to restart" question, while it stands; or, with
   * `withdrawn`, why it was taken back (CLAUDE-0093 L2), until the next key or pointer press.
   */
  confirm: Readonly<{ text: string; withdrawn: boolean }> | null;
  /** "Undo …" / "Redo …", with any scenario name as a name part (TASK-0098). */
  undoLabel: UndoLabel;
  redoLabel: UndoLabel;
  undoReason: string | null;
  redoReason: string | null;
  onUndo: () => void;
  onRedo: () => void;
};

/** Text fields keep their own Ctrl/Cmd+Z. */
function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  if (!(target instanceof HTMLInputElement)) return false;
  return !["radio", "checkbox", "button", "submit", "reset", "range", "color", "file"].includes(
    target.type,
  );
}

/** The standing question's text at the given simulated time. */
function askFor(a: Armed, elapsedS: number): string {
  const verb = a.kind === "undo" ? "Undo" : "Redo";
  const day = daysText(elapsedDays(elapsedS));
  return a.paused
    ? `Paused at day ${day}. ${verb} restarts this run at day 0. Press ${a.keys} again, or choose ${verb}, to go ahead, or Play to keep running.`
    : `${verb} restarts this run at day 0 (now day ${day}). Press ${a.keys} again, or choose ${verb}, to go ahead.`;
}

export function useUndo(deps: UndoDeps): UndoView {
  const { sim, blocked } = deps;
  const { recipe, presets } = sim.state;
  const [redo, setRedo] = useState<Redo | null>(null);
  const [working, setWorking] = useState<"undo" | "redo" | null>(null);
  // CODEX-0074 L1: set synchronously, so a second activation in the same task (before React
  // re-renders) cannot start a second, interleaved replay.
  const inFlight = useRef(false);
  // CODEX-0074 L4: shown while the edit log is still at the revision the failure left.
  const [failure, setFailure] = useState<{ text: string; rev: number } | null>(null);
  // HCI-0080 M6: a shortcut that would discard elapsed time asks first; the same shortcut again
  // goes ahead. Read synchronously by the key handler, rendered from state.
  const [armed, setArmedState] = useState<Armed | null>(null);
  const armedRef = useRef(armed);
  const setArmed = useCallback((next: Armed | null) => {
    armedRef.current = next;
    setArmedState(next);
  }, []);
  // CLAUDE-0093 L2: why a standing question was withdrawn, shown until the next key or pointer.
  const [withdrawn, setWithdrawn] = useState<string | null>(null);

  // A change other than our own undo or redo moved the log on: the redo stack no longer applies.
  useEffect(() => {
    if (working === null && redo !== null && redo.rev !== recipe.rev) setRedo(null);
  }, [working, redo, recipe.rev]);

  // Focus goes back where it was once the rebuild settles: a control the edit disabled for a
  // moment (Play) loses focus to the page, and a shortcut user should not have to find it again.
  const focusBack = useRef<Element | null>(null);
  useEffect(() => {
    if (working !== null) return;
    const back = focusBack.current;
    focusBack.current = null;
    const now = document.activeElement;
    if (!back || (now && now !== document.body)) return;
    if (back instanceof HTMLElement && back.isConnected && !back.matches(":disabled")) {
      back.focus();
      return;
    }
    // CODEX-0074 L3: the control is gone (the undone edit added its body): land on the picker's
    // checked radio, else on the Undo button.
    if (back instanceof HTMLElement && back.isConnected) return;
    const fallback =
      document.querySelector<HTMLElement>('.picker input[type="radio"]:checked') ??
      document.getElementById(UNDO_BUTTON_ID);
    fallback?.focus();
  }, [working]);

  // The last step and the recipe without it; built once per log change, not per snapshot.
  const undoable = useMemo(() => lastStep(recipe), [recipe]);
  const target = useMemo(
    () => (undoable ? scenarioOf(undoable.preset, undoable.history) : null),
    [undoable],
  );
  const redoStep = redo !== null && redo.rev === recipe.rev ? (redo.steps.at(-1) ?? null) : null;
  const presetName = (id: number) =>
    presets.find((p) => p.id === id)?.name ?? `starting system ${id}`;
  const describeLabel = (step: Step): UndoLabel =>
    step.kind === "edits"
      ? [describeEdit(step.edits.at(-1) as ScenarioEdit)]
      : step.kind === "reset"
        ? ["reset"]
        : step.kind === "load"
          ? ["load “", { name: step.name }, "”"]
          : [`change starting system to ${presetName(step.preset)}`];
  const describe = (step: Step): string => labelText(describeLabel(step));

  const busy =
    working === "undo"
      ? "Undoing the last change…"
      : working === "redo"
        ? "Redoing the change…"
        : blocked;
  const undoReason = recipe.merged
    ? MERGED_UNDO
    : (busy ?? (!undoable || !target ? NOTHING_TO_UNDO : undoable.refused));
  const redoReason = recipe.merged ? MERGED_UNDO : (busy ?? (redoStep ? null : NOTHING_TO_REDO));
  // HCI-0080 M6: once time has run, the labels say the run restarts, like the other edit buttons.
  const elapsed = (sim.state.snapshot?.elapsedS ?? 0) > 0;
  const restart = elapsed ? " and restart" : "";

  // HCI-0080 M6, CLAUDE-0093 L1: the question, worded from the current day. A question that
  // paused the run is shown once the pause has landed, so the day it names stays true.
  const armedReason = armed === null ? null : armed.kind === "undo" ? undoReason : redoReason;
  const pausing = sim.state.phase === "running" || sim.state.transport !== null;
  const elapsedS = sim.state.snapshot?.elapsedS ?? 0;
  const askText =
    armed !== null &&
    armed.rev === recipe.rev &&
    elapsed &&
    armedReason === null &&
    !(armed.paused && pausing)
      ? askFor(armed, elapsedS)
      : null;
  const confirmText = askText ?? withdrawn;
  const confirmWithdrawn = askText === null && withdrawn !== null;
  const confirm = useMemo(
    () => (confirmText === null ? null : { text: confirmText, withdrawn: confirmWithdrawn }),
    [confirmText, confirmWithdrawn],
  );

  // Announce the question once it is shown (after the pause it started, if any).
  useEffect(() => {
    const a = armedRef.current;
    if (!a || a.said || askText === null) return;
    setArmed({ ...a, said: true });
    sim.announce(askText);
  }, [askText, sim, setArmed]);

  // CLAUDE-0093 L2: a question its action can no longer honour (a merge, engine loss, or an
  // edit that moved the log on) is withdrawn visibly and the reason announced. While an edit or
  // a replay is still settling the question is only hidden: the edit either moves the log on
  // (withdrawn, "the run changed") or is refused (nothing changed, the question stands again).
  const settling = sim.state.pending !== null || deps.lib.replaying;
  useEffect(() => {
    const a = armedRef.current;
    if (!a) return;
    if (settling && recipe.rev === a.rev) return;
    const verb = a.kind === "undo" ? "Undo" : "Redo";
    const why =
      armedReason ??
      (recipe.rev !== a.rev
        ? `The run changed after you pressed ${a.keys}, so ${verb} now stands for a different change.`
        : null);
    if (why === null) return;
    const text = `The question to ${verb.toLowerCase()} is withdrawn. ${why}`;
    setArmed(null);
    setWithdrawn(text);
    sim.announce(text);
  }, [armedReason, settling, recipe.rev, sim, setArmed]);

  const latest = useRef({ deps, redo, undoable, redoStep, target, undoReason, redoReason });
  latest.current = { deps, redo, undoable, redoStep, target, undoReason, redoReason };
  const describeRef = useRef(describe);
  describeRef.current = describe;

  const onUndo = useCallback(() => {
    const now = latest.current;
    const { sim: s, lib } = now.deps;
    setArmed(null);
    if (inFlight.current || now.undoReason || !now.undoable || !now.target) {
      s.announce(
        `Can't undo. ${inFlight.current ? "Undoing or redoing a change…" : (now.undoReason ?? NOTHING_TO_UNDO)}`,
      );
      return;
    }
    const undone = now.undoable;
    const scenario: Scenario = now.target;
    const what = describeRef.current(undone.step);
    const rev0 = s.state.recipe.rev;
    const kept = now.redo?.rev === rev0 ? now.redo.steps : [];
    inFlight.current = true;
    setWorking("undo");
    focusBack.current = document.activeElement;
    const note = now.deps.beforeRebuild();
    // A running run, or one whose Play is still pending (CODEX-0074 L2), is paused first; the
    // worker handles the pause before the replay's edits.
    if (s.state.phase === "running" || s.playSent()) s.pause();
    void (async () => {
      const outcome = await lib.rebuild(scenario, { name: "Undo", undo: true });
      if (!outcome) return;
      const lead = note ? `${note} ` : "";
      // TASK-0085: the replay recorded each edit on its own and its preset load as a boundary;
      // put back the steps and the boundary the remaining recipe had (as far as it got).
      if (outcome.ok || outcome.applied > 0) {
        const edits = outcome.ok ? scenario.edits.length : outcome.applied - 1;
        s.regroup(
          rev0 + (outcome.ok ? outcome.steps : outcome.applied),
          undone.steps.slice(0, edits),
          undone.before,
        );
      }
      if (outcome.ok) {
        setFailure(null);
        setRedo({ steps: [...kept, undone.step], rev: rev0 + outcome.steps });
        s.announce(
          `${lead}Undid: ${what}. The run restarted from day 0 with ${plural(scenario.edits.length, "change")}.`,
        );
      } else {
        // CODEX-0074 L2: nothing applied leaves the log as it was, so the stack still applies.
        if (outcome.applied > 0) setRedo(null);
        const held =
          outcome.applied === 0
            ? "The previous run is unchanged."
            : `The run holds the first ${outcome.applied} of ${outcome.steps} steps, paused at day 0. Autosave is paused until your next change.`;
        const text = `Could not undo ${what}. Stopped at step ${outcome.step} of ${outcome.steps}. ${outcome.message.replace(/\s*The run is unchanged\.$/, "")} ${held}`;
        setFailure({ text, rev: rev0 + outcome.applied });
        s.announce(`${lead}${text}`);
      }
      inFlight.current = false;
      setWorking(null);
    })();
  }, [setArmed]);

  const onRedo = useCallback(() => {
    const now = latest.current;
    const { sim: s } = now.deps;
    const redoNow = now.redo;
    setArmed(null);
    if (inFlight.current || now.redoReason || !now.redoStep || !redoNow) {
      s.announce(
        `Can't redo. ${inFlight.current ? "Undoing or redoing a change…" : (now.redoReason ?? NOTHING_TO_REDO)}`,
      );
      return;
    }
    const step = now.redoStep;
    const what = describeRef.current(step);
    const rest = redoNow.steps.slice(0, -1);
    const rev0 = s.state.recipe.rev;
    const count =
      step.kind === "edits"
        ? recipeEditCount(s.state.recipe) + step.edits.length
        : step.kind === "load"
          ? step.scenario.edits.length
          : 0;
    inFlight.current = true;
    setWorking("redo");
    focusBack.current = document.activeElement;
    const note = now.deps.beforeRebuild();
    if (s.state.phase === "running" || s.playSent()) s.pause();
    void (async () => {
      // A step's edits are sent in order as one undo step again (TASK-0085).
      const result = await s.asOneStep(async () => {
        if (step.kind === "reset") return { ...(await s.reset(true)), applied: 0 };
        if (step.kind === "load") {
          // TASK-0098: load the recipe again, then make it one undo step back to this log.
          const prior = s.state.recipe;
          const outcome = await now.deps.lib.rebuild(step.scenario, { name: step.name });
          if (!outcome) return { ok: false as const, message: "", applied: 0, gone: true };
          markLoad(s, prior, step.scenario, outcome);
          if (outcome.ok) {
            // TASK-0105: as the load did, apply the scenario's saved view (selection, size,
            // guides, overlays). View only: no edit, no undo step, nothing autosaved.
            if (step.scenario.view) now.deps.lib.applyView(step.scenario.view);
            return { ok: true as const, applied: outcome.steps };
          }
          const reason = outcome.message.replace(/\s*The run is unchanged\.$/, "");
          const held =
            outcome.applied === 0
              ? "The previous run is unchanged."
              : `The run holds the first ${outcome.applied} of ${outcome.steps} steps, paused at day 0. Autosave is paused until your next change.`;
          return {
            ok: false as const,
            message: `Stopped at step ${outcome.step} of ${outcome.steps}. ${reason} ${held}`,
            applied: outcome.applied,
          };
        }
        if (step.kind === "loadPreset") {
          const preset = s.state.presets.find((p) => p.id === step.preset);
          if (!preset)
            return {
              ok: false as const,
              message: `This build does not offer starting system ${step.preset}.`,
              applied: 0,
            };
          return { ...(await s.loadPreset(preset, true)), applied: 0 };
        }
        const ops = replayOps(s);
        let applied = 0;
        for (const edit of step.edits) {
          const r = await runEdit(ops, edit);
          if (!r.ok) return { ...r, applied };
          applied++;
        }
        return { ok: true as const, applied };
      });
      if ("gone" in result) return; // the library unmounted meanwhile
      const lead = note ? `${note} ` : "";
      const moved = step.kind === "edits" || step.kind === "load" ? result.applied : 1;
      if (result.ok) {
        setFailure(null);
        setRedo(rest.length > 0 ? { steps: rest, rev: rev0 + moved } : null);
        s.announce(
          `${lead}Redid: ${what}. The run restarted from day 0 with ${plural(count, "change")}.`,
        );
      } else {
        // A refused first edit leaves the run and the log unchanged, so the stack still applies.
        const text = `Could not redo ${what}. ${result.message}`;
        setFailure({ text, rev: rev0 + result.applied });
        s.announce(`${lead}${text}`);
      }
      inFlight.current = false;
      setWorking(null);
    })();
  }, [setArmed]);

  // Ctrl/Cmd+Z undoes; Shift+Ctrl/Cmd+Z and Ctrl+Y redo. Not inside text fields or dialogs,
  // and not while another experience page hides the sandbox.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isShortcut = (e.ctrlKey || e.metaKey) && !e.altKey;
      const key = e.key.toLowerCase();
      const isUndo = isShortcut && key === "z" && !e.shiftKey;
      const isRedo =
        isShortcut && ((key === "z" && e.shiftKey) || (key === "y" && e.ctrlKey && !e.shiftKey));
      // HCI-0080 M6: any other key withdraws the question.
      const ask = armedRef.current;
      if (!isUndo && !isRedo && !["Control", "Meta", "Shift", "Alt"].includes(e.key)) {
        if (ask) setArmed(null);
        setWithdrawn(null);
      }
      if (e.repeat || e.defaultPrevented || (!isUndo && !isRedo)) return;
      if (isTextField(e.target) || document.querySelector("dialog[open]")) return;
      if (routeFor(window.location.hash) !== null) return;
      e.preventDefault();
      const kind = isUndo ? "undo" : "redo";
      const now = latest.current;
      const s = now.deps.sim;
      const reason = kind === "undo" ? now.undoReason : now.redoReason;
      // HCI-0080 M6: undoing by reflex must not silently throw away a run that has advanced.
      // The first shortcut asks and says what is lost; the same shortcut again goes ahead.
      const elapsedS = s.latestSnapshot()?.elapsedS ?? 0;
      const sameAsk = ask?.kind === kind && ask.rev === s.state.recipe.rev;
      setWithdrawn(null);
      if (!reason && !inFlight.current && elapsedS > 0 && !sameAsk) {
        const keys =
          kind === "undo"
            ? `${e.metaKey ? "Cmd" : "Ctrl"}+Z`
            : e.key.toLowerCase() === "y"
              ? "Ctrl+Y"
              : `Shift+${e.metaKey ? "Cmd" : "Ctrl"}+Z`;
        // CLAUDE-0093 L1: a running run (or one whose Play is on its way) is paused while the
        // question stands, so the day it names stays true and no more time is put at stake.
        // Pausing discards nothing; Play resumes. Announced by the effect once the pause lands.
        const paused = s.state.phase === "running" || s.playSent();
        if (paused) s.pause();
        setArmed({ kind, keys, rev: s.state.recipe.rev, paused, said: false });
        return;
      }
      if (kind === "undo") onUndo();
      else onRedo();
    };
    // Pointing anywhere withdraws the question too (the buttons say "and restart" themselves).
    const onPointer = () => {
      if (armedRef.current) setArmed(null);
      setWithdrawn(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [onUndo, onRedo, setArmed]);

  // Memoised by content, so the memoised bar re-renders only when a label really changes.
  const undoParts: UndoLabel = undoable
    ? ["Undo ", ...describeLabel(undoable.step), restart]
    : ["Undo"];
  const redoParts: UndoLabel = redoStep ? ["Redo ", ...describeLabel(redoStep), restart] : ["Redo"];
  const undoKey = JSON.stringify(undoParts);
  const redoKey = JSON.stringify(redoParts);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by content
  const undoLabel = useMemo(() => undoParts, [undoKey]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by content
  const redoLabel = useMemo(() => redoParts, [redoKey]);

  return {
    error: failure !== null && failure.rev === recipe.rev ? failure.text : null,
    confirm,
    undoLabel,
    redoLabel,
    undoReason,
    redoReason,
    onUndo,
    onRedo,
  };
}

/**
 * The Undo and Redo buttons. They stay focusable when unavailable (aria-disabled), so focus
 * stays on the button through the rebuild it starts, and the reason is shown under them.
 * Memoised: its props change only with the edit log (and once when time first runs), never with
 * a snapshot. HCI-0080 L1: two equal columns, verb on the first line, so Redo never moves.
 */
export const UndoBar = memo(function UndoBar({
  error,
  confirm,
  undoLabel,
  redoLabel,
  undoReason,
  redoReason,
  onUndo,
  onRedo,
}: UndoView) {
  const nothing = undoReason === NOTHING_TO_UNDO && redoReason === NOTHING_TO_REDO;
  const sameReason = undoReason !== null && (nothing || undoReason === redoReason);
  const showRedoWhy = redoReason !== null && !sameReason;
  // HCI-0080 L3: the day-0 note and the keys only once one of the buttons can act.
  const note = undoReason === null || redoReason === null;
  const asking = confirm !== null && !confirm.withdrawn;
  const describe = (why: string | null, whyId: string) =>
    [
      ...(note ? [UNDO_NOTE_ID] : []),
      ...(why ? [whyId] : []),
      ...(asking ? [UNDO_CONFIRM_ID] : []),
    ].join(" ") || undefined;
  const content = (arrow: string, label: UndoLabel) => {
    // The first part starts with the verb ("Undo ", "Redo "); names are shown in <bdi>.
    const first = typeof label[0] === "string" ? label[0] : "";
    const space = first.indexOf(" ");
    const verb = space < 0 ? first : first.slice(0, space);
    const what = [space < 0 ? "" : first.slice(space + 1), ...label.slice(1)].filter(
      (part) => part !== "",
    );
    return (
      <>
        <span className="undo-verb">
          <span aria-hidden="true">{arrow} </span>
          {verb}
        </span>
        {what.length > 0 && (
          <>
            {" "}
            <span className="undo-what">
              {what.map((part, i) =>
                typeof part === "string" ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed, ordered parts
                  <span key={i}>{part}</span>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed, ordered parts
                  <bdi key={i}>{part.name}</bdi>
                ),
              )}
            </span>
          </>
        )}
      </>
    );
  };
  return (
    <section className="undo-bar" aria-label="Undo and redo">
      <div className="undo-row">
        <button
          type="button"
          id={UNDO_BUTTON_ID}
          className="btn btn-small undo-btn"
          aria-disabled={undoReason ? "true" : undefined}
          aria-describedby={describe(undoReason, UNDO_WHY_ID)}
          aria-keyshortcuts="Control+Z Meta+Z"
          onClick={onUndo}
        >
          {content("↶", undoLabel)}
        </button>
        <button
          type="button"
          id={REDO_BUTTON_ID}
          className="btn btn-small undo-btn"
          aria-disabled={redoReason ? "true" : undefined}
          aria-describedby={describe(redoReason, sameReason ? UNDO_WHY_ID : REDO_WHY_ID)}
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
          onClick={onRedo}
        >
          {content("↷", redoLabel)}
        </button>
      </div>
      {confirm && (
        <p className="undo-confirm" id={asking ? UNDO_CONFIRM_ID : UNDO_WITHDRAWN_ID}>
          {confirm.text}
        </p>
      )}
      {note && (
        <p className="hint undo-note" id={UNDO_NOTE_ID}>
          Restarts the run at day 0, paused. Keys: <kbd>{MOD}+Z</kbd> undo, <kbd>Shift+{MOD}+Z</kbd>{" "}
          redo.
        </p>
      )}
      {undoReason && (
        <p className="hint undo-note" id={UNDO_WHY_ID}>
          {nothing ? NOTHING_EITHER : undoReason}
        </p>
      )}
      {error && <p className="undo-error">{error}</p>}
      {showRedoWhy && (
        <p className="hint undo-note" id={REDO_WHY_ID}>
          {redoReason}
        </p>
      )}
    </section>
  );
});
