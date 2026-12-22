# TASK-0085: one undo step per learner action
Base: 56a237a. Sole writer: Claude "undogroup". Branch task/0085-undo-groups, worktree .tools/0085-undo-groups.
A canvas placement records two recipe edits (addBody + setState) and takes two undos. Group edits that one learner action produced into one undo step (recipe stays the same list of edits; add grouping metadata in UI state only, or, if it must persist, propose scenario-v2 text in this file and stop). Undo/redo labels name the action ("Undo place Super-Earth 1"). Also: make "Reset" and "change starting system" undoable as one step each if this needs no worker/wasm change (restore the previous preset + edits via the existing rebuild path); if it would, document why not. Files: apps/web/src/ui/Undo.tsx, ui/useSim.ts (recipe/history only), ui/Library.tsx (rebuild only), App.tsx wiring, tests/e2e/undo.mjs, docs/contracts/scenario-v2.md (Undo note), this file. Keep the 11 existing undo steps green. Full gate; one commit; no push.

Scope addition (orchestrator, 2026-12-22): docs/reviews/HCI-0080.md M6 (Undo silently discards elapsed time), L1 (Redo moves sideways), L2 (shortcuts invisible), L3 (182 px of grey text on a fresh bar). task/0001-lab (9654d16, with TASK-0079 and HCI-0080) was merged in first (fast-forward).

## Outcome (Claude "undogroup", 2026-12-22)
### Design as built
- **Undo steps, UI only.** `useSim` `Recipe` gains `steps` (one id per `history` entry; adjacent equal ids are one learner action) and `before` (the log the latest Reset or change of starting system replaced, with its own `steps`, `merged`, `before` and the `cause`). Neither is saved: `recipeFromHistory`, Save, Export and autosave read only `preset` and `history`, so the scenario-v2 format is unchanged and no proposal was needed. No worker or wasm change.
- **Grouping.** `sim.asOneStep(work)` gives every edit started inside `work` one step id (each other edit gets its own). App wraps the canvas placement (`placeBody`: addBody, then setState) in it; the builder gate (`building`) already keeps anything else from editing in between. Redo of a step also runs inside it, so a redone placement stays one step.
- **Undo of a step** rebuilds the recipe without the trailing step through `lib.rebuild` (unchanged), then `sim.regroup(rev, steps, before)` puts back the remaining steps and boundary, which the replay had recorded as single edits and a fresh preset load. On a partial failure the steps are cut to what was applied. The label names the action by its last edit: "Undo place Mini-Neptune 1".
- **Reset and change of starting system.** `nextRecipe` keeps the replaced log in `before`. With an empty log, Undo offers "Undo reset" or "Undo change starting system to Empty space" and replays the previous preset and edits (the existing rebuild path), restoring its steps and its own `before`, so a chain (edits, Reset, system change) undoes back step by step. Redo sends `reset` (now with a `quiet` flag) or `loadPreset` quietly. A Reset or same-preset load of an empty log keeps the older `before` (nothing new to restore). A library load is a change of starting system too: its edits still undo one by one (TASK-0079 contract), then the load itself. Undo into a run that had a merge is refused with the reason ("Can't undo the reset: the run before it included a collision…"), since replay cannot reproduce it.
- **HCI-0080 M6, chosen option.** While simulated time is above 0 the labels read "Undo remove Mars and restart" / "Redo … and restart", like every other edit button, and the button acts at once (a deliberate click on a label that states the cost). The shortcut asks first: the first Ctrl/Cmd+Z (or Redo shortcut) shows and announces "Undo restarts this run at day 0 (now day 2.5). Press Ctrl+Z again, or choose Undo, to go ahead."; the same shortcut again goes ahead; any other key or a pointer press withdraws the question. At day 0 nothing is lost, so the shortcut acts at once as before. Why not "act, then offer a way back": there is no way back. Elapsed time cannot be restored without a worker snapshot save/restore (a worker contract change), and Redo re-applies the edit at day 0, so an announced "Restarted at day 0" would report a loss, not prevent it. A second key press is the least disruptive prevention for a reflex key. No timeout on the question (WCAG 2.2.1).
- **HCI-0080 L1.** The buttons sit in two equal grid columns, verb on line one and the action on line two, so Redo's left edge no longer moves (1182, 1238, 1274 px before; constant now).
- **HCI-0080 L2.** The note shows the keys as `<kbd>` (Ctrl, or Cmd on Mac): "Restarts the run at day 0, paused. Keys: Ctrl+Z undo, Shift+Ctrl+Z redo." `aria-keyshortcuts` stays.
- **HCI-0080 L3.** With nothing to undo or redo the bar shows one line, "Nothing to undo or redo yet.", which describes both buttons; the note and keys appear only once a button can act. The old "Changes are counted from the last Reset…" reason is gone because Reset is now undoable. Fresh bar: under 110 px (115 px with the note forced on, 182 px in HCI-0080).
- Autosave hold rules untouched: undo, redo and `regroup` move `recipe.rev` exactly as before (`regroup` does not move it), and Library.tsx needed no change.

