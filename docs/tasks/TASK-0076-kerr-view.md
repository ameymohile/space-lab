# TASK-0076: spinning black hole view on #/relativity (roadmap M4)
Base: 93c1fd1 (task/0001-lab). Sole writer: Claude agent "kerrview". Branch task/0076-kerr-view, worktree .tools/0076-kerr-view.

## Scope
Add a "Spinning black hole (Kerr)" section to the existing black hole lab page (apps/web/src/relativity/), using the wasm-v1.14 kerr_* exports (typed in apps/web/src/sim/abi.ts) via the page's existing worker/adapter pattern (relativity worker). Formulas stay in Rust (ADR-0003): no TS reimplementation of Kerr physics.
- Spin control a* in [0, 0.998] (slider + number input, keyboard accessible; 0.998 = Thorne limit, explain why not 1) and inclination i in [0°, 90°].
- Shadow outline: SVG polyline from kerr_shadow (n ~ 256) in units of GM/c², with the Schwarzschild circle (radius √27) dashed for comparison and axes labelled. Text alternative: width, height, horizontal offset of the centre, and asymmetry described in words.
- Readouts (in GM/c² and km for the selected mass): outer/inner horizon, equatorial ergosphere, prograde/retrograde photon orbit and ISCO, radiative efficiency both directions, frame-dragging angular velocity at a chosen radius (and the period it implies). Each labelled "Established theory (Kerr 1963; Bardeen, Press & Teukolsky 1972)" consistently with existing provenance labels.
- Learn text (education/relativity.ts or a new education entry): what spin changes, why prograde orbits get closer, what frame dragging is, limits (vacuum, no disk, distant observer).
- Respect reduced motion, axe clean, 320 px layout, no new deps.

## Files
apps/web/src/relativity/**, apps/web/src/education/relativity.ts (+ education index registration if needed), apps/web/src/styles.css (append-only block), tests/e2e/relativity.mjs or new tests/e2e/kerr.mjs registered in smoke.mjs, docs/contracts/relativity-ui-v1.md (append a Kerr note), docs/models/RELATIVITY.md (link the view), this task file.

## Done when
e2e: spin/inclination changes update shadow and readouts; a*=0 gives the √27 circle (within tolerance) and Schwarzschild ISCO 6, photon 3; a*=0.998 i=90° shows the flattened, shifted shadow; keyboard-only operation; axe clean; 320 px. Full gate passes (smoke uses root dist/). One commit; no push.

## Evidence (kerrview, 2026-12-22)
Built:
- `relativity/worker.ts`: `kerr` request and `kerrView()` calling only the wasm-v1.14 `kerr_*` exports (plus `rel_schwarzschild_radius` for the GM/c² unit and `rel_critical_b` for the √27 comparison circle). The Kerr exports are checked on first use, so a lab.wasm without them fails only this section. `engine.ts` exposes `kerr(...)`; the contract change is the appended "Kerr note" in docs/contracts/relativity-ui-v1.md.
- `relativity/Kerr.tsx` (new), wired into `RelativityPage.tsx` as section `#/relativity/kerr` ("Spinning black hole", before "Near light speed"). Controls: spin a* 0–0.998 (slider + exact field; hint explains the Thorne limit and why not 1), inclination 0–90°, mass 1–10¹⁰ M☉, equatorial frame-dragging radius 1.1–1000 GM/c². Shadow: SVG polygon of 256 `kerr_shadow` vertices in GM/c², dashed non-spinning circle, centre mark, labelled α/β axes; text alternative in the SVG `<desc>` and repeated visibly (width, height, centre offset, left/right edge positions and which side is prograde), plus width/height/offset facts. Readouts: r₊, r₋, equatorial ergosphere, prograde/retrograde light ring and ISCO in GM/c² and km, both efficiencies, ω at the chosen radius and its period; each tagged "Established theory (Kerr 1963; Bardeen, Press & Teukolsky 1972)", shadow tagged "Established theory (Bardeen 1973), 256 sampled points".
- `units.ts`: display helpers only (`fmtDuration`, `extent`, `describeShadow`); no Kerr formulas in TS.
- Education entry `kerr-black-hole` (what spin changes, prograde ISCO, frame dragging, Thorne limit, limits: vacuum, no disk, distant observer); lensing entry's "Kerr not modelled" limitation updated. Sources added without `accessed` dates (not re-read in this task): Wikipedia "Kerr metric", "Frame-dragging", BPT 1972 (ADS URL from RELATIVITY.md), Perlick & Tsupko arXiv:2105.07101, Thorne 1974 (ADS).
- CSS in `relativity/relativity.css` (appended TASK-0076 block), not styles.css, so nothing overlaps TASK-0074. No animation, so reduced motion needs no case.
- docs/models/RELATIVITY.md links the view.

Tests:
- `tests/e2e/relativity-unit.mjs` +5 tests: `kerrView` equals the exports bit for bit (4 spins × 3 inclinations, 64 vertices); a* = 0 gives ISCO 6, light ring 3, horizon 2, ω 0 and all 256 shadow radii √27 within 1e-12; inside-horizon ω is `null`; 9 invalid inputs reject with a sentence; runtime transfers both buffers; a lab.wasm missing `kerr_shadow` fails only `kerr`, by name. 14/14 pass.
- `tests/e2e/kerr.mjs` (new, registered in smoke.mjs after the relativity tests), 9 steps. Expected values come from calling the kerr_* exports of apps/web/public/lab.wasm in Node. Each readout is checked at its displayed precision (5 s.f. GM/c², 4 s.f. km/percent/rad/s), and every polygon vertex is mapped back to GM/c² and compared with `kerr_shadow` within 1e-3. Defaults (a* 0.9, i 90°); a* = 0 → √27 circle, ISCO 6, photon 3; a* = 0.998 i = 90° → width 9.108 < height 10.39, centre shifted 2.44 right, "flattened" in the description; keyboard only (Home/End/Arrow on spin, Tab to inclination, Home/End) updates shadow and readouts; inside-horizon ω text; Sgr A*-mass readouts; axe clean on the section; no console errors; at 320 px no element of the section passes 320 px and axe is clean.
- `node scripts/check.mjs --require-browser`: 22 passed, 0 failed, 0 skipped (e2e smoke 115.8 s; the smoke log shows all 9 TASK-0076 steps PASS, 181 PASS lines in total).

Open:
- The page as a whole is 353 px wide at a 320 px viewport because the existing lensing and near-light canvases keep `min-height: 240px` at 4:3. That predates this task; the Kerr section itself fits. Suggested fix: drop that min-height below 600 px.
- The shadow is an outline only; the lensing image stays Schwarzschild (as the Kerr contract says, there is no Kerr ray tracing).
