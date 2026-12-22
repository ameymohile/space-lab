# TASK-0068: black-hole merges resolved inside core
Base: b78c3c6 (task/0001-lab). Sole writer: Claude agent "compact". Branch task/0068-compact-merges, worktree .tools/0068-compact-merges.

## Problem (docs/models/ASTRO_MODELS.md line ~121)
1. Core's merge rule (crates/simulation-core/src/lib.rs ~279) keeps the heavier body and sums volumes. The adapter resets a black-hole survivor's radius to r_s only after `step` returns, so a second merge in the same step interval sees the volume-sum radius.
2. A star heavier than a black hole survives a merge as a star. Physically a black hole cannot be absorbed by a star: the merged object is a black hole.

## Design (orchestrator decision)
- Core gets an optional per-body compact flag (e.g. `Body::compact: bool`, default false; keep existing constructors source-compatible). Merge rule: if exactly one body is compact it is the survivor regardless of mass; if both are compact, the heavier one survives. A compact survivor's radius is 2GM/c² at the merged mass, set inside core's merge, so later merges in the same step see it. Non-compact merges are unchanged (volume sum, heavier survives).
- simulation-wasm marks black-hole bodies compact (star kind end state 4 / BH builder kinds) and drops the post-step reset if it becomes redundant. The survivor's name, kind, generated flag and age follow the existing record_merge rules for the new survivor; black-hole luminosity stays NaN (wasm-v1.9).
- No ABI change. If the merge-event semantics visible through `lab_merge` change (survivor can now be the lighter body), write the exact proposed contract text for docs/contracts/wasm-v1.md in this task file; the orchestrator will paste it.
- Update docs/models/ASTRO_MODELS.md (remove the open item, document the rule, cite that a BH engulfed by/merging with a star leaves a BH — a short honest note with a source, or label it as a modelling choice).

## Tests
Rust: both scenarios above (two merges in one step where the second sees r_s; 20 M☉ star + 10 M☉ BH -> BH survivor with r_s at 30 M☉, momentum conserved). Each must fail on base. Keep all existing tests and wasm/worker/state-fixes/e2e green.

