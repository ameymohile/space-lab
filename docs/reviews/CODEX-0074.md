Reviewer: Claude, covering Codex

# TASK-0074 review (TASK-0078): undo and redo

**Verdict: approve with follow-ups.** No High findings. The recipe stays correct through undo, redo, undo to zero, a refused redo and the end of the redo stack. The redo stack is dropped by a new edit and by Reset, and by code reading also by Retry. Autosave follows each undo and redo, and a failed undo keeps the STATE-M1c #4 hold. Every TASK-0069/0072 hold rule still applies, and the `runLoad` refactor does not change library-load behaviour. One Medium: Undo turns off once a run has more than 65 changes, so the learner cannot undo back under the limit. Four Lows: two activations in one task interleave two replays and corrupt the run; Undo started while Play is still pending is refused and drops the redo stack; focus falls to the page when an undo removes the focused control; and a failed undo or redo is reported only to screen readers.

Claude reviewed commit `bf023a5` on `review/0078-codex-undo` (base `ce6d8f9`), covering for Codex. No product or test files were changed.

## Method

- Built root `dist/` with `vite build` at the worktree root and served it with `vite preview`, as `tests/e2e/smoke.mjs` does. Used `lab.wasm` from `apps/web/public`.
- Drove installed Chrome headless through playwright-core, with a fresh context per case. Used the same Worker instrumentation as `tests/e2e/undo.mjs`: `__sent` records the commands, and `__deliver` injects a worker event (a merge or a fatal `halted`). One addition, `__mangle`, rewrites an outgoing command; giving a `removeBody` index 99 makes the worker refuse that step for real.
- Probe scripts p1–p8 and their harness are in the session scratchpad (`undorev/`). Each finding below gives the steps to rerun it.
- `node tests/e2e/smoke.mjs --require-browser` on this checkout: 178 PASS, "e2e smoke: PASS", including all six undo steps.

## Confirmed

