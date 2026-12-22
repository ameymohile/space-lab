# Cross-review: worker, persistence and UI (TASK-0054)

Reviewer: Claude "codex-app", covering the Codex review because Codex hit its usage limit. Base 77601b9 (branch review/0054-codex-app). No product code was changed.

**Status (05:20): all findings fixed.** #3 by the orchestrator (b3bb1fc, worker-unit regression test); #1, #2 and #4 by TASK-0062 (9c69c1a, tests/e2e/review-app-fixes.mjs). #4 holds autosave and offers "Let autosave replace it" instead of moving the unreadable row.

## Scope and method

I read `apps/web/src/sim/**`, `persistence/**`, `ui/**`, `App.tsx` and `main.tsx` against worker-v1 (v1.1 to v1.7), scenario-v1 and v2, wasm-v1 and relativity-ui-v1. I compared the parser's name and rule model with `crates/simulation-wasm/src/lab.rs` (`label`, `remove_body`, `add_companion`, `set_state`, `replace_star`, `add_planet`). I left out the findings already fixed in STATE-M1c.md.

Every finding below was reproduced:
- Engine-level scripts run the real `createRuntime` (sim/worker.ts) against the real `apps/web/public/lab.wasm` in Node 24, with the same `ts-hooks.mjs` loader that `tests/e2e/state-fixes.mjs` uses.
- UI-level scripts run playwright-core with installed Chrome against `dist/`, served by `vite preview`. The worker is wrapped to record the commands it is sent.

The scripts are in `/private/tmp/claude-501/s/519490341426/scratchpad/rev-app/`: `pw-host.mjs`, `pw-autosave.mjs` and `t-ageclamp.mjs`. Run each with `node <file>`. The scratchpad is temporary.

## Gate

`node scripts/check.mjs --require-browser` at 77601b9: **21 passed, 0 failed, 0 skipped**, exit 0. The e2e smoke run in Chrome took 94 s. The tsc and vite build gates each finish in about 0.2 s. I reran both by hand to rule out a stale cache: tsc exited 0, and vite rebuilt `dist/` with only the known chunk-size warning.

## Findings, by severity

No High findings.

### 1. Medium: the open Build forms keep a host *index* across edits, so they silently do nothing or target a different body
- **Where:** `BodyForm` keeps the learner's host choice as an index (`hostPick`, Builder.tsx:370-371, set at :472). `CompanionForm` does the same with `host` (Builder.tsx:291-293, set at :331). The forms are not keyed to the system (Builder.tsx:610-617). They only close after an add or a placement (App.tsx:232-239). A removal, mass edit, star age, Reset, preset load, experiment or Library load leaves them open with the old index. When the index is out of range, `submit` returns without a word (`if (!option || !hostBody || !p.gate.editable) return;`, Builder.tsx:301 and :399).
- **Reproduction (`pw-host.mjs`, Inner System):**
  - A. Open "Add a planet, moon or small body…", set Orbits to Mars (index 4), then remove Mercury with the Remove panel. The form stays open, and the select now *displays* "Sun (star)" because the browser falls back to the first option. Clicking "Add … and restart" sends no command, announces nothing and shows no field error.
  - B. Same steps with Earth (index 3). The select switches to Mars. Submitting sends `addBody host=3` (Mars) with orbit 4.49e8 m (0.003 au, the planet-host default), and the app announces "Super-Earth 1 added". The learner picked Earth.
- **Fix:** store the host by name, as STATE-M1c #3 did for placements. Resolve it to an index at render and again at submit. If the name is gone, show an error at the field ("Earth is no longer in the system. Choose another host.") instead of returning silently. Alternatively, close the build form on any completed edit or load. Add an e2e test for case A.

### 2. Medium: autosave stops without notice once the recipe cannot be built, for example after 64 edits, so "Last session" silently falls behind
- **Where:** the autosave effect returns when `current()` fails (Library.tsx:197-198: `if (!scenario.ok) return;`). `current()` fails above `MAX_EDITS` (Library.tsx:166-170), or whenever `recipeFromHistory` rejects the log. The reason is shown only if the learner clicks Save or Export (Library.tsx:447-450, 459-462). The merge case has a persistent notice (Library.tsx:579-583). This case has none.
- **Reproduction (`pw-autosave.mjs`, part 2):** store a 64-edit recipe and Load it. The autosave then holds 64 edits. Remove Mercury, which is edit 65 and accepted by the engine. The autosave still holds the 64-edit run, with Mercury present. The page shows no notice, and the Library status still reads "Loaded “Sixty-four”…". A reload followed by "Restore last session" would quietly bring back a different system. That goes against "Fail visibly on invalid state" (AGENTS.md).
- **Fix:** when autosave is skipped because the recipe is invalid, show the reason persistently in the Library, like `mergedWhy`: "Autosave is off: <reason>". Clear it on the next successful autosave. Optionally say it once through the live region when it first happens.

