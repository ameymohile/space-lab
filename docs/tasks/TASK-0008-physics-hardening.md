# TASK-0008 Physics hardening and independent reference
In review. Sole writer: **Codex** contributor "physics" (scientific simulation lead role). Supervisor: Claude orchestrator. Branch task/0008-physics, worktree .tools/0008-physics, base ea8769f. Starting HEAD 193bd63 adds only the two task assignments.
**Value.** Evidence beyond self-consistency that the core's motion is right over long runs and through the regimes the sandbox will hit.
**Allowed paths.** crates/simulation-core/** (keep the public API in contracts/v1.md source-compatible; additions are allowed only if they are documented in this file and flagged for orchestrator approval), docs/SCIENCE.md, this file.
**Excluded.** crates/simulation-wasm (TASK-0005 is writing it now), TypeScript.
## Acceptance
- [x] Review findings 3 and 4 (docs/reviews/TASK-0002-dynamics.md): split MAX_INTERVAL into two named constants, and implement Display + std::error::Error for Error.
- [x] An independent reference integrator in **tests only** (for example classical RK4 or Gauss–Radau at a much smaller step, or Richardson extrapolation). Compare the Sun + Mercury..Mars system (use the GM, a, circular, golden-angle-phase setup from docs/contracts/wasm-v1.md with values from JPL SSD, which you cite in a test comment) over 10 simulated years at h = 3600 s. Bound the position residuals per body and justify the bound from the O(h²) global error estimate.
- [x] A long-run regression: energy drift over 1000 simulated years of the inner system at h = 3600 s is bounded and shows no secular growth (symplectic). Put it in an `#[ignore]` test or a `--release` bench if it takes over 10 s, document the runtime, and record the observed numbers in SCIENCE.md.
- [x] A Kepler eccentric-orbit check against the analytic solution of Kepler's equation at several times (not just a full period).
- [x] Pass cargo fmt --check, clippy -D warnings, and cargo test (plus the ignored tests in release, if you add any). Record actual output.

## Changes and decisions
- `crates/simulation-core/src/lib.rs` separates local phase and fractional travel limits, both still 0.1. **Orchestrator approval requested** for the assigned public trait implementations `std::fmt::Display` and `std::error::Error` on the existing `Error`. No variants, signatures, dependencies or dynamics changed.
- `crates/simulation-core/tests/dynamics.rs` checks all error messages through the standard trait and both equal-mass positions at 16 times on an e = 0.3 orbit.
- `crates/simulation-core/tests/inner_system.rs` adds a test-only JPL fixture, independent planar RK4 with step refinement and an ignored hourly energy regression. Signed century means test for sustained drift even when endpoint errors cancel.
- `docs/SCIENCE.md` records sources, model choices, budgets, observed residuals and runtime. This task file records the handoff.

## Verification on task/0008-physics
The starting worktree was clean. `git diff --stat ea8769f HEAD` showed only TASK-0008 and TASK-0009 assignments. Rust commands ran from the worktree root with this environment.

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
```

| Command | Result |
|---|---|
| `cargo --version` | cargo 1.100.1 (3acc79c0c 2026-11-05) |
| `rustc -Vv` | rustc 1.100.1 (20ddd0171 2026-11-25), aarch64-apple-darwin, LLVM 23.1.5 |
| `cargo test` before edits | 9 passed, 0 failed |
| `cargo fmt -p simulation-core && cargo test --test dynamics` | Formatting succeeded, 11 passed, 0 failed |
| `cargo test --release -- --ignored --nocapture` during development | 1 passed in 1.52 s. Unused NAMES warning resolved when the position test was added. |
| `cargo fmt -p simulation-core && cargo test --test inner_system -- --nocapture` | Formatting succeeded, 1 passed, 1 ignored in 1.99 s |
| `cargo fmt --check` | Exit 0, no diff |
| `cargo clippy --workspace --all-targets -- -D warnings` | Exit 0, no warnings |
| `cargo test` final | 12 passed, 0 failed, 1 ignored. Decade test took 2.05 s. |
| `cargo test --release -- --nocapture` | 12 passed, 0 failed, 1 ignored. Decade test took 0.05 s. |
| `cargo test --release -- --ignored --nocapture` final | 1 passed, 0 failed in 1.50 s. Peak relative energy error 3.110063e-11, fitted change +8.672110e-14 per millennium. |

## Limitations and next steps
The fixture uses JPL Table 1 distances, the Earth–Moon barycenter distance for Earth and Mars system GM. The reference tests numerical integration of this synthetic model only. No adapter, Wasm, browser, REBOUND or real ephemeris comparison ran. Close encounters still halt. Claude Code should review the trait additions, compare fixture choices with TASK-0005, and rerun the workspace and ignored release checks on integration.
