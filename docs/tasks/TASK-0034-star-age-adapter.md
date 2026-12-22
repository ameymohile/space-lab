# TASK-0034 Adapter wasm-v1.7: star age and end state
Assigned. Owner: Claude "aging". Branch task/0034-star-age, worktree .tools/0034-star-age, base e335db2.
**Allowed:** crates/simulation-wasm/**, docs/contracts/wasm-v1.7-draft.md (new; orchestrator folds it into wasm-v1.md), docs/models/ASTRO_MODELS.md, this file.
## Spec (orchestrator decisions)
- `lab_set_star_age(i, age_s) -> status`: only for generated main-sequence stars (kinds 0–3). It sets L, R and T_eff from `astro_models::main_sequence_star(mass, Z_used_at_creation, age)`. Mass is unchanged, so no dynamics change except the radius (which matters for merges). It returns INVALID for the Sun (kind 4, which uses observed values), black holes, non-stars, a negative or non-finite age, or an age beyond t_MS. Changing the mass keeps the current age, clamped to the new t_MS. If that is impossible, the age resets to 0 and the status says so via `lab_star_age_clamped()`.
- Getters: body field 13 = age in seconds (0 for new generated stars, NaN for non-stars and the Sun), field 14 = t_MS in seconds (NaN when not applicable), and `lab_end_state(i) -> u32` (0 not applicable, 1 white dwarf, 2 WD or NS, 3 NS, 4 NS or BH), from `astro_models::end_state`. Derived field 8 provenance must say "evolved (Hurley et al. 2000)" when age > 0.
- Write the exact ABI into the draft contract file, with every status and NaN case.
## Acceptance
- [ ] Tests cover a 1 M☉ star at 4.57 Gyr against the astro-models values, refusal beyond t_MS, refusal for the Sun, mass change with the age kept or clamped, end-state codes for 1, 8, 12 and 30 M☉, and field 13/14 behaviour.
- [ ] Rust gates and build-wasm pass. The existing tests pass, with any changes explained.
