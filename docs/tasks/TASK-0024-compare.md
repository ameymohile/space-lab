# TASK-0024 Compare all bodies, plus remaining HCI items
Done, awaiting review and integration. Owner: Claude "ui4". Branch task/0024-compare, worktree .tools/0024-compare, base 5479368.
**Allowed:** apps/web/src/ui/Compare.tsx (new), small edits in App.tsx, Transport.tsx, Editors.tsx and Readout.tsx for the HCI items, a marked block in styles.css, tests/e2e/compare.mjs (new; call it from smoke.mjs like ui-state.mjs), this file. TASK-0023 is editing App.tsx in parallel, so keep your App.tsx diff minimal and localized.
## Acceptance
- [x] HCI F4: a "Compare bodies" table (a real <table> with caption, scope headers and units in the headers): name, distance from Sun (au), speed (km/s), mass (Earth masses), plus period when it becomes available. Sortable by column with a button in the header and aria-sort. It updates while paused and throttles to at most 2 Hz while running, outside any live region. Row click or Enter selects the body.
- [x] HCI F5: at 320 px the clock and selected readings can be seen together, e.g. a compact sticky readout strip that doesn't cover focused controls (check with focus).
- [x] HCI F6: the view legend doesn't cover bodies at 200% text; coordinate through a CSS-only change in your block if possible, and don't edit scene/.
- [ ] The F8–F11 cosmetic items from docs/reviews/HCI-M1a.md, plus generalizing "catalog system" in the Reset wording to "the starting system". F9, F10, F11 and the wording are done; F8 is open (see below).
- [x] npm run check -- --require-browser passes, including compare e2e.

## Result
- F4: `ui/Compare.tsx`, a "Compare all bodies" disclosure under the body picker (closed by default). Caption, `scope="col"`/`scope="row"`, units in the headers, a sort button in each header with `aria-sort` on the sorted column (first press: descending for numbers, ascending for names; Sun's n/a distance stays last). Rows are click targets; the body-name button in each row carries Enter/Space and `aria-current` for the selection. Values pass straight through while paused and are throttled to 500 ms while running (`useThrottled`). Not in a live region. No period column: the snapshot has no period yet.
- F5: a one-line "Earth: 29.785 km/s, 1.000 AU from the Sun" summary inside the transport, below the clock, shown only at max-width 900px. It is in flow, not sticky (DESIGN_SYSTEM forbids sticky elements over focus), and not live.
- F6: CSS only. `.viewport-frame` is an inline-size container; when it is under 48em wide (container em follows the frame's computed font size, so 200 % text triggers it, as do narrow screens and ~1024 px windows) the legend becomes an in-flow band above the canvas. scene.css and Viewport.tsx are untouched.
- F9: `.transport-reset` has a fixed width (min(20rem, 100%)), so Reset no longer moves when its hint changes.
- F10: no rate shows as checked until the first snapshot arrives (Transport checks `elapsedS !== null`); useSim's initial `rate: 5` is unchanged.
- F11: the picker is one column.
- Wording: "Reset to the starting system" in Transport, the halted panel, the confirm dialog title/body and Editors hints.

## Files
apps/web/src/ui/Compare.tsx (new), apps/web/src/App.tsx (+import, Compare under the picker, two Transport props, reset wording), apps/web/src/ui/Transport.tsx, apps/web/src/ui/Editors.tsx (wording), apps/web/src/styles.css (TASK-0024 block), tests/e2e/compare.mjs (new, 8 steps), tests/e2e/smoke.mjs (calls it), tests/e2e/ui-state.mjs (two Reset button names updated; outside the allowed list, needed for the wording change).

## Open
- F8 (tilt glyphs and "Tilt 50°" wording) lives in scene/Viewport.tsx, which this task may not edit. Needs the scene owner: label the extremes ("Flatter"/"Face-on") or "Tilt 50° from top-down".
- useSim.ts still announces "Catalog system restored." after a reset (outside the allowed files); should become "Starting system restored."
- Period column waits for a period field in the snapshot contract.
- The F5 summary and the compare table were checked by e2e and screenshots in headless Chrome only, not with a screen reader.
