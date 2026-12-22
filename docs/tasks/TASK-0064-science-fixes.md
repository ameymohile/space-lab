# TASK-0064 Fix CODEX-SCIENCE-M1c findings
Done (awaiting orchestrator integration). Owner: Claude "scifix". Branch task/0064-science-fixes, worktree .tools/0064-science-fixes, base 87b62f6.
**Allowed:** crates/simulation-wasm/**, crates/simulation-core/** (only a minimal `set_radius(index, r)` or equivalent, keeping every existing test bit-identical), docs/models/ASTRO_MODELS.md, apps/web/src/stellar/stages.ts (the citation string only), docs/models/GALAXY.md, docs/reviews/CODEX-SCIENCE-M1c.md (status), this file.
## Items (see docs/reviews/CODEX-SCIENCE-M1c.md)
- H1: compute T_eq from luminosity, T⁴ = Σ L_i (1−A) f / (4πσ d_i²) with f = 1/4, summed over stars. Tests: a Sun mass edit at ×0.5 and ×2 (preset 0) and a star–star merge, each against a hand-computed value; T_eq and HZ status must agree in the same scene.
- M1: after a merge whose survivor is a black hole, the radius becomes 2GM/c² in both the config and the core system. Test: a 10 M☉ black hole plus a 1 M☉ star gives R = r_s(11 M☉).
- L1: relabel 13.787 Gyr as Planck 2018 "TT,TE,EE+lowE+lensing+BAO" and drop "as recalled".
- L2: the galaxy f_max band for e near 1. Test at e = 1 − 5e-13.
## Acceptance
- [x] Rust gates, build-wasm and `node scripts/check.mjs --require-browser` pass (e2e that assert T_eq values may need their expectations re-derived; explain each change).

## Result (scifix, 2026-12-22)
- **H1.** `Lab::equilibrium_temperature` now computes T⁴ = (1 − A) f Σ L_j/(4πσd_j²), f = 1/4, from each star's field-6 L (σ = 5.670374419e-8, CODATA 2018). NaN inside a star's contact radius, as before. Preset 0 Earth (A = 0.294): Sun × 0.5 → 112.5502 K (was 166.17), Sun × 2 → 509.3896 K (was 401.43), Sun × 1.2 → 289.994 K, unedited 255.13 K. Two 1 M☉ ZAMS stars merged, planet at 2.004 au → 359.797 K (was ≈ 299); merged R/R_SB = 0.6950. Each matches the independent L formula to < 1e-12. HZ status equals `habitable_zone` at the same L and d (×0.5: 1 outside; ×1.2: −1 inside; ×2 and the merge: NaN, T_eff 9082 K is above the 7200 K Kopparapu domain). Tests: `encounters.rs` `t_eq_follows_luminosity_after_a_catalog_sun_mass_edit`, `t_eq_follows_luminosity_after_a_star_merge` (both fail on the base).
- **M1.** New core `System::set_radius(index, r)` (validates index and r > 0 finite; no other state change; existing core tests untouched). `Lab::step` resets a black-hole survivor's radius to 2GM/c² in the config and core. 10 M☉ BH + 1 M☉ Sun-like star → 32485.75 m = r_s(11 M☉), persists through later steps and a rebuild. Tests: `encounters.rs` `a_black_hole_survivor_keeps_its_schwarzschild_radius` (fails on the base), core `merging.rs` `set_radius_changes_one_radius_or_nothing`.
- **L1.** ASTRO_MODELS.md and stages.ts now cite Table 2, TT,TE,EE+lowE+lensing+BAO; "as recalled" dropped.
- **L2.** `Orbit::f_max` is π for e < 1 + 1e-12 (same band as Barker). Test `galaxy.rs` `near_parabolic_bound_orbit_builds` at e = 1 − 5e-13, 1 − 2e-12, 1, 1 + 5e-13, 1 + 1e-9 (fails on the base).
- **e2e:** no expectation changes were needed; the e2e T_eq checks read unedited presets, which are unchanged.
- **Open:** (a) DATA_SOURCES.md is outside this task's allowed files; the contact-radius note went into ASTRO_MODELS.md only. (b) A second merge inside the same `step` interval, after a black hole absorbed something, still sees core's volume-sum radius until core returns; a core merge-rule hook would be a core contract change. (c) A star heavier than a black hole survives as the star (core keeps the heavier body); unchanged. (d) Review L3 (contract text) was not in this task's scope.
