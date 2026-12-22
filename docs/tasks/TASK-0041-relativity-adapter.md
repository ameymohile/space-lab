# TASK-0041 wasm-v1.8 relativity exports, relativity worker, mirrors and golden gate
Done, awaiting review and merge. Owner: Claude "reladapter". Branch task/0041-rel-adapter, worktree .tools/0041-rel-adapter, base 069e1fa.
**Allowed:** crates/simulation-wasm/** (add the rel_* exports in a new module; depend on the relativity crate), crates/relativity/** (only if a needed helper is missing: spaghettification radius, closest approach), apps/web/src/relativity/engine.ts, worker.ts, mirror.ts (new), tests/e2e/relativity-unit.mjs (new), scripts/check.mjs (add a relativity-unit gate after education-unit), package.json (a test script line only), docs/models/RELATIVITY.md, this file.
## Acceptance
- [x] Every v1.8 export, with Rust tests through the extern functions.
- [x] engine.ts and worker.ts implement relativity-ui-v1. The table uses at least 512 samples by default, and the sampling and interpolation error are documented in RELATIVITY.md.
- [x] relativity-unit gate: it loads lab.wasm in Node, checks the mirror functions against the rel_* exports on ≥ 2000 seeded (β, cosθ) points at 1e-6 relative, and checks the table monotonicity and α → 2r_s/b in the weak field.
- [x] All gates pass (`node scripts/check.mjs`; the browser is not needed for this task).

## Result
- `crates/relativity`: added `closest_approach_m` (closed-form periapsis), `radial_tidal_acceleration`, `spaghettification_radius_m`, with 2 tests (12 Schwarzschild tests now).
- `crates/simulation-wasm/src/rel.rs`: all 15 v1.8 exports (`rel_lorentz`, `rel_doppler`, `rel_aberration_cos`, `rel_deflection`, `rel_deflection_error`, `rel_closest_approach`, `rel_static_rate`, `rel_orbit_rate`, `rel_redshift`, `rel_radial_tidal`, `rel_spaghettification_radius`, `rel_isco`, `rel_photon_sphere`, `rel_critical_b`, `rel_schwarzschild_radius`). Stateless, NaN on any `Err`, captured ray = +∞ / 0 / +∞. `tests/relativity.rs` (6 tests) calls the extern functions.
- `apps/web/src/relativity/engine.ts` (`RelEngine`, `createRelEngine`, plus re-exported `DEFLECTION_TABLE`, `tableBOverBc`), `worker.ts` (own lab.wasm instance; pure `createRelRuntime`, `buildDeflectionTable` etc. for Node tests), `mirror.ts` (`lorentz`, `doppler`, `aberrationCos`, `GLSL_SR`). Interface exactly as relativity-ui-v1.
- Table: 512 samples by default, uniform in ln(b/b_c − 1) from 1 + 1e-6 to 1e4. Measured: node error ≤ 3.05e-8 rad; α linear in that coordinate max 5.94e-5 rad / 2.54e-4 relative at midpoints; ln α linear 4.08e-5 relative. Documented in RELATIVITY.md "Deflection table".
- Gate `relativity-unit` (tests/e2e/relativity-unit.mjs): 4000 seeded (β, cos θ) points, worst mirror difference 0; NaN agreement; table monotonicity for three r_s; weak-field limit; interpolation bounds; worker handler. `npm run test:relativity`.
- `node scripts/check.mjs`: 15 passed, 0 failed, 0 skipped (e2e smoke included).

## Deviations and open items
- The gate sits after `abi-wasm` (still after education-unit) with `after: ["build-wasm"]`, because it needs a freshly built lab.wasm; before build-wasm it would test a stale or missing file.
- Doppler angle: wasm-v1.8 says θ is "measured towards the source in the rest frame". `rel_doppler` forwards `doppler_factor`, whose θ is in the receiver's (observer's) rest frame; `rel_aberration_cos` takes θ in the sources' rest frame. RELATIVITY.md "Adapter (wasm-v1.8)" spells this out, including D = doppler(β, aberrationCos(β, cos θ_rest)). Orchestrator may want the contract sentence clarified (I may not edit wasm-v1.md).
- `rel_deflection` at exactly b = b_c is NaN (tracer cannot classify); `rel_closest_approach` there returns 1.5 r_s.
- GLSL_SR is float32 and not executed by any gate; only the TS twins are checked.
