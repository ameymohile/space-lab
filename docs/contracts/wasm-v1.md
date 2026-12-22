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

## v1.3 builder and derived observables (accepted 2026-12-22, implemented by TASK-0021)
The adapter depends on `astro-models` by path. Every previous export and preset keeps its behaviour.
- **Preset 2 "Empty space"**: zero bodies, not runnable. `lab_runnable() -> u32` is 1 iff ≥ 2 bodies exist and a System is built. Under fewer than 2 bodies, `lab_step` returns NOT_READY (4), the getters work on the staged config, and the drifts are NaN. The System is (re)built from t = 0 after each builder edit once ≥ 2 bodies exist.
- `lab_add_star(kind: u32, x_m: f64, y_m: f64, vx: f64, vy: f64) -> i32`, z = 0. Kinds:
  - 0 red dwarf, 1 Sun-like, 2 F-type, 3 B-type: astro-models zero-age presets. Their mass, radius, L and T_eff come from relations, classification "empirical fit".
  - 4: the present-day Sun, from observed values (GM from JPL; L☉ = 3.828e26 W and T_eff 5772 K from IAU 2015 B3).
  - 5: a black hole of `10 M☉`. Its radius is the Schwarzschild radius, used as the contact radius. Labelled "Newtonian point-mass approximation; relativistic effects not modelled".
  Names are auto-assigned ("Star 1", …). The first star is placed as given.
- `lab_add_companion(kind: u32, host: u32, separation_m: f64) -> i32`: adds a star on a mutual circular orbit with the host (a binary). Both velocities are set about their barycenter, preserving the host's prior barycentric velocity.
- `lab_add_body(template: u32, host: u32, orbit_m: f64, mass_kg: f64) -> i32`: a circular prograde orbit around `host` in the reference plane, at golden-angle phase by insertion count. `mass_kg` NaN means the template default. Templates:
  - 0–7 Mercury…Neptune, 8 Moon, 9 Pluto: catalog values.
  - 10 super-Earth, 11 mini-Neptune, 12 hot Jupiter, 13 ice giant, 14 ocean world, 15 rocky (Mars-like), 16 asteroid (Ceres-like), 17 comet (Halley-like nucleus): archetypes. Their default mass and radius come from cited sources or mass–radius relations (for example Chen & Kipping 2017), recorded in DATA_SOURCES.md and labelled "generated archetype". A comet is placed on a circular orbit for now; eccentric placement is a later task.
  Mass limits per template are documented, and `lab_template_limit(template, 0|1) -> f64` exposes them. Names: "<Template> 1", …
- `lab_set_state(index, x, y, z, vx, vy, vz) -> i32`: replaces the initial state of a builder body, then rebuilds. INVALID under epoch presets.
- `lab_template_count() -> u32`, `lab_template_name_ptr/len(t)`, `lab_star_kind_count() -> u32`, `lab_star_kind_name_ptr/len(k)`.
- `lab_body(index, field)` adds field 10, body kind (0 star, 1 planet, 2 moon, 3 small body, 4 black hole), and field 11, the template or star-kind id (NaN if none).
- `lab_derived(index: u32, field: u32) -> f64` gives display-only diagnostics computed from the current state:
  - 0: the host index (the body exerting the largest acceleration; NaN for the dominant body).
  - 1, 2, 3: the osculating semi-major axis (m), eccentricity, and period (s) relative to that host (NaN if unbound).
  - 4: the equilibrium temperature (K), summing the flux from all stars at the current distances, with A = the template albedo (default 0.3) and f = 1/4.
  - 5: habitable-zone status relative to the brightest star: −1 too hot, 0 within, 1 too cold, NaN if not applicable (T_eff outside 2600–7200 K, or the body is a star).
  - 6, 7: luminosity (W) and T_eff (K) for stars (NaN for others).
  Every field's classification is documented in ASTRO_MODELS.md and DATA_SOURCES.md.
- The body cap stays 16 (core v1).

