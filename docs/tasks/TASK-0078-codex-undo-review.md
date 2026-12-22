# TASK-0078: Codex review of TASK-0074 undo/redo
Base: ce6d8f9 (task/0001-lab). Sole writer: Codex. Branch review/0078-codex-undo, worktree .tools/0078-codex-undo. Review only: change no product code.

Review commit bf023a5 (apps/web/src/ui/Undo.tsx, ui/Library.tsx rebuild/runLoad refactor, ui/replay.ts runEdit/replayOps, App.tsx wiring, tests/e2e/undo.mjs) against docs/tasks/TASK-0074-undo-redo.md and docs/contracts/scenario-v2.md "Undo" note. Focus:
- correctness of the recipe after undo/redo sequences (including undo to zero, redo after a refused edit, redo stack invalidation by rev);
- interaction with autosave hold rules (TASK-0069/0072): can undo/redo write the slot when it must not, or skip a save it should make?
- races: undo while running (pause ordering), double activation, undo during a library load, merge arriving between Redo and pause, engine failure mid-replay then Retry;
- the runLoad refactor: did library load behaviour change (progress, failure hold, cancellation)?
- accessibility: aria-disabled buttons, focus retention, shortcut scoping.
Reproduce each finding (Chrome via playwright-core against root dist/ built by `node_modules/.bin/vite build`; see tests/e2e/smoke.mjs). Write docs/reviews/CODEX-0074.md: verdict, confirmed items, findings High/Medium/Low with reproductions. One commit; no push.
