# TASK-0037 HCI and accessibility audit of the integrated build
Assigned. Owner: Claude "audit2". Branch review/0037-hci-audit, worktree .tools/0037-hci-audit, base a8553f3. Read-only for product code.
**Allowed:** docs/reviews/HCI-M1b.md (new), scratch scripts outside the repo, this file.
## Scope
Build and drive the current app in Chrome via playwright-core (see tests/e2e for the patterns) and evaluate it against Nielsen's heuristics, WCAG 2.2 AA (keyboard-only walkthroughs of every panel: the Library, Learn, Compare, the inspector, placement, presets, the merge notice; focus order and visibility; target size 2.5.8; contrast; reduced motion; live-region noise), and scientific-honesty labelling (every model value tagged as observed, fitted or approximation). Check what happened to the earlier findings in docs/reviews/HCI-M1a.md (F1–F14): fixed, partly fixed or open. Take screenshots into the scratchpad. Rank the findings with evidence (selector, steps, measured contrast) and a concrete fix for each.
## Acceptance
- [ ] HCI-M1b.md with a status table for F1–F14 and new findings ranked by severity, each with reproduction steps.
