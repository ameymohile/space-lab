# TASK-0005 Wasm adapter and inner-system seed data
Assigned. Owner: Claude Code contributor "adapter" (scientific simulation lead role). Supervisor: Claude orchestrator. Branch task/0005-adapter, worktree .tools/0005-adapter, base 7076e90.

**Value.** The browser can construct, edit and advance the real inner solar system from cited values.
**Contract.** docs/contracts/wasm-v1.md (read in full). Core API is docs/contracts/v1.md. Do not modify crates/simulation-core.
**Allowed paths.** crates/simulation-wasm/**, root Cargo.toml (members line only), docs/DATA_SOURCES.md, scripts/build-wasm.mjs, this file.
**Excluded.** TypeScript, the worker, UI, core physics changes (propose them instead).

## Acceptance
- [ ] DATA_SOURCES.md: for Sun, Mercury, Venus, Earth, Mars give GM (m³/s²), mean radius (m) and semi-major axis (m), each with source URL, retrieval date, version or table, units, uncertainty where published, and the transformation applied (km→m, mass = GM/G). Classify each value as Observed, derived, or model. Note that the phases and circular orbits are synthetic. Verify values against the official pages (JPL SSD astrodynamic parameters / planetary physical parameters, NASA Planetary Fact Sheet, IAU 2015 nominal solar radius). Do not invent values. If a page can't be reached, say so and mark the value unverified.
- [ ] A pure `Lab` (src/lab.rs) and a thin extern "C" ABI (src/lib.rs) exactly as in the contract, including status codes, limits, atomic edits, golden-angle phases, barycentric shift, and the drift normalizations.
- [ ] Native tests: default build has 5 bodies with P ≈ 0 and barycenter ≈ 0; every edit is atomic on failure (state bit-identical); limits are enforced at and just past both bounds; Nova at most once; remove keeps ≥2 bodies and the Sun is not removable; lab_step stops at the first failure and keeps prior steps; Earth's period over one simulated year at 3600 s matches Kepler √(a³/G(M+m)) within a justified tolerance; the drift functions are finite and small after 1 simulated year (state the bound and why).
- [ ] scripts/build-wasm.mjs (Node ≥22, no deps): run cargo with the repo's .tools toolchain if present (RUSTUP_HOME/CARGO_HOME = .tools/rustup, .tools/cargo), else cargo on PATH. Build `-p simulation-wasm --release --target wasm32-unknown-unknown` and copy the result to apps/web/public/lab.wasm (create the dir). Fail loudly.
- [ ] Pass `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, the wasm32 build, and `node scripts/build-wasm.mjs`. Report the exported symbol list (e.g. using `node -e` with WebAssembly.Module.exports) and the file size.
