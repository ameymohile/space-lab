# TASK-0081: Kerr null geodesic tracer (Rust + wasm-v1.15)
Base: 56a237a. Sole writer: Claude "kerrray". Branch task/0081-kerr-ray, worktree .tools/0081-kerr-ray. Pair: TASK-0082 builds the view against docs/contracts/kerr-image-v1.md in parallel.
Implement `kerr_ray` exactly per docs/contracts/kerr-image-v1.md: crates/relativity/src/kerr_ray.rs (Boyer–Lindquist or Kerr–Schild; integrate the geodesic with conserved E, L_z, Carter Q, e.g. Mino-time RK with adaptive step or the analytic elliptic form; handle turning points robustly), wasm export in crates/simulation-wasm/src/kerr.rs, typed wrapper in apps/web/src/sim/abi.ts (KerrExports), abi-wasm.mjs coverage. Validate per the contract's accuracy clause (spin 0 vs existing Schwarzschild tracer; capture boundary vs kerr_shadow on 64 directions; g for a face-on disk vs the analytic formula) and measure per-ray cost in release wasm. Document in docs/models/RELATIVITY.md ("Kerr image"). Files: crates/relativity/**, crates/simulation-wasm/src/kerr.rs, apps/web/src/sim/abi.ts (kerr part), tests/e2e/abi-wasm.mjs, docs/models/RELATIVITY.md, this file. Do not touch apps/web/src/relativity/** (TASK-0082). Full gate; one commit; no push.

## Result (kerrray, 2026-12-22)
Implemented to docs/contracts/kerr-image-v1.md with no deviation; no amendment needed. Details, formulas and the full validation table are in docs/models/RELATIVITY.md, "Kerr image".

- `crates/relativity/src/kerr_ray.rs`: `trace_ray(gm, spin, i, α, β, Option<Disk>) -> Output<KerrRay>` (`NumericalApproximation`) and `disk_redshift`. Backward tracing in Boyer–Lindquist coordinates, Mino time, exact E, L_z, Q. Radial motion in u = 1/r as a quartic (start exactly at infinity, second-order form through turning points). Polar motion as a point on the unit sphere (no pole singularity, so face-on observers and L = 0 rays need no special case). Frame-dragging azimuth integrated separately. Dormand–Prince 5(4), tolerance 1e-11, events located by Illinois iteration on the step length. `kerr::mass_length` is now `pub(crate)`.
- `crates/simulation-wasm/src/kerr.rs`: `kerr_ray(gm, spin, i, α, β, disk_in, disk_out, field)`, with a one-entry memo so fields 0–5 of one pixel cost one trace.
- `apps/web/src/sim/abi.ts`: `kerr_ray` in `KerrExports` and `asKerrExports`, `KerrRayField`, `KerrRayOutcome`.
- `tests/e2e/abi-wasm.mjs`: new test for the export (29/29 pass).
- `crates/relativity/tests/kerr_ray.rs` plus a module convergence test.

Validation, measured (tolerance → result): spin 0 vs `trace_light_ray`, 370 rays, 1e-6 rad → 1.67e-11 rad. Capture boundary vs `kerr_shadow`, 20 (spin, i) cases × 64 directions, 1e-3 R → 4.77e-8 R. Face-on disk g vs 1/u^t from the metric, 1e-13 → 2.2e-16. Self-convergence at 1e-11 vs 1e-13 on 1152 high-spin rays: sky 1.3e-11 rad, disk r 7.3e-10 relative, g 1.1e-10, with identical outcomes and crossing counts.

Cost (release lab.wasm, Node, Apple M4 shared by about 9 agents, load average 5.3): 10 grids of 128², median 20.6–28.7 µs per pixel for all six fields (one trace), p99 ≤ 89 µs, max 1.3 ms near the critical curve, 0 NaN in 163 840 pixels. Budget 50 µs median. A 512² image is therefore about 6–7 s of single-thread work, so TASK-0082's progressive (coarse-first) path matters.

Interpretations the contract leaves open (documented, for the orchestrator to confirm):
1. `disk_out_m = 0` (no disk): `disk_in_m` is ignored but must be finite, otherwise NaN.
2. A disk inner edge between r₊ and the prograde light ring is accepted as the contract says. Hits there report outcome 2 and r, but g is NaN because no circular orbit exists.
3. A ray lying exactly in the equatorial plane (i = π/2 exactly, β = 0) has no crossings and never hits the disk. This is measure zero on a grid.
4. For TASK-0082: call fields 0–5 consecutively per pixel. The memo holds only the last input tuple, so interleaving pixels across fields traces again for every field.
5. docs/contracts/wasm-v1.md has no v1.15 entry yet. It is outside this task's files, so the orchestrator should add a pointer to kerr-image-v1.md.

Known assumption: Φ leaves step control for inbound rays inside the prograde light ring, which assumes no radial turning point there. Only φ∞ could be affected if that assumption were wrong.
