# TASK-0065 Fix CODEX-EXPERIENCES-M1c findings
Done, awaiting merge. Owner: Claude "expfix". Branch task/0065-experience-fixes, worktree .tools/0065-experience-fixes, base f68eb62.
**Allowed:** apps/web/src/wormhole/**, apps/web/src/relativity/**, apps/web/src/stellar/stages.ts (the M1 text only; TASK-0064 edits a citation string in the same file), apps/web/src/education/nearby.ts and relativity.ts, docs/models/RELATIVITY.md, tests/e2e/wormhole.mjs, relativity.mjs, stellar.mjs, plus a new relativity-units unit test with one check.mjs gate entry, docs/reviews/CODEX-EXPERIENCES-M1c.md (status), this file.
## Items (docs/reviews/CODEX-EXPERIENCES-M1c.md)
- [x] H1 and L1: compute the view angle stably in both lens shaders (atan(length(d.xy), -d.z), or from NDC). Add pixel checks at the maximum distance (wormhole 1e4 b₀: not one flat colour, the beacon is visible at the centre with this side's sky around it as expected; black hole 1e4 r_s: the shadow angular size within 10% of 2·asin(b_c/D)).
- [x] M1: replace "within a few million years" with text consistent with the computed lifetime (insert the computed number, or a correct range).
- [x] L2: correct the stated f32 accuracy bound in mirror.ts and RELATIVITY.md with the measured numbers.
- [x] L3: use the exact static-observer shadow formula for the readout (sin θ = (b_c/D)√(1 − r_s/D)), cited; keep the thin-lens label for the image.
- [x] L4: "every known star system within 5 parsecs" becomes "the star systems listed in our index within 5 parsecs (see Provenance)".
- [x] L5: drop the Sgr A* distance or cite a source you read via the web-fetch agent.
- [x] ADR-0003 gap: add a unit gate for relativity/units.ts helpers.
## Acceptance
- [x] `node scripts/check.mjs --require-browser` passes.

## Result (expfix, 2026-12-22)
- **H1, L1.** Both lens shaders use `theta = atan(length(d.xy), -d.z)`, and so does each art disc or beacon angle. New e2e steps:
  - wormhole.mjs at l = 1e4 b₀: the centre pixel is the beacon. At 0.25 of the throat radius the pixel is the other side's warm sky, not the beacon (ψ ≈ πq). At 1.3 throat radii and in the corner it is this side's sky.
  - relativity.mjs at 1e4 r_s, in a context at device pixel ratio 2: the drawn shadow, from the area of exactly black pixels, is within 10% of 2 asin(b_c/D). Measured 5.08e-4 rad against 5.20e-4.
  - Negative control, old shaders rebuilt into dist/. The wormhole step fails ("beacon drawn too large"). The black-hole step fails under SwiftShader (strict float32): 332 black pixels, 8.31e-4 rad, 1.6×. On this Mac's hardware GPU (Chrome/ANGLE, which the smoke gate uses) the old shader drew the shadow almost right (4.83e-4 rad) and passed. So the black-hole step only discriminates on strict-float32 renderers.
  - Screenshots after the fix (scratchpad expfix/wh-*.png, bh-*.png): wh-1000 and wh-10000 are identical in shape, with a small beacon and smooth rings, and bh-10000 shows the ring and a small shadow.
- **M1.** stages.ts end code 3 now reads "after about 13 to 24 million years, depending on the mass (the main-sequence lifetime above)". This is the engine's t_MS (astro_ms, Z = 0.02) over 10 < M ≤ 15 M☉: 24.24 Myr at 10.01 and 12.61 Myr at 14.99.
- **L2.** mirror.ts and RELATIVITY.md now carry the measured γ errors: 4.5e-7 at β = 0.99, 6.5e-6 at 0.998 and 6.4e-6 at 0.999. They are dominated by rounding β itself (rev-exp/f32.mjs, re-run).
- **L3.** `units.ts` has a new `shadowRadiusStaticRad(g, staticRate)`: sin θ = (b_c/D)·rel_static_rate(D).
  - Cited: Synge 1966 (MNRAS 131, 463) and Perlick & Tsupko 2022 (Phys. Rep. 947, 1, eq. 6). The web-fetch agent read eq. 6 on arxiv.org/html/2105.07101v2.
  - The readout is tagged "Established theory: exact for a static observer (Synge 1966)". The image and its description keep the thin-lens shadow, and the model paragraph states the difference (about 5% at 10 r_s).
  - The clock answer is tagged with its inputs, so a stale rate is never combined with a new distance.
  - e2e checks: 2.963° at 100 r_s and 28.5° at 10 r_s.
- **L4.** The text is now "the star systems listed in our index within 5 parsecs … (see “Sources, licences and what was checked”, the page’s provenance)". That is the visible summary of the Provenance disclosure on the Nearby stars page; the page has no "Provenance" heading.
- **L5.** The Sgr A* distance is dropped. The mass and its citation are unchanged.
- **ADR-0003 gap.** New tests/e2e/relativity-units.mjs, registered in scripts/check.mjs as gate `relativity-units`. It runs four tests against lab.wasm:
  - `shadowRadiusRad` and `shadowRadiusStaticRad` against closed forms;
  - `alphaAt`: 4.6e-7 at the nodes, 4.1e-5 between them, plus the capture and weak-field tails;
  - `einsteinRadiusRad`: the ring condition holds to 1e-9, and it agrees with the second-order weak-field ring to 6.4e-4 at 1e3 r_s and 6.6e-5 at 1e4 r_s;
  - `halfFov`.
  RELATIVITY.md has a new section, "Lensing view and readouts".
