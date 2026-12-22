# TASK-0093 review: TASK-0085 undo groups and TASK-0082 Kerr image view

Claude Code reviewed `dd1efc7` on `review/0093-review-undo-kerrimg`. That commit contains TASK-0085 (`18afdda`), TASK-0082 (`04223b6`, merged in `cec8f04`), the contract clarification `56dc8a6` and the integration commit `c276492`. No product or test file changed. Scratch scripts are in `/private/tmp/claude-501/s/519490341426/scratchpad/0093/`.

## Verdicts

- **TASK-0085 undo groups: approve.** Grouping, regrouping after a replay, the `before` chain and the Ctrl+Z confirm flow held under every sequence traced and tested. Autosave cannot write or skip a save because of grouping. No High or Medium findings. Three Lows.
- **TASK-0082 Kerr image view: approve with follow-ups.** The pixel grid, field order, NaN handling, validation, supersede and reduced motion match the contract and the real `kerr_ray`. One Medium: the text alternative makes claims the pixels contradict (M1). One Medium-adjacent Low on the shared `ExactField` (L4). Two more Lows.

## Method

- Built `dist/` at the worktree root with `../../node_modules/.bin/vite build` and served it with `vite preview`, as `tests/e2e/smoke.mjs` does. Drove installed Chrome headless with playwright-core. `apps/web/public/lab.wasm` (08:41) exports `kerr_ray`, so every image check used the real export, not the mock.
- `suites.mjs` imports `runKerrTests` and `runUndoTests` from `tests/e2e/` and runs them against that build: **34 passed, 0 failed**. All 20 Kerr steps passed (the image steps logged "use lab.wasm's kerr_ray"), and so did all 15 undo steps.
- `node tests/e2e/relativity-unit.mjs`: **25 of 25 pass**, using lab.wasm's `kerr_ray`.
- Node probes with `tests/e2e/ts-hooks.mjs` (`kimg.mjs`, `grid.mjs`, `supersede.mjs`, `second.mjs`) call `worker.ts` (`checkKerrImage`, `traceKerrImage`, `createRelRuntime`, `kerrView`) and `kerrRenderer.ts` directly with the real lab.wasm. Chrome probes are in `probe.mjs` (`m6`, `stellar`).

## Confirmed: TASK-0085

| Item | Verdict | Evidence |
|---|---|---|
| Placement is one step | OK | `App.tsx:639` wraps `placeBody` in `sim.asOneStep`. `placeBody` (`builderFlow.ts:113`) awaits `addBody`, then starts `setState` straight from the continuation. No task boundary falls between them, and `building` (set by `runPlaced`) blocks Undo (`App.tsx:413`), library loads (`canLoad`) and every gated editor while the token is live. The e2e step sends `loadPreset,addStar` for one undo and `addBody,setState` for one redo. |
| Step ids cannot merge across actions | OK | Ids come from the monotonic `stepSeq`. `regroup` restores older, smaller ids, and every later edit gets a larger one, so two separate actions never end up with equal adjacent ids. |
| Regroup after a replay | OK | `onUndo` regroups at `rev0 + outcome.steps` on success, or `rev0 + applied` with `applied − 1` steps after a partial failure. The reducer refuses if `rev` or the history length differs (`useSim.ts:536`). Every replay step moves `rev` by exactly 1: the `loadPreset`, then one per recorded edit (`replay.ts:158–196`). `applied === 0` changes nothing and keeps the redo stack. |
| `before` chain | OK | `nextRecipe` stores the replaced log, with its own steps, merged flag and `before`. The replay's own `loadPreset` makes a temporary `before`, which `regroup` overwrites with `undone.before`. The "same preset, empty log" rule keeps the older record, so it never stores a record with nothing in it. Edits, then Reset, then a system change undo back step by step (e2e step "Reset and a change of starting system…"). |
| Undo into a merged run | OK | Refused with the reason when `prior.merged` is set (`Undo.tsx:70`). A merge during a redo leaves the log merged, and Undo then turns off with the reason. |
| Redo of a boundary | OK | `reset(true)` / `loadPreset(…, true)` inside `asOneStep`. Each moves `rev` by 1, which matches `rev0 + moved`. |
| Double activation | OK | `inFlight` is set synchronously. Button plus shortcut in one task starts one replay (CODEX-0074 L1 step passes). |
| Engine failure mid-replay or mid-redo | OK | Pending edits settle with `ABORTED` (`useSim.ts:600`). The failure text is kept at `rev0 + applied`, and Retry's `ready` resets the recipe (`useSim.ts:392`), which drops `before` and the stale failure. |
| Autosave | OK | The autosave effect depends on `recipe.rev`, `recipe.merged` and `replaying` only (`Library.tsx:288`). `regroup` changes neither `rev` nor `merged`, so it neither writes nor suppresses a save. Steps and `before` never reach `current()`, so the saved recipe is still plain scenario-v2 (the e2e steps read IndexedDB). After a failed undo replay, `autosaveHeld = "failed"` skips exactly the failed revision, as before. |
| M6 confirm scoping | OK | The question is armed only when no reason blocks the action, nothing is in flight and `elapsedS > 0`, and only for the same kind and revision (`sameAsk`). Another key (modifiers excepted) or a pointer press withdraws it. Key repeat never confirms (`e.repeat` returns after the withdrawal check, which skips the undo key itself). Text fields, open dialogs and other routes are excluded before arming. There is no timeout (WCAG 2.2.1). |
| L1–L3 | OK | e2e step passes: Redo's x stays constant, keys show in `<kbd>`, and a fresh bar is one line. |

