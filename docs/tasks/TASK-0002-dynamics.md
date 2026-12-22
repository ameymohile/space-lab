# TASK-0002 Verified motion
In review. Assigned to Codex physics lead, task/0002-dynamics, assignment commit. Only crates/simulation-core and docs/SCIENCE.md plus this file. Depend on v1, exclude initial data and ABI. Provide trustworthy motion for M1a.
- [x] Document equations, assumptions, failure modes, cited sources and justified analytical tolerances.
- [x] Implement v1 pairwise velocity Verlet. Check finite states, close encounters and atomic failure.
- [x] Test circular, elliptical, period, force, escape, invariants, barycenter, convergence and invalid input. Pass cargo fmt, test and clippy with warnings denied.

## Verification (2026-12-22)
Codex physics lead reporting to Codex orchestrator, worktree 0002-dynamics, base f311894. Added Cargo.toml, src/lib.rs and tests/dynamics.rs under crates/simulation-core, docs/SCIENCE.md and this task record. No third-party dependencies. The integrating workspace owns the lockfile.

Pairwise force sweeps preserve equal and opposite forces algebraically. Conservative gap and local timescale tests reject unresolved motion. Clone each small state to make failed advances atomic. Retain this simple allocation unless profiling justifies reuse.

From crates/simulation-core on Rust 1.100.1, cargo fmt, cargo fmt --check, cargo clippy --all-targets -- -D warnings and cargo build --release --target wasm32-unknown-unknown passed. Both cargo test and cargo test --release passed 9 of 9 integration tests. No browser or ABI verification in this task. REBOUND comparison and epoch validation remain M1b. No known blocker. Next, independent review and orchestrator workspace verification.
