# TASK-0108: save and share runs that contain a collision (WALKTHROUGH-0100 M8)
Base: 7994951. Sole writer: Claude "collide". Branch task/0108-save-collision-runs, worktree .tools/0108-save-collision-runs.
Accepted design (orchestrator, 2026-12-22): a recipe whose merge happens during playback with NO edit after the first merge is reproducible, because replay is deterministic from preset+edits and the merge happens again when the run plays. So:
- Save/Export/autosave are allowed while the log has no edit after the first merged event. Edits after a merge stay unsaveable (current message, unchanged).
- The saved scenario records, as optional metadata (scenario-v2 amendment, backwards compatible, older readers ignore it), the expected first merge: absorbed name, survivor name, step-end time. On load, after playback reaches that time, the UI checks the merge happened as recorded and says so; if it did not, it says so plainly (no silent mismatch).
- Undo/redo stay off after a merge (unchanged).
Write the scenario-v2 amendment text into docs/contracts/scenario-v2.md ("Known limit" section updated, marked accepted 2026-12-22 TASK-0108). Determinism: verify with a test that two replays of the same recipe merge at the identical step-end time.
Files: apps/web/src/ui/{Library.tsx,replay.ts,useSim.ts (merge/save gating only)}, apps/web/src/persistence/**, docs/contracts/scenario-v2.md, tests, this file. Not App.tsx/Transport/Compare/builderFlow/fieldHelp (TASK-0106), not crates (TASK-0107). Failing-before tests. Full gate; one commit; no push.
