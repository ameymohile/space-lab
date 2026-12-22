# Wasm adapter ABI v1 (owner: orchestrator)

`crates/simulation-wasm` is a `cdylib` + `rlib` that depends only on `simulation-core` by path. No third-party crates and no wasm-bindgen. It holds **one** lab instance in a `thread_local!` `RefCell`. The browser worker (`apps/web/src/sim/worker.ts`) is the only caller. Built with `cargo build -p simulation-wasm --release --target wasm32-unknown-unknown`, then copied to `apps/web/public/lab.wasm` (gitignored) by `npm run build:wasm`.

Split it in two: a pure `Lab` type in `src/lab.rs`, which owns config, seed catalog, system and baselines and is tested natively, plus a thin `extern "C"` layer in `src/lib.rs`. The ABI layer contains no science.

## Status codes (i32)
| Code | Name | Meaning |
|---:|---|---|
| 0 | OK | Committed |
| 1 | INVALID | Argument outside documented limits, bad index, or limit reached. Lab unchanged |
| 2 | ENCOUNTER | `Error::CloseEncounter` from core. For `lab_step` the last good state is kept |
| 3 | NUMERICAL | `Error::NumericalFailure` from core. Same rollback guarantee |
| 4 | NOT_READY | No lab yet (call `lab_reset`) |

## Exports
All lengths in m, masses in kg, time in s, velocities in m/s. Frame: right-handed inertial Cartesian, origin at the initial barycenter, so total momentum is ≈ 0 at t = 0.

| Export | Behaviour |
|---|---|
| `lab_reset() -> i32` | Restore the default config (Sun, Mercury, Venus, Earth, Mars at catalog masses, no added body) and build. Elapsed = 0. |
| `lab_set_mass(index: u32, mass_kg: f64) -> i32` | Set the config mass of an existing body, then **rebuild from t = 0** (circular velocities recomputed). Limits: `[0.1, 10] ×` that body's catalog mass. A body added with `lab_add_planet` uses the add limits. Atomic: on any failure, config, system and elapsed time are untouched. |
| `lab_add_planet(orbit_m: f64, mass_kg: f64) -> i32` | Append one generated planet named `Nova`, then rebuild from t = 0. At most **one** added body. orbit ∈ `[0.3, 2.0]` AU, mass ∈ `[0.01, 10]` Earth masses. Atomic. |
| `lab_remove_body(index: u32) -> i32` | Remove a non-Sun body (index ≥ 1), rebuild from t = 0. Must leave ≥ 2 bodies. Atomic. |
| `lab_step(count: u32) -> i32` | Advance up to `count` fixed steps of **3600 s**. `count ≤ 20_000`, otherwise INVALID. Stops at the first failure, keeping every step that committed before it. |
| `lab_steps_taken() -> u32` | Steps committed by the most recent `lab_step` call. |
| `lab_body_count() -> u32` | 0 if NOT_READY. |
| `lab_body(index: u32, field: u32) -> f64` | Fields: 0 mass, 1 radius, 2–4 position xyz, 5–7 velocity xyz, 8 reference orbit radius (m, the Sun = 0), 9 catalog mass (the default for this body, or NaN for Nova). Out of range returns NaN. |
| `lab_name_ptr(index: u32) -> u32`, `lab_name_len(index: u32) -> u32` | UTF-8 name in static memory. 0 / 0 if out of range. |
| `lab_elapsed_s() -> f64` | Simulated seconds since the last rebuild. |
| `lab_energy_drift() -> f64` | `(E − E₀) / |E₀|` |
| `lab_momentum_drift() -> f64` | `|P − P₀| / Σ mᵢ|vᵢ|₀`. P₀ ≈ 0 in this frame, so a relative norm would be meaningless (review finding 1). |
| `lab_angular_drift() -> f64` | `|L − L₀| / |L₀|` |
| `lab_limit(kind: u32) -> f64` | 0 mass-scale min (0.1), 1 mass-scale max (10), 2 add-orbit min (m), 3 add-orbit max (m), 4 add-mass min (kg), 5 add-mass max (kg), 6 step seconds (3600), 7 max steps per call (20 000). Others return NaN. The UI reads its limits from here, never from duplicated constants. |

## Initial conditions (model, not observation)
- Seed values per body: GM (m³/s²), mean radius (m), semi-major axis (m). Mass = GM / G. The values and provenance are in `docs/DATA_SOURCES.md` and must be cited there.
- All planets are coplanar (z = 0) and prograde (counter-clockwise seen from +z) on **circular** orbits at the semi-major axis. **Phases are synthetic**: body k (k ≥ 1, catalog order, then Nova) starts at angle `k × 2.399963 rad` (the golden angle) from +x. This is deterministic and not an ephemeris. The UI must label it.
- Planet speed relative to the Sun is `√(G(M_sun + m)/a)`, with direction ẑ × r̂. Then shift every position and velocity so the barycenter sits at rest at the origin.
- Baselines E₀, P₀, L₀ and Σm|v|₀ are captured right after a successful rebuild.

## Clarifications (v1.1, accepted 2026-12-22 from TASK-0005)
1. Phase index k is the body's **catalog slot** (Mercury 1 … Mars 4, Nova 5), not its current array index. Removing a body never shifts the others' starting phases.
2. "At most one added body" means one Nova at a time. A new one may be added after the previous one is removed.
3. Nova's radius assumes Earth's bulk density: R = R⊕ (m/M⊕)^(1/3).
4. Before `lab_reset`: f64 getters return NaN, u32 getters return 0, edits return 4, and `lab_limit` still works.
5. `lab_step` with an invalid count leaves `lab_steps_taken` = 0. A count of 0 returns OK.
6. A removed catalog body returns only through `lab_reset`.

## v1.2 additions: presets (accepted 2026-12-22, implemented by TASK-0011)
- `lab_preset_count() -> u32`, `lab_preset_name_ptr(id) -> u32`, `lab_preset_name_len(id) -> u32`.
- `lab_load_preset(id: u32) -> i32`: build preset `id` from t = 0 and make it the current preset. Atomic, and INVALID for an unknown id. `lab_reset` restores the **current** preset's default config. Preset 0 remains the idealized inner system, and it stays the startup default.
- Preset 1, "Solar System (JPL Horizons)": Sun, Mercury–Neptune, the Moon and Pluto from Horizons barycentric state vectors at one fixed epoch (TDB), in the ICRF/ecliptic frame documented in DATA_SOURCES.md. No synthetic phases. The vectors are a static, cited dataset compiled into the adapter, with no runtime network.
- `lab_epoch_jd_tdb() -> f64`: preset epoch as a TDB Julian date. NaN for idealized presets.
- Edits under an epoch preset: `lab_set_mass` changes the mass and **keeps** the observed initial positions and velocities (it doesn't recompute velocities). It then rebuilds from t = 0 and re-zeroes the barycenter. The UI must say this. `lab_add_planet` places Nova on a circular heliocentric orbit in the reference plane at golden-angle slot 1 + body count. Field 8 (reference orbit) = initial heliocentric distance.
- Field 9 (catalog mass) for epoch bodies = GM/G from the cited GM.
