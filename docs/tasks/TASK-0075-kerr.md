# TASK-0075: Kerr black hole observables in Rust (roadmap M4)
Base: e5a5d31 (task/0001-lab). Sole writer: Codex. Branch task/0075-kerr, worktree .tools/0075-kerr.

## Why
M4: "Validate special relativity before Schwarzschild and Kerr observers." Schwarzschild exists (crates/relativity/src/schwarzschild.rs, docs/models/RELATIVITY.md, ADR-0003). Kerr is missing.

## Scope
New crates/relativity/src/kerr.rs (Classification::EstablishedTheory), spin a* = a/M in [0, 1) (refuse ≥ 1 and NaN), in SI with GM:
- outer/inner horizon radii (Boyer–Lindquist), ergosphere radius on the equator and at polar angle θ;
- equatorial prograde/retrograde circular photon orbit radii and ISCO radii (Bardeen, Press & Teukolsky 1972), with orbital angular velocity and the frame-dragging angular velocity ω(r, θ) of a ZAMO;
- radiative efficiency 1 − E_ISCO for both directions;
- shadow outline for a distant observer at inclination i (Bardeen 1973 parametrisation: celestial coordinates α(r), β(r) over the spherical photon orbit range), returned as a polyline of N points;
- limits a*→0 reduce to the Schwarzschild functions (test against them), a*→1 limits for ISCO (r→GM/c² prograde, 9GM/c² retrograde).
Cite sources in docs/models/RELATIVITY.md (new "Kerr" section with validity limits and tolerances) and remove Kerr from the out-of-scope list there.
- simulation-wasm: stateless kerr_* exports mirroring the existing rel_* style (see docs/contracts/wasm-v1.md v1.8 and v1.12 for conventions); write the proposed contract section "v1.14 Kerr" in this task file (do not edit wasm-v1.md; orchestrator pastes). Update tests/e2e/abi-wasm.mjs and apps/web/src/sim/abi.ts only if needed to keep the ABI gate honest (typed wrappers for the new exports).
- No UI in this task (a later Claude task builds the view).

## Done when
cargo tests with reference values (cite which table/eq), limit tests, refusal tests; build-wasm and full `node scripts/check.mjs --require-browser` pass; one commit; no push.
