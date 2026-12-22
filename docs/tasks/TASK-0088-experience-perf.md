# TASK-0088: performance of the experience pages
Base: 56a237a. Sole writer: Claude "expperf". Branch task/0088-experience-perf, worktree .tools/0088-experience-perf.
Measure (Chrome trace via playwright-core, as tests/e2e/perf.mjs does for the lab) #/relativity (incl. Kerr), #/stars-life, #/stars, #/galaxies, #/wormhole: first load JS per route (gzip), time to first interaction, main-thread ms per second while animating, long tasks, GPU frame time, memory after 60 s and after 5 route round trips (leaks). Fix what is clearly wasteful with low risk, in files no other running task owns: apps/web/src/galaxy/**, apps/web/src/wormhole/**, apps/web/src/stellar/**, vite config chunking. Do NOT edit apps/web/src/relativity/** (TASK-0082) or apps/web/src/stars/** (TASK-0084) — report findings there instead. Record before/after medians (≥5 runs) in docs/PERFORMANCE.md. Full gate; one commit; no push.

**Scope additions (orchestrator, during the task):** SECURITY-0087 L3 (licence notices in the
build) and L4 (own dev/preview ports, strictPort; tests keep port 0), HCI-0080 M4 for Life of a
star (focused controls under the sticky section links at 320 px, with a check), and
SCIENCE-TEXT-0086 M5 / L6 text (galaxy merger sentence, core-collapse sentence; wording from
TASK-0089). README.md's two port lines and tests/e2e/stellar.mjs were edited for these.

## Result (Claude "expperf")
Machine: Apple M4, Chrome 159.0.8154.113 headless (ANGLE Metal), Node 24.21.0, 1440×900 DPR 1.
About 9 agents shared the Mac: 1-minute load average 3.8–13.2 (median 7.0, 10 cores) during the
timing runs, 2.5–6.3 during memory/churn. Base and after builds were served side by side and run
alternately; medians of 5. Full tables and method: docs/PERFORMANCE.md, "Experience pages
(TASK-0088)". New probe: `tests/e2e/perf-experiences.mjs` (informational, not in check.mjs).

| Route | First-load JS gzip | Ready ms | Main thread ms/s while interacting | Long tasks | Context leak per visit |
|---|---|---|---|---|---|
| #/relativity | 314.1 | 455 → 494 (noise; same code) | 60.0 → 59.9 | 0 | no |
| Kerr | 314.1 | 472 → 484 | 84.1 → 81.3 | 0 | no |
| #/stars-life | 309.4 | 385 → 400 | 136.6 → 150.0 (noise; same code) | 0 | no WebGL |
| #/stars | 305.1 | 398 → 406 | 22.0 → 23.8 | 0 | no |
| #/galaxies (playing) | 309.6 → 309.7 | 440 → 425 | **117.1 → 78.8** (lower in 5/5 pairs; script 68.8 → 35.4) | 0 | **yes → no** (3 → 8 live contexts over 5 round trips; after 2 → 2) |
| #/wormhole | 309.3 | 419 → 446 | 49.6 → 52.2 | 0 | **yes → no** (3 → 8; after 2 → 2) |

Memory after 60 s of interaction: heap +0.3 to +0.9 MB, DOM nodes, listeners and live GL
objects constant, on every route in both builds. Round trips: heap +0.8 to +1.2 MB after 5,
+1.1 to +1.3 MB after 15 (levels off: warm-up, not a leak); workers do not accumulate.

**Fixed:**
1. galaxy/GalaxyView.tsx, wormhole/lensRenderer.ts: `forceContextLoss()` on dispose once the
   canvas has left the document (one WebGL context leaked per visit before).
2. galaxy/GalaxyPage.tsx: memoised Setup and Learn more, stable `set`, cached reduced-motion
   `MediaQueryList`; playback frames re-render only the view, transport and summary.
3. galaxy/GalaxyView.tsx: a frame is copied to the GPU buffers once (not again on camera
   moves); points skip frustum culling and the per-frame bounding-sphere pass.
4. vite.config.ts: `build.license` writes `dist/third-party-licenses.md`. Checked: it lists
   react-dom 19.3.1, react 19.3.1, scheduler 0.28.0 and three 0.188.0, each with its MIT text and
   copyright line, and `vite preview` serves it. Dev port 47120 and preview port 47121, both
   strictPort (README updated). `vite preview` answered on 127.0.0.1:47121; the probes and
   smoke.mjs pass port 0 and still start.
5. stellar: below 600 px the section links on #/stars-life are not sticky
   (`.star-life-page .rel-toc`, scoped because galaxy/ imports stellar.css). New step in
   tests/e2e/stellar.mjs: at 320×640, Shift+Tab backwards through the page, and each focused
   control must be ≥ 90% visible (5×3 elementFromPoint grid; a hidden segmented radio is
   measured by its label). Against the base build it fails (presets 67%, exact mass field 33%,
   slider 67%); after, 18 controls, all ≥ 90%.
6. Text: galaxy merger sentence (Sawala et al. 2025, Nature Astronomy, arXiv:2408.00064) and
   the stellar/stages.ts core-collapse sentence, as drafted by TASK-0089. No e2e asserted the
   old wording. Not changed (not my file): education/stellar.ts:53 still says "Iron cannot
   release energy by fusion, so the iron core of a massive star collapses."

**Findings for other tasks (not changed):**
- TASK-0082, relativity/units.ts `fmt()`: `toLocaleString` with options builds an
  `Intl.NumberFormat` on each call. It is the top JS cost on stars-life, galaxies, Kerr and
  wormhole. A module-level formatter gives identical output (0 of 200000 differ). In a scratch
  build, 5 alternating runs: script ms/s stars-life 93 → 42, Kerr 45 → 12, galaxies 59 → 33,
  wormhole 35 → 24, relativity 27 → 19.
- main.tsx (orchestrator): App is imported statically, so every experience route loads the
  whole solar-system lab and three (307.5 KB of its 305–314 KB gzip). A lazy App would remove
  them; #/stars-life needs neither. Not measured.
- TASK-0084, stars/: no leak, no long tasks; nothing to report.

**Gate:** `node scripts/check.mjs --require-browser`: 22 passed, 0 failed, 0 skipped (e2e smoke in Chrome 130.9 s, including the new stellar focus step and the galaxies and wormhole suites).
