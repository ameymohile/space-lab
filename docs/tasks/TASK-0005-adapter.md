# TASK-0005 Wasm adapter and inner-system seed data
Complete, pending orchestrator review. Originally assigned. Owner: Claude Code contributor "adapter" (scientific simulation lead role). Supervisor: Claude orchestrator. Branch task/0005-adapter, worktree .tools/0005-adapter, base 7076e90 (worktree actually based on bbb13e2).

**Value.** The browser can construct, edit and advance the real inner solar system from cited values.
**Contract.** docs/contracts/wasm-v1.md (read in full). Core API is docs/contracts/v1.md. Do not modify crates/simulation-core.
**Allowed paths.** crates/simulation-wasm/**, root Cargo.toml (members line only), docs/DATA_SOURCES.md, scripts/build-wasm.mjs, this file.
**Excluded.** TypeScript, the worker, UI, core physics changes (propose them instead).

## Acceptance
- [x] DATA_SOURCES.md: for Sun, Mercury, Venus, Earth, Mars give GM (m³/s²), mean radius (m) and semi-major axis (m), each with source URL, retrieval date, version or table, units, uncertainty where published, and the transformation applied (km→m, mass = GM/G). Classify each value as Observed, derived, or model. Note that the phases and circular orbits are synthetic. Verify values against the official pages (JPL SSD astrodynamic parameters / planetary physical parameters, NASA Planetary Fact Sheet, IAU 2015 nominal solar radius). Do not invent values. If a page can't be reached, say so and mark the value unverified.
- [x] A pure `Lab` (src/lab.rs) and a thin extern "C" ABI (src/lib.rs) exactly as in the contract, including status codes, limits, atomic edits, golden-angle phases, barycentric shift, and the drift normalizations.
- [x] Native tests: default build has 5 bodies with P ≈ 0 and barycenter ≈ 0; every edit is atomic on failure (state bit-identical); limits are enforced at and just past both bounds; Nova at most once; remove keeps ≥2 bodies and the Sun is not removable; lab_step stops at the first failure and keeps prior steps; Earth's period over one simulated year at 3600 s matches Kepler √(a³/G(M+m)) within a justified tolerance; the drift functions are finite and small after 1 simulated year (state the bound and why).
- [x] scripts/build-wasm.mjs (Node ≥22, no deps): run cargo with the repo's .tools toolchain if present (RUSTUP_HOME/CARGO_HOME = .tools/rustup, .tools/cargo), else cargo on PATH. Build `-p simulation-wasm --release --target wasm32-unknown-unknown` and copy the result to apps/web/public/lab.wasm (create the dir). Fail loudly.
- [x] Pass `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, the wasm32 build, and `node scripts/build-wasm.mjs`. Report the exported symbol list (e.g. using `node -e` with WebAssembly.Module.exports) and the file size.

## Result (2026-12-22, contributor "adapter")

### Modified files
- `Cargo.toml`: members line only, adding `crates/simulation-wasm`.
- `Cargo.lock`: cargo added the new workspace package entry automatically. This file is outside the allowed paths, but the change cannot be avoided.
- `crates/simulation-wasm/{Cargo.toml,src/lab.rs,src/lib.rs,tests/lab.rs}` (new).
- `docs/DATA_SOURCES.md` (new). `scripts/build-wasm.mjs` (new). This file.
- Generated, not committed (gitignored): `apps/web/public/lab.wasm`.

### Decisions
- `lab.rs` has `#![forbid(unsafe_code)]`. `lib.rs` has `#![deny(unsafe_code)]`, plus one commented `#[allow(unsafe_code)]` on `mod exports`, needed only because the lint flags `#[no_mangle]`. There are no `unsafe` blocks.
- Seed values are verified against the JPL and NASA pages on 2026-12-22 (see DATA_SOURCES.md). Earth uses planet-only GM (no Moon body in the sim). Mars uses system GM (the only one published on astro_par; the difference is ~2.5e-8).
- Contract interpretations 1–6 are listed in DATA_SOURCES.md: phase k = catalog slot (stable across removals); one Nova present at a time, re-add allowed after removal; Nova radius at Earth density; NaN/0/4 for NOT_READY; an INVALID step count gives steps_taken 0; removed catalog bodies come back only via reset.
- The stop-on-failure test is a unit test inside `lab.rs`, because no in-limit config reliably reaches an encounter. It builds a Lab around a head-on two-body System and checks that k committed steps are kept bit-for-bit.

### Commands and actual results
Toolchain: `export RUSTUP_HOME=…/.tools/rustup CARGO_HOME=…/.tools/cargo PATH=…/.tools/cargo/bin:$PATH` (cargo 1.100.1).
- `cargo fmt --check`: exit 0
- `cargo clippy --workspace --all-targets -- -D warnings`: exit 0
- `cargo test --workspace`: core 9 passed; wasm unit 2 passed; wasm integration 14 passed; 0 failed. `--release`: also all ok.
- `cargo build -p simulation-wasm --release --target wasm32-unknown-unknown`: ok
- `node scripts/build-wasm.mjs`: exit 0. It found the toolchain in the ancestor `space-lab/.tools` and wrote `apps/web/public/lab.wasm` (51 095 bytes).
- Exports, from `WebAssembly.Module.exports` in node: memory, lab_add_planet, lab_angular_drift, lab_body, lab_body_count, lab_elapsed_s, lab_energy_drift, lab_limit, lab_momentum_drift, lab_name_len, lab_name_ptr, lab_remove_body, lab_reset, lab_set_mass, lab_step, lab_steps_taken. No imports.
- Node smoke test of the wasm: step before reset gives 4; reset gives 5 bodies, named Sun…Mars when read from linear memory. After 8766 steps the drifts are energy −1.81e-11, momentum 2.72e-15, angular 7.23e-15, bit-identical to native.
- Measured: two-body Earth period error 1.712e-7 (Verlet theory q²/3 = 1.712e-7, tolerance 1e-6); 5-body 9.68e-6 (tolerance 1e-4, physical perturbation budget).

### Limitations
- Circular orbits, coplanar, synthetic phases, no epoch: a model, not an ephemeris.
- The IAU 2015 B3 document text was not re-verified (the identical NASA value was).
- The wasm is 51 KB, unoptimized for size (no wasm-opt, and no per-package panic=abort because the root profile is outside the allowed paths).
- The build script finds `.tools` by walking up ancestor directories, so a worktree uses the main checkout's toolchain.

### Next steps
- The orchestrator should accept or amend the contract interpretations in DATA_SOURCES.md and fold them into wasm-v1.md.
- TASK-0007 (worker) can consume `lab.wasm` per the export list above.
- Optional: set `panic = "abort"` / `opt-level = "s"` in the root release profile to shrink the wasm (an orchestrator decision).
