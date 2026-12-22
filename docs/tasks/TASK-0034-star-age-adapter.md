# TASK-0034 Adapter wasm-v1.7: star age and end state
Implemented, awaiting review. Owner: Claude "aging". Branch task/0034-star-age, worktree .tools/0034-star-age, base e335db2.
**Allowed:** crates/simulation-wasm/**, docs/contracts/wasm-v1.7-draft.md (new; orchestrator folds it into wasm-v1.md), docs/models/ASTRO_MODELS.md, this file.
## Spec (orchestrator decisions)
- `lab_set_star_age(i, age_s) -> status`: only for generated main-sequence stars (kinds 0–3). It sets L, R and T_eff from `astro_models::main_sequence_star(mass, Z_used_at_creation, age)`. Mass is unchanged, so no dynamics change except the radius (which matters for merges). It returns INVALID for the Sun (kind 4, which uses observed values), black holes, non-stars, a negative or non-finite age, or an age beyond t_MS. Changing the mass keeps the current age, clamped to the new t_MS. If that is impossible, the age resets to 0 and the status says so via `lab_star_age_clamped()`.
- Getters: body field 13 = age in seconds (0 for new generated stars, NaN for non-stars and the Sun), field 14 = t_MS in seconds (NaN when not applicable), and `lab_end_state(i) -> u32` (0 not applicable, 1 white dwarf, 2 WD or NS, 3 NS, 4 NS or BH), from `astro_models::end_state`. Derived field 8 provenance must say "evolved (Hurley et al. 2000)" when age > 0.
- Write the exact ABI into the draft contract file, with every status and NaN case.
- Addition from the orchestrator (mid-task): `lab_derived` field 9 = the Bond albedo T_eq uses (template value or the 0.3 default), NaN for stars and black holes.
## Acceptance
- [x] Tests cover a 1 M☉ star at 4.57 Gyr against the astro-models values, refusal beyond t_MS, refusal for the Sun, mass change with the age kept or clamped, end-state codes for 1, 8, 12 and 30 M☉, and field 13/14 behaviour.
- [x] Rust gates and build-wasm pass. The existing tests pass, with any changes explained.

## Result (Claude "aging", 2026-12-22)
- ABI: `lab_set_star_age`, `lab_star_age_clamped` (0 kept, 1 clamped, 2 reset), `lab_end_state`, body fields 13/14, derived field 8 value 2 and derived field 9. Exact contract: docs/contracts/wasm-v1.7-draft.md.
- Honest deviations, recorded in the draft: the adapter has no per-star metallicity, so Z = 0.02 always. `lab_set_star_age` rebuilds from t = 0 like every edit, because core can't change one radius in place. `lab_end_state` also answers for the present-day Sun (code 1). The age doesn't advance with `lab_step`.
- Evidence: `cargo fmt --all` made no changes, `cargo clippy --workspace --all-targets -D warnings` is clean, and `cargo test --workspace` passes with every existing test unchanged plus 8 new tests in tests/aging.rs. `node scripts/build-wasm.mjs` wrote lab.wasm (152 224 B), which exports all three new symbols.
- 1 M☉ at 4.57 Gyr: L = 0.955962 L☉, R = 0.984707 R☉, T_eff = 5751.5 K, t_MS = 11.0031 Gyr.
- Open: the worker and UI don't read the new exports yet. The reset path (code 2) can only be reached by a merger above 100 M☉.
