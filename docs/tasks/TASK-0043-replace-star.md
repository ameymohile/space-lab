# TASK-0043 wasm-v1.9 lab_replace_star
Done (awaiting review). Owner: Claude "replacer". Branch task/0043-replace-star, worktree .tools/0043-replace-star, base 10a422e.
**Allowed:** crates/simulation-wasm/**, docs/models/ASTRO_MODELS.md, this file.
## Acceptance
- [x] Tests (`crates/simulation-wasm/tests/replace.rs`, 8 tests): replacing the preset-0 Sun with kind 5 keeps mass, position and velocity bit for bit for every body. Radius r_s = 2953.2501 m, and L, T_eff and provenance are NaN. After one simulated year the positions are bit-identical to the unreplaced run (0 m difference, no merges). Earth's T_eq and HZ status become NaN. Refused (lab unchanged) for a non-star, a bad index or kind, a mass outside the kind's limits, and a name collision. Horizons keeps its epoch and its vectors. The name rule holds.
- [x] Rust gates (fmt --check, clippy -D warnings, workspace tests) and build-wasm pass. The `lab_replace_star` export is in lab.wasm.
## Evidence
- Commits: c8e3f56 (export and tests), then the docs commit.
- Kinds 0–3 at 1 M☉ give the `zero_age_star` values with age 0. Kind 4 gives the observed values. An aged star resets to age 0.
## Choices and open issues (for the orchestrator)
1. **L = 0 vs NaN.** The contract says kind 5 gives L = 0. The adapter returns NaN for field 6, like every black hole since v1.3, because `apps/web/src/sim/abi.ts` `nullOrPositive` would reject L = 0 in a snapshot. Changing it would need a contract and worker change.
2. **Field 9** becomes the new kind's default mass (10 M☉ for a black hole), as for `lab_add_star`. Kind 4 then keeps observed L and T_eff only at the observed mass.
3. **Name rule.** The suffix isn't stacked (black hole to black hole). A black hole turned back into a star keeps "<name> (black hole)", per the contract text. If the new name already exists (a second "Star 1" after the first became "Star 1 (black hole)"), the edit returns INVALID, because names are identities. The contract doesn't list this refusal. Bodies placed around the renamed star follow the rename.
4. **Black-hole lower limit** is now exactly 1 M☉ (`lab_star_kind_limit(5, 0)`). It was 0.1 × 10 M☉, which already rounded to that value, so behaviour is unchanged.
5. The body becomes a builder body, so under preset 0 `lab_set_state` now accepts it. It stays refused under Horizons.
