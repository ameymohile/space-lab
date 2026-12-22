# TASK-0072: autosave follow-ups (CLAUDE-0069 L1–L4 and two scope notes)
Base: current task/0001-lab. Sole writer: Claude agent "autosave2". Branch task/0072-autosave-followups, worktree .tools/0072-autosave-followups.

## Scope (docs/reviews/CLAUDE-0069.md)
- L1: an edit during the pending startup slot read must not overwrite the slot once the read returns an offer; hold autosave until the next edit after the offer appears, so the banner and Dismiss text stay true.
- L2: the M3 `stale` guard must apply only to the success path; autosave failures for an older revision must still be shown.
- L3: test the hold in `allowAutosave` (click does not overwrite until the next change).
- L4: test clearing the old engine's hold at revision 0 (failed replay, Retry, first edit saves).
- Scope notes: after a slot read failure, say a reload retries; the replay-failure message must not say both "unchanged" and hold a partial run — make it accurate.
Each new test fails on base (revert the fix locally to show it) and passes after.

## Files
apps/web/src/ui/Library.tsx, apps/web/src/ui/useSim.ts (only the autosave/revision code; TASK-0071 is concurrently editing the merge-presentation code near lines 264–266, don't touch that), tests/e2e/review-app-fixes.mjs, this task file. Ask before anything else.

## Done when
Full `node scripts/check.mjs --require-browser` passes (smoke uses the repo-root dist/). One commit; no push. Append a status line to docs/reviews/CLAUDE-0069.md.
