# TASK-0074: undo and redo for builder edits (roadmap M2)
Base: e5a5d31 (task/0001-lab). Sole writer: Claude agent "undo". Branch task/0074-undo-redo, worktree .tools/0074-undo-redo.

## Why
Roadmap M2 requires undo. A run is a scenario-v2 recipe: preset + ordered edits (docs/contracts/scenario-v2.md), already replayable (apps/web/src/ui/replay.ts). Undo = replay the recipe without its last edit; redo = re-apply the popped edit.

## Design (orchestrator decision)
- Undo/Redo buttons near the Builder/transport, plus Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z (and Ctrl+Y) when focus is not in a text field. Redo stack clears on any new edit.
- Undo of edit k rebuilds from the preset and replays edits 1..k-1 via the existing replay path; the simulated time returns to 0 (say so in the button's description and the announcement: "Undid: add Nova. The run restarted from day 0 with N changes."). Pause before undoing if running.
- Disabled (with a visible reason) when there is nothing to undo, while building/replaying, and after a merge (merged runs are not replayable/saveable per scenario-v2 known limit).
- Autosave follows the new recipe (it is a deliberate change). Respect the TASK-0069/0072 autosave hold rules in Library.tsx; don't weaken them.
- Accessible: buttons with names that include what will be undone ("Undo add Nova"), live-region announcement, focus stays on the button.
- No worker or wasm contract change. If one seems needed, stop and write the proposal here.

## Files
apps/web/src/ui/** (new ui/Undo.tsx or similar, useSim.ts, App.tsx wiring), apps/web/src/styles.css (append-only block), new tests/e2e/undo.mjs registered in tests/e2e/smoke.mjs, docs/contracts/scenario-v2.md (append an "Undo" note only), this task file. Mind HCI N5/N9 layout tests (tests/e2e/hci-ui.mjs, nav) — do not push Play or the 320 px orbit view.

## Done when
e2e covers: undo/redo of each edit type, keyboard shortcuts, disabled states with reasons, merged-run disable, autosave of the undone recipe, axe clean. Full `node scripts/check.mjs --require-browser` passes (smoke uses root dist/). One commit; no push.

## Outcome (Claude agent "undo", 2026-12-22)
### Design as built
- `apps/web/src/ui/Undo.tsx` (new): `useUndo` hook and memoised `UndoBar`. Placed once in the inspector after the section index and tour card (one fixed spot, so focus survives an undo that empties the system and swaps the inspector branch). Nothing added to the transport or mode bar, so Play (N5) and the 320 px first screen (N9) are untouched.
- Undo target: the last edit in `recipe.history` (useSim), so labels read "Undo add Nova", "Undo place Super-Earth 1" (`describeEdit`). The shorter recipe is `recipeFromHistory(history.slice(0, -1))`, memoised per edit-log change, never per snapshot.
- Undo replays it with the new `useLibrary().rebuild(scenario, label)`, which `runLoad` now uses too: same `replaying` progress state (autosave skips intermediate steps and saves the result at the end), and a failed replay sets the same STATE-M1c #4 hold (`autosaveHeld = "failed"`). No hold rule was changed; the 0069 L1 startup hold and 0072 rules run unchanged because undo only moves `recipe.rev` like any other deliberate edit. Library progress shows "Undoing: step x of n" and the edit gate says "Undoing the last change…".
- Redo: `runEdit` (now exported from replay.ts with `replayOps(sim)`) sends the popped edit quietly, names resolved against the newest snapshot. A refused redo keeps the stack.
- Redo stack = `{ edits, rev }`; valid only while `recipe.rev` equals the revision it was made at. Undo sets rev = rev0 + replay steps, redo rev0 + 1. Any other change (new edit, Reset, preset or library load, Retry) moves rev and an effect drops the stack.
- Running: Undo/Redo pause first (`sim.pause()`, then the replay; the worker handles messages in order). Announcement: "Undid: add Nova. The run restarted from day 0 with 2 changes." / "Redid: …". The note under the buttons says the run restarts at day 0, paused.
- Unavailable: `aria-disabled` (not `disabled`), so the button keeps focus through its own rebuild; the reason is visible text and in `aria-describedby`: nothing to undo/redo, "Undoing the last change…", loading, a change or experiment in progress, a library load, and after a merge ("Undo and redo are off: this run includes a collision…"). Activating an unavailable button or shortcut announces "Can't undo. <reason>" and sends nothing.
- Keyboard: Ctrl/Cmd+Z undo; Shift+Ctrl/Cmd+Z and Ctrl+Y redo. Ignored in text inputs, textareas, contenteditable, while a dialog is open, on key repeat, and while another experience route hides the sandbox. After a shortcut, focus returns to the control that had it if the rebuild disabled it for a moment (Play).
- No worker or wasm contract change. scenario-v2.md gained an "Undo" note only.

### Files
apps/web/src/ui/Undo.tsx (new), ui/Library.tsx (`rebuild`, undo progress label), ui/replay.ts (`replayOps`, exported `runEdit`), App.tsx (wiring, gate reason), styles.css (appended TASK-0074 block), tests/e2e/undo.mjs (new, registered in smoke.mjs), docs/contracts/scenario-v2.md (Undo note), this file.

### Evidence
- `node scripts/check.mjs --require-browser`: 22 passed, 0 failed, 0 skipped (e2e smoke 120.9 s).
- `node tests/e2e/smoke.mjs --require-browser`: 178 PASS, "e2e smoke: PASS", including N5, N9, TASK-0052 320 px, TASK-0062/0066 no input re-renders while playing, and the six new steps:
  - undo: fresh run shows both reasons; buttons and shortcuts say why
  - undo: remove, mass and Nova undo and redo in order; focus stays; autosave follows (IndexedDB autosave checked after every undo/redo; new edit clears redo)
  - undo: every builder edit type (addStar, addCompanion, addBody, setState, setStarAge, replaceStar) undoes by Ctrl+Z and redoes by Shift+Ctrl+Z, Ctrl+Y and Cmd+Shift+Z; text field keeps its own shortcut; worker receives loadPreset + remaining edits, never the undone one
  - undo: a running run pauses first; buttons say Undoing meanwhile (day 0 afterwards)
  - undo: a merged run turns undo and redo off with the reason until Reset
  - undo: axe-core finds no serious or critical violations

### Open issues
- A canvas placement is two recipe edits (addBody, setState), so it takes two undos ("Undo place X", then "Undo add a body around Y").
- Undo cannot undo a Reset or preset load: the edit log starts after them (by design of the log).
- Undo cost grows with the recipe (up to 65 worker steps, each a t = 0 rebuild).
- A merge landing between the click and the auto-pause on Redo applies the redo to the merged run; the merge mark still blocks save, so nothing unreproducible is stored.
- `loadBlockedNow()` (import while busy) still says "A scenario is loading." during an undo replay.