## Files
crates/simulation-core/**, crates/simulation-wasm/**, docs/models/ASTRO_MODELS.md, this task file. Ask before anything else.

## Done when
Focused tests + `node scripts/build-wasm.mjs` + full `node scripts/check.mjs --require-browser` pass; evidence here; one commit; not pushed.

## Scope addition (coordinator, during the task)
Cover CODEX-SECOND-M1c M1 (same 120 s at h = 60 vs h = 120 gave 1 vs 2 merges) and M2 (a merge whose mass increment rounds away skipped the adapter's radius reset) with tests that fail on base.

## Result (compact, 2026-12-22)
### Design as built
- Core (`crates/simulation-core/src/lib.rs`): `System` keeps a private `compact: Vec<bool>` parallel to `bodies`, all false at construction. It is not a `Body` field, so every existing `Body { .. }` literal (16 outside core) compiles unchanged. New API: `System::set_compact(index, bool) -> Result<(), Error>` (INVALID on a bad index, no change) and `System::compact() -> &[bool]`. New `pub const C_M_S = 299_792_458.0`.
- `merge(i, j)`: exactly one compact -> it survives whatever the masses; both or neither -> heavier survives, lower index on ties (unchanged). A compact survivor's radius = 2GM/c² at the merged mass, set inside the merge, so the retry of the same (sub)interval and any later merge in it see r_s. Non-compact merges are bit-for-bit unchanged (volume sum). The flag of the absorbed body is removed with it. Applies to `step_merging` and `step_substepped`; rollback stays atomic (flags live in the cloned trial system).
- Adapter (`crates/simulation-wasm/src/lab.rs`): `compact_system()` builds the core system with every kind-4 body (Origin::Star(5)) marked compact; used by `build` and by `set_step_s` (which re-creates the system and would otherwise lose the flags). The post-step `set_radius` reset is removed; the entry radius is copied from core for every body on every step, so it no longer depends on the `mass_kg != body.mass_kg` guard (M2). Lab's own `C_M_S` now comes from core; `schwarzschild_radius` uses the identical expression, so the radius is bit-identical whichever side set it. `System::set_radius` stays (public API, own test) but the adapter no longer calls it. Survivor name, kind, generated flag and age follow the existing `record_merge`/`retune_age` rules for the survivor's entry; BH L stays NaN.
- No ABI change.

### Proposed contract text (docs/contracts/wasm-v1.md, for the orchestrator)
1. Append to the `lab_merge` bullet (line 85): "Survivor rule (TASK-0068): the more massive body survives (lower index on ties), except that a black hole (kind 4) always survives a merge with a body that is not a black hole, so field 0 can name the lighter body. Two black holes follow the mass rule. The survivor keeps its own name, kind, field 12 and age; the merged mass, position and velocity are as before."
2. In the review clarifications (line 189) replace "After any merge whose survivor is a black hole, its radius is reset to 2GM/c² (TASK-0064)." with "After any merge whose survivor is a black hole, its radius is 2GM/c² at the merged mass. Core sets it inside the merge (TASK-0068), so later merges in the same `lab_step` interval, and the result's independence from `lab_set_step_s`, use that radius; it holds even when the mass increment rounds away in f64."

Outside my files, also stale (proposed, not edited): docs/SCIENCE.md line 29 "The more massive body survives, with ties going to the lower index." -> add "A body flagged compact (`System::set_compact`, black holes in the adapter) survives a non-compact one whatever the masses and takes radius 2GM/c² at the merged mass." apps/web/src/ui/Merges.tsx line 26 "the more massive one surviving" -> "the more massive one surviving (a black hole always survives)".

### Tests (each fails on base b78c3c6, passes on this branch)
Base run: `git archive b78c3c6` extracted to the scratchpad, new test files copied in, `cargo test` there.
- `crates/simulation-wasm/tests/encounters.rs` (compile on base, fail behaviourally):
  - `a_black_hole_survives_a_merge_with_a_heavier_star` (20 M☉ BlueB + 10 M☉ BH): base survivor "Star 1" (the star) vs expected "Star 2"; now BH survives, kind 4, r = r_s(30 M☉) = 88597.502 m, L NaN, age NaN, momentum to 1e-12.
  - `a_second_merge_in_the_same_step_sees_the_black_holes_schwarzschild_radius` (BH, infalling Sun-like star, bystander 9e8 m, h = 60 s; also covers `set_step_s` keeping flags): base 2 merges vs 1; now 1 merge, bystander gap 2.782e8 m.
  - `black_hole_merges_do_not_depend_on_the_outer_interval` (review M1 probe verbatim): base h=60 -> 1 merge, Earth 496323811.125 m out; h=120 -> 2 merges, 1 body. Now both 1 merge, 2 bodies, Earth at 496323811.1249157 vs 496323811.1249392 m (ratio within 1e-9), r = 32485.750847 m.
  - `a_merge_below_half_an_ulp_of_mass_keeps_the_black_holes_radius` (review M2 probe): base radius 29532.500770188402 -> 29586.142124764916 m; now unchanged live and after a rebuild.
- `crates/simulation-core/tests/merging.rs` (on base these do not compile: `set_compact`/`compact` don't exist, 13 E0599 errors). Each includes an unflagged control reproducing the old rule:
  - `a_later_merge_in_the_same_step_sees_the_black_holes_schwarzschild_radius` (flagged: 1 merge, r = r_s(11 M☉); unflagged control: 2 merges).
  - `two_black_hole_merges_in_one_step_end_at_r_s_of_the_total_mass` (2 merges, r = r_s(13 M☉), momentum to 1e-14).
  - `a_black_hole_survives_a_heavier_star` (20 M☉ index 0 + 10 M☉ BH index 1 -> survivor 1, r_s(30 M☉) = 88600.18 m with this test's M☉, v = p/30 M☉ to 1e-12; unflagged control: star survives, volume sum).
  - `compact_pairs_keep_the_heavier_body_and_bad_indices_are_refused`.

### Commands and outcomes
- `cargo fmt --all -- --check`: clean. `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo test --workspace`: 188 passed, 0 failed, 2 ignored (pre-existing ignores).
- `node scripts/build-wasm.mjs`: wrote lab.wasm (201569 bytes).
- `node scripts/check.mjs --require-browser`: 22 passed, 0 failed, 0 skipped, exit 0 (includes wasm, worker, STATE-M1c regressions, vite build, e2e smoke in Chrome 105.8 s). The same gate also passed 22/22 before the M1/M2 tests were added.

### Open issues
- docs/contracts/wasm-v1.md, docs/SCIENCE.md line 29 and apps/web/src/ui/Merges.tsx line 26 still say the heavier body survives; proposed text above (outside this task's files).
- Whole-star accretion into r_s with no ejecta, disruption, accretion light or kick is a modelling choice (documented in ASTRO_MODELS).
- `System::set_radius` is now unused by the adapter; kept as public core API.
