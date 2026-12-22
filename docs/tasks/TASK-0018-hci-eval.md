# TASK-0018 HCI evaluation of the integrated M1a build
Assigned. Owner: Claude "hci" (independent of the UI implementers). Branch review/0018-hci, worktree .tools/0018-hci, base 49e88e7.
**Allowed:** docs/reviews/HCI-M1a.md, this file. No code edits.
## Method
Run DESIGN_SYSTEM.md "Evaluation protocol" steps 1–3 against `npm run build` + `vite preview` with playwright-core (channel "chrome"): keyboard-only, 320 px, 200% text zoom, prefers-reduced-motion, axe, screenshot review. Apply Nielsen's heuristics and Norman's principles to the screenshots. Record findings with severity, evidence (screenshot path in the scratchpad), heuristic violated, and the recommended fix. Separate observed results from interpretation, and list the checks you couldn't run (screen reader, real touch).
