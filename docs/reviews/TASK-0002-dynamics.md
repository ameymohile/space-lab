# Review: TASK-0002 Verified motion (independent, Claude Code)

- Reviewer: Claude Code (Opus 5.5), independent of the implementer (Codex physics lead). Reports to the orchestrator.
- Reviewed: commit 8c04968 on task/0002-dynamics (base f311894). Files: crates/simulation-core/{Cargo.toml,src/lib.rs,tests/dynamics.rs}, docs/SCIENCE.md.
- Date: 2026-12-22 01:40 EST.

## Reproduced evidence
Ran on a clean `git archive` copy of 8c04968 (outside the repo), using the repo's .tools toolchain (cargo 1.100.1):
- `cargo fmt --check`: passed
- `cargo clippy --all-targets -- -D warnings`: passed
- `cargo test`: 9 passed, 0 failed
- `cargo test --release`: passed
- Not run: the wasm32 build, REBOUND comparison, browser/ABI checks (out of scope for this task).

## Verdict
**Approve.** No blocker or high-severity findings. The implementation matches contracts/v1.md: pairwise velocity Verlet, a validated step that commits atomically through a cloned candidate state, rejection of contact and unresolved steps, and invariant diagnostics. I checked the reasoning behind the tests by hand:
- The contact-free drift guard is sound. If the drift distance is strictly less than the surface gap, the triangle inequality means the bodies cannot touch during the drift.
- `failed_second_force_evaluation_rolls_back_the_drift` really does fail at the *second* force evaluation. The drift is 7.84e6 m against a 1e7 m limit, so it passes. The local phase then rises from 0.098 to about 0.113 after the drift, which is over the 0.1 limit.
- Inner-planet margins at h = 3600 s: the Sun–Mercury local phase is about 0.003, against a 0.1 limit.

## Findings
| # | Severity | Location | Finding | Recommendation |
|---|---|---|---|---|
| 1 | Medium (integration) | apps/web/src/model.ts `Snapshot.momentumDrift` (not in this task) | In a barycentric frame, the initial total momentum P0 is close to 0. Relative momentum drift `|P-P0|/|P0|` is then undefined, giving NaN or Inf, or it is dominated by roundoff noise. SCIENCE.md scales momentum by a characteristic `M·v`, but the snapshot contract doesn't say how to normalize. | Define the normalization in the contract: `|P-P0| / Σ m|v|` at t0, and the same idea for L. Add an adapter test for it. |
| 2 | Medium (product limitation) | lib.rs `check_drift` / `accelerations` | A fixed step with no merging or substeps means any close pass permanently stops the run with CloseEncounter. That's fine for M1a, where the edit range is bounded. It will be the common case in the M2 builder, where users drop in rogue planets and moons. | Have the UI handle it as a recoverable state, as the design system already specifies. Plan merging and adaptive or substepped integration as an explicit M2 task. Bound M1a's edit ranges so a default run can't reach this state. |
| 3 | Low | lib.rs `MAX_INTERVAL` | One constant carries two different meanings: the local phase limit and the fractional travel limit. A comment admits this. | Split it into `MAX_LOCAL_PHASE` and `MAX_FRACTIONAL_TRAVEL`. |
| 4 | Low | lib.rs `Error` | `Error` implements only Debug, with no `Display` or `std::error::Error`. The Wasm adapter will have to map the variants by hand. | Add `Display` if the adapter needs messages. Otherwise this is acceptable under the v1 contract. |
| 5 | Info | lib.rs `step` | It clones the whole `Vec` on every step to make failures atomic. That's negligible at 16 bodies or fewer. | Keep it. Revisit only if profiling shows a cost, as the task already says. |
| 6 | Info | docs/SCIENCE.md | The doc references DATA_SOURCES.md for seed values, but that file doesn't exist on any branch yet. | TASK-0001 or data should create it before the adapter seeds bodies. |
