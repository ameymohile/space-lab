# TASK-0106: apply cross-file patches left by 0101/0103/0105 and verify the merged batch
Base: fc2c2b8 (0101–0105 merged, not yet gated together). Sole writer: Claude "integrate". Branch task/0106-integration, worktree .tools/0106-integration.
Apply, each with its test, the exact patches recorded in:
- TASK-0105 task file: App.tsx L4 auto-pause note (+ its nav.mjs test).
- TASK-0103 task file: App.tsx onPlaceCircumbinary wiring (offer "Both stars (circumbinary)"; one Undo removes it) + a browser test.
- TASK-0101 open issues: Transport.tsx narrow selection line uses compareRow/row.reference (then delete Compare's old bodyRow/sunOf exports if unused); builderFlow massHint uses earthMassesText ("1 Earth mass"); App onSelectNova uses bodies.find(isNova) and stops passing earthKg/sunKg; education/fieldHelp.ts distanceFromSun help names the reference body generically (no "the Sun's pull" when it is another body) — text change only, keep science honest.
First run the full gate on the base to see whether the merge itself is green; fix any merge breakage (record it). Files: as the patches need (App.tsx, Transport.tsx, Compare.tsx, builderFlow.ts, education/fieldHelp.ts, tests). Failing-before tests. Full gate; one commit; no push.
