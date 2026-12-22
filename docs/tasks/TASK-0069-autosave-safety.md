# TASK-0069: autosave safety and temperature docs (CODEX-SECOND-M1c H1, H2, M3, L1)
Base: 28ec575 (task/0001-lab). Sole writer: Codex. Branch task/0069-autosave-safety, worktree .tools/0069-autosave-safety.

## Scope
Fix the four findings in docs/reviews/CODEX-SECOND-M1c.md that are not about the merge rule (M1/M2 belong to TASK-0068, running in parallel; do not touch crates/**):
- H1: no autosave write until the slot check has completed successfully, or the learner has clicked "Let autosave replace it". Keep the gate closed if the read fails. Test an edit while the slot read is still pending.
- H2: Retry after a worker failure must not overwrite the recovery slot with defaults. Track "dirty since a successful edit" separately from "eligible to save", or reset the autosave revision on a fresh engine. Assert the slot survives Retry and the next deliberate edit saves.
- M3: a stale autosave completion must not clear the warning for a newer revision (generation check or revision-matched clearing).
- L1: docs/DATA_SOURCES.md and education/thermal.ts / Learn text: document the flux sum from luminosity, the black-hole exception (luminosity NaN, no T_eq contribution), and distinguish the photospheric (radiating) radius from the contact radius.

## Files
apps/web/src/ui/Library.tsx, apps/web/src/ui/useSim.ts, apps/web/src/persistence/** only if unavoidable (say why), apps/web/src/education/thermal.ts and Learn text files, docs/DATA_SOURCES.md, tests/e2e/review-app-fixes.mjs (or a new tests/e2e/autosave-safety.mjs registered in tests/e2e/smoke.mjs), this task file. Ask (write it in the task file) before anything else.

## Done when
Each new test fails on base and passes after (record both). Full `node scripts/check.mjs --require-browser` passes. Evidence in this file; one commit; not pushed. Then append a status line to docs/reviews/CODEX-SECOND-M1c.md for H1/H2/M3/L1.
