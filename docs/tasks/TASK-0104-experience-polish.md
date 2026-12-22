# TASK-0104: experience pages polish (WALKTHROUGH-0100 M4, M5, M9, L1, L2, L3)
Base: 7104c69. Sole writer: Claude "polish". Branch task/0104-experience-polish, worktree .tools/0104-experience-polish.
- M4: What-if verdict and explanation are held back until the run covers a meaningful span (state the span per experiment) or the learner presses "Compare with my prediction".
- M5: galaxy collision: add a playback rate control (or automatic slow motion near pericentre) and a camera that tracks the centre of mass and widens with separation. Keyboard accessible, reduced-motion respected.
- M9: "Build this star in the Lab": make text match behaviour ("Back to the lab (your current run)") — do not wire prefill.
- L1: Kerr grammar "the same height as".
- L2: wormhole "Through the throat" — retitle honestly unless a fly-through is trivial.
- L3: nearby stars: the Sun label always wins label collision; Alpha Centauri A V magnitude: add only if sourced from the existing data provenance (record source in DATA_SOURCES.md); otherwise leave and note.
Files: apps/web/src/ui/Experiments.tsx, apps/web/src/galaxy/**, apps/web/src/stellar/StellarPage.tsx, apps/web/src/relativity/Kerr.tsx (text only), apps/web/src/wormhole/**, apps/web/src/stars/StarMap.tsx, apps/web/public/data/nearby-stars.json (one value at most, with provenance), docs/DATA_SOURCES.md, tests, this file. Read docs/reviews/WALKTHROUGH-0100.md. Failing-before tests. Full gate; one commit; no push.

## Outcome (Claude "polish", 2026-12-22)
- **M4** `ui/Experiments.tsx`: each experiment has a `reveal` span. Until it is covered, the card shows "The verdict and the explanation appear once the run has covered …" and a "Compare with my prediction" button; the verdict paragraph and "The science and its limits" are held back (measured values still update). Spans: black hole and remove Jupiter, one Earth orbit (365 days); double Jupiter, 12 years (about one orbit of Jupiter); rogue planet, its closest approach (relative position · relative velocity > 0). Reached during playback: revealed and announced in the polite region, focus not moved. Pressed early: revealed and focus moves to the verdict. A snapshot left from the previous run cannot reveal it (the check is armed only after a not-yet-reached snapshot).
- **M5** `galaxy/playback.ts` (new), `GalaxyPage.tsx`, `GalaxyView.tsx`, `galaxy.css`: "Playback" radio group (Slow 0.25×, Normal, Fast 2×), "Slow down near the first pericentre (±200 Myr)" (on, ×1/3) and a text line with the current rate in Myr per second. Playback now owes time and takes whole steps of the run's own time step, so speed never changes the computed run (the time-step hint is asserted unchanged). The camera already looked at the centre of mass; "Camera follows the encounter" (on by default) now also scales the distance by max(8 disk radii, 1.6 × separation) / the starting fit; zoom and Reset view stay relative. Under reduced motion there is still no Play (Step only), so the speed controls are hidden there; the camera change happens per step, not animated.
- **M9** `stellar/StellarPage.tsx`: link reads "Back to the lab (your current run)", note says it returns to whatever run is loaded; no prefill.
- **L1**: the sentence is built in `relativity/units.ts` `describeShadow` (not `Kerr.tsx`), so the fix is there: "the same height as", "N% taller/shorter than". No other task owns `units.ts`; deviation from the file list noted for the orchestrator.
- **L2** `wormhole/WormholePage.tsx`: section and heading retitled "Looking into the throat (: two skies)"; no fly-through (not trivial: the lensing view assumes a static observer at ≥ 3 b₀).
- **L3** `stars/StarMap.tsx`: the Sun's label is placed first (before ring labels, the pole and the selection), so it always wins; `data-sun-label` reports shown/hidden/off-screen for tests. Alpha Centauri A V magnitude **not added**: no source in the project's provenance settles the sign of the index's "0.01"; recorded in `docs/DATA_SOURCES.md`. `nearby-stars.json` unchanged.

### Evidence
Fail before (tests written first, run on the unchanged source plus the two test hooks `data-sun-label`, `data-centres-in-view`/`data-camera-distance`):
- `experiments: black hole …: the verdict is shown before the run`
- `TASK-0048: the lab link …: getAttribute timeout` (no "Back to the lab (your current run)" link)
- `TASK-0059: #/wormhole loads …: waitFor timeout` (no "Looking into the throat" region)
- `TASK-0104 M5` speed and follow steps: controls absent; probe of the MW–M31 preset before the fix: centres in view 2, 2, 1, 1, 1, 1 at 0, 500, 1000, 1500, 2000, 2500 Myr, camera fixed at 237 kpc
- `TASK-0104 L3 …: Sun label hidden at 1440×1000`
- `relativity-units`: "…6.9% narrower and the same height than the non-spinning shadow…"; `galaxy-unit`: playback.ts missing
Pass after: the same focused steps all pass (experiments, stellar, wormhole, galaxies incl. axe with the speed controls shown, stars, kerr, reflow 320 px); galaxy-unit 6/6, relativity-units 5/5.
Full gate `node scripts/check.mjs --require-browser`: 23 passed, 0 failed, 0 skipped (e2e smoke 242.8 s).

### Open
- L1 edit is in `relativity/units.ts`, outside the listed files (the text lives there).
- Width-unchanged/height-changed shadows still read "the same width and N% taller than"; rare, left as is.
- Alpha Centauri A vMag stays null until a primary photometry source is recorded.
- Tests touch shared e2e files (experiments, galaxies, galaxy-unit, relativity-units, stars, stellar, wormhole); `smoke.mjs` unchanged.
