# TASK-0052 One navigation across the experiences
Assigned. Owner: Claude "nav". Branch task/0052-nav, worktree .tools/0052-nav, base 2c1cf86.
**Allowed:** apps/web/src/ui/LabsNav.tsx (new), App.tsx (masthead only), apps/web/src/relativity/RelativityPage.tsx, stellar/*Page.tsx, stars/StarsPage.tsx (header only, not rendering code; TASK-0051 is editing rendering files), styles.css (the orchestrator masthead block only), tests/e2e/nav.mjs (new) plus one smoke line, this file.
## Spec
- One `LabsNav` component used in all four headers: "Solar system lab" (#/), "Black hole lab", "Life of a star", "Nearby stars". The current page is marked with aria-current="page" and visible styling, not colour alone. A disclosure at narrow widths (≤ 900 px, or 200% text); inline links at wide widths. Keyboard: Escape closes the disclosure and returns focus to its summary.
- On every route change, focus moves to the new page's h1 (or main) and the new title is announced politely once, so screen-reader users know the page changed.
- The 320 px N9 budget holds (the orbit view starts above y = 300 on #/, see hci-ui.mjs).
## Acceptance
- [ ] e2e: every page reaches every other by keyboard; aria-current is correct; focus lands on h1 after navigation; axe clean on all four; N9 still passes.
- [ ] `node scripts/check.mjs --require-browser` passes.
