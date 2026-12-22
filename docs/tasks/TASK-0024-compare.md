# TASK-0024 Compare all bodies, plus remaining HCI items
Assigned. Owner: Claude "ui4". Branch task/0024-compare, worktree .tools/0024-compare, base 5479368.
**Allowed:** apps/web/src/ui/Compare.tsx (new), small edits in App.tsx, Transport.tsx, Editors.tsx and Readout.tsx for the HCI items, a marked block in styles.css, tests/e2e/compare.mjs (new; call it from smoke.mjs like ui-state.mjs), this file. TASK-0023 is editing App.tsx in parallel, so keep your App.tsx diff minimal and localized.
## Acceptance
- [ ] HCI F4: a "Compare bodies" table (a real <table> with caption, scope headers and units in the headers): name, distance from Sun (au), speed (km/s), mass (Earth masses), plus period when it becomes available. Sortable by column with a button in the header and aria-sort. It updates while paused and throttles to at most 2 Hz while running, outside any live region. Row click or Enter selects the body.
- [ ] HCI F5: at 320 px the clock and selected readings can be seen together, e.g. a compact sticky readout strip that doesn't cover focused controls (check with focus).
- [ ] HCI F6: the view legend doesn't cover bodies at 200% text; coordinate through a CSS-only change in your block if possible, and don't edit scene/.
- [ ] The F8–F11 cosmetic items from docs/reviews/HCI-M1a.md, plus generalizing "catalog system" in the Reset wording to "the starting system".
- [ ] npm run check -- --require-browser passes, including compare e2e.
