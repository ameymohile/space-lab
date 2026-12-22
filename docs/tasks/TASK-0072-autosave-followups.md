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

## Changes
- L1: `Library.tsx` startup read: when the read returns an offer, autosave is held at the current revision (through a ref) before `checkedStore` is set, so an edit made during the pending read is not written; the next edit after the banner appears saves. The Dismiss text ("replaced after your next change") is now true.
- L2: the autosave error path no longer checks `stale`. A failure is reported while mounted unless a newer autosave has already succeeded (generation counters). The success path keeps the `stale` guard (M3).
- L3, L4: tests only (`allowAutosave` hold and the rev-0 hold clear were already in place).
- Read failure notice now ends "Reload the page to check the autosave again."
- Replay failure: the engine's trailing "The run is unchanged." is dropped from the refused step's message; with earlier steps applied the text says "That step was not applied. The run holds the first N of M steps…", and with none applied "The previous run is unchanged." `useSim.ts` was not changed.
- `tests/e2e/review-app-fixes.mjs`: new steps CLAUDE-0069 L1 (v2 slot, edit during read, banner, slot kept, Dismiss, next edit saves both edits), L2 (64-change run, first autosave put aborted with delivery held, change 65, release: "Autosave failed." shown, slot empty, 64-change notice stays), L4 (failed replay of an `addPlanet` at 1e16 m, message check, worker error, Retry, first edit saves). CODEX-APP #4 now asserts the click alone leaves the version-3 slot (L3). The H1 aborted-read step asserts the reload clause. Interceptor gained a `put-abort` mode.

## Evidence
Each variant reverts one hunk of `Library.tsx`, built with `vite build --outDir <scratch>`, run with the steps matching `0069|#4|#2` in Chrome (scratch runner `autosave2/run-tests.mjs`, log `autosave2/variants.log`).

| Variant | Failing step(s) | Message |
|---|---|---|
| fixed | none (9/9 pass) | |
| R1 no L1 hold | CLAUDE-0069 L1 | replaced the offered session: Last session |
| R2 error path `if (stale) return` | CLAUDE-0069 L2 | "Autosave failed." never appears |
| R3 no `autosaveHeld = recipe.rev` in allowAutosave | CODEX-APP #4 | the click replaced the save (version 2, edits Venus) |
| R4 no `autosaveHeld = null` at rev 0 | CLAUDE-0069 L4 | Expected an autosave with 1 edits |
| R5 no reload clause | TASK-0069 H1 aborted read | notice text not found |
| R6 old replay message | CLAUDE-0069 L4 | a partial run said unchanged |
| base `Library.tsx` (HEAD) | L1, H1 aborted read, L4, L2 | as above (#4 passes on base because the hold exists there; R3 shows the new assertion bites) |

## Limitations
The engine refusal text repeats the edit ("Could not add Nova. Nova could not be added…"); that wording is in `sim/abi.ts`/`replay.ts`, outside this task. Chrome only; multiple tabs not covered.

Gate: `node scripts/check.mjs --require-browser` (exported .tools toolchain, root dist from `vite build`) exit 0, 22 passed, 0 failed, 0 skipped; Chrome smoke 110.3 s.
