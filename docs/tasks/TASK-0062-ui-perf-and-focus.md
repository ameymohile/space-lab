# TASK-0062 Panel render cost, page scroll, focus after experiments
Done, awaiting integration and review. Owner: Claude "uiperf". Branch task/0062-ui-perf, worktree .tools/0062-ui-perf, base 76007ca, with task/0001-lab (b3bb1fc) merged in for the review findings.
**Allowed:** apps/web/src/App.tsx, apps/web/src/ui/** except LabsNav.tsx, styles.css, tests/e2e/** (new tests plus fixes), docs/PERFORMANCE.md (append a section), this file. Not scene/ or main.tsx (TASK-0063).
## Items
1. TASK-0051 found that React updating the panels costs more per snapshot than the plate draw. Profile it (the React profiler is not available in production, so use CDP and performance marks around renders, or a dev build). Cut the work: memoise the components that do not depend on the moving snapshot (Learn, Library, Build forms, Experiments, Sound, Compare when closed), split snapshot-dependent readouts into small leaf components, and avoid new object and array identities per snapshot in App. Measure main-thread ms per second of play before and after with tests/e2e/perf.mjs (it has 2x variance: use the median of at least 5 runs) and record the result in PERFORMANCE.md.
2. TASK-0061 noticed the document itself scrolls (scrollHeight 4687 at 1440×900). Decide whether that is intended (it is fine at narrow widths, where the panels stack) or a layout bug at wide widths (the inspector should scroll internally). Fix it if it is a bug, without breaking N8, N9 or hci-ui.
3. Focus after an experiment that cancelled a placement goes to the placement trigger. It should go to the experiment's result heading, and the cancellation stays in the announcement.
4. (Scope addition from the orchestrator.) CODEX-APP-M1c #1, #2 and #4, with a test for each.
## Acceptance
- [x] Before and after numbers (medians); all existing e2e pass; a new e2e for item 3.
- [x] `node scripts/check.mjs --require-browser` passes.

## Result
1. **Render cost.** Main thread during play (16 bodies, all overlays, 60 d/s, 1440×900), median of 5 alternating runs per build: **146.3 → 88.7 ms/s**, with script 90.9 → 47.8 and layout 16.0 → 10.5. Frame pacing was already at 60 fps with no long tasks, and that is unchanged. Details and method are in docs/PERFORMANCE.md "Panel render cost". The main cause: React 19 re-applies `name` and `type` on every `<input>` it re-renders, and each snapshot re-rendered about 45 inputs, which then costs a forced layout in the plate. The fix:
   - a snapshot context (`ui/snapshotContext.ts`) read only by the live leaves (`Observations`, `SoundFeed`);
   - memoised panels with stable props (Experiments and cards through a stable `getSim`, Sound, Learn, Tour, LabsNav, `RateOptions`, `BodyPicker`, `SizeAndGuides`, `PresetField`, `SectionIndex`, `Tag`, `Sci`);
   - Compare builds its table only when open;
   - `StableInput` in Library and the Nova form;
   - in App: a memoised gate, a stable `select`, and dialogs that read the day count only while open.

   Experiments now takes `getSim` and a gate without `days`, and `onBusy(busy, focus?)`. `tests/e2e/perf.mjs` was fixed for the TASK-0047 rate label.
2. **Page scroll.** At wide widths this was a bug. The `.sr-only` spans (absolute) inside the unpositioned scrolling inspector were placed against the page, below its scrolled content. `.inspector { position: relative }` brings the document to 900 px at 1440×900. The page still scrolls at wide widths only when the stage cannot fit (the plate's 320 px minimum, for example 1024×768), which is intended. Narrow layouts are unchanged (one flow). N8, N9 and hci-ui pass.
3. **Focus after an experiment.** When an experiment ends, it reports where it put focus (`onBusy(false, id)`: the result heading, or the Run button after a failure). App's placement-ended effect uses that id instead of the placement trigger, and still adds "Placement of … cancelled because the system changed." to the announcement. Repro: the rogue-planet experiment, because it loads the Inner System, where the trigger stays enabled. With an epoch preset the trigger is disabled, which hid the bug.
4. **CODEX-APP-M1c.**
   - #1: BodyForm and CompanionForm keep the host by name. It is resolved against the bodies shown at render and again at submit or place. A host that is gone appears in the select as "<name> (no longer in the system)" (a disabled option, so the select never shows another body). The field shows "<name> is no longer in the system. Choose another host." with aria-invalid. Submit and Place announce "Not applied. …" and focus the field, and nothing is sent.
   - #2: if the run cannot be a scenario (over 64 changes, or a recipe the parser refuses), autosave shows a persistent Library notice, "Autosave is off: <reason>". It is said once with the edit's announcement and cleared by the next successful autosave. The merge notice keeps priority.
   - #4: autosave is **held** while the slot holds a save this build cannot open. The Library says so, with a "Let autosave replace it" button, and the next change after that writes over the slot. I chose this over moving the row to a numbered key because moving it needs a new store operation in `persistence/store.ts`, which is outside this task's files and part of the scenario-v1 store contract. Holding keeps the newer save byte for byte, adds no second copy for the learner to clean up, and leaves the decision with the learner, which is how the restore banner's dismiss already works.
- **Tests.** `tests/e2e/ui-perf.mjs` (3 steps): no input re-render during play, no page scroll at 1440×900 with N8's jump still in view, and focus on the result after a cancelling experiment. `tests/e2e/review-app-fixes.mjs` (5 steps): the host kept across a removal, a removed host refused at the field (form and Place), a removed companion host refused, a newer autosave kept until allowed, and the notice past 64 changes. All 8 fail on base 76007ca and pass now. Both files are wired into smoke.mjs.
- **Gate.** `node scripts/check.mjs --require-browser`: 21 passed, 0 failed, 0 skipped (e2e smoke in Chrome took 102 s).
- **Open.**
  - `scene/Viewport` overlay checkboxes still re-render with every snapshot (2,200 mutation records in 8 s); that belongs to TASK-0063.
  - The Build forms, mass editor and star-age inputs re-render while open during a run (closed by default).
  - Learn's comparator relies on bodyEntry reading only name, kind, stellarProvenance and teffK. A change to bodyEntry must update `sameEntry`.
  - No screen-reader run of the new notices.
