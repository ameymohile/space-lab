# TASK-0111: independent review — engine, data, persistence (Codex)
Base: 8a9c67e. Reviewer: Codex. Branch review/0111-engine-data, worktree .tools/0111-engine-data. Review only: change no product code.
Scope (diff 527cff3..8a9c67e): TASK-0094 (catalog photometric check, companion errata, build-tiles naming), TASK-0103 (placeBody frame shift, rollback, circumbinary state, L8 impact times), TASK-0107 (to_stored_frame in crates/simulation-wasm/src/lab.rs; replay effects), TASK-0108 (expectedMerge, save gating, load check, determinism claim), TASK-0098 (load as one undo step).
Look for: physics or frame errors, determinism/replay breakage, saved-scenario compatibility holes, data provenance errors, undo-log inconsistency, tests that pass without testing the claim. Reproduce at least the top findings with commands.
Output: docs/reviews/CODEX-0111.md — findings ranked High/Medium/Low with file:line, reproduction, suggested fix; then what is solid. One commit. No push.
