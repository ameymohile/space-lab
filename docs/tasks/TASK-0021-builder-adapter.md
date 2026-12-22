# TASK-0021 Builder and derived observables in the adapter (wasm-v1.3)
v1.3, v1.4 and v1.5 implemented (awaiting review). Owner: Claude "builder". Branch task/0021-builder, worktree .tools/0021-builder, base 3c4c993.
**Contract:** docs/contracts/wasm-v1.md v1.3 (binding; propose clarifications in your report). **Allowed:** crates/simulation-wasm/**, docs/DATA_SOURCES.md (template data), the root Cargo.toml only if needed, this file. Don't edit crates/simulation-core or crates/astro-models (consume them; request changes).
## Acceptance
- [x] Every v1.3 export, with native tests: an empty preset isn't runnable; two stars make it runnable; a binary is bound with a correct period (Kepler); a planet around each star of a binary; template defaults and limits; derived values for Earth in preset 1 (a ≈ 1 au, e ≈ 0.017, period ≈ 365.25 d, T_eq ≈ 255 K with A = 0.306, HZ status 0); Venus too hot; a black-hole kind; atomic failures; the 16-body cap; previous presets and tests unchanged.
- [x] Archetype template data is cited (with the source URL and access date). Don't invent radii or masses; if you use a relation, cite it and state its validity domain.
- [x] fmt, clippy -D warnings, cargo test --workspace, and node scripts/build-wasm.mjs all pass. Report the export list.

## Result (v1.3, 2026-12-22)
- Code: `crates/simulation-wasm/src/lab.rs` (builder, templates, derived), `src/lib.rs` (exports), `Cargo.toml` (path dependency on astro-models). Tests: new `tests/builder.rs` (10 tests). Data: docs/DATA_SOURCES.md "Builder (wasm-v1.3, TASK-0021)".
- New exports: `lab_runnable`, `lab_add_star`, `lab_add_companion`, `lab_add_body`, `lab_set_state`, `lab_template_count`, `lab_template_name_ptr/len`, `lab_template_limit`, `lab_star_kind_count`, `lab_star_kind_name_ptr/len`, `lab_derived`; `lab_body` fields 10 and 11; preset 2 "Empty space".
- Previous tests: three assertions changed only because v1.3 changes them by contract (preset count 2 → 3; field 10 is no longer an unknown field, so the probe uses 12; the Nova-radius loop runs over the two catalog presets since preset 2 has no Nova). Everything else is untouched and passes.
- Evidence: `cargo fmt --all --check` clean; `cargo clippy --workspace --all-targets -- -D warnings` clean; `cargo test --workspace` all pass (adapter: 10 builder, 15 lab, 5 horizons, 2 unit); `node scripts/build-wasm.mjs` wrote lab.wasm (82 247 bytes).

## Contract interpretations (v1.3)
1. Earth's Bond albedo is 0.294 on the current NSSDCA sheet (the acceptance text assumed 0.306). T_eq at the epoch is 257.3 K at 0.983 au (255.1 K at 1 au).
2. `lab_remove_body` in preset 2 may remove any index and go below two bodies (then not runnable). Presets 0/1 keep the v1 rule.
3. `lab_add_planet` (Nova) is INVALID in preset 2, which has no Sun at index 0; use `lab_add_body`.
4. `lab_add_companion` takes only builder stars as hosts; the pair's barycenter keeps the host's prior position and velocity.
5. Builder bodies are allowed in presets 0 and 1 (`lab_set_state` is INVALID only under the epoch preset and for non-builder bodies). Coordinates there are heliocentric config coordinates.
6. In preset 2, stored states are replaced by the barycentric ones after each build, so `lab_set_state` writes what `lab_body` reads.
7. Archetype mass limits are [0.5, 2] × the representative's mass, clipped to its Chen & Kipping class; builder star limits are [0.1, 10] × default (Tout domain for kinds 0–3).
8. A zero momentum scale or angular momentum at t = 0 (a builder scene at rest) no longer fails the build; that drift reads NaN.
9. Field 8 follows the v1.3 clarification from TASK-0022 (distance from the host star).

## Open issues
- Host rule "largest acceleration" makes the Sun the Moon's host (a ≈ 1 au for the Moon). Proposal: choose the lightest body more massive than this one whose Hill sphere contains it.
- Builder star mass limits aren't exported; propose `lab_star_kind_limit(kind, 0|1)`.
- ASTRO_MODELS.md is outside this task's files; the derived-field classifications are in DATA_SOURCES.md and need copying there.
- Archetype albedos use the 0.3 default; Ceres- and Halley-like T_eq are lower bounds.

## Result (v1.4 encounters, 2026-12-22)
- Merged task/0001-lab (core v2.1 substepping, contract v1.4). `lab_step` uses `step_substepped` on a `with_substeps` system; merges replay onto the config; work budget 2e6 pair evaluations per call; one body left makes the lab not runnable.
- New exports: `lab_merge_count`, `lab_merge`, `lab_merge_name_ptr/len`, `lab_last_substeps`, `lab_last_min_substep_s`.
- Tests: new `tests/encounters.rs` (5): near miss resolved by substeps without a merge; head-on pair merges and is reported; budget stops at 8334 steps with 16 bodies and returns OK; one body left gives NOT_READY; presets 0 and 1 bit-identical to plain `step`. The unit test `step_stops_at_first_failure_and_keeps_prior_steps` now uses an unresolvable 1 km flyby of 1 kg bodies, because a head-on pair merges under v1.4.
- Note: preset 1 (11 bodies) reaches the budget at 18 182 steps, so a 20 000-step call returns fewer steps there.

## Result (v1.5, 2026-12-22)
- Merged task/0001-lab. `lab_derived` field 0 uses the Hill-sphere rule (Moon → Earth: a = 384 469 km, e = 0.0629, P = 27.29 d). New export `lab_star_kind_limit`. A star whose mass changes (merge or edit) recomputes L and T_eff with `zero_age_star`; the present-day Sun keeps observed values only at its observed mass. Added `lab_derived` field 8 (0 observed, 1 empirical fit) so the classification can be shown. ASTRO_MODELS.md has the derived-field classifications (authorized edit).
- Tests: Moon host test replaces the v1.3 "Moon's host is the Sun" assertion; encounters gained star-kind limits, merged zero-age star L, and a present-day Sun that grows and is edited back.
- Interpretation: the Hill radius uses the current distance from the body's own host, not its osculating a; v1.5 L/T_eff recomputation also applies to mass edits, not only merges, so the rule doesn't depend on how the mass changed.
