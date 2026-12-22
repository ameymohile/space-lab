# TASK-0062 Panel render cost, page scroll, focus after experiments
Assigned. Owner: Claude "uiperf". Branch task/0062-ui-perf, worktree .tools/0062-ui-perf, base 76007ca.
**Allowed:** apps/web/src/App.tsx, apps/web/src/ui/** except LabsNav.tsx, styles.css, tests/e2e/** (new tests plus fixes), docs/PERFORMANCE.md (append a section), this file. Not scene/ or main.tsx (TASK-0063).
## Items
1. TASK-0051 found that React updating the panels costs more per snapshot than the plate draw. Profile it (the React profiler is not available in production, so use CDP and performance marks around renders, or a dev build). Cut the work: memoise the components that do not depend on the moving snapshot (Learn, Library, Build forms, Experiments, Sound, Compare when closed), split snapshot-dependent readouts into small leaf components, and avoid new object and array identities per snapshot in App. Measure main-thread ms per second of play before and after with tests/e2e/perf.mjs (it has 2x variance: use the median of at least 5 runs) and record the result in PERFORMANCE.md.
2. TASK-0061 noticed the document itself scrolls (scrollHeight 4687 at 1440×900). Decide whether that is intended (it is fine at narrow widths, where the panels stack) or a layout bug at wide widths (the inspector should scroll internally). Fix it if it is a bug, without breaking N8, N9 or hci-ui.
3. Focus after an experiment that cancelled a placement goes to the placement trigger. It should go to the experiment's result heading, and the cancellation stays in the announcement.
## Acceptance
- [ ] Before and after numbers (medians); all existing e2e pass; a new e2e for item 3.
- [ ] `node scripts/check.mjs --require-browser` passes.
