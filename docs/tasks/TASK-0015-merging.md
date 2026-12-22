# TASK-0015 Collision merging in the core
In review. Sole writer: **Codex** "physics". Orchestrator: Claude Code. Branch task/0015-merging, worktree .tools/0015-merging, base 49e88e7. Starting HEAD c6d9d12 adds the binding docs/contracts/v2-core-merging.md and assignments 0014–0018.
**Allowed:** crates/simulation-core/**, docs/SCIENCE.md, this file. **Excluded:** crates/simulation-wasm (TASK-0011 is editing it).
## Acceptance
- [x] Implement it as specified. Tests: a head-on equal-mass merge (momentum exact to roundoff, mass sum exact, radius rule); an oblique graze; a three-body cascade; atomicity on failure; that v1 `step()` behaviour is unchanged; that fast receding pairs still error; and the energy-loss value matches the analytic inelastic result.
- [x] Pass fmt, clippy -D warnings, and cargo test --workspace.

## Changes and decisions
- `crates/simulation-core/src/lib.rs` adds `Merge` and `System::step_merging()`. Both modes share the Verlet trial. Private failures identify the first offending pair while v1 retains its public errors and rejection policy. No dependencies changed.
- Each failed trial is discarded. Classify approach using the radial velocity sign at the start of that trial so a tentative gravitational kick cannot turn a tangential pair into a merge. Contact always qualifies. Work on a private copy only when a merge is needed. Return indices in removal order.
- Each retry removes one body, giving at most N − 2 retries. The contract's terminal exception allows a final two-to-one merge without retry or elapsed time. This preserves the remnant for inspection and conserves the pre-step momentum. Both step methods then return `InvalidInput`.
- `crates/simulation-core/tests/merging.rs` adds eight tests covering both guards, kinetic loss, angular momentum loss, order, retries, terminal state, v1 parity, receding and tangential motion, and rollback on encounter or numerical failure.
- `docs/SCIENCE.md` documents the approximation, diagnostic discontinuities, terminal behavior and test budgets. This task file records the handoff.

## Verification
`git status -sb` initially showed a clean task/0015-merging. `git diff --stat 49e88e7..HEAD` showed only the new contract and five task assignments. Rust commands ran at the worktree root with the supplied environment.

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
```

| Command | Observed result |
|---|---|
| `rustc -V` | rustc 1.100.1 (20ddd0171 2026-11-25) |
| `cargo test --workspace` before edits | 28 passed, 0 failed, 1 ignored |
| `cargo fmt -p simulation-core && cargo test -p simulation-core --test dynamics` | Formatting succeeded, 11 passed |
| `cargo fmt -p simulation-core && cargo test -p simulation-core --test merging` | Formatting succeeded both times. Seven passed initially, eight passed after adding overflow rollback. |
| `cargo fmt --all --check` | Exit 0, no diff |
| `cargo clippy --workspace --all-targets -- -D warnings` | Exit 0, no warnings |
| `cargo test --workspace` after edits | 36 passed, 0 failed, 1 ignored (20 core, 16 adapter passed) |
| `cargo test -p simulation-core --release -- --ignored --nocapture` | Millennium regression passed in 1.51 s. Peak relative energy error 3.110063e-11, fitted change +8.672110e-14 per millennium. |
| `cargo test -p simulation-core --release --test merging` | 8 passed, 0 failed |
| `cargo build -p simulation-core --release --target wasm32-unknown-unknown` | Exit 0, core library compiled |
| `git diff --check` | Exit 0, no whitespace errors |

## Limitations and next steps
The guard can merge a near miss. It does not locate a physical impact time. Only the core exposes merging. No adapter changes, Wasm runtime checks or browser tests were made. Claude Code should review the pre-kick classification and terminal time semantics, then rerun integration gates. Future adapter work must replay indices before each removal, handle the terminal event without incrementing elapsed time and rebaseline energy and angular momentum after merges.
