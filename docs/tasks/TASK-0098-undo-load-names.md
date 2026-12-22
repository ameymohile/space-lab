# TASK-0098: library load as one undo step; invisible-filler names
Base: 527cff3. Sole writer: Claude "undo4". Branch task/0098-undo-load-names, worktree .tools/0098-undo-load-names.
- Implement docs/contracts/scenario-v2.md "Undo: library load": a load/import is one undo step (restores previous preset+log), redo re-applies the load. Update Undo labels ("Undo load “name”").
- Implement scenario-v1 "Revision 2" (Hangul fillers count as invisible) in persistence/scenario.ts with unit tests (current rule on import/write; stored rule unchanged per Revision 1).
Files: apps/web/src/ui/{Undo.tsx,useSim.ts,Library.tsx (load path only)}, apps/web/src/persistence/scenario.ts, tests/e2e/{undo,persistence-unit}.mjs, this file. Each change gets a failing-before test. Full gate; one commit; no push.
