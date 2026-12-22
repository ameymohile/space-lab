# TASK-0056 Fix STATE-M1c findings
Done (awaiting orchestrator integration). Owner: Claude "statefix". Branch task/0056-state-fixes, worktree .tools/0056-state-fixes, base acfeec1.
**Allowed:** apps/web/src/ui/useSim.ts, ui/Library.tsx, ui/replay.ts, ui/builderFlow.ts, ui/Experiments.tsx, App.tsx (gates and placement only; TASK-0052 edits the masthead), persistence/scenario.ts, tests/e2e/** (new state-fixes.mjs plus unit tests), docs/reviews/STATE-M1c.md (status column), this file. TASK-0047 is editing useSim.ts rate handling in parallel, so keep the diff focused.
## Decisions (orchestrator)
- #1 High: on reset or loadPreset the recipe becomes { preset: snapshot.preset, history: [] }. Add a regression test that reproduces t2.
- #2 High: a run with any merge is **not saveable**. Save, Export and autosave are disabled with the visible reason "This run includes a collision. A saved recipe can't reproduce it yet; Reset or load a system to save again." This lasts until the next Reset or preset load. Record the decision in scenario-v2.md as a known limit (you may append to docs/contracts/scenario-v2.md for this only). Regression test.
- #3 Medium: store the placement host by name and end the placement whenever any edit completes, building turns on, or a load starts, with a correct announcement and focus returned to its trigger.
- #4 Medium: after a failed replay, autosave is suppressed until the user's next successful edit.
- #5–#7 Low: as the review suggests. Also add `!building` to canLoad.
## Acceptance
- [x] Every finding fixed with a test (the review's Node harness in /private/tmp/claude-501/s/519490341426/scratchpad/reviewer3/ is a useful reference).
- [x] `node scripts/check.mjs --require-browser` passes.

## Result
- #1 `nextRecipe` (useSim.ts): reset and loadPreset give `{ preset: snapshot.preset, history: [], merged: false }`.
- #2 `Recipe.merged` set by a non-empty `merged` event, cleared by reset, preset load or a fresh engine. Library refuses Save/Export (disabled, described by `MERGED_REASON`) and skips autosave. Known limit appended to scenario-v2.md.
- #3/#5 App.tsx keeps the placement as `Placing` with the host by name, resolved per render and again at commit. A pending edit or experiment ends it immediately; the notice ("Placement of X cancelled because the system changed.") is appended to that change's outcome and focus returns to the trigger (Build section if the trigger is gone) once it settles. A library load ends it through the new `LibraryDeps.beforeLoad`, which prefixes "Placement of X cancelled." to the loading message. Running/engine-loading keep the old immediate cancel, now via `endPlacement` (focus returned).
- #4 Library holds autosave after a failed replay until the next successful edit; the stop message says so.
- #6 `blackHoleName` adds " (black hole)" only once, matching lab.rs.
- #7 Import without storage checks `lib.loadBlockedNow()` (read at call time) and explains why it cannot load. `canLoad` is `canEdit && !building`; `loadReason` includes building.
- Tests: tests/e2e/state-fixes.mjs (Node, real lab.wasm + worker + reducer, adapted from reviewer3's harness: #1, #2, #3, #6), tests/e2e/state-fixes-ui.mjs (browser, from smoke.mjs: #1, #2, #3, #4, #5, #7), persistence-unit.mjs (#6 parser). All new tests were confirmed to fail on base code except the Node #3 check (a name-resolution illustration; the browser #3 test is the regression).
- Open: state-fixes.mjs is not yet a check.mjs gate (scripts/ is outside this task); suggested entry `{ id: "state-fixes", name: "STATE-M1c regressions against lab.wasm", after: ["build-wasm"], fn: nodeTest("tests/e2e/state-fixes.mjs") }`.
