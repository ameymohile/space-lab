# TASK-0056 Fix STATE-M1c findings
Assigned. Owner: Claude "statefix". Branch task/0056-state-fixes, worktree .tools/0056-state-fixes, base acfeec1.
**Allowed:** apps/web/src/ui/useSim.ts, ui/Library.tsx, ui/replay.ts, ui/builderFlow.ts, ui/Experiments.tsx, App.tsx (gates and placement only; TASK-0052 edits the masthead), persistence/scenario.ts, tests/e2e/** (new state-fixes.mjs plus unit tests), docs/reviews/STATE-M1c.md (status column), this file. TASK-0047 is editing useSim.ts rate handling in parallel, so keep the diff focused.
## Decisions (orchestrator)
- #1 High: on reset or loadPreset the recipe becomes { preset: snapshot.preset, history: [] }. Add a regression test that reproduces t2.
- #2 High: a run with any merge is **not saveable**. Save, Export and autosave are disabled with the visible reason "This run includes a collision. A saved recipe can't reproduce it yet; Reset or load a system to save again." This lasts until the next Reset or preset load. Record the decision in scenario-v2.md as a known limit (you may append to docs/contracts/scenario-v2.md for this only). Regression test.
- #3 Medium: store the placement host by name and end the placement whenever any edit completes, building turns on, or a load starts, with a correct announcement and focus returned to its trigger.
- #4 Medium: after a failed replay, autosave is suppressed until the user's next successful edit.
- #5–#7 Low: as the review suggests. Also add `!building` to canLoad.
## Acceptance
- [ ] Every finding fixed with a test (the review's Node harness in /private/tmp/claude-501/s/519490341426/scratchpad/reviewer3/ is a useful reference).
- [ ] `node scripts/check.mjs --require-browser` passes.
