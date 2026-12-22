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
  - 0: the host index (the v1.5 Hill-sphere rule, which replaced v1.3's "largest acceleration"; NaN for the dominant body; −1 for a star pair from v1.16).
  - 1, 2, 3: the osculating semi-major axis (m), eccentricity, and period (s) relative to that host (NaN if unbound; about the pair's barycentre from v1.16).
  - 4: the equilibrium temperature (K), summing the flux from all stars at the current distances, with A = the template albedo (default 0.3) and f = 1/4.
  - 5: habitable-zone status relative to the brightest star: −1 too hot, 0 within, 1 too cold, NaN if not applicable (T_eff outside 2600–7200 K, or the body is a star).
  - 6, 7: luminosity (W) and T_eff (K) for stars (NaN for others).
  Every field's classification is documented in ASTRO_MODELS.md and DATA_SOURCES.md.
- The body cap stays 16 (core v1).

## v1.4 encounters (accepted 2026-12-22, implemented after TASK-0021 by the same owner)
- `lab_step` advances each interval with core `step_substepped`, so close passes are resolved by substeps and real contacts merge. Build the System with `with_substeps`.
- `lab_merge_count() -> u32`: merges during the most recent `lab_step` call. `lab_merge(i, field) -> f64`: field 0 the survivor's name index *after* the call, 1 simulated seconds at the end of the external step containing this merge (all contacts within that step share this upper bound; TASK-0071), 2 the absorbed body's former catalog slot or index. `lab_merge_name_ptr/len(i)` give the absorbed body's name. Survivor rule (TASK-0068): the more massive body survives (lower index on ties), except that a black hole (kind 4) always survives a merge with a body that is not a black hole, so field 0 can name the lighter body. Two black holes follow the mass rule. The survivor keeps its own name, kind, field 12 and age; the merged mass, position and velocity are as before.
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

## v1.7 star age, end state, albedo (accepted 2026-12-22, TASK-0034)


Every earlier export keeps its behaviour. Existing tests pass unchanged. Code: `crates/simulation-wasm/src/lab.rs` (`set_star_age`, `star_age_clamped`, `end_state`, `aged_star`, `Entry::retune_age`). Tests: `crates/simulation-wasm/tests/aging.rs`.

## Where the code differs from the spec (honest choices)
- **Metallicity.** The adapter doesn't store a per-star metallicity. Every generated star (kinds 0–3) is built at the fixed `PRESET_Z = 0.02`, the reference Z of the astro-models presets. "Z used at creation" is therefore always 0.02, and the ages use `main_sequence_star(mass, 0.02, age)`. No metallicity export is added. A per-star Z would need a new builder argument, which is a separate contract change.
- **Star kind.** The kind is the builder kind (`lab_body` field 11) and is fixed for the body's lifetime. Only builder stars can have kinds 0–3, so the catalog Sun of presets 0 and 1 is always kind 4.
- **Rebuild.** simulation-core has no way to change one body's radius in a running System, and core is out of scope for this task. So `lab_set_star_age` rebuilds from t = 0, like every other edit: elapsed time is 0 and the drifts re-baseline. Mass and the initial state are unchanged. Only the radius differs, and it matters only for contact and merging. A rebuild error passes through: for example, ENCOUNTER if the larger radius would overlap another body at t = 0.
- **The age is a parameter.** It is not advanced by `lab_step`. Simulated spans (at most ~2 yr per call) are negligible next to stellar ages.
- **End state for the present-day Sun.** `lab_end_state` also answers for kind 4, from its current mass (1 M☉ → 1, white dwarf). The remnant depends only on mass, and the Sun's mass loss to date is negligible. Kind 4 still has no age.

## Exports
| Export | Behaviour |
|---|---|
| `lab_set_star_age(i: u32, age_s: f64) -> i32` | Sets the age of a generated main-sequence star (builder kinds 0–3). R, L and T_eff come from `astro_models::main_sequence_star(mass, 0.02, age_s)`, and age 0 gives exactly the previous zero-age values from `zero_age_star`. Mass and initial state are unchanged. Rebuilds from t = 0. Atomic: on any failure the lab is unchanged. −0 is stored as +0. Statuses below. |
| `lab_star_age_clamped() -> u32` | What the most recent **committed** edit or `lab_step` call did to an aged star's age: 0 kept (also when no aged star was involved), 1 clamped to the new t_MS, 2 reset to 0. Every committed edit sets it, and only `lab_set_mass` (or a merge during `lab_step`, which reports the maximum code over the call) can make it non-zero. A failed edit leaves it unchanged. 0 before `lab_reset`. |
| `lab_end_state(i: u32) -> u32` | 0 not applicable, 1 white dwarf, 2 WD or NS, 3 NS, 4 NS or BH, from `astro_models::end_state(current mass)`. Applies to star kinds 0–4. 0 for planets, moons, small bodies, black holes (already a remnant), an index out of range, a mass outside 0.1–100 M☉, and before `lab_reset`. Classification: Approximation (literature ranges, single non-rotating star, ~solar Z). |

### `lab_set_star_age` statuses
| Status | When |
|---:|---|
| 0 OK | kind 0–3, finite `0 ≤ age_s ≤ t_MS` (t_MS itself is accepted, τ = 1) |
| 1 INVALID | index out of range; the body is not a kind 0–3 star (the present-day Sun, kind 4, uses observed values; black hole; planet, moon or small body); `age_s` negative, NaN or ±∞; `age_s > t_MS` (left the main sequence); mass outside 0.1–100 M☉ (only reachable after a merger) |
| 2 ENCOUNTER / 3 NUMERICAL | passed through from the rebuild (contact at t = 0) or from a model output that isn't finite |
| 4 NOT_READY | before `lab_reset` |

### Mass changes (`lab_set_mass`, merges in `lab_step`)
A kind 0–3 star with age > 0 keeps its age, clamped to t_MS at the new mass (code 1 if it was clamped). If the model can't evaluate the star at the new mass (out of the 0.1–100 M☉ domain, which only a merger can reach), the age resets to 0 (code 2). L and T_eff then follow the zero-age rule, which is NaN outside the domain. After `lab_set_mass` the radius follows the model at the kept or clamped age. After a merge the radius stays core's merged radius, as in v1.4, and only L and T_eff follow the new mass and age. Going back to a lower mass doesn't restore a clamped age. Rejuvenation by mergers or mass transfer isn't modelled.

## Getters
| Getter | Value |
|---|---|
| `lab_body` field 13 | Age in s. 0 for a newly added kind 0–3 star. NaN for the Sun (kind 4), black holes, every non-star and before `lab_reset`. |
| `lab_body` field 14 | t_MS in s at the current mass and Z = 0.02 (Hurley et al. 2000 eqs. 4–7, Approximation), the same value `lab_set_star_age` compares against. NaN where field 13 is NaN, and for a kind 0–3 star outside 0.1–100 M☉. |
| `lab_derived` field 8 | Provenance of fields 6–7: 0 observed (IAU 2015 B3), 1 zero-age fit (Tout et al. 1996), **2 evolved (Hurley et al. 2000)** when age > 0. NaN when fields 6–7 are NaN. Value 2 is EmpiricalFit for 0.5–50 M☉ and Approximation outside it (ASTRO_MODELS.md). |
| `lab_derived` field 9 | The Bond albedo field 4 (T_eq) uses: the NSSDCA value for catalog templates 0–9 (and catalog bodies), otherwise the 0.3 contract default (Nova, archetypes 10–17). NaN for stars and black holes, out-of-range indices and before `lab_reset`. |

## Real values (tests, 2026-12-22)
- Sun-like (1 M☉, Z = 0.02) at 4.57 Gyr: L = 0.955962 L☉, R = 0.984707 R☉, T_eff = 5751.5 K, t_MS = 11.0031 Gyr. These are bit-identical to `main_sequence_star`, and match ASTRO_MODELS.md's −4.40% / −1.53% against the present Sun.
- Set to 2 M☉ at 4.57 Gyr: the age clamps to t_MS(2 M☉) = 1.1642 Gyr, code 1.
- End states: 1 M☉ → 1, 8 M☉ → 2, 12 M☉ → 3, 30 M☉ → 4, present-day Sun → 1, black hole → 0.
- Two aged 80 M☉ stars merged to 160 M☉: code 2, age 0, t_MS NaN, L NaN, end state 0.

## v1.8 relativity, stateless (accepted 2026-12-22; TASK-0041; ADR-0003)
These exports do not touch Lab state and work before lab_reset. Invalid input gives NaN. Every value comes from crates/relativity.
- `rel_lorentz(beta) -> f64`, `rel_doppler(beta, cos_theta) -> f64`, `rel_aberration_cos(beta, cos_theta) -> f64`. θ is measured towards the source in the rest frame, per RELATIVITY.md.
- `rel_deflection(rs_m, b_m) -> f64`: total deflection in rad from trace_light_ray; +∞ when captured. `rel_deflection_error(rs_m, b_m) -> f64` is its error estimate (0 when captured).
- `rel_closest_approach(rs_m, b_m) -> f64`, in m (+∞ when captured, i.e. no turning point).
- `rel_static_rate(rs_m, r_m)` dτ/dt for a static observer; `rel_orbit_rate(rs_m, r_m)` dτ/dt on a circular geodesic (NaN inside the photon sphere); `rel_redshift(rs_m, r_m)` gives z to infinity.
- `rel_radial_tidal(gm, r_m, length_m) -> f64`: radial tidal acceleration difference 2GM·L/r³. This is exact for a radially infalling or static frame in Schwarzschild in proper units, per MTW §31.2. RELATIVITY.md must state the frame. `rel_spaghettification_radius(gm, length_m, max_accel)` solves r for a given tidal limit.
- `rel_isco(rs_m)`, `rel_photon_sphere(rs_m)`, `rel_critical_b(rs_m)`, `rel_schwarzschild_radius(gm)`.

## v1.9 replace a star (accepted 2026-12-22; TASK-0043)
- `lab_replace_star(i: u32, kind: u32) -> i32`: turns body i, which must be a star (catalog Sun, Horizons Sun, or a builder star), into star kind `kind` (0–5) with the **same mass, position and velocity**. The radius, L, T_eff and provenance follow the new kind's rules at that mass: kind 5 gives a black hole with radius r_s = 2GM/c², L NaN (no starlight; see the clarification below) and T_eff NaN. It returns INVALID if the mass is outside the kind's limits (the black hole limits must include 1 M☉ for the brief's "replace the Sun" experiment; widen them if needed and document it) or if i is not a star. The name is kept unless the kind is 5, which gives "<name> (black hole)". The body becomes a builder body (field 12 = 1), and the age resets to 0. It rebuilds from t = 0, like every edit, and is atomic. For Horizons, it is allowed and keeps the epoch.
- v1.9 clarifications (TASK-0043): a black hole's luminosity stays NaN (as since v1.3), not 0; the UI shows "no starlight". INVALID is also returned when the new name already exists. Field 9 becomes the new kind's default mass. A replaced star is a builder body, so setState accepts it under presets 0 and 2.
- v1.8 clarification (TASK-0041): `rel_aberration_cos` takes θ in the frame where the sources are at rest; `rel_doppler` takes θ in the observer's frame. A renderer starting from rest-frame star directions uses D = rel_doppler(β, rel_aberration_cos(β, cosθ)). At exactly b = b_c, `rel_deflection` is NaN (unclassifiable). The GLSL mirrors are f32 and unchecked; the TS twins are gate-checked (bit-identical).

## v1.10 fast time (accepted 2026-12-22; TASK-0047). Brief: "Time slider: real-time up to ~1 Myr/s"
- `lab_set_step_s(h_s: f64) -> i32`: sets the external step h for later `lab_step` calls. Allowed range 60 s to 30 days (2,592,000 s); anything else is INVALID. The default stays 3600 s. Changing h does **not** rebuild or reset the run; elapsed time continues. The substep guard (v1.4) still bisects every step down to depth 12, so accuracy near close passages is kept. In addition, if a step at the chosen h needs depth > 12 to satisfy the guard, the step fails with ENCOUNTER as today. The worker then lowers h automatically (see worker-v1.7).
- `lab_step_s() -> f64` returns the current h. Elapsed time = Σ h over accepted steps; steps_taken keeps counting steps.
- The work budget (2e6 pair evaluations per call) is unchanged, and `lab_last_work() -> f64` reports the pair evaluations used by the last lab_step call, so the worker can measure cost.
- Documentation must state that energy drift grows with h and that the diagnostics panel stays authoritative.

## v1.11 stateless stellar models (accepted 2026-12-22; TASK-0048)
These do not touch Lab state. Invalid input gives NaN, and the values come from astro-models.
- `astro_ms(mass_kg, z, age_s, field) -> f64`: main_sequence_star. Fields: 0 L (W), 1 R (m), 2 T_eff (K), 3 τ = t/t_MS, 4 t_MS (s), 5 classification (0 EmpiricalFit, 1 Approximation). Past t_MS gives NaN for fields 0–3, while field 4 still returns t_MS.
- `astro_end_state(mass_kg) -> u32`: 0 = invalid, 1–4 as lab_end_state.
- `astro_end_range(edge) -> f64`: the literature envelope edges in M☉ (0: WD/NS lower 7, 1: WD/NS upper 10, 2: BH lower 15, 3: BH upper 25), so the UI never hard-codes them.
- v1.10 clarification (TASK-0047): `lab_set_step_s` returns ENCOUNTER and keeps the old h if the current state cannot start a step of the requested length; INVALID only for h outside 60 s to 30 d.

## v1.12 wormholes, stateless and hypothetical (accepted 2026-12-22; TASK-0059)
These exports read no Lab state, and invalid input gives NaN. Every value is classified Hypothetical: it comes from the Ellis wormhole metric, which describes no known object. The full specification is in docs/models/RELATIVITY.md under "Wormhole adapter".
- `wh_crosses(b0, b) -> u32`: 1 if |b| < b0.
- `wh_turning_point(b0, b)`: +∞ for a crossing ray.
- `wh_deflection(b0, b, side_out)` and `wh_deflection_error(b0, b, side_out)`: side_out is 0 (this side) or 1 (the other side), and must match the ray's actual fate.
- `wh_throat_circumference(b0)`, `wh_radius(b0, l)`, `wh_embedding_z(b0, l)`.
- `wh_trip_time(L, v)`, `wh_trip_proper_time(L, v)`.
- `wh_radial_tidal(b0, l, v, len)`: exactly 0 for this metric. `wh_lateral_tidal(b0, l, v, len)`.

## v1.13 galaxy encounters (accepted 2026-12-22; TASK-0057)
The `gal_*` exports are specified in docs/contracts/galaxy-v1.md and docs/models/GALAXY.md. They keep their own state, separate from Lab.

- Review clarifications (CODEX-SCIENCE-M1c L3): in v1.11 `astro_ms` field 5 (classification) is also NaN past t_MS. The v1.3 host rule "largest acceleration" is replaced by the v1.5 Hill-sphere rule. After any merge whose survivor is a black hole, its radius is 2GM/c² at the merged mass. Core sets it inside the merge (TASK-0068), so later merges in the same `lab_step` interval see that radius, and the radius at a given merged mass does not depend on `lab_set_step_s`; it holds even when the mass increment rounds away in f64. Whether an approach merges or is refused (ENCOUNTER) can still depend on h, because the minimum substep does (CODEX-0068 L1). T_eq (lab_derived field 4) is computed from each star's luminosity, not from its radius (TASK-0064). If any star (`lab_body` field 10 = 0) has a non-finite luminosity (`lab_derived` field 6), fields 4 and 5 return NaN for every body (TASK-0073). A black hole (field 10 = 4) has NaN luminosity by design, contributes no starlight and does not trigger this rule. If no luminous star remains, both fields are NaN.

## v1.14 Kerr (accepted 2026-12-22, TASK-0075)

TASK-0075, stateless. All arguments and returns are f64. No Lab access or reset required. Invalid input or numerical failure gives NaN; this includes valid inputs whose result underflows in f64 (for example `kerr_inner_horizon` at spin 1e-200, or Ω and ω at r ≳ 1e200 m), which return NaN rather than 0 (CLAUDE-0075 L1). GM (`gm`) is positive in m³/s², `spin` is a* in [0, 1), `sign` is exactly +1 prograde or −1 retrograde, angles are measured from the spin axis in [0, π] rad. All inputs must be finite. See docs/models/RELATIVITY.md under Kerr.

- `kerr_outer_horizon(gm, spin)` and `kerr_inner_horizon(gm, spin)` give Boyer–Lindquist radii in m. The inner value at spin zero is the limit 0.
- `kerr_ergosphere(gm, spin, theta_rad)` gives the outer static limit in m. Use π/2 at the equator.
- `kerr_photon_orbit(gm, spin, sign)` and `kerr_isco(gm, spin, sign)` give equatorial radii in m.
- `kerr_efficiency(spin, sign)` gives the dimensionless ideal efficiency 1 − E_ISCO.
- `kerr_orbital_omega(gm, spin, r_m, sign)` gives signed equatorial dφ/dt in rad/s at or above that direction's photon radius. Equality describes light.
- `kerr_frame_dragging(gm, spin, r_m, theta_rad)` gives ZAMO dφ/dt in rad/s strictly outside the outer horizon.
- `kerr_shadow(gm, spin, inclination_rad, n, index, axis)` returns one Bardeen impact coordinate in m at infinity. Integer n is 3–16384 inclusive, integer index is 0 through n−1, axis 0 selects α and 1 selects β. Sample counterclockwise from the rightmost vertex about (−a* sin(i) GM/c², 0) at increments of 2π/n. Close the polyline by joining last to first.

## v1.15 Kerr image (accepted 2026-12-22, TASK-0081)
`kerr_ray(gm, spin, inclination_rad, alpha_m, beta_m, disk_in_m, disk_out_m, field)`, stateless apart from a one-entry cache of the last inputs. Specified in [kerr-image-v1](kerr-image-v1.md), including its clarifications.

## Clarification: input frame for set_state and add_star (accepted 2026-12-22, TASK-0107)
Positions and velocities passed to `lab_set_state` and `lab_add_star` are in the current snapshot frame (barycentric, as every snapshot reports) under every preset. The engine converts them to its stored frame. Before TASK-0107, preset 0 and 1 stored them unconverted, so placements landed off by the barycentre offset (up to ~1e9 m). Saved scenarios with such edits now replay to the point the learner picked; Empty-space saves and all golden fixtures are unchanged bit for bit.

## v1.16 pair host for circumbinary bodies (accepted in principle 2026-12-22; TASK-0110, from the TASK-0103 proposal)
`lab_derived` keeps its field layout. It changes field 0 and fields 1–3 in one case and adds fields 10 and 11. Every other body, field and export is unchanged bit for bit. The golden fixtures and all earlier tests pass unchanged. `lab_derived` is display only and never feeds back into the state.

- **When the host is a pair.** Let h be the body's v1.5 Hill host. Let c be the star or black hole (`lab_body` field 10 ∈ {0, 4}) nearest to h, other than h and the body itself. The body orbits the pair {h, c} when all of these hold:
  1. h is a star or black hole.
  2. h and c are bound to each other: their two-body energy is negative.
  3. The body is outside the pair: it is farther than the h–c separation from both h and the pair's barycentre. This rules out S-type orbits.
  4. The body's two-body energy about the barycentre is negative, with μ = G(m + M_h + M_c).

  Otherwise v1.5 applies unchanged. That covers an unbound body (field 0 is its Hill host, fields 1–3 are NaN) and every body when fewer than two stars exist.
- **Field 0** is **−1**, the pair sentinel. NaN still means only "the dominant body".
- **Fields 1, 2, 3** are the osculating a, e and P about the pair's barycentre (the mass-weighted position and velocity of h and c), with μ = G(m + M_h + M_c). They are NaN when the body is unbound, as before.
- **Fields 10, 11** are the two star indices, lower first. They are NaN unless field 0 is −1. Fields 12 and above are NaN.
- **Why −1, not NaN.** NaN already means "dominant body, no host". A pre-v1.16 reader would therefore say "None: this is the dominant body" and show a barycentric a and P with no host named. −1 is outside every older reader's accepted host range (abi.ts validates an integer in [0, n)). An older UI rejects the snapshot visibly instead of naming one star as the host or misdescribing the body. It fails safe and never mislabels.
- **Worker mapping (abi.ts).** `Body.derived` gains `pair: [i, j] | null`. For a pair host, `derived.host` is `null` and `pair` is set. The validator requires two distinct star or black-hole indices in ascending order, with `host === null`. A missing `pair` reads as null.
  - Consumers that read only `derived.host` see "no host". Overlays skip Roche and Lagrange pairs, and scene scaling falls back to its heuristic. None of them names a wrong star.
  - Readout, Compare and the builder's "Bodies you added" name the host "Star 1 and Star 2 (both stars)".
  - The TASK-0101 host-chain distance stops at the first pair host and measures from the pair's barycentre. A moon of a circumbinary planet is measured from the pair.
  - **worker-v1 clarification (TASK-0028) to amend:** "`derived.host === null` means no host" becomes "no single host: the dominant body, or a pair host when `derived.pair` is set".
- **Classification: approximation.** The two stars are treated as one point mass, which is good to order (a_bin/r)². The run itself stays the engine's exact N-body.
- **Real value** (`crates/simulation-wasm/tests/circumbinary.rs`). Take two ZAMS Sun-like stars 1 au apart and a super-Earth on a circular orbit 4 au from their barycentre. Then field 0 = −1, fields 10 and 11 = 0 and 1, a = 4 au (relative error 1e-9), and P = 2π√(a³/μ) ≈ 2,066 d. Before v1.16, this placement read as unbound about Star 1 (fields 1–3 NaN, "not bound to a host" in the builder list). TASK-0103 saw "Star 1, a 6.02 au, period 5,389 d" for its own case.
- **Known edge.** About 1–1.5 separations from the pair, condition 3 or the Hill rule can flip the host between a single star and the pair with orbital phase. Holman & Wiegert (1999) put stable circumbinary orbits beyond about 2–4 separations, where the host is steady. By the same rule, the outer star of a hierarchical triple is reported as orbiting the inner pair.