## v1.4 encounters (accepted 2026-12-22, implemented after TASK-0021 by the same owner)
- `lab_step` advances each interval with core `step_substepped`, so close passes are resolved by substeps and real contacts merge. Build the System with `with_substeps`.
- `lab_merge_count() -> u32`: merges during the most recent `lab_step` call. `lab_merge(i, field) -> f64`: field 0 the survivor's name index *after* the call, 1 the simulated time of the merge (s), 2 the absorbed body's former catalog slot or index. `lab_merge_name_ptr/len(i)` give the absorbed body's name.
- `lab_last_substeps() -> u32` (the maximum over that call) and `lab_last_min_substep_s() -> f64`.
- `lab_step` stops early once the work budget is spent: at most 2,000,000 trial-force pair evaluations per call. It returns OK with `lab_steps_taken` < count, so the worker stays responsive. Document this.
- A body count dropping to 1 is reported: `lab_runnable` becomes 0 and further steps return NOT_READY.
- Snapshot identity: body indices can shift after a merge. The worker must re-read names every snapshot (it already does).
- **Clarification (v1.3, from TASK-0022):** field 8 (reference orbit) is always the *starting distance from the body's host star*, for builder bodies too. For a moon placed around a planet, it's the moon's initial distance from that planet's star, not from the planet. The frame-origin star gets 0, and a companion star gets its initial distance from the origin star.

## v1.5 follow-ups (accepted 2026-12-22)
- `lab_derived` field 0 (host) uses a **Hill-sphere rule**: the host is the least massive body whose Hill sphere, computed about *its own* host, contains this body, and which is more massive than it. Otherwise the host is the dominant body. The Moon's host is Earth. Fields 1–3 are computed about that host.
- `lab_star_kind_limit(kind, 0|1) -> f64`: builder star mass limits (kg).
- When a star survives a merge, L and T_eff are recomputed from astro-models at the new mass for zero-age kinds. The present-day Sun kind keeps its observed values only if its mass is unchanged; otherwise it switches to the zero-age relation and its derived classification says so.
- A step call that hits the work budget returns OK with `lab_steps_taken < count`. Callers must loop or carry the remainder.
- **v1.5 accepted additions (from TASK-0021):** the Hill radius uses the body's current distance from its own host. L and T_eff are recomputed on any mass change (edit or merge), so they don't depend on history. `lab_derived` field 8 gives the provenance of fields 6–7: 0 observed, 1 zero-age fit, NaN when not applicable.

## v1.6 overlays and builder metadata (accepted 2026-12-22, TASK-0032)
- `lab_template_default(t) -> f64` and `lab_star_kind_default(k) -> f64`: default masses (kg), replacing the worker's probe-at-init.
- `lab_body` field 12: 1 if the body was added by a builder or Nova edit, else 0 (replaces name heuristics).
- `lab_hz_edges(star: u32, edge: u32) -> f64`: Kopparapu 2014 conservative edges (0 inner runaway greenhouse, 1 outer maximum greenhouse), in metres from that star, using its current L and T_eff. NaN outside 2600–7200 K or for non-stars.
- `lab_roche_limit(primary: u32, satellite: u32, rigid: u32) -> f64`: the fluid (0) or rigid (1) Roche limit, in metres, from the bulk densities (astro-models tides from TASK-0029 when merged; otherwise implement the same cited formula in astro-models first).
- `lab_lagrange(primary: u32, secondary: u32, point: u32, axis: u32) -> f64`: L1–L5 (point 1–5) positions in the current snapshot frame (axis 0–2, metres) for the pair's instantaneous separation, using the circular restricted three-body approximation (L1/L2 from the Hill-series or a numerical root of the collinear quintic; L4/L5 at ±60°). Document: "instantaneous, circular-restricted approximation; not valid for comparable masses or eccentric pairs". Positions are always returned for valid, non-degenerate pairs (NaN only for bad arguments or a pair with no orbital plane). Stability comes only from `lab_lagrange_stable(primary, secondary) -> u32`: 1 when the smaller mass fraction μ < (1 − √(23/27))/2 ≈ 0.03852 (Routh 1875), else 0; 0 is also returned for bad indices, so callers check `lab_lagrange` for NaN first. HZ edges are evaluated at the star's current T_eff (the Sun at 5772 K gives 0.9509/1.6772 au; 0.9504/1.6760 are the 5780 K reference values).
