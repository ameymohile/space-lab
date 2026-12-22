# TASK-0104: experience pages polish (WALKTHROUGH-0100 M4, M5, M9, L1, L2, L3)
Base: 7104c69. Sole writer: Claude "polish". Branch task/0104-experience-polish, worktree .tools/0104-experience-polish.
- M4: What-if verdict and explanation are held back until the run covers a meaningful span (state the span per experiment) or the learner presses "Compare with my prediction".
- M5: galaxy collision: add a playback rate control (or automatic slow motion near pericentre) and a camera that tracks the centre of mass and widens with separation. Keyboard accessible, reduced-motion respected.
- M9: "Build this star in the Lab": make text match behaviour ("Back to the lab (your current run)") — do not wire prefill.
- L1: Kerr grammar "the same height as".
- L2: wormhole "Through the throat" — retitle honestly unless a fly-through is trivial.
- L3: nearby stars: the Sun label always wins label collision; Alpha Centauri A V magnitude: add only if sourced from the existing data provenance (record source in DATA_SOURCES.md); otherwise leave and note.
Files: apps/web/src/ui/Experiments.tsx, apps/web/src/galaxy/**, apps/web/src/stellar/StellarPage.tsx, apps/web/src/relativity/Kerr.tsx (text only), apps/web/src/wormhole/**, apps/web/src/stars/StarMap.tsx, apps/web/public/data/nearby-stars.json (one value at most, with provenance), docs/DATA_SOURCES.md, tests, this file. Read docs/reviews/WALKTHROUGH-0100.md. Failing-before tests. Full gate; one commit; no push.
