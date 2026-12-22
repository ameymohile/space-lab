# TASK-0032 Adapter v1.6: overlays and builder metadata
Assigned. Owner: Claude "builder2". Branch task/0032-overlays, worktree .tools/0032-overlays, base 1bd1d72.
**Allowed:** crates/simulation-wasm/**, crates/astro-models/** (only to add tides if TASK-0029 hasn't landed; coordinate by keeping additions in a new module tides_min.rs that can be reconciled), docs/DATA_SOURCES.md, docs/models/ASTRO_MODELS.md, this file.
## Acceptance
- [ ] Every v1.6 export, with tests: Sun HZ edges 0.9504/1.6760 au for observed L☉ and 5772 K (within rounding); Earth–Moon fluid Roche ≈ 18,400 km (state the reference); Sun–Earth L1 ≈ 1.5e9 m from Earth toward the Sun; L4 at 60° ahead; Routh stable for Sun–Jupiter, unstable for an equal-mass binary; builder flag set for builder bodies and Nova, not for catalog ones; the default exports match the template data.
- [ ] Rust gates plus node scripts/build-wasm.mjs pass.
