# wasm-v1.7 draft: star age, end state and albedo (TASK-0034, for the orchestrator to fold into wasm-v1.md)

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
