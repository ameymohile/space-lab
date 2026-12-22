# TASK-0037 HCI and accessibility audit of the integrated build
Done (review delivered). Owner: Claude "audit2". Branch review/0037-hci-audit, worktree .tools/0037-hci-audit, base a8553f3. Read-only for product code.
**Allowed:** docs/reviews/HCI-M1b.md (new), scratch scripts outside the repo, this file.
## Scope
Build and drive the current app in Chrome via playwright-core (see tests/e2e for the patterns) and evaluate it against Nielsen's heuristics, WCAG 2.2 AA (keyboard-only walkthroughs of every panel: the Library, Learn, Compare, the inspector, placement, presets, the merge notice; focus order and visibility; target size 2.5.8; contrast; reduced motion; live-region noise), and scientific-honesty labelling (every model value tagged as observed, fitted or approximation). Check what happened to the earlier findings in docs/reviews/HCI-M1a.md (F1–F14): fixed, partly fixed or open. Take screenshots into the scratchpad. Rank the findings with evidence (selector, steps, measured contrast) and a concrete fix for each.
## Acceptance
- [x] HCI-M1b.md with a status table for F1–F14 and new findings ranked by severity, each with reproduction steps.

## Result
docs/reviews/HCI-M1b.md. F1–F14: 10 fixed, 3 partly fixed (F5, F8, F9), 1 open (F6, worse at 200% text). New: 4 major (N1 200% text collapses the view, N2 preset arrows open a dialog, N3 Library name error silent, N4 Empty space dead end), 5 minor, 5 cosmetic, 1 static (placement). Placement was not reachable: TASK-0030 is not merged. Harness: scratchpad audit2/ (temporary).
