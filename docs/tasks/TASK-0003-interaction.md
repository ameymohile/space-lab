# TASK-0003 Accessible experiment
In review. Assigned to Codex HCI lead, task/0003-interaction, assignment commit. Only docs/DESIGN_SYSTEM.md and this file. Depend on M1a and v1. Exclude implementation. Help a beginner predict, inspect and recover from edits.
- [x] Identify people, actions, states, errors. Compare explorer, builder and experiment workflows and recommend design early.
- [x] Specify tokens, grouped controls, keyboard and motion behavior, alternatives and recovery. Compute text and control contrast and give a concrete evaluation protocol. Distinguish hypotheses from observed evidence.

## HCI report, 2026-12-22

- Base f311894, worktree .tools/0003-interaction, supervised by the Codex orchestrator. Changed docs/DESIGN_SYSTEM.md and this record only.
- Sent the paused explorer recommendation before implementation. The populated scene gives learners a baseline, then the inspector introduces edits. Named controls cover subpixel targets.
- Inspected `git status -sb` and `git log -1 --oneline`. Ran `node --input-type=module` with linear sRGB luminance assertions on the six proposed foregrounds and two backgrounds. Passed all 12 pairs. For each 8-bit channel normalized to c in [0, 1], use c/12.92 through 0.04045 and ((c+0.055)/1.055)^2.4 otherwise. Weight RGB by 0.2126, 0.7152, 0.0722. Ratios and thresholds are in DESIGN_SYSTEM.md.
- No design blockers. Independent review pending. Browser and participant checks were not run in this design-only task. Platform and QA should apply the evaluation protocol to the integrated build and reconcile tokens against actual styles.
