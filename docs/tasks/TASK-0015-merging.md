# TASK-0015 Collision merging in the core
Assigned. Owner: **Codex** "physics". Branch task/0015-merging, worktree .tools/0015-merging, base 49e88e7. Contract: docs/contracts/v2-core-merging.md (binding).
**Allowed:** crates/simulation-core/**, docs/SCIENCE.md, this file. **Excluded:** crates/simulation-wasm (TASK-0011 is editing it).
## Acceptance
- [ ] Implement it as specified. Tests: a head-on equal-mass merge (momentum exact to roundoff, mass sum exact, radius rule); an oblique graze; a three-body cascade; atomicity on failure; that v1 `step()` behaviour is unchanged; that fast receding pairs still error; and the energy-loss value matches the analytic inelastic result.
- [ ] Pass fmt, clippy -D warnings, and cargo test --workspace.
