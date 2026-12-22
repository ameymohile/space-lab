# TASK-0097: undo confirm-flow follow-ups (CLAUDE-0093 L1, L2)
Base: e3fe0e0. Sole writer: Claude "undo3". Branch task/0097-undo-confirm, worktree .tools/0097-undo-confirm.
- L1: when Ctrl+Z arms the confirm on a running run, the "now day X" must not go stale: either pause on arming (and say so) or update the day live; choose, justify in this file.
- L2: if Undo becomes unavailable while armed (merge, engine loss, edit), withdraw the question visibly and announce why.
Files: apps/web/src/ui/Undo.tsx, tests/e2e/undo.mjs, this file (+ App.tsx wiring only if unavoidable). Each fix gets a failing-before test. Full gate; one commit; no push.
