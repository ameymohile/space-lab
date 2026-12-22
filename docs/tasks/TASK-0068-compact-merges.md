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
