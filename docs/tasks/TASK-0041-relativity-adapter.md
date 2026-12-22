# TASK-0041 wasm-v1.8 relativity exports, relativity worker, mirrors and golden gate
Assigned. Owner: Claude "reladapter". Branch task/0041-rel-adapter, worktree .tools/0041-rel-adapter, base 069e1fa.
**Allowed:** crates/simulation-wasm/** (add the rel_* exports in a new module; depend on the relativity crate), crates/relativity/** (only if a needed helper is missing: spaghettification radius, closest approach), apps/web/src/relativity/engine.ts, worker.ts, mirror.ts (new), tests/e2e/relativity-unit.mjs (new), scripts/check.mjs (add a relativity-unit gate after education-unit), package.json (a test script line only), docs/models/RELATIVITY.md, this file.
## Acceptance
- [ ] Every v1.8 export, with Rust tests through the extern functions.
- [ ] engine.ts and worker.ts implement relativity-ui-v1. The table uses at least 512 samples by default, and the sampling and interpolation error are documented in RELATIVITY.md.
- [ ] relativity-unit gate: it loads lab.wasm in Node, checks the mirror functions against the rel_* exports on ≥ 2000 seeded (β, cosθ) points at 1e-6 relative, and checks the table monotonicity and α → 2r_s/b in the weak field.
- [ ] All gates pass (`node scripts/check.mjs`; the browser is not needed for this task).