### Files
apps/web/src/ui/useSim.ts (Recipe `steps`/`before`, `PriorRecipe`, `asOneStep`, `regroup`, `reset(quiet)`), ui/Undo.tsx, App.tsx (placement in `asOneStep`, `confirm` prop), apps/web/src/styles.css (TASK-0074 block only: grid columns, two-line labels, kbd, confirm line; needed for L1/L2, not in the original file list), tests/e2e/undo.mjs, docs/contracts/scenario-v2.md (Undo note), this file. Library.tsx and replay.ts unchanged.

### Tests
tests/e2e/undo.mjs, four new steps:
- "undo (TASK-0085): a canvas placement undoes and redoes as one step" (one undo sends loadPreset, addStar; one redo sends addBody, setState; still one step after a later edit's undo rebuilds the log; autosave stores the plain edits)
- "undo (TASK-0085): Reset and a change of starting system undo as one step each" (Undo reset, Redo reset, Undo change starting system to Empty space, then the Reset behind it; autosave follows)
- "undo (HCI-0080 M6): once time has run, labels say restart and the shortcut asks first"
- "undo (HCI-0080 L1-L3): Redo stays put, keys are shown, a fresh bar is one line"

Existing steps changed only where the behaviour changed on purpose: the `label()` helper collapses the two-line label; the fresh-run step expects the single "Nothing to undo or redo yet." line; the builder-edits step expects "Undo change starting system to …" after undoing the loaded edits (was "nothing to undo"); the merged step expects the Reset to be refused as an undo into a merged run (was "nothing to undo"). All 11 earlier steps pass.

Each change reverted alone (build, run the undo suite filtered to its step, restore):
| Reverted | Failing step and message |
|---|---|
| placement not in `asOneStep` | canvas placement: "Undid: place Mini-Neptune 1 … with 2 changes" |
| `regroup` ignored | canvas placement (after the rebuild): "… with 2 changes" |
| `before` not kept | Reset/system change: "Undo label after Reset" |
| shortcut does not ask | M6: live region never said "Undo restarts this run at day 0 …" |
| no "and restart" label | M6: "running label: Undo remove Mercury" |
| flex row instead of grid | L1-L3: "Redo moved: 1182.2, 1238.3, 1273.9" |
| keys not in `<kbd>` | L1-L3: "keys shown: Shift+Cmd+Z" |
| note always shown | L1-L3: "fresh bar is 115 px tall" |

Full gate `node scripts/check.mjs --require-browser`: 22 passed, 0 failed, 0 skipped (e2e smoke (Chrome) 154.3 s, which runs all 15 undo steps along with N5, N9, reflow and TASK-0062/0066). `tsc` clean; `biome check .` reports no errors (11 warnings, all from before this change).

### Open issues
- Undo and redo never bring back elapsed time; that needs a worker snapshot save/restore (worker contract change, not proposed here). M6 makes the cost explicit instead.
- A library load is not one undo step: its edits undo one by one (TASK-0079 contract), then the load. Grouping it would be a one-line `asOneStep` around `runLoad`'s replay plus a contract change; left for the orchestrator to decide.
- `before` grows by one log per Reset, system change or library load in a session (in memory only; small).
- A redone placement whose setState is refused leaves its addBody as its own step, with the failure shown in the bar.
- The Cmd/Ctrl key name comes from `navigator.platform`.
- Earlier open issues remain: undo cost grows with the recipe; `loadBlockedNow()` says "A scenario is loading." during an undo replay.
