// Undo and redo of experiment edits (TASK-0074, roadmap M2). A run is a scenario-v2 recipe: the
// preset plus the ordered edits in the edit log (useSim `recipe`). Undo replays the recipe
// without its last edit through the library's replay path (./replay.ts), so the run restarts at
// day 0; Redo sends the undone edit again. No worker or wasm change: both are ordinary edits.
//
// The redo stack belongs to the edit-log revision it was made at. Any other change (a new edit,
// Reset, a preset or library load, Retry) moves the revision on and the stack is dropped.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { recipeFromHistory, type Scenario, type ScenarioEdit } from "../persistence/scenario";
import { routeFor } from "../routes";
import type { LibraryState } from "./Library";
import { describeEdit, replayOps, runEdit } from "./replay";
import { recipeEditCount, type Sim } from "./useSim";

export const UNDO_BUTTON_ID = "undo-button";
export const REDO_BUTTON_ID = "redo-button";
const UNDO_WHY_ID = "undo-why";
const REDO_WHY_ID = "redo-why";
const UNDO_NOTE_ID = "undo-note";

export const NOTHING_TO_UNDO = "Nothing to undo since the last reset or system load.";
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
    if (back instanceof HTMLElement && back.isConnected && !back.matches(":disabled")) back.focus();
  }, [working]);

  const last = recipe.history.at(-1);
  const undoEdit: ScenarioEdit | null =
    last && last.type !== "loadPreset" && last.type !== "reset" ? last : null;
  const redoEdit = redo !== null && redo.rev === recipe.rev ? (redo.edits.at(-1) ?? null) : null;

  // The recipe without its last edit; built once per edit, not per snapshot.
  const target = useMemo(() => {
    if (recipe.history.length === 0) return null;
    return recipeFromHistory(
      {
        name: "Undo",
        createdAt: new Date(0).toISOString(),
        appVersion: __APP_VERSION__,
        preset: recipe.preset,
      },
      recipe.history.slice(0, -1),
    );
  }, [recipe]);

  const busy =
    working === "undo"
      ? "Undoing the last change…"
      : working === "redo"
        ? "Redoing the change…"
        : blocked;
  const undoReason = recipe.merged
    ? MERGED_UNDO
    : (busy ??
      (!undoEdit || !target
        ? NOTHING_TO_UNDO
        : target.ok
          ? null
          : `Undo is off: ${target.message}`));
  const redoReason = recipe.merged ? MERGED_UNDO : (busy ?? (redoEdit ? null : NOTHING_TO_REDO));

  const latest = useRef({ deps, redo, undoEdit, redoEdit, target, undoReason, redoReason });
  latest.current = { deps, redo, undoEdit, redoEdit, target, undoReason, redoReason };

  const onUndo = useCallback(() => {
    const now = latest.current;
    const { sim: s, lib } = now.deps;
    if (now.undoReason || !now.undoEdit || !now.target?.ok) {
      s.announce(`Can't undo. ${now.undoReason ?? NOTHING_TO_UNDO}`);
      return;
    }
    const edit = now.undoEdit;
    const scenario: Scenario = now.target.value;
    const rev0 = s.state.recipe.rev;
    const kept = now.redo?.rev === rev0 ? now.redo.edits : [];
    setWorking("undo");
    focusBack.current = document.activeElement;
    const note = now.deps.beforeRebuild();
    // A running run is paused first; the worker handles the pause before the replay's edits.
    if (s.state.phase === "running") s.pause();
    void (async () => {
      const outcome = await lib.rebuild(scenario, { name: "Undo", undo: true });
      if (!outcome) return;
      const lead = note ? `${note} ` : "";
      if (outcome.ok) {
        setRedo({ edits: [...kept, edit], rev: rev0 + outcome.steps });
        s.announce(
          `${lead}Undid: ${describeEdit(edit)}. The run restarted from day 0 with ${plural(scenario.edits.length, "change")}.`,
        );
      } else {
        setRedo(null);
        const kept =
          outcome.applied === 0
            ? "The previous run is unchanged."
            : `The run holds the first ${outcome.applied} of ${outcome.steps} steps, paused at day 0. Autosave is paused until your next change.`;
        s.announce(
          `${lead}Could not undo ${describeEdit(edit)}. Stopped at step ${outcome.step} of ${outcome.steps}. ${outcome.message.replace(/\s*The run is unchanged\.$/, "")} ${kept}`,
        );
      }
      setWorking(null);
    })();
  }, []);

  const onRedo = useCallback(() => {
    const now = latest.current;
    const { sim: s } = now.deps;
    const redoNow = now.redo;
    if (now.redoReason || !now.redoEdit || !redoNow) {
      s.announce(`Can't redo. ${now.redoReason ?? NOTHING_TO_REDO}`);
      return;
    }
    const edit = now.redoEdit;
    const rest = redoNow.edits.slice(0, -1);
    const rev0 = s.state.recipe.rev;
    const count = recipeEditCount(s.state.recipe) + 1;
    setWorking("redo");
    focusBack.current = document.activeElement;
    const note = now.deps.beforeRebuild();
    if (s.state.phase === "running") s.pause();
    void (async () => {
      const result = await runEdit(replayOps(s), edit);
      const lead = note ? `${note} ` : "";
      if (result.ok) {
        setRedo(rest.length > 0 ? { edits: rest, rev: rev0 + 1 } : null);
        s.announce(
          `${lead}Redid: ${describeEdit(edit)}. The run restarted from day 0 with ${plural(count, "change")}.`,
        );
      } else {
        // A refused edit leaves the run and the log unchanged, so the stack still applies.
        s.announce(`${lead}Could not redo ${describeEdit(edit)}. ${result.message}`);
      }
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
      {showRedoWhy && (
        <p className="hint undo-note" id={REDO_WHY_ID}>
          {redoReason}
        </p>
      )}
    </section>
  );
});
