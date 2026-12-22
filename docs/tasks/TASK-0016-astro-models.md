# TASK-0016 Stellar and planetary physical models crate
In progress. Sole writer is **Codex** "science" on task/0016-models in .tools/0016-models. The assigned base is 49e88e7. The worktree started at c6d9d12, which adds the assignments and v2 merging contract without changing Rust sources.
**Value.** It powers the M2 star types ("red dwarf, Sun-like, blue giant" from real relations), the equilibrium temperature and the habitable zone in the inspector.
**Allowed:** a new crate crates/astro-models/** (no deps, `#![forbid(unsafe_code)]`), its entry in the root Cargo.toml members, docs/models/ASTRO_MODELS.md, this file.
## Acceptance
- [ ] Main-sequence relations: zero-age luminosity and radius vs mass and metallicity (e.g. Tout et al. 1996 ZAMS fits; cite them and give the validity domain 0.1–100 M☉). Effective temperature from Stefan–Boltzmann. Main-sequence lifetime estimate. Spectral class from T_eff. Each function returns `Result` and refuses values outside its validity domain.
- [ ] Planetary: equilibrium temperature T_eq = T★ √(R★/2a) (1−A)^{1/4}, with the assumptions stated (fast rotator, redistribution factor as a parameter); insolation S/S⊕; habitable-zone inner and outer edges (Kopparapu et al. 2013/2014 coefficients, runaway greenhouse to maximum greenhouse, valid T_eff 2600–7200 K; cite them); escape speed; bulk density; surface gravity.
- [ ] Star presets: red dwarf (0.2 M☉), Sun-like (1 M☉), F-type (1.4 M☉), blue main-sequence B (8 M☉), each produced by the relations, not hard-coded.
- [ ] Tests against published values: the Sun at 1 M☉, Z = 0.02 within the documented fit error of L☉ and R☉; Earth's T_eq at A = 0.306 ≈ 254–255 K; the HZ for the Sun matches the Kopparapu table; and out-of-domain inputs are rejected. Every tolerance is justified.
- [ ] A `classification()` for each output (established theory / empirical fit / approximation), documented in ASTRO_MODELS.md.
- [ ] Pass fmt, clippy -D warnings, and cargo test --workspace.