| Item | Verdict | Evidence |
|---|---|---|
| Undo, redo, undo to zero | Correct | Remove Mercury, remove Venus, add Nova; undo twice; redo twice. Each undo sends `loadPreset` plus the remaining edits, and each redo sends one edit. The bodies and the IndexedDB autosave match the recipe after every step (p2, p3, p6). Undoing the last edit leaves the bare preset, Undo says "Nothing to undo…", and autosave stores `{preset 0, edits []}` (p3 D). |
| Rev bookkeeping | Correct | `nextRecipe` adds 1 to rev for each confirmed `loadPreset` and each recorded edit. That matches `rev0 + outcome.steps` (undo) and `rev0 + 1` (redo), and the stack survives a chain of undos and redos. Edits with no record (`withRecord` with an unresolved host) do not move rev. That path is not reachable from undo or redo, because their names come from the recipe. |
| Redo after a refused edit | Kept | A client-side refusal (Nova at 1e-7 AU) and a worker refusal (mangled redo `removeBody`, "Could not redo… The run is unchanged.") both keep "Redo remove Venus". The next real Redo applies it (p4 I, p6). |
| Redo stack invalidation | Correct | A new edit and Reset ("Reset and restart") drop the stack (smoke, p7). Retry sets rev to 0 (`useSim.ts:346`), which also drops it. In p3 E the failed undo had already cleared the stack, so that probe does not separately show Retry dropping it. |
| Autosave: undo and redo write when they should | Yes | The autosave effect skips while `replaying` and saves once the undo replay ends. Redo writes like any edit. The slot was checked after every step (smoke, p3). |
| Autosave: failed undo keeps the hold | Yes | The second replay step of the undo was refused. The run kept 2 of 3 steps, and the announcement says "Autosave is paused until your next change." The slot still held the pre-undo recipe `removeBody Mercury, removeBody Venus, addPlanet`. The next successful undo wrote its own recipe (p3 D). |
| Autosave: other holds | Unchanged | Undo and redo only move `recipe.rev`. Writes still need `checkedStore === store` (0069 H1), and the startup hold (L1), the `"failed"` → rev hold and the rev-0 Retry reset are all untouched. While the run is merged, undo and redo are off and autosave skips. In the Redo-versus-merge race (TASK-0074 open issue), the slot stayed `removeBody Mercury` (p8). |
| Engine failure mid-undo, then Retry | Correct | The fatal `halted` was injected in the same task as the Undo click. Pending edits settle as ABORTED, the announcement ends "The previous run is unchanged.", the progress bar is gone and both buttons show the engine-stopped reason. The slot was unchanged before and after Retry. After Retry, Undo and Redo are empty and the next edit saves normally (p3 E). |
| Undo while running | Correct | `pause` reaches the worker before `loadPreset` (p2 A: `play, pause, loadPreset`). A merge injected between the click and the pause is cleared by the replay's `loadPreset`: no merge mark afterwards, and Undo and Redo are available (p4 H). |
| Undo during a library load | Blocked | Ctrl+Z during "Loading “Thirty”: step 1 of 31" says "Can't undo. A saved scenario is loading…". The load then sends exactly `loadPreset` plus 30 edits (p5). Ctrl+Z while the load's confirm dialog is open is ignored. |
| `runLoad` refactor | No behaviour change | `setOffer`, `beforeLoad`, the announcement and `setProgress` still run in one synchronous block, so the same batch renders. `replayOps(depsRef.current.sim)` reads the same fields as the old inline object, at the same moment. Cancellation (`() => !live.current`), the null return on unmount and the `"failed"` hold are the same, and the hold is still set before the failure announcement. Progress text is unchanged for loads (p5: every step "Loading “Thirty”: step k of 31"). The library e2e steps pass. |
| Shortcut scoping | Correct | Ctrl+Z is ignored in text fields, in an open dialog and on another route (`#/galaxies` sent no lab command, p7). Key repeat is ignored. Two real key presses in a row start one undo; the second is refused as busy (p2 B3). |
| aria-disabled, reasons | Correct | The buttons stay focusable and show their reason as visible text, also linked by `aria-describedby`. Activating an unavailable button announces "Can't undo. <reason>". axe finds no serious or critical violations (smoke). |

Observation, not a finding: after a library load, Undo offers the loaded scenario's own edits ("Undo remove Mars" right after loading a one-edit scenario, p8). That agrees with the contract (the log starts at the preset load the replay sends), but "Nothing to undo since the last reset or system load" may read as if a library load were a boundary.

## Findings

### Medium

**M1. Undo turns off when a run has more than 65 changes, so the learner can't undo back under the limit.**
`Undo.tsx:88–114` validates the shorter recipe with `recipeFromHistory`. That runs `parseScenario`, which rejects more than `MAX_EDITS = 64` edits. With 66 or more changes the target has 65 or more, so `target.ok` is false and Undo shows "Undo is off: A scenario can hold at most 64 edits." This is exactly when autosave and Save are also off and tell the learner to Reset, so undoing a few changes would be the natural way back. Replay itself (`replay.ts`) has no edit limit.
- Repro (p1): import and load a scenario of 64 `setMass` edits on Venus, then remove Mercury (65 changes: Undo is available, "Undo remove Mercury"), then remove Mars (66 changes). Result: `aria-disabled="true"`, reason "Undo is off: A scenario can hold at most 64 edits.", and the click is refused.
- Fix: build the undo target without the scenario cap, for example a `recipeFromHistory` option, or derive the preset and edits directly as `recipeFromHistory` does and skip `requireScenario`'s count check, still validating each edit. Keep the 64 cap for Save, Export and autosave only. Add an e2e step: 66 changes, Undo twice, and autosave comes back on at 64.

### Low

