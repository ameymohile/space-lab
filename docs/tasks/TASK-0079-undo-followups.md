# TASK-0079: undo follow-ups (CODEX-0074 M1, L1–L4)
Base: current task/0001-lab. Sole writer: the TASK-0074 Claude agent. Branch task/0074-undo-redo (continue; merge task/0001-lab into it first), worktree .tools/0074-undo-redo.

Fix docs/reviews/CODEX-0074.md:
- M1: undo target built without the 64-edit cap; the cap stays for Save, Export, autosave.
- L1: synchronous in-flight ref so two activations in one task can't start two replays.
- L2: Undo while Play/Pause is pending: pause (or block with a visible reason) and keep the redo stack when nothing was applied.
- L3: focus fallback when undo removes the focused control (picker's checked radio, else the Undo button).
- L4: visible error text in the undo bar for a failed undo/redo (keep the live-region announcement).
- Wording: make clear a library load starts a new edit history only if that is true; otherwise reword "since the last reset or system load".
Each fix gets an e2e step in tests/e2e/undo.mjs that fails with the fix reverted. Full gate passes; one commit; no push. Append a status line to docs/reviews/CODEX-0074.md.

## Outcome (TASK-0074 Claude agent, 2026-12-22)
### Changes per finding
- M1: `Undo.tsx` builds the undo target directly from the edit log (preset, then the accepted edits before the last), not through `parseScenario`, so the 64-edit cap no longer turns Undo off. Save, Export and autosave keep the cap. The "Undo is off: …" reason is gone.
- L1: `inFlight` ref set synchronously in `onUndo`/`onRedo` before any state update, checked with the render values, cleared next to `setWorking(null)`. A second activation in the same task is refused ("Can't undo. Undoing or redoing a change…").
- L2: `useSim` gains `playSent()`, a synchronous read of the last Play/Pause sent (cleared on `ready` and `halted`). Undo and Redo pause when the phase is running or Play was sent, so a pending Play is paused before the replay. A failed undo that applied nothing (`applied === 0`) keeps the redo stack.
- L3: if the focused control is gone after the rebuild, focus goes to the picker's checked radio, else to the Undo button.
- L4: the last undo or redo failure shows as visible error text (`.undo-error`) in the undo bar, as well as in the live region. It stays while the edit log is at the revision the failure left and is cleared by the next successful undo or redo (or any other change).
- Wording: a library load replays its preset load and then its edits, so its edits can be undone. The reason now reads "Nothing to undo. Changes are counted from the last Reset or change of starting system." The scenario-v2 Undo note says the same and says the cap does not apply to undo.

Files: apps/web/src/ui/Undo.tsx, ui/useSim.ts (`playSent`), App.tsx (passes `error`), styles.css (TASK-0074 block: `.undo-error`), tests/e2e/undo.mjs, docs/contracts/scenario-v2.md, this file, docs/reviews/CODEX-0074.md (status line).

### Evidence
New steps in tests/e2e/undo.mjs (the instrumentation gained `__mangle`). With each fix reverted in turn (build, run the undo suite, restore), its step fails:
| Fix reverted | Failing step and message |
|---|---|
| M1 (cap check put back) | "undo (CODEX-0074 M1): a run over 64 changes can undo back under the cap": "Undo is off: A scenario can hold at most 64 edits." |
| L1 (no in-flight ref) | "undo (CODEX-0074 L1): two activations in one task start one replay": sent loadPreset,loadPreset,removeBody,removeBody,removeBody |
| L2 pause on pending Play | "undo (CODEX-0074 L2): Undo while Play is pending pauses, keeps the stack": "Could not undo … Pause before editing." |
| L2 keep stack when nothing applied | "undo (CODEX-0074 L4, L2): …": redo stack dropped |
| L3 (no fallback) | "undo (CODEX-0074 L3): focus lands on the picker when undo removes it": focus on BODY |
| L4 (no visible error) | "undo (CODEX-0074 L4, L2): …": `.undo-error` never appears |
| Wording (old text) | "undo: fresh run shows both reasons…" and the merged-run step fail on the reason text |

With all fixes in place, all 11 undo steps pass. Full `node scripts/check.mjs --require-browser`: 22 passed, 0 failed, 0 skipped (e2e smoke 129.7 s, including reflow, N5, N9 and TASK-0062/0066).

### Open issues
- `playSent()` stays "play" after a run that the worker paused for a reason other than `halted` (none exists today). An extra Pause is harmless.
- Earlier TASK-0074 open issues remain: a canvas placement takes two undos, a Reset or preset load cannot be undone, undo cost grows with the recipe (now also past 64 edits), and `loadBlockedNow()` says "A scenario is loading." during an undo replay.
