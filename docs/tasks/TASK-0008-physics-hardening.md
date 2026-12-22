# TASK-0008 Physics hardening and independent reference
Assigned. Owner: **Codex** contributor "physics" (scientific simulation lead role). Supervisor: Claude orchestrator. Branch task/0008-physics, worktree .tools/0008-physics, base ea8769f.
**Value.** Evidence beyond self-consistency that the core's motion is right over long runs and through the regimes the sandbox will hit.
**Allowed paths.** crates/simulation-core/** (keep the public API in contracts/v1.md source-compatible; additions are allowed only if they are documented in this file and flagged for orchestrator approval), docs/SCIENCE.md, this file.
**Excluded.** crates/simulation-wasm (TASK-0005 is writing it now), TypeScript.
## Acceptance
- [ ] Review findings 3 and 4 (docs/reviews/TASK-0002-dynamics.md): split MAX_INTERVAL into two named constants, and implement Display + std::error::Error for Error.
- [ ] An independent reference integrator in **tests only** (for example classical RK4 or Gauss–Radau at a much smaller step, or Richardson extrapolation). Compare the Sun + Mercury..Mars system (use the GM, a, circular, golden-angle-phase setup from docs/contracts/wasm-v1.md with values from JPL SSD, which you cite in a test comment) over 10 simulated years at h = 3600 s. Bound the position residuals per body and justify the bound from the O(h²) global error estimate.
- [ ] A long-run regression: energy drift over 1000 simulated years of the inner system at h = 3600 s is bounded and shows no secular growth (symplectic). Put it in an `#[ignore]` test or a `--release` bench if it takes over 10 s, document the runtime, and record the observed numbers in SCIENCE.md.
- [ ] A Kepler eccentric-orbit check against the analytic solution of Kepler's equation at several times (not just a full period).
- [ ] Pass cargo fmt --check, clippy -D warnings, and cargo test (plus the ignored tests in release, if you add any). Record actual output.