**L1. Two activations in one task start two interleaved replays and corrupt the run.**
`onUndo` and `onRedo` gate on `latest.current`, which is refreshed only on render. React 19 flushes the `setWorking("undo")` render in a microtask, so a second activation in the same task passes the gate. Both replays then send `loadPreset` and their edits interleaved. Names resolve against snapshots from the other replay, so the wrong bodies are removed.
- Repro (p2 B, B2): remove Mercury, remove Venus, add Nova, then `page.evaluate(() => { u.click(); u.click(); })`, or two synthetic Ctrl+Z keydowns in one task. Sent: `loadPreset, loadPreset, removeBody, removeBody, removeBody`. Bodies: `Sun, Mars`, so Earth is gone and no edit removed it. The live region says "Undid: add Nova… with 2 changes. Autosave is off: Edit 4 names "Venus", which is not in the system then." The run no longer matches the learner's recipe, and Undo offers "Undo remove Venus".
- Reachability: separate real key presses or clicks are separate tasks, and the second is refused (p2 B3). Only scripted or synthetic events in one task trigger it, hence Low. The fix is two lines and the failure is silent, so fix it with M1.
- Fix: a synchronous `workingRef` set in `onUndo`/`onRedo` before anything else and cleared next to `setWorking(null)`, checked together with `latest.current`.

**L2. Undo started while Play is pending is refused by the worker and drops the redo stack.**
`blocked` (App.tsx:409–416) does not include `transport !== null`, although `canEdit` does. While Play is pending, the phase is still `paused`, so `onUndo` does not pause. The worker starts running, then refuses `loadPreset` with "Pause before editing." The run is left running, and the failure branch calls `setRedo(null)` even though nothing changed (`applied === 0`). It also sets the `"failed"` hold, which is harmless here because rev did not move.
- Repro (p2 A2): remove Mercury, add Nova, Undo (Redo shows "Redo add Nova"), then in one task click Play and Undo. Sent `play, loadPreset`. Live: "Could not undo remove Mercury. Stopped at step 1 of 1. Pause before editing. The previous run is unchanged." The Pause button is shown (running), and Redo shows "Nothing to redo." With Play and Undo in separate tasks it works (p2 A: `play, pause, loadPreset`), so the window is the worker's round trip.
- Fix: pause when `transport === "play"` as well as when the phase is `running`, or block with "Applying the previous change…" while `transport !== null`. In both undo and redo failure branches, keep the redo stack when `outcome.applied === 0`, because the log did not change.

**L3. Focus falls to the page when an undo removes the focused control.**
`focusBack` (Undo.tsx:72–80) restores focus only if the element is still connected. If a shortcut undoes the edit that added the focused body, its radio unmounts and focus stays on `<body>`. A keyboard or screen-reader user has to find their place again. The design asks that focus stay on the control that had it.
- Repro (p3 C): add Nova, focus the `#body-Nova` radio, press Ctrl+Z. `document.activeElement` is BODY after "Undid: add Nova".
- Fix: if `back` is disconnected, focus a stable fallback, such as the checked body radio in the picker (the App's remove flow already chooses a neighbour) or `#undo-button`.

**L4. A failed undo or redo is reported only to screen readers.**
The failure messages (Undo.tsx:151–153, 185) go through `sim.announce` only, which writes to the `.sr-only` live region. A failed undo can leave a partial run with autosave paused, and nothing on screen says so. A failed library load, by contrast, shows its error in the visible library status. AGENTS.md: "Fail visibly on invalid state."
- Repro (p6): mangle the redo's `removeBody`, then click Redo. The only element containing "Could not redo" is `P.sr-only`. Same for a failed undo ("Could not undo", `P.sr-only` only).
- Reachability: with a deterministic engine, the undo prefix and the redo edit both succeeded before, so this needs an engine fault, hence Low.
- Fix: show the last undo or redo failure as visible error text in the undo bar (or route it through the library status as `runLoad` does), and clear it on the next successful change.

## Not changed

No product or test code. The only file added is this review.

Status (TASK-0079, 2026-12-22): M1, L1, L2, L3, L4 and the wording observation fixed by the TASK-0074 agent; each has an e2e step in tests/e2e/undo.mjs shown to fail with its fix reverted. Details in docs/tasks/TASK-0079-undo-followups.md.
