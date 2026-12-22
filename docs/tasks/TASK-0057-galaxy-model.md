# TASK-0057 Galaxy encounter model + engine (galaxy-v1)
Assigned. Owner: Claude "galaxy". Branch task/0057-galaxy, worktree .tools/0057-galaxy, base 4e0d43b.
**Allowed:** crates/simulation-wasm/src/galaxy.rs (new) plus only additive lines in lib.rs, crates/simulation-wasm/tests/galaxy.rs, apps/web/src/galaxy/engine.ts and worker.ts (new), tests/e2e/galaxy-unit.mjs (new) plus one check.mjs gate entry, docs/models/GALAXY.md (new), docs/DATA_SOURCES.md (references), this file.
## Acceptance
- [ ] Rust tests: with ε = 0 the two-body centres reproduce the analytic orbit (pericentre distance within 1e-4 relative at a suitable dt); an isolated disk (m2 → a distant tiny mass) keeps its particles on circles (radius drift < 1% over 10 orbits); the energy drift of the centres is bounded; the classic prograde parabolic encounter shows a tidal tail (a quantitative proxy: the fraction of disk-1 particles beyond 2 disk_r after the encounter exceeds a threshold, and a retrograde encounter gives a smaller fraction, matching Toomre & Toomre's qualitative result). Verify the citation with the web-fetch agent.
- [ ] The engine and worker per the contract; the galaxy-unit gate runs the worker runtime in Node against lab.wasm.
- [ ] Rust gates and `node scripts/check.mjs` pass.
