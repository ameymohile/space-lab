// Undo and redo of experiment edits (TASK-0074, roadmap M2). A run is a scenario-v2 recipe: the
// preset plus the ordered edits in the edit log (useSim `recipe`). Undo replays the recipe
// without its last edit through the library's replay path (./replay.ts), so the run restarts at
// day 0; Redo sends the undone edit again. No worker or wasm change: both are ordinary edits.
//
// The redo stack belongs to the edit-log revision it was made at. Any other change (a new edit,
// Reset, a preset or library load, Retry) moves the revision on and the stack is dropped.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  SCENARIO_SCHEMA,
  SCENARIO_VERSION,
  type Scenario,
  type ScenarioEdit,
} from "../persistence/scenario";
import { routeFor } from "../routes";
import type { LibraryState } from "./Library";
import { describeEdit, replayOps, runEdit } from "./replay";
import { recipeEditCount, type Sim } from "./useSim";

export const UNDO_BUTTON_ID = "undo-button";
export const REDO_BUTTON_ID = "redo-button";
const UNDO_WHY_ID = "undo-why";
const REDO_WHY_ID = "redo-why";
const UNDO_NOTE_ID = "undo-note";

/**
 * The edit log restarts at Reset and at a "Load <system>" button. A library load replays its
 * preset load and then its edits, so those edits can be undone one by one (CODEX-0074 wording).
 */
export const NOTHING_TO_UNDO =
  "Nothing to undo. Changes are counted from the last Reset or change of starting system.";
export const NOTHING_TO_REDO = "Nothing to redo.";
/** scenario-v2 known limit: a merged run cannot be rebuilt by replaying its edits. */
export const MERGED_UNDO =
  "Undo and redo are off: this run includes a collision, which replaying the changes can't reproduce. Reset or load a system to use them again.";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

type Redo = Readonly<{ edits: readonly ScenarioEdit[]; rev: number }>;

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
  undoLabel: string;
  redoLabel: string;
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