## Confirmed: TASK-0082

| Item | Verdict | Evidence |
|---|---|---|
| Pixel grid = contract | OK | `grid.mjs`: for sizes 32 and 33 at a* 0.7, i 1.2 rad, disk 4–20 GM/c², all 8,452 floats equal `Math.fround` of a direct `kerr_ray` call. Calls use cell centres α = −fov + (col+½)·2fov/size and β = fov − (row+½)·2fov/size, row-major from the top-left. Each pixel holds outcome, then (θ∞, φ∞) or (r, g), then crossings. Unused values and NaN-outcome pixels are all NaN. |
| One trace per pixel | OK | Fields are read 0, then 1–2 or 3–4, then 5, consecutively (`worker.ts:425–437`). The unit test checks this. |
| Validation vs contract | OK (stricter) | `grid.mjs` probes: spin 0.999, i 2 rad, size 64.5, size 513, fov 1001 GM/c², NaN `diskInM` with no disk, `diskOutM` = ∞, −1, NaN gm and fov 0 are all rejected with a sentence. A disk edge in the photon-orbit gap is accepted, as the clarification says. Spin ≤ 0.998 and i ≤ π/2 are page limits, stricter than the export's [0, 1) and [0, π]. They are recorded in the relativity-ui-v1 note, not in kerr-image-v1 (see L6). |
| Supersede | OK | `newestImage` is checked once per row. Row slices yield every 12 ms. The unit test answers a landmarks request mid-trace. A request that arrives after the last yield waits for the trace to finish, and the view drops the stale result (`live`). |
| Reduced motion | OK | No preview under `prefers-reduced-motion` (e2e step: no 64² frame). There is no CSS animation or transition in the image block (`relativity.css:507`). |
| Brighter side vs pixels | OK | `kimg.mjs`: the left side (α < 0) is brighter in every case run (a* 0–0.998, i 10°–90°). This matches the approaching side in Kerr.tsx's "the left side comes towards you" and the shadow's flattened left edge. |
| Overlay | OK | The polygon is drawn in the same ±12 GM/c² frame with β flipped. In the screenshot (`kerr-image.png`) the dashed outline spans α −2.95 to 6.8 GM/c², and `kerr_shadow` gives −2.91 to 6.77. |
| c276492 | OK | `kerr_ray` is optional in `asKerrExports`. The "strip" e2e step shows the notice, and nothing else fails. |
| HCI-0080 on other pages | Partly | `ExactField` is used through `LogField` on Stellar, Galaxy and Wormhole as well as on Relativity. Rounding parents (galaxy inclination, `Math.round`) still settle on blur. One stale-error path was found on Stellar (L4). |

## Findings

### High
None.

### Medium

**M1 (TASK-0082). The text alternative contradicts the pixels when the disk is on.** `describeKerrImage` (`kerrRenderer.ts:185`) makes three claims that the real `kerr_ray` output refutes. Reproduce with `SIZE=128 CASES='[[0.9,75,true],[0.5,20,true],[0.998,10,true],[0.9,30,true]]' node kimg.mjs` and `node second.mjs`:
1. **"blueshifted" when nothing is.** a* 0.5, i 20°: "there its gas comes towards you, so its light is blueshifted (g up to 0.964)". a* 0.998, i 10°: "(g up to 0.935)". g < 1 is a redshift. The approaching side is only *less* redshifted.
2. **"The black shadow" is not the shadow.** With the disk on, the captured pixels are the region inside the disk's lensed images, not the region inside the critical curve, and the text reports their extent as the shadow. Examples, with the `kerr_shadow` extent in brackets: a* 0.9, i 75°: 7.69 × 5.25 GM/c² [9.68 × 10.36]. a* 0.998, i 10°: 4.69 × 4.5 [9.64 × 9.69]. a* 0.9, i 30°: "centre 0.188 GM/c² to the right. It reaches only 3.19 GM/c² on the left, where light orbits with the spin" [left edge 3.86]. The spin-flattening sentence is derived from that occluded region. The qualifier "where the disk does not cover it" does not tell a non-visual reader that the black area is half the size of the outline drawn next to it. The legend says the same ("Black: the shadow").
3. **"thin bright rings hugging the shadow."** At a* 0.9, i 75° (the image in the TASK-0082 screenshot), 1,003 of 16,384 pixels have crossings ≥ 1. They form a broad band, α −5.2 to 7.4 and β −8.7 to 3.3 GM/c² (35 (GM/c²)²): the dim lensed underside of the disk below and across the lower half of the outline. They are not thin, not bright, and not rings. See `kerr-image.png`.

