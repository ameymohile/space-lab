# TASK-0061 First-visit orientation (ROADMAP M6 usability)
Assigned. Owner: Claude "tour". Branch task/0061-tour, worktree .tools/0061-tour, base 9eb2486.
**Allowed:** apps/web/src/ui/Tour.tsx (new), App.tsx (mount only), styles.css (a marked block), tests/e2e/tour.mjs plus one smoke line, and fixes to existing e2e modules if the tour would block them (prefer a test-only localStorage/URL flag to skip it), this file. TASK-0060 is editing App.tsx in parallel.
## Spec
- On the first visit only (a localStorage flag; it works without storage too, in which case it shows once per session), offer a small non-modal "New here? Take a 1-minute tour" card. It must not trap focus or steal it on load. It is dismissible, and reachable later from a "Tour" link near the section index.
- The tour is 5–6 short steps that point at real controls (Play, rate, select a body, the inspector's derived values, Build, What if?, Other labs). Each step moves focus to its target, with a visible highlight and a text bubble that is a labelled dialog (or a non-modal region; justify with HCI reasoning). Escape ends it; Back and Next work by keyboard. Under reduced motion there is no animated transition. It respects 320 px and 200% text.
- No tracking; the only storage is the seen flag.
## Acceptance
- [ ] e2e: the card appears on a fresh profile and not after dismissal; a full keyboard tour; Escape returns focus to where it was; axe clean at each step; existing suites unaffected.
- [ ] `node scripts/check.mjs --require-browser` passes.
