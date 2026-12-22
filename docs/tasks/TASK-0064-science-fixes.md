# TASK-0064 Fix CODEX-SCIENCE-M1c findings
Assigned. Owner: Claude "scifix". Branch task/0064-science-fixes, worktree .tools/0064-science-fixes, base 87b62f6.
**Allowed:** crates/simulation-wasm/**, crates/simulation-core/** (only a minimal `set_radius(index, r)` or equivalent, keeping every existing test bit-identical), docs/models/ASTRO_MODELS.md, apps/web/src/stellar/stages.ts (the citation string only), docs/models/GALAXY.md, docs/reviews/CODEX-SCIENCE-M1c.md (status), this file.
## Items (see docs/reviews/CODEX-SCIENCE-M1c.md)
- H1: compute T_eq from luminosity, T⁴ = Σ L_i (1−A) f / (4πσ d_i²) with f = 1/4, summed over stars. Tests: a Sun mass edit at ×0.5 and ×2 (preset 0) and a star–star merge, each against a hand-computed value; T_eq and HZ status must agree in the same scene.
- M1: after a merge whose survivor is a black hole, the radius becomes 2GM/c² in both the config and the core system. Test: a 10 M☉ black hole plus a 1 M☉ star gives R = r_s(11 M☉).
- L1: relabel 13.787 Gyr as Planck 2018 "TT,TE,EE+lowE+lensing+BAO" and drop "as recalled".
- L2: the galaxy f_max band for e near 1. Test at e = 1 − 5e-13.
## Acceptance
- [ ] Rust gates, build-wasm and `node scripts/check.mjs --require-browser` pass (e2e that assert T_eq values may need their expectations re-derived; explain each change).