The unit tests check wording on synthetic stats and the brighter side at i 60°, so none of these cases is covered.
Fix:
- Say "blueshifted" only when `hi.gMax > 1`, and otherwise "less redshifted (g up to …)".
- With the disk on, call the black region "the dark centre", say it is smaller than the shadow outline because rays inside the outline hit the disk's far side or underside first, and drop the shift/flattening sentences, or measure them only with the disk off.
- Describe crossings ≥ 1 pixels as "light that passed under or over the hole before reaching the disk (the disk's lensed underside)". Keep "thin ring" only when their area is small against the shadow.
- Change the legend to "Black: rays that fall into the hole".
- Add a unit case on the real export at a* 0.9, i 75° and a* 0.5, i 20°.

### Low

**L1 (TASK-0085). The armed question's "now day X" goes stale while the run keeps going.** Ctrl+Z on a running run arms the question but does not pause, so the visible and announced day count freezes. `node probe.mjs m6`: "now day 0.4" when armed, the same text 2.5 s later, while the run was at about day 2.9. Fix: pause on the first press (it does not discard anything), or omit the day count when `phase === "running"` ("Undo restarts this run at day 0 and discards the time run so far").

**L2 (TASK-0085). A standing question can outlive what it offers.** `confirm` is gated by revision and `elapsed` only. If a merge happens while it is armed (`merged` changes without a `rev` change), the bar still says "Press Ctrl+Z again, or choose Undo, to go ahead" under a disabled Undo with MERGED_UNDO. The second press then refuses. This follows from the code (`Undo.tsx:441`). It was not staged in Chrome because the merge needs `__deliver` timing. Fix: render `confirm` only when the matching reason (`undoReason`/`redoReason`) is null, and clear `armed` when it becomes non-null.

**L3 (TASK-0085). The Reset and Load dialogs still say the changes are discarded.** They read "Your changed masses, added planet and removed bodies are discarded" (`App.tsx:1026`, `:1053`), although Undo now brings them back (not the elapsed time, and not if the run had a collision). The dialogs are the moment a learner decides. Fix: add "Undo brings your changes back, at day 0." and refresh the stale list of edit kinds (builder edits are missing; that part predates this change).

**L4 (TASK-0082, HCI-0080 M5 on another page). A kept invalid draft can show a range that no longer applies.** `ExactField` replaces the draft only when `props.value` changes. On Life of a star at age 0, a limit change leaves the value at 0. `node probe.mjs stellar`:
1. At 1 M☉, type Age 20000 and leave the field: "Not applied, still 0. Use a value from 0 to 11,000."
2. Set the mass to 0.8 M☉. The draft and the same error stay, and the field stays `aria-invalid`.
3. Retype 20000: it is accepted with no error (slider "20,000 million years"). The kept error was false.

The same holds whenever a page changes `min`/`max` but not `value`. Fix: also reset the draft and error when `props.min` or `props.max` change while not editing, or re-validate the kept draft against the new range. Add a Stellar e2e check: the task file lists those pages as untested for M5.

**L5 (TASK-0082). A newer invalid image request cancels an older valid one.** `newestImage = req.id` is set before `checkKerrImage`. `node supersede.mjs`: id 2 (valid, 128²) rejects with SUPERSEDED after id 3 (size 7) rejects with the size error, so neither delivers an image. The view never sends invalid requests, so this is a contract-level edge only. Fix: move the assignment after validation, or note in kerr-image-v1 that any newer request supersedes.

**L6 (TASK-0082, contract text).** kerr-image-v1 "Worker message" still does not state the page limits the worker enforces (spin ≤ 0.998, i ≤ π/2) or the cell-centre rule. The rule sits under Clarifications and in relativity-ui-v1, the limits only in relativity-ui-v1. Fix: one sentence in "Worker message".

## Notes (no change needed)
- Status chatter: each slider change announces "Tracing 64 × 64 rays…" and then "Tracing 256 × 256 rays…" through `role="status"`. The L7 sr-only summary already debounces values. Consider making the status line silent (`aria-live="off"`) while a trace is under 1 s.
- After a failed trace, the previous image stays with its own aria-label, which names its parameters. That is honest, but the visible picture no longer matches the sliders.
- A refused `setState` in a redone placement leaves `addBody` as its own step. The task file documents this.
