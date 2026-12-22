# TASK-0075: Kerr black hole observables in Rust (roadmap M4)
Base: e5a5d31 (task/0001-lab). Sole writer: Codex. Branch task/0075-kerr, worktree .tools/0075-kerr.

Status: In review

Worktree starts at ab2c90f, adding only the two task files over e5a5d31.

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

## Contributor record

- [x] Implement SI Kerr observables and bounded distant shadow, including zero spin and axial views.
- [x] Test BPT reference values, direct Bardeen curve, Schwarzschild and near-extremal limits, invalid inputs and numerical failures.
- [x] Expose all nine stateless functions through Wasm, type them separately from the solar Lab and test the compiled module before reset.
- [x] Document sources, conventions, validity and test tolerances. Propose v1.14 below for the orchestrator.
- [x] Pass the complete browser-required gate.

### Files and decisions

- `crates/relativity/src/{lib,kerr}.rs` expose `relativity::kerr` with `Direction` and `ShadowPoint`. Rationalized inner horizon and ISCO splitting preserve small-spin behavior. The orbital rate includes the limiting photon orbit. Efficiency is independent of GM.
- `crates/relativity/tests/kerr.rs` checks both directions, radius scaling and the shadow against an independent inversion of λ. The screen-angle sampling inverts the spherical-orbit equations to avoid dividing by spin or sin i. The vertices sample an established relation. The polygon and numerical inversion have finite precision.
- `crates/simulation-wasm/src/{lib,kerr}.rs`, `apps/web/src/sim/abi.ts` and `tests/e2e/abi-wasm.mjs` implement and check a scalar, allocation-free indexed interface. Existing `asLabExports` callers need no Kerr dependency.
- `docs/models/RELATIVITY.md` gives equations, sources and validation bounds. This task file holds the handoff and proposed contract. No shared contract, UI or dependency changes.

### Checks in this worktree

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
```

| Command | Actual result |
|---|---|
| `git status -sb`, `git log -5 --oneline`, `git diff --stat e5a5d31 HEAD` | Clean task/0075-kerr at ab2c90f before work. Only the 0074 and 0075 task files differed from the recorded base. |
| `cargo test -p relativity --quiet` | Baseline 30 passed. |
| `node --version` | v24.21.0 |
| `cargo fmt -p relativity -p simulation-wasm` | Exit 0. |
| `cargo test -p relativity --test kerr` | 6 passed, 0 failed. |
| `../../node_modules/.bin/biome format --write apps/web/src/sim/abi.ts tests/e2e/abi-wasm.mjs` | 2 files formatted, 1 fixed. |
| `node scripts/build-wasm.mjs && node tests/e2e/abi-wasm.mjs` | Release lab.wasm 210004 bytes. 28 tests passed, 0 skipped. |
| `node scripts/check.mjs --require-browser` | First run 20 passed, Vite failed with EPERM creating its temporary config under the shared node_modules, Chrome skipped. |
| `mkdir -p node_modules/.vite-temp` | Created an ignored worktree-local cache directory. |
| `node scripts/check.mjs --require-browser` | Rerun with sandbox escalation and local cache. 22 passed, 0 failed, 0 skipped, including Chrome smoke (113.4 s). |
| `git diff --check` | Clean. |

### Limitations and next steps

The shadow describes vacuum critical impact parameters at infinity. The test tolerances cover sampled vertices only. Thin-disk efficiency ignores photon capture. No Kerr rendering or worker messages in this task. Claude Code owns review, contract adoption, integration checks and the later view.

## v1.14 Kerr

TASK-0075, stateless. All arguments and returns are f64. No Lab access or reset required. Invalid input or numerical failure gives NaN. GM (`gm`) is positive in m³/s², `spin` is a* in [0, 1), `sign` is exactly +1 prograde or −1 retrograde, angles are measured from the spin axis in [0, π] rad. All inputs must be finite. See docs/models/RELATIVITY.md under Kerr.

- `kerr_outer_horizon(gm, spin)` and `kerr_inner_horizon(gm, spin)` give Boyer–Lindquist radii in m. The inner value at spin zero is the limit 0.
- `kerr_ergosphere(gm, spin, theta_rad)` gives the outer static limit in m. Use π/2 at the equator.
- `kerr_photon_orbit(gm, spin, sign)` and `kerr_isco(gm, spin, sign)` give equatorial radii in m.
- `kerr_efficiency(spin, sign)` gives the dimensionless ideal efficiency 1 − E_ISCO.
- `kerr_orbital_omega(gm, spin, r_m, sign)` gives signed equatorial dφ/dt in rad/s at or above that direction's photon radius. Equality describes light.
- `kerr_frame_dragging(gm, spin, r_m, theta_rad)` gives ZAMO dφ/dt in rad/s strictly outside the outer horizon.
- `kerr_shadow(gm, spin, inclination_rad, n, index, axis)` returns one Bardeen impact coordinate in m at infinity. Integer n is 3–16384 inclusive, integer index is 0 through n−1, axis 0 selects α and 1 selects β. Sample counterclockwise from the rightmost vertex about (−a* sin(i) GM/c², 0) at increments of 2π/n. Close the polyline by joining last to first.
