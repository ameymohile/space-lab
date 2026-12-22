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
