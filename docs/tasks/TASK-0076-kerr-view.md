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
