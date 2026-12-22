# TASK-0052 One navigation across the experiences
Done, awaiting review. Owner: Claude "nav". Branch task/0052-nav, worktree .tools/0052-nav, base 2c1cf86.
**Allowed:** apps/web/src/ui/LabsNav.tsx (new), App.tsx (masthead only), apps/web/src/relativity/RelativityPage.tsx, stellar/*Page.tsx, stars/StarsPage.tsx (header only, not rendering code; TASK-0051 is editing rendering files), styles.css (the orchestrator masthead block only), tests/e2e/nav.mjs (new) plus one smoke line, this file.
## Spec
- One `LabsNav` component used in all four headers: "Solar system lab" (#/), "Black hole lab", "Life of a star", "Nearby stars". The current page is marked with aria-current="page" and visible styling, not colour alone. A disclosure at narrow widths (≤ 900 px, or 200% text); inline links at wide widths. Keyboard: Escape closes the disclosure and returns focus to its summary.
- On every route change, focus moves to the new page's h1 (or main) and the new title is announced politely once, so screen-reader users know the page changed.
- The 320 px N9 budget holds (the orbit view starts above y = 300 on #/, see hci-ui.mjs).
## Acceptance
- [x] e2e: every page reaches every other by keyboard; aria-current is correct; focus lands on h1 after navigation; axe clean on all four; N9 still passes.
- [x] `node scripts/check.mjs --require-browser` passes.

## Result
- `apps/web/src/ui/LabsNav.tsx` (new): one `<nav aria-label="Labs">` in all four headers. Inline links when wide; a `Labs` `<details>` disclosure at `(max-width: 900px), (max-width: 56.25em)` (the em term follows the user's text size). Escape closes it and focuses the summary; choosing a link closes it. The current page gets `aria-current="page"`, weight 700 and a 3 px bar (not colour alone).
- Route-change focus lives in LabsNav, since main.tsx is outside the allowed files. A module-level "lab last shown" means the first load never moves focus. Arriving at a different lab focuses its h1 (adds `tabindex="-1"`, falling back to `main`) and writes "<lab> page" once to a polite `role="status"` in the nav. A deep link to a section (`#/relativity/lensing`) keeps that page's own section focus and is only announced. The solar lab stays mounted while hidden, so it is handled on hashchange after a frame.
- Headers: App masthead, RelativityPage, StellarPage (their old "Labs" lists removed), StarsPage (nav added under the intro, h1 unchanged). styles.css: the orchestrator masthead block now styles `.labs-nav` (44 px targets on coarse pointers) and no longer styles `.masthead-nav`.
- `tests/e2e/nav.mjs` (new, wired into smoke.mjs): 12 keyboard moves at 1440 px (every ordered pair), checking h1 focus, one aria-current, the announcement and the URL, with axe clean on all four labs. At 320 px it checks the disclosure, Escape back to the summary, N9 (orbit top y=289 < 300), a keyboard move to Nearby stars, and axe.
- Outside the allowed list: in `tests/e2e/relativity.mjs`, two link names changed to the spec labels ("Relativity lab" became "Black hole lab", "Inner solar system" became "Solar system lab"). Without that the existing suite fails.
- Gate: `node scripts/check.mjs --require-browser`: 17 passed, 0 failed, 0 skipped; e2e smoke PASS.
- Open: 200% text is covered by the em media query but not tested (headless Chrome cannot set the default font size here). N9 has 11 px of slack at 320 px. `.rel-nav` styles in relativity.css still serve the "On this page" TOC.