export function useUndo(deps: UndoDeps): UndoView {
  const { sim, blocked } = deps;
  const { recipe } = sim.state;
  const [redo, setRedo] = useState<Redo | null>(null);
  const [working, setWorking] = useState<"undo" | "redo" | null>(null);
  // CODEX-0074 L1: set synchronously, so a second activation in the same task (before React
  // re-renders) cannot start a second, interleaved replay.
  const inFlight = useRef(false);
  // CODEX-0074 L4: shown while the edit log is still at the revision the failure left.
  const [failure, setFailure] = useState<{ text: string; rev: number } | null>(null);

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

  const last = recipe.history.at(-1);
  const undoEdit: ScenarioEdit | null =
    last && last.type !== "loadPreset" && last.type !== "reset" ? last : null;
  const redoEdit = redo !== null && redo.rev === recipe.rev ? (redo.edits.at(-1) ?? null) : null;

  // The recipe without its last edit; built once per edit, not per snapshot. CODEX-0074 M1: not
  // through parseScenario, whose 64-edit cap is for Save, Export and autosave only; undoing is
  // how a learner gets back under it. The log holds only edits the worker accepted.
  const target = useMemo<Scenario | null>(() => {
    if (recipe.history.length === 0) return null;
    let preset = recipe.preset;
    let edits: ScenarioEdit[] = [];
    for (const entry of recipe.history.slice(0, -1)) {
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
  }, [recipe]);

  const busy =
    working === "undo"
      ? "Undoing the last change…"
      : working === "redo"
        ? "Redoing the change…"
        : blocked;
  const undoReason = recipe.merged
    ? MERGED_UNDO
    : (busy ?? (!undoEdit || !target ? NOTHING_TO_UNDO : null));
  const redoReason = recipe.merged ? MERGED_UNDO : (busy ?? (redoEdit ? null : NOTHING_TO_REDO));

  const latest = useRef({ deps, redo, undoEdit, redoEdit, target, undoReason, redoReason });
  latest.current = { deps, redo, undoEdit, redoEdit, target, undoReason, redoReason };

  const onUndo = useCallback(() => {
    const now = latest.current;
    const { sim: s, lib } = now.deps;
    if (inFlight.current || now.undoReason || !now.undoEdit || !now.target) {
      s.announce(
        `Can't undo. ${inFlight.current ? "Undoing or redoing a change…" : (now.undoReason ?? NOTHING_TO_UNDO)}`,
      );
      return;
    }
    const edit = now.undoEdit;
    const scenario: Scenario = now.target;
    const rev0 = s.state.recipe.rev;
    const kept = now.redo?.rev === rev0 ? now.redo.edits : [];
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
      if (outcome.ok) {
        setFailure(null);
        setRedo({ edits: [...kept, edit], rev: rev0 + outcome.steps });
        s.announce(
          `${lead}Undid: ${describeEdit(edit)}. The run restarted from day 0 with ${plural(scenario.edits.length, "change")}.`,
        );
      } else {
        // CODEX-0074 L2: nothing applied leaves the log as it was, so the stack still applies.
        if (outcome.applied > 0) setRedo(null);
        const held =
          outcome.applied === 0
            ? "The previous run is unchanged."
            : `The run holds the first ${outcome.applied} of ${outcome.steps} steps, paused at day 0. Autosave is paused until your next change.`;
        const text = `Could not undo ${describeEdit(edit)}. Stopped at step ${outcome.step} of ${outcome.steps}. ${outcome.message.replace(/\s*The run is unchanged\.$/, "")} ${held}`;
        setFailure({ text, rev: rev0 + outcome.applied });
        s.announce(`${lead}${text}`);
      }
      inFlight.current = false;
      setWorking(null);
    })();
  }, []);

  const onRedo = useCallback(() => {
    const now = latest.current;
    const { sim: s } = now.deps;
    const redoNow = now.redo;
    if (inFlight.current || now.redoReason || !now.redoEdit || !redoNow) {
      s.announce(
        `Can't redo. ${inFlight.current ? "Undoing or redoing a change…" : (now.redoReason ?? NOTHING_TO_REDO)}`,
      );
      return;
    }
    const edit = now.redoEdit;
    const rest = redoNow.edits.slice(0, -1);
    const rev0 = s.state.recipe.rev;
    const count = recipeEditCount(s.state.recipe) + 1;
    inFlight.current = true;
    setWorking("redo");
    focusBack.current = document.activeElement;
    const note = now.deps.beforeRebuild();
    if (s.state.phase === "running" || s.playSent()) s.pause();
    void (async () => {
      const result = await runEdit(replayOps(s), edit);
      const lead = note ? `${note} ` : "";
      if (result.ok) {
        setFailure(null);
        setRedo(rest.length > 0 ? { edits: rest, rev: rev0 + 1 } : null);
        s.announce(
          `${lead}Redid: ${describeEdit(edit)}. The run restarted from day 0 with ${plural(count, "change")}.`,
        );
      } else {
        // A refused edit leaves the run and the log unchanged, so the stack still applies.
        const text = `Could not redo ${describeEdit(edit)}. ${result.message}`;
        setFailure({ text, rev: rev0 });
        s.announce(`${lead}${text}`);
      }
      inFlight.current = false;
      setWorking(null);
    })();
  }, []);

  // Ctrl/Cmd+Z undoes; Shift+Ctrl/Cmd+Z and Ctrl+Y redo. Not inside text fields or dialogs,
  // and not while another experience page hides the sandbox.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.repeat || e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      const isUndo = key === "z" && !e.shiftKey;
      const isRedo = (key === "z" && e.shiftKey) || (key === "y" && e.ctrlKey && !e.shiftKey);
      if (!isUndo && !isRedo) return;
      if (isTextField(e.target) || document.querySelector("dialog[open]")) return;
      if (routeFor(window.location.hash) !== null) return;
      e.preventDefault();
      if (isUndo) onUndo();
      else onRedo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onUndo, onRedo]);

  return {
    error: failure !== null && failure.rev === recipe.rev ? failure.text : null,
    undoLabel: undoEdit ? `Undo ${describeEdit(undoEdit)}` : "Undo",
    redoLabel: redoEdit ? `Redo ${describeEdit(redoEdit)}` : "Redo",
    undoReason,
    redoReason,
    onUndo,
    onRedo,
  };
}

/**
 * The Undo and Redo buttons. They stay focusable when unavailable (aria-disabled), so focus
 * stays on the button through the rebuild it starts, and the reason is shown under them.
 * Memoised: its props change only with the edit log, never with a snapshot.
 */
export const UndoBar = memo(function UndoBar({
  error,
  undoLabel,
  redoLabel,
  undoReason,
  redoReason,
  onUndo,
  onRedo,
}: UndoView) {
  const sameReason = undoReason !== null && undoReason === redoReason;
  const showRedoWhy = redoReason !== null && !sameReason;
  const describe = (why: string | null, whyId: string) =>
    [UNDO_NOTE_ID, ...(why ? [whyId] : [])].join(" ");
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
          <span aria-hidden="true">↶ </span>
          {undoLabel}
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
          <span aria-hidden="true">↷ </span>
          {redoLabel}
        </button>
      </div>
      <p className="hint undo-note" id={UNDO_NOTE_ID}>
        Undo replays your other changes from the starting system, so the run restarts at day 0,
        paused.
      </p>
      {undoReason && (
        <p className="hint undo-note" id={UNDO_WHY_ID}>
          {undoReason}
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
