# TASK-0097: undo confirm-flow follow-ups (CLAUDE-0093 L1, L2)
Base: e3fe0e0. Sole writer: Claude "undo3". Branch task/0097-undo-confirm, worktree .tools/0097-undo-confirm.
- L1: when Ctrl+Z arms the confirm on a running run, the "now day X" must not go stale: either pause on arming (and say so) or update the day live; choose, justify in this file.
- L2: if Undo becomes unavailable while armed (merge, engine loss, edit), withdraw the question visibly and announce why.
Files: apps/web/src/ui/Undo.tsx, tests/e2e/undo.mjs, this file (+ App.tsx wiring only if unavoidable). Each fix gets a failing-before test. Full gate; one commit; no push.

## Outcome (Claude "undo3", 2026-12-22)
### L1: pause on arming (chosen over a live day count)
The first Ctrl/Cmd+Z (or Redo shortcut) on a running run, or one whose Play is on its way, now pauses it and asks: "Paused at day 2.9. Undo restarts this run at day 0. Press Ctrl+Z again, or choose Undo, to go ahead, or Play to keep running." On a run already paused at day > 0 the text is as before ("… (now day 2.5) …").
Why pause rather than update the day live:
- The question is about what will be lost. A live count would keep raising the stake while the learner reads it, and the announced text (read once by a screen reader) would go stale anyway; pausing makes the shown and the announced day both true and fixed.
- Pausing discards nothing and the text says how to resume (Play). The second press pauses too, so this only moves the pause one press earlier.
- A live count would re-render the memoised UndoBar on every snapshot while armed; pausing keeps its props changing only with the log.
The question is shown and announced only after the pause has landed (phase no longer running, transport settled), so the day it names is the day the run stopped at, not the day of the key press (which can differ a lot at fast rates). Its text is built from the current snapshot rather than stored at arming.

### L2: withdraw visibly, with the reason
The question is shown only while the action's own reason (`undoReason`/`redoReason`) is null. When that reason becomes non-null (a merge: "Undo and redo are off…"; engine loss: "The simulation engine stopped…"), or the log moves on without the shortcut (an edit), the question is withdrawn: the bar shows, in the same place, "The question to undo is withdrawn. <reason>" (`#undo-withdrawn`, not in the buttons' aria-describedby) and the same sentence is announced. For an edit the reason is "The run changed after you pressed Ctrl+Z, so Undo now stands for a different change." While an edit or a library replay is still settling, the question is only hidden: the edit either moves the log on (withdrawn as above) or is refused (nothing changed, so the question stands again). Without this hold the edit case first showed the transient "Applying the previous change…" as the reason (seen in the first run of the test). The note goes at the next key or pointer press. A press of the same shortcut after a withdrawal never counts as "again": it refuses with the reason (merge) or asks afresh.
`UndoView.confirm` became `{ text, withdrawn } | null` (memoised), so App.tsx passes it on unchanged and needed no edit. styles.css unchanged (the note reuses `.undo-confirm`).

### Files
apps/web/src/ui/Undo.tsx, tests/e2e/undo.mjs, this file.

### Tests
tests/e2e/undo.mjs, two new steps:
- "undo (CLAUDE-0093 L1): the shortcut's question pauses a running run, so its day stays true": Play, Ctrl+Z; the live region says "Paused at day X. …"; Play is offered again; 1 s later the question text and the clock are unchanged; the question's day matches the clock (within 0.06 d); no edits sent; the second Ctrl+Z undoes.
- "undo (CLAUDE-0093 L2): a question Undo can no longer honour is withdrawn with the reason": three cases, each arming on a paused day > 0 run: a merge (`__deliver merged`; withdrawn note and announcement with the collision reason, question gone, next Ctrl+Z says "Can't undo. …", note cleared, no edits sent); engine loss (`__deliver halted/load`; withdrawn note and announcement; a pointer press clears it); an edit made by synthetic clicks (no key or pointer event; "The run changed after you pressed Ctrl+Z …").
The M6 step's first question regex now expects the paused form (behaviour changed on purpose); all else in it is unchanged.

Fail before (Undo.tsx at base, tests added, build, focused run of the two steps):
| Step | Failure |
|---|---|
| L1 | live region never said "Paused at day … Play to keep running."; it says "Undo restarts this run at day 0 (now day 0.4). Press Ctrl+Z again, or choose Undo, to go ahead." |
| L2 | `#undo-withdrawn` never appeared (locator.waitFor timeout; the question stayed under the disabled Undo) |
Pass after: all 17 undo steps pass in a focused run of the whole suite.

Full gate `node scripts/check.mjs --require-browser`: 23 passed, 0 failed, 0 skipped (e2e smoke (Chrome) 171.2 s, all 17 undo steps included). `tsc` clean; biome reports no errors (the one warning in undo.mjs, unused `NOTHING_UNDO`, predates this change).

### Open issues
- A second Ctrl+Z pressed in the few milliseconds before the arming pause lands (question not yet shown) goes ahead, as before this change.
- The withdrawn note repeats the reason that also shows under the buttons; the repetition is what makes the announcement self-contained.
- An edit that withdraws the question announces after the edit's own message ("Venus removed…"), so in the polite live region the withdrawal replaces it.
- A question withdrawn while the arming pause held the run leaves the run paused (Play resumes it); this is not said in the note.