### 3. Low: a merge's star-age clamp is lost when the tick makes further `lab_step` calls (contract drift, worker-v1.5)
- **Where:** `lab_step` resets `age_outcome` on every call (lab.rs:1288). The worker loops several step calls per tick, but reads `current.ageClamped()` only once, after the loop (worker.ts:274-277). The comment there says "max code over the call", but the value comes from the last call only. worker-v1.5 says `ageClamped` rides on the `merged` event after a step.
- **Reproduction (`t-ageclamp.mjs`):** Empty space, two Sun-like stars 2e10 m apart, and a third star far away. Age Star 1 to 0.9 of its main-sequence lifetime, then Play. At 1 yr/s the merging tick ends with the merging call, and `merged` carries `ageClamped: "clamped"`. At 10, 100 and 1000 yr/s the same merge is followed by 1, 10 and 18 further step calls in that tick. The engine returned clamp code 1 right after the merging call, yet `merged` has no `ageClamped`, so the learner never hears that the merged star's age was shortened. The snapshot's age value is still correct.
- **Fix:** in the tick loop, keep `clamp = max(clamp, lab_star_age_clamped())` after each `current.step` call, and post that value. Add the 3-body case at a high rate to worker-unit or state-fixes.

### 4. Low: an autosave this build cannot read is overwritten by the first edit, without warning
- **Where:** at startup, an unreadable autosave only sets the status text (Library.tsx:138-141). The next accepted edit then writes over it (Library.tsx:192-201). Manual saves that fail validation are kept and listed as unreadable (store.ts:174-179, scenario-v1 "One bad row never hides the others"). The autosave slot gets no such protection.
- **Reproduction (`pw-autosave.mjs`, part 1):** seed the slot with a version 3 recipe, as a newer Space Lab would write it. The status reads "The autosaved scenario cannot be opened. This scenario was saved by a newer version of Space Lab (scenario version 3). Update Space Lab to open it." After one removal, the slot holds `{ version: 2, name: "Last session", edits: [removeBody Venus] }`. The newer session is gone. This bites anyone who opens an older build, or another branch preview, on the same origin. That goes against "Preserve user work".
- **Fix:** when the autosave slot is unreadable, hold autosave until the user dismisses the message, or move the unreadable row to a manual key first, so it appears under "Unreadable save N" and can be deleted deliberately. At least say in the status that the next change replaces it.

## Checked, not a finding
- **Worker protocol:**
  - Edits are refused while running ("Pause before editing.").
  - A halted run accepts edits, and a successful edit clears the halt.
  - `edit` is posted before its t = 0 snapshot.
  - Pause sends one paused snapshot.
  - A repeated `init` re-announces the current state.
  - A trap becomes `halted`/`load`, and Retry reloads.
  - Play while not runnable is refused with the v1.3 sentence.
  - Merges are posted before their snapshot.
  - Overlays follow v1.4: HZ only for finite edges, Roche only for non-stellar satellites, Lagrange for ratios up to 0.1, at most 8 pairs ordered by secondary mass, NaN entries dropped.
  - v1.7 pacing: a 25 ms tick budget, retry one rung lower on ENCOUNTER with a 10 s hold, `achievedDaysPerS` null while paused and for the first 0.5 s, h reset by every edit.
- **Snapshot validation (abi.ts `isValidSnapshot`):** unknown kind, provenance and end-state codes fail as `undefined`. Host indices are checked against n before overlays use them. `stepS` and `elapsedS` are checked.
- **Parser against engine rules:**
  - Builder naming, with removed names reused.
  - The black-hole suffix added once, with clashes refused.
  - A replaced Sun becomes a builder star, so it can take setState under presets 0 and 2 and host a companion.
  - The Sun is identified by index 0 in `remove_body`, which the parser tracks by name through renames.
  - Nova appears only once, and never under Empty space.
  - At most 16 bodies.
  - Unknown keys, getters, holes and `__proto__` are rejected. The size cap is checked before parsing.
  - I found no UI-producible sequence that the engine accepts and the parser refuses.
- **IndexedDB:** writes resolve on commit, and a quota abort becomes `failed`. A newer database version gives a readable message. Open, block and error paths settle once. Each operation closes its connection. Rows with string keys are skipped in `list`.
- **Client:** construction failure, `error` and `messageerror` settle every pending edit with `load`. Events from a failed instance are ignored. Retry replaces the worker.
- **relativity-ui-v1:** `engine.ts` exports the contracted `RelEngine` shape and `createRelEngine`, and rejects with readable sentences after a worker failure or `dispose`.
