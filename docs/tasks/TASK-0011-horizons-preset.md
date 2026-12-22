# TASK-0011 Solar System epoch preset from JPL Horizons
Assigned. Owner: **Codex** contributor "data". Supervisor: Claude orchestrator. Branch task/0011-horizons, worktree .tools/0011-horizons, base 4eac816.
**Value.** Learners start from where the planets actually were, not idealized circles. This begins M1b.
**Contract.** docs/contracts/wasm-v1.md v1.2 additions (binding). Keep preset 0 behaviour and every existing export unchanged.
**Allowed paths.** crates/simulation-wasm/**, docs/DATA_SOURCES.md, scripts/data/** (an optional reproducible fetch script, never run at build or runtime), this file.
## Acceptance
- [ ] Retrieve Horizons vectors (VECTORS, CENTER=@0 solar system barycenter, REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF, OUT_UNITS=KM-S, a single epoch such as 2026-Jan-01 00:00 TDB) for the Sun, 199, 299, 399, 301, 499, 599, 699, 799, 899 and 999 (Pluto). Use the Horizons API (https://ssd.jpl.nasa.gov/api/horizons.api) if reachable. Record the exact query, retrieval date, ephemeris version (DE440/441) and units in DATA_SOURCES.md. If unreachable, **stop and report**; never invent vectors.
- [ ] GM and radii for the added bodies are cited from JPL SSD as in TASK-0005.
- [ ] Moon–Earth stability at 3600 s: compute and record the local-phase margin. The core's limit is 0.1.
- [ ] Native tests: the preset loads; momentum ≈ 0 after re-zeroing; after 1 simulated year (8766 steps) Earth's heliocentric distance stays in [0.98, 1.02] au and the Moon stays within 3.4e8–4.2e8 m of Earth; mass-edit semantics keep the initial positions; switching presets is atomic; and a **Horizons regression**: integrate preset 1 for 30 days and compare to a second Horizons fetch at epoch+30 d for the planets (store those vectors as a test fixture). Justify the residual bound (expect it to be dominated by omitted bodies/relativity; record the actual residuals).
- [ ] Pass fmt, clippy -D warnings, cargo test --workspace, and node scripts/build-wasm.mjs.
