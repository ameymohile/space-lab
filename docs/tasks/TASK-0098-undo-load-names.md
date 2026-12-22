# TASK-0098: library load as one undo step; invisible-filler names
Base: 527cff3. Sole writer: Claude "undo4". Branch task/0098-undo-load-names, worktree .tools/0098-undo-load-names.
- Implement docs/contracts/scenario-v2.md "Undo: library load": a load/import is one undo step (restores previous preset+log), redo re-applies the load. Update Undo labels ("Undo load “name”").
- Implement scenario-v1 "Revision 2" (Hangul fillers count as invisible) in persistence/scenario.ts with unit tests (current rule on import/write; stored rule unchanged per Revision 1).
Files: apps/web/src/ui/{Undo.tsx,useSim.ts,Library.tsx (load path only)}, apps/web/src/persistence/scenario.ts, tests/e2e/{undo,persistence-unit}.mjs, this file. Each change gets a failing-before test. Full gate; one commit; no push.

## Outcome (Claude "undo4", 2026-12-22)
### Design as built
- **Library load = one undo step (scenario-v2 "Undo: library load").** `PriorRecipe.cause` (useSim, UI only, never saved) gains `{ kind: "load", name, scenario }`, where `scenario` is the recipe as far as the load applied. `runLoad` (Library.tsx, load path only) reads the log before the load, replays as before, then calls the new exported `markLoad`, which dispatches `sim.markLoad(prior, rev, name, applied)`. The reducer (`markLoad` action) sets `recipe.before` to the prior log with the load cause, only if the log is still at the revision the replay left and holds exactly the load's edits. A load that changes nothing (empty log, same preset, no edits) keeps the older record, like a same-preset load. Imports and Restore last session go through `runLoad`, so they are covered.
- **Undo.** `lastStep` treats the log as the load's own while its length is at most the load's edit count (fewer only if a later undo stopped part way) and returns the load as the step, restoring the prior preset, log, steps and `before` through the existing undo replay and `regroup`. Learner edits after the load still undo one by one first. A prior run with a collision is refused with "Can't undo the library load: …" (no name in the reason, so no unisolated name in plain text).
- **Redo** of a load replays `cause.scenario` through `lib.rebuild` (progress shows "Loading “name”"), inside `asOneStep`, and marks it again with the current log as the prior, so the redone load undoes as one step and the rest of the redo stack still applies. A partial redo reports "Could not redo load “…”. Stopped at step k of n. …" and holds autosave as any failed replay does. A partial load keeps the steps it applied, so Redo loads exactly those.
- **Labels.** "Undo load “name”" / "Redo load “name”" (+ " and restart" once time has run). `UndoView.undoLabel`/`redoLabel` became `UndoLabel` (text parts and `{ name }` parts, memoised by content so the memoised bar still re-renders only when a label changes); the bar shows the name in `<bdi>` (scenario-v1 amendment), and announcements use the joined text. App.tsx passes the labels through unchanged and needed no edit.
- **Autosave hold rules** are untouched: the autosave effect, `autosaveHeld` and `rebuild` are unchanged; `markLoad` does not move `recipe.rev`.
- **scenario-v1 Revision 2.** `BLANK_TEXT` in persistence/scenario.ts also counts U+115F, U+1160, U+3164 and U+FFA0 as invisible, for scenario names and edit body names. It applies under the current rule (import, save, autosave, export); stored rows keep Revision 1's stored rule, so an older filler-only row still lists, loads and exports as stored.

### Files
apps/web/src/persistence/scenario.ts, apps/web/src/ui/{useSim.ts,Undo.tsx,Library.tsx (runLoad + `markLoad` helper)}, tests/e2e/{undo,persistence-unit}.mjs, this file.

### Tests
- persistence-unit "scenario-v1 Revision 2: Hangul fillers count as invisible (current rule only)": each filler alone and mixed with ZWSP/space is refused (scenario and body names); fillers next to visible text pass; import, export, put and saveAutosave refuse; a seeded filler-only row lists, gets, getAutosave and exports as stored.
- undo "TASK-0098: a library load is one undo step; Redo loads it again" (name `Two ”stars“ שלום`, `<bdi>` on both buttons; a learner edit after the load undoes alone; the load undoes in one replay sending loadPreset,removeBody; Redo sends loadPreset,addStar,addCompanion and keeps the rest of the stack; autosave follows).
- undo "TASK-0098: a load that stopped part way undoes as one step; Redo loads what applied" (worker refuses the companion for real via `__mangle`).
- Changed on purpose: the builder-edit-types step now checks the load undoes by Ctrl+Z as one step and redoes by Shift+Ctrl+Z, Ctrl+Y and Cmd+Shift+Z (each redo sends loadPreset plus all six builder edit types; the text-field check is kept). The CODEX-0074 M1 step expects "Undo load “Sixty-four”" after the load.

Fail before (UI at base, tests added, build, focused runner in scratch):
| Step | Failure |
|---|---|
| Revision 2 unit | `accepted {"name":"ᅟ",…}` (0/1 pass) |
| builder edit types | "Undo label after the load: Undo replace Star 2" |
| CODEX-0074 M1 | "after a library load" (label was "Undo change Venus's mass") |
| library load one step | "after load: Undo add a companion star to Star 1" |
| partial load | "after a partial load: Undo add a star" |
| `<bdi>` (only the bdi reverted to span) | "Undo bdi: " (empty) |
Pass after: persistence-unit 26/26; all 19 undo steps pass in a focused run of the whole suite.

Full gate `node scripts/check.mjs --require-browser`: 23 passed, 0 failed, 0 skipped (e2e smoke (Chrome) 175.8 s; smoke.mjs runs the undo suite, and the gate prints only per-check lines, so the per-step evidence is the focused run above). `tsc` clean; biome clean on the changed files.

### Open issues
- Redo of a load does not re-apply the scenario's saved `view` (selection, overlays); undo and redo deal only with the recipe. The Library status line keeps the text of the last library action ("Loaded “…”") after an undo of the load.
- `before` still grows by one log per Reset, system change or load in a session (memory only).
- The progress bar during a redone load reads "Loading “name”" (the load is literally replayed); during its undo it reads "Undoing".
- The Library Load dialog's "Undo can bring your changes back afterwards" is shown only when the log has edits; a load from an unedited different preset is also undoable now, but nothing the learner changed is lost, so the note stays as is.
