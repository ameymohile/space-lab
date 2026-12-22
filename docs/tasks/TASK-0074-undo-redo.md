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
