# Correctness review: UI state, edits, replay, experiments (TASK-0050)

Reviewer: Claude "reviewer3". Base aed584e. Product code was not changed.

## Method

The harness runs the real `apps/web/public/lab.wasm`, the real `createRuntime` (sim/worker.ts) and the real `reducer` (ui/useSim.ts) in Node 24. A line-for-line copy of useSim's edit, waiter and latest-snapshot plumbing (useSim.ts:394-479) sits between them. Worker messages are delivered as separate, ordered macrotasks. On top of that it calls the real `replay` (ui/replay.ts), `recipeFromHistory`/`parseScenario` (persistence/scenario.ts) and `placeBody` (ui/builderFlow.ts). Scripts are in `/private/tmp/claude-501/s/519490341426/scratchpad/reviewer3/` (`harness.mjs`, `t1`–`t6`). Run them with `node t2-reset-recipe.mjs` and so on. The scratchpad is temporary.

Positive control (`t6-control.mjs`): a mixed builder session replays to bit-identical names, masses, positions and velocities. The session was Empty space, addStar, addCompanion, addBody, a moon on that body, removing the body, re-adding the reused name "Earth 1", setState, setStarAge and replaceStar to a black hole. So name reuse, the insertion-phase counter and black-hole renames hold for edits that the UI records.

## Status (TASK-0056)
| # | Severity | Status | Fix | Test |
|---|---|---|---|---|
| 1 | High | Fixed | `nextRecipe`: reset and loadPreset start `{ preset: snapshot.preset, history: [] }` | state-fixes.mjs #1 (reducer, engine t2 replay), state-fixes-ui.mjs #1 |
| 2 | High | Fixed (decision: not saveable) | `recipe.merged` set on `merged`, cleared on reset/load; Save, Export, autosave off with the reason | state-fixes.mjs #2 (engine t3, reducer), state-fixes-ui.mjs #2 |
| 3 | Medium | Fixed | Placement host stored by name, resolved at render and commit; any edit, experiment or load ends it; notice and focus after it settles | state-fixes-ui.mjs #3, state-fixes.mjs #3 |
| 4 | Medium | Fixed | Autosave held after a failed replay until the next successful edit | state-fixes-ui.mjs #4 |
| 5 | Low | Fixed | `beforeLoad` ends the placement inside `runLoad` and prefixes the loading message | state-fixes-ui.mjs #5 |
| 6 | Low | Fixed | `blackHoleName` adds the suffix once | persistence-unit.mjs, state-fixes.mjs #6 |
| 7 | Low | Fixed | Import without storage checks the load gate at call time; `canLoad` also requires `!building` | state-fixes-ui.mjs #7 |

## Findings, by severity

### 1. High: Reset after a preset load saves the wrong starting system
- **Where:** `nextRecipe` (useSim.ts:131-133) replaces the history with `[{type:"reset"}]` and keeps `recipe.preset`. That value is only set at engine start (useSim.ts:244), so it is 0. The engine's reset rebuilds the *current* preset (lib.rs `lab_reset` → `with_lab(.., lab.preset())`). `recipeFromHistory` treats reset as "keep the header preset" (scenario.ts:533-536), so the recipe says preset 0.
- **Reproduction (`t2-reset-recipe.mjs`):**
  1. loadPreset(Solar System), Reset, setMass(Earth). The live run is preset 1 with 11 bodies. The recipe is `preset 0, [setMass Earth]`. Replaying it gives the Inner System, 5 bodies, and reports `ok: true`. The divergence is silent.
  2. Then setMass(Jupiter). `recipeFromHistory` fails with "Edit 2 names "Jupiter", which is not in the system then." Save is refused, and autosave stops without a message (Library.tsx:182-183 returns when the result is not ok).
- **How a user gets here:** every Horizons experiment ends with "Press Play to watch, or Reset to undo" (Experiments.tsx:437). After that Reset, the next edit autosaves an Inner-System recipe, and Restore brings back the wrong system.
- **Fix:** in `nextRecipe`, reset and loadPreset should start a fresh log at the preset of the rebuilt snapshot: `{ preset: snapshotPreset, history: [], rev }`. Add a reducer test: loadPreset 1, then reset, gives recipe.preset 1.

### 2. High: merges change the engine's configuration but are not in the edit log
- **Where:** `Lab::step` → `record_merge` removes the absorbed entry and writes the merged mass into the survivor's entry (lab.rs:1271-1306). Every later edit rebuilds from that merged configuration. The UI keeps merges only for the notice (useSim.ts:315-332) and adds nothing to `recipe.history`. scenario-v2.md says merges "cannot rename anything", which is true only for t = 0 replay. They do change what later edits build on.
- **Reproduction (`t3-merge.mjs`):** Empty space, addStar ×2 3e9 m apart, addBody(Earth). Play until "Star 1 absorbed Star 2", Pause, then addBody(Earth) again.
  - Live: `Star 1 (7.95e29 kg), Earth 1, Earth 2`.
  - Saved recipe replayed: `ok: true` with `Star 1 (3.98e29), Star 2 (3.98e29), Earth 1, Earth 2`. That is an extra star at half the mass, and no error.
  - The freed name also breaks the name model. Live, the next star would be "Star 2" again, while the parser predicts "Star 3". A later edit naming "Star 2" then targets a different body on replay, or the save fails.
