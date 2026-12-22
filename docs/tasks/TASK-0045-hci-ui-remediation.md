# TASK-0045 HCI-M1b remediation, panels part
Assigned. Owner: Claude "a11yui". Branch task/0045-hci-ui, worktree .tools/0045-hci-ui, base 10a422e.
**Allowed:** apps/web/src/ui/** except Experiments.tsx, apps/web/src/App.tsx, apps/web/src/styles.css, tests/e2e/ (a new hci-ui.mjs, plus fixes to existing modules that your changes break), docs/reviews/HCI-M1b.md (status column for the items you fix), this file. Not scene/ (TASK-0040). TASK-0044 adds an Experiments panel in parallel; keep your App.tsx edits focused.
## Items (docs/reviews/HCI-M1b.md): N2 (preset radios trigger a dialog on arrow keys; use a choice plus "Load selected…" or buttons), N3 (Library empty-name save: focus the field and announce), N5 (merge-notice dismiss focus), N6 / F9 (transport moves 21 px; stable height), N7 (summary chevrons), N8 (section index / jump links, Learn topics folded), N10 (current system name contrast while running), N11 (compare-table provenance wording for catalog masses), N12 (rate announcement race; "1 simulated day" pluralisation), N13 (mass label rounding vs accepted minimum), N14 (announce the restore banner). Also: N4 now that the builder exists — re-verify that the Empty space text is honest.
**Scope addition (orchestrator):** merge TASK-0040 and apply its styles.css patch (frame rules moved from scene.css, old F6 container block removed) and the App part of N9.
## Acceptance
- [x] Each item fixed or explicitly deferred with a reason, with an e2e check per fix where feasible. Axe clean. Existing e2e still pass.
- [x] `node scripts/check.mjs --require-browser` passes.

## Result
Measured with vite preview and Chrome headless (playwright-core). Checks are in tests/e2e/hci-ui.mjs, called from smoke.mjs. TASK-0040 was merged from task/0040-hci-scene (54a90ea): task/0001-lab did not contain it yet when this ran.

| Item | Fix | Evidence |
|---|---|---|
| N2 | Starting system is the current system as text plus one "Load <name>…" button per other system, each opening the existing dialog. No radios. | Arrow keys on a Load button open no dialog; Enter opens it; Escape returns focus to the button. |
| N3 | A Save or Export refusal focuses the name field, marks it invalid, and announces "Not saved." or "Not exported." with the message. | Focus is on the input; the live region starts "Not saved. Give the scenario a name". |
| N4 | Re-verified with the builder present. Empty space now has its own dialog copy ("Starts with no bodies…") and mode-bar line ("Empty system, no bodies yet"). A system built only from the builder says "Bodies you built, starting states from the builder [Generated]" and "No calendar date". The inspector's Empty space heading, the builder start and the Play refusal were already honest. | Dialog and mode-bar text asserted; axe clean on Empty space. |
| N5 | Dismissing the merge notice focuses Play. | `activeElement` is `#play-button`. |
| N6 / F9 | All three reset hints share one grid cell, so the transport keeps its height. | Play y 735.8 and Pause y 735.8 at 1440×900 (21 px before). An injected merge notice leaves Play at the same y. |
| N7 | Every `details > summary` gets a chevron drawn with borders, with no text, so summary names are unchanged. It points right when closed and down when open. | Compare, Diagnostics, Advanced and More topics: 2 px chevron, which turns when opened; "Compare all bodies" text unchanged. |
| N8 | Section index under Bodies (Selected body, Build, Learn, Library, Sound). Links focus the heading and scroll the inspector. The Learn topics are folded in "More topics (n)". | The Library link focuses `#library-heading` in view, and the Sound link does the same by keyboard. The topic buttons are hidden until the topics are opened. |
| N9 (App part) | At ≤900 px, the mode bar shows "Sandbox" plus a "Model labels" disclosure. The size mode's tag sits at the Body size control. The starting systems move below the transport, in DOM order. Separators are a border, not a text "·". | At 320×640 the orbit view starts at y=257 (481 before; target under 300). There is no "·" content, and axe is clean at 320. |
| N10 | The current system is plain ink-on-amber text, not a disabled radio. | 12.44:1 while running (was 1.29:1). |
| N11 | The compare caption says distance, speed and period are simulated, and mass is the starting input. The 320 px transport summary ends "(simulated)". | Caption and summary text asserted. |
| N12 | "Running at" uses the pending rate. `rateText()` pluralises "day". | Reducer: a play is pending, the rate is set to 1, and a snapshot arrives with rate 20. The region then says "Running at 1 simulated day per second." |
| N13 | Mass limits are shown as the chips fill them (4 significant figures). Typing the shown limit means the exact limit. | The label says "from 5.972e23"; × 0.1 fills 5.972e23. Typing it applies, and setMass is sent with the exact 0.1 × catalog. |
| N14 | When the banner is offered, the announcement is "Simulation ready. Paused at day 0.0. A previous session can be restored from the banner above the view." If the engine was already ready, the note is announced alone. | Live-region text asserted after an edit and a reload. |

TASK-0040 patch applied: the `.viewport-frame` rules moved from scene.css to styles.css; the TASK-0024 `@container plate-frame` block was removed and the `container:` declaration kept. hci-scene.mjs passes.

## Costs and limits
- N8: the Library name field is still tab stop 92 of 99 at 1440×900. The builder adds many stops. The index is the bypass: from the picker, Library is a couple of stops away. Twenty topic stops were folded.
- N9: at narrow widths the starting systems are below the transport (Play at y=1270 at 320×640), so loading another system takes a scroll. The masthead still names the current system at the top.
- N4: "Center: Sun" with no Sun is in scene/ and not changed here.
- Not run: a screen reader (N3, N5, N12 and N14 were checked through focus and live-region text), forced colours, Firefox and Safari, real touch.
