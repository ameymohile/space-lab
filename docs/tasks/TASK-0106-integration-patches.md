# TASK-0106: apply cross-file patches left by 0101/0103/0105 and verify the merged batch
Base: fc2c2b8 (0101–0105 merged, not yet gated together). Sole writer: Claude "integrate". Branch task/0106-integration, worktree .tools/0106-integration.
Apply, each with its test, the exact patches recorded in:
- TASK-0105 task file: App.tsx L4 auto-pause note (+ its nav.mjs test).
- TASK-0103 task file: App.tsx onPlaceCircumbinary wiring (offer "Both stars (circumbinary)"; one Undo removes it) + a browser test.
- TASK-0101 open issues: Transport.tsx narrow selection line uses compareRow/row.reference (then delete Compare's old bodyRow/sunOf exports if unused); builderFlow massHint uses earthMassesText ("1 Earth mass"); App onSelectNova uses bodies.find(isNova) and stops passing earthKg/sunKg; education/fieldHelp.ts distanceFromSun help names the reference body generically (no "the Sun's pull" when it is another body) — text change only, keep science honest.
First run the full gate on the base to see whether the merge itself is green; fix any merge breakage (record it). Files: as the patches need (App.tsx, Transport.tsx, Compare.tsx, builderFlow.ts, education/fieldHelp.ts, tests). Failing-before tests. Full gate; one commit; no push.

## Outcome (Claude "integrate", 2026-12-22)
**Base gate (fc2c2b8 + task file, 7994951):** `node scripts/check.mjs --require-browser` 23 passed, 0 failed, 0 skipped. The merge of 0101–0105 is green on its own; no merge breakage to fix.

**Patches applied** (each with a test that failed on the base build first):
- **TASK-0105 L4 auto-pause note (App.tsx).** The recorded patch as written: `pausedAway` holds the recipe revision at which leaving for another lab paused a running run. Back on the solar lab, while still paused at that revision, a visible `<p class="hint">` reads "Paused while you were on another lab. Your run is kept; Play continues it." Play or any edit clears it. Test: the recorded `nav.mjs` step.
- **TASK-0103 circumbinary wiring (App.tsx).** `onPlaceCircumbinary` → `runPlaced(() => sim.asOneStep(() => placeCircumbinary(...)))`, so the body form offers "Both stars (circumbinary)" when there are exactly two stars, and addBody + setState is one undo step. Test: new `builder.mjs` step (Empty space, Sun-like star, 1 au Sun-like companion, Earth around both stars): option offered, default 4 au, announcement "Earth 1 placed on a circular orbit 4 au from the centre of mass of Star 1…", Undo label "Undo place Earth 1", one Undo removes Earth 1 and keeps Star 2.
- **TASK-0101 Transport selection line.** `SelectionSummary` uses `compareRow(bodies, bodies.indexOf(body))` and says "AU from {row.reference}" (e.g. "AU from Star 1", "AU from Sun (black hole)"). Compare's legacy `bodyRow`/`sunOf` are deleted (no other users). Test: `readout.mjs` H1 step reads the line's text content in the Star 1 + Earth 1 system.
- **TASK-0101 L5 massHint (builderFlow.ts).** `massHint` uses `earthMassesText`, so the default is "1 Earth mass". Test: `conic-unit.mjs` "massHint says “1 Earth mass”, plural otherwise".
- **TASK-0101 onSelectNova (App.tsx).** `bodies.find(isNova)`. App no longer computes or passes `earthKg`/`sunKg`. The now-unused optional props in Readout, Compare and NovaPanel (Editors.tsx), whose comments said they were kept only for App's call, are removed, and so is `catalogMass` in format.ts (no other users). Test: new `readout.mjs` step adds Nova, then delivers a staged snapshot (the M7 technique) with a Build body (originId 3) listed before Nova, and checks that "Select Nova" selects Nova. The engine's add rules prevent that order today, so the test has to stage it.
- **TASK-0101 fieldHelp `distanceFromSun`.** The text was "Doubling this distance cuts the Sun’s gravitational pull to a quarter." It is now "Doubling this distance cuts the pull of the body it is measured from to a quarter." That is still the inverse-square law for that one body's pull, and it no longer names the Sun when the row is "Distance from Star 1" (text only). Test: `education-unit.mjs` "distanceFromSun help names the reference body generically".

**Files:** apps/web/src/{App.tsx, education/fieldHelp.ts}, apps/web/src/ui/{Transport.tsx, Compare.tsx, builderFlow.ts, Readout.tsx, Editors.tsx, format.ts} (the last three are prop and helper deletions only), tests/e2e/{nav.mjs, builder.mjs, readout.mjs, conic-unit.mjs, education-unit.mjs, undo.mjs}, this file.

### Evidence
- Fail before (base dist from the base gate, new tests only):
  - nav L4: `waiting for getByText(/^Paused while you were on another lab\./)` timed out.
  - builder circumbinary: `no circumbinary host: Star 1 (star) | Star 2 (star)`.
  - readout H1: `selection line: Earth 1:29.785 km/s(simulated)`, with no distance because there is no body named Sun.
  - readout Select Nova: `waiting for locator('#body-heading').filter({ hasText: 'Nova' })` timed out (Earth 1 was selected).
  - conic-unit: `actual: '1 Earth masses', expected: '1 Earth mass'`.
  - education-unit: `actual: 'Doubling this distance cuts the Sun’s gravitational pull to a quarter.'`.
- Pass after, after a rebuild: readout 4/4, builder 11/11, nav 6/6, conic-unit 11/11, education-unit 8/8. The first after-run of the builder step failed on the test itself: the Undo button's text has a line break between "Undo" and "place". The test now normalizes whitespace, as undo.mjs does.
- **Flaky test found and fixed (undo.mjs, TASK-0105's step "the Library line drops “Loaded …”…").** The first full gate after the patches failed this step: `strict mode violation: getByRole('button', { name: 'Load Pair' }) resolved to 2 elements`. The step imports the same file twice, and every import adds a library row (`store.put` with a new id). So the second click raced the list refresh: it passed when the click came first and failed when the refresh did. It is unrelated to this task's source changes. A rerun of the unchanged gate passed 23/23, and the step passed 3 of 3 times on its own. Reproduced deterministically by waiting 1.5 s before the click (FAIL, same strict-mode error). The fix waits for both "Load Pair" rows, then loads the first; the rows are the same scenario. With the same 1.5 s delay the step now passes, and the whole undo suite passes.

### Gate
- Base (7994951): 23 passed, 0 failed, 0 skipped.
- After patches, before the undo.mjs fix: run 1 had 22 passed and 1 failed (the flaky step above); run 2 had 23 passed.
- Final (all changes): `node scripts/check.mjs --require-browser` 23 passed, 0 failed, 0 skipped (e2e smoke in Chrome 188 s). Biome warnings are the same as on the base: styles.css noDescendingSpecificity ×8, abi-wasm.mjs, age.mjs. None is in a file this task changed.

### Open
- TASK-0103 open issues 1–3 and 5 remain: preset-0 placement offset, the no-op undo step after a rollback, no S-type warning in the canvas preview, and the circumbinary `lab_derived` contract proposal. Until that contract lands, "Bodies you added" describes a circumbinary body by osculating values about one star, which is misleading.
- TASK-0102 open items remain: bars over the view at 1440×900, and the legend defaults to open.
- The Select Nova test stages the snapshot order, because the engine's add rules prevent a Build body before Nova today.