- **Fix (needs an orchestrator decision on the contract):** the simplest correct option is to mark the log as not representable on `merged`. Refuse Save and Export, and skip autosave, with a reason ("This run changed by a merge; Reset or load to save again"). Clear the mark on reset or loadPreset. The other option is a scenario edit that records the merge, but replaying it also needs the survivor's merged radius, which no current edit can set.

### 3. Medium: a canvas placement outlives edits that move body indices, and lands on the wrong host
- **Where:** `Placement.host` is an index, and `muM3S2` is computed once when the placement starts (App.tsx:316-323). The cancel effect at App.tsx:226-231 fires only when `!gate.editable && !building`. Hand edits (Remove, mass, Builder form), and Experiments (which hold `building` true for the whole chain, Experiments.tsx:416-440), leave the placement open with its stale index and mu.
- **Reproduction (`t4-stale-placement.mjs`, real placeBody):** in the Inner System, start placing a Moon around Earth (index 3), then remove Mercury. Committing the placement sends `addBody host=3`, which is now Mars. The result is "Moon 1 placed 2.36 au from Mars with the velocity you set". The recipe records `host: "Mars"`. In the app, the placed velocity also comes from `solve()` with Earth's mu applied to Mars's position.
- **Fix:** end the placement when any edit completes (in the `completed` layout effect) or when `building` turns true. Better, store the host by name and resolve it at commit time. The alternative is to make `gate.editable` false while a placement is open.

### 4. Medium: a failed restore overwrites the session being restored
- **Where:** the autosave effect (Library.tsx:180-187) is held off only while `replaying`. When a replay stops at step k ≥ 2, `recipe.rev` is above 0 and `progress` becomes null (Library.tsx:220). The effect then saves the partial run over "Last session", which is the recipe the user just tried to restore. Nothing else keeps a copy, which goes against "Preserve user work" (AGENTS.md).
- **Fix:** don't autosave after a replay that failed. For example, set a "restored-failed" ref in `runLoad` and skip autosave until the next edit the user makes. Or keep the previous autosave under a second key until a replay succeeds.

### 5. Low: placement cancelled by a library load announces the wrong reason
App.tsx:229 always says "Placement cancelled. Pause the run to place bodies.". A Library load or restore during a placement triggers it through `replaying`, so the message is wrong. It also replaces the "Loading “X”, N steps." message in the single live region, and focus is not returned the way `endPlacement` returns it. Fix: give the reason ("A saved scenario is loading.") through `endPlacement`, or cancel the placement inside `runLoad` before it announces.

### 6. Low: the parser and the engine disagree on replacing a black hole with a black hole
For kind 5 the engine adds the suffix only if the name lacks it (lab.rs:1182). scenario.ts:364 always appends it. A file with `replaceStar Sun 5`, `replaceStar "Sun (black hole)" 5`, `setMass "Sun (black hole)"` is accepted by the engine (`t5-bh.mjs`: all three edits ok) but refused by the parser ("Edit 3 names "Sun (black hole)", which is not in the system then"). The UI cannot produce this sequence, because the only replaceStar caller is the experiment, on "Sun" after a preset load. Fix: `renamed = kind === BLACK_HOLE_KIND && !name.endsWith(" (black hole)") ? blackHoleName(name) : name`. Note it in the scenario-v2 replaceStar addendum.

### 7. Low: importing without storage skips the load gate
When storage is unavailable, `onImport` calls `requestLoad` after an `await` without checking `deps.canLoad` (Library.tsx:450-453). The import control is never disabled. During a run, the load stops at step 1 with "Pause before editing." and the run is unchanged, so nothing is lost. Fix: check `canLoad` and `replaying` before `requestLoad`, and say why if the load cannot start.

## Checked, not a finding
- **Library load during an experiment chain or a builder placement (the known suspect).** `canLoad` (App.tsx:161) omits `building`. But between the steps of `placeBody` and `Experiments.run`, `pending` is null only for a same-task microtask gap. The waiter resolves inside the worker-message handler right after `dispatch`, and the next `editStart` runs before React can render a re-enabled Load button. I found no input path that hits that gap. Add `!building` to `canLoad` anyway, so the two gates agree.
- Request ordering, stale snapshots, edit ids. The worker handles commands one at a time and posts `edit` before its snapshot. The client settles orphaned ids with `code: "load"`. The reducer ignores `edit` events whose id does not match `pending`. No lost or duplicated history entries turned up in sequential use.
- v1 → v2 upgrade. `migrate` is the identity, and validation restricts v1 files to the v1 subset, as the contract says.
