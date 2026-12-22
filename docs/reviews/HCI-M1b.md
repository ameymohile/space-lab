# HCI and accessibility audit of the integrated build (TASK-0037)

Evaluator: Claude "audit2". I am independent of the UI implementers. This is a single-evaluator inspection, not a usability test. No participants took part, so nothing here is observed user behaviour. Severities use Nielsen's 0 to 4 scale. They are one evaluator's judgement, and the group should re-rate them.

## Setup

- **Build:** branch review/0037-hci-audit at e7df22b (base a8553f3 plus task assignments; no app code differs). `vite build` 8.4.5 was green (bundle 933 kB, existing chunk-size warning). lab.wasm came from apps/web/public.
- **Driver:** served by `vite preview` and driven by playwright-core 1.66.1 with installed Google Chrome (channel "chrome", headless) on macOS (Darwin 27.3).
- **axe:** axe-core 4.14.1, tags wcag2a/2aa/21a/21aa/22aa and best-practice.
- **Contrast:** measured in the page. For each visible text node, I composited its colour and opacity over the nearest opaque ancestor background, then applied the WCAG luminance formula.
- **Harness and evidence:** `/private/tmp/claude-501/s/519490341426/scratchpad/audit2/`. Scripts are `base.mjs`, `contrast.mjs`, `fchecks.mjs`, `panels.mjs`, `misc.mjs` and `tenth.mjs`, with JSON output alongside. Screenshots are in `shots/`, and the names below are relative to it. The scratchpad is temporary: rerun the scripts to regenerate the evidence.
- **Method:** I used DESIGN_SYSTEM.md protocol steps 1 to 3, Nielsen's 10 heuristics, Norman's principles, WCAG 2.2 AA, and the EDUCATION.md labelling rules.
- **Placement not reached:** the placement panel was not reachable. `Viewport` accepts a `placement` prop, but `App` never passes one, because TASK-0030 (builder UI) is not merged. Placement got a static read only (see S1).

## Status of HCI-M1a findings

Totals: **10 fixed, 3 partly fixed, 1 open.**

| # | M1a finding | Status | Evidence in this build |
|---|---|---|---|
| F1 | Focus dropped to body after edits | **Fixed** | Keyboard Apply puts focus on `#mass-trigger`. Add Nova focuses `#body-Nova`. Reset confirm focuses `#body-heading`. Retry focuses `#play-button` (`fchecks.json`). The same class of bug is back in the merge notice (N5). |
| F2 | Field errors not announced | **Fixed** | Mass "lots" announces "Not applied. Enter a number…" and focus stays in the field. An invalid Nova announces both errors and focuses the orbit field. The Library name field repeats the bug (N3). |
| F3 | Editing below the fold | **Fixed** | "Change starting conditions" sits directly under the body heading. `#mass-trigger` is at y=491 at 1440×900 (`01-ready-1440.png`). |
| F4 | Comparing needs memory | **Fixed** | "Compare all bodies" is a `<table>` with sortable `aria-sort` headers and row buttons that select the body (`34-compare.png`). |
| F5 | 320 px: clock and values apart | **Fixed (TASK-0040 viewport, TASK-0045 App: canvas at y=257 at 320×640)**, was Partly fixed | The transport now shows "Earth: 29.785 km/s, 1.000 AU from the Sun". But the first 640 px screen still holds no orbit: the canvas starts at y=481 and Play at y=941 (N9). |
| F6 | 200% text: legend covers bodies, canvas text fixed | **Fixed (TASK-0040)**, was Open (worse) | The legend is now in flow, but the camera dock overlaps it and the orbital view collapses to 6 px (N1). Canvas labels are still a fixed 14/12 px (`labels.ts:125`). |
| F7 | Mass editor ignores Escape, loses draft | **Fixed** | Escape closes the editor and focuses the trigger. "1e25" survives Earth → Mars → Earth. |
| F8 | Tilt mapping ambiguous | **Fixed (TASK-0040)**, was Partly fixed | The glyphs became "Tilt −" and "Tilt +", but the meaning of 0° and the direction live only in `title` tooltips. Keyboard and touch users can't see them. The visible "View tilt 50°" never says what 0° is. |
| F9 | Reset button shifts | **Fixed (TASK-0045: Play and Pause both at y=735.8)**, was Partly fixed | Reset no longer moves sideways (x=777 both ways). The whole transport now moves 21 px down on Play (N6). |
| F10 | Rate 5 d/s before load | **Fixed** | No rate is checked on the load-failed screen. |
| F11 | Picker arrows not spatial | **Fixed** | The picker is one column (all `li` at x=1105). |
| F12 | Unexplained disabled states, stray dashes | **Fixed** | Play is described by "The simulation engine stopped. Use Retry to reload it." The Reset hint reads "Available once the engine is running." The stray dashes and the caption are gone (`12-load-failed.png`). |
| F13 | Amber "Sandbox" | **Fixed** | `.mode-name` colour is #F5F1E8. |
| F14 | Rate wraps unevenly at 320 | **Fixed** | 2×2 grid of 118×44 segments. |

## What passes (keep)

- **axe:** 0 violations in every state tested: ready, all disclosures open, Empty space, Horizons, merge notice and 320 px.
- **Contrast:** the lowest enabled text is 8.75:1 (secondary text on the surface). Every control edge is at least 3:1. The one failure is a disabled label (N10).
- **Focus:** 68 tab stops at 1440. Every stop shows the 3px #97DEFF outline, none is obscured, and the focused element is always scrolled into view inside the inspector. Tab order follows the reading order.
- **Target size (2.5.8):** every authored target is at least 24×24. The exceptions are exempt: inline text links in sentences, and the sr-only file input, whose visible label is 196×32. At 320 with coarse pointer, everything is at least 44 px tall. Zoom and reset camera are 36×44, so they pass AA but miss the design system's 44 px aim.
- **Reduced motion:** no CSS transitions or animations, and camera "Fit all" jumps without easing. The same holds without the preference.
- **Live region:** one polite region. While running, only discrete messages arrive: start, rate and pause. Nothing is announced per frame, including with sonification on.
- **Dialogs:** they open on Cancel, state what is lost, and return focus to the opener. Library delete focuses the Library heading and announces. Rename Escape returns focus to Rename. Import errors are shown and announced.
- **Scientific labelling:** every inspector fact carries a text tag. Examples:
  - Jupiter's mass is "Derived from JPL GM and G" plus "System mass".
  - Its radius is "Measured (JPL/NASA)" and its starting distance "Observed (JPL Horizons)".
  - Speed and position are "Simulated". Semi-major axis is "Osculating, simulated".
  - Equilibrium temperature is "Approximation" and the habitable zone "Empirical fit".
  - The mode bar separates "Observed (JPL Horizons)" day-0 vectors from "Simulated" Newtonian motion.

## New findings (severity-ranked)

Remediation status. TASK-0045 fixed N2, N3, N4 (re-verified, with the copy fixed), N5, N6, N7, N8, N9 (App part), N10, N11, N12, N13 and N14. The checks are in tests/e2e/hci-ui.mjs, and the evidence is in docs/tasks/TASK-0045-hci-ui-remediation.md. N1 and S1 were fixed by TASK-0040. "Center: Sun" with no Sun (N4) is still open in scene/.

### N1 (3, major): At 200% text the orbital view collapses and the camera dock covers the legend
- **Criteria:** WCAG 1.4.4 Resize Text, 1.4.10 Reflow (loss of content through overlap). Nielsen 1.
- **Reproduce:**
  1. Open the app at 1280×800.
  2. Run `document.documentElement.style.fontSize = '200%'`.
- **Evidence:**
  - `.viewport-frame` stays 320 px tall. The legend (now `position: static`) takes 313 px of it. `.plate-dock` (200 px) overlaps the legend by 210 px, and the canvas is left **6 px** tall (`misc.json` text200_1024).
  - At 1440 the legend text runs under Fit all, Center and Tilt ("Merged labels mark bodies…" is unreadable), and only a 40 px strip of orbits remains (`22-text200-1440.png`, `42-text200-1280.png`).
  - "View tilt 50°" and "Center" did not scale.
- **Cost:** a low-vision user who enlarges text loses the simulation itself, which is the product.
- **Fix:**
  - Lay out `.viewport-frame` as a grid: legend row (in flow, collapsible "Legend" disclosure), canvas row with `min-height: max(240px, 40vh)`, then the dock row in flow below the canvas, wrapping. Do not position the dock absolutely once the root font size exceeds 16 px; a container query on the frame width works.
  - Size the canvas labels from `getComputedStyle(document.documentElement).fontSize`. This closes F6.

### N2 (3, major): Arrow keys in "Starting system" open a load dialog
- **Criteria:** WCAG 3.2.2 On Input. Nielsen 3, user control. Norman, slips.
- **Reproduce:**
  1. Press Tab once. The first stop is the checked preset radio.
  2. Press ArrowRight.
- **Evidence:**
  - "Load Solar System (JPL Horizons)?" opens at once (`30-preset-arrow-dialog.png`).
  - After Escape, focus sits on the unchecked "Solar System" radio while "Inner System" stays checked.
  - A second ArrowRight opens "Load Empty space?". ArrowLeft from the checked radio wraps straight to the Empty space dialog.
  - The options cannot be browsed by keyboard or by a screen reader's radio navigation without a modal for every step.
- **Cause:** `onChange={() => setAskPreset(p)}` on native radios (App.tsx). Arrow keys fire `change`.
- **Cost:** the first control a keyboard user meets triggers a destructive-sounding modal on the most natural key. Focus and checked state disagree afterwards.
- **Fix:** do not use selection-follows-focus radios for a committing action. Render three buttons, the current one with `aria-current="true"` and a check: "Inner System (current)", "Load Solar System…", "Load Empty space…". Each non-current button opens the existing dialog. Alternatively, keep the radios as a staged choice and add one "Load selected system…" button.

### N3 (3, major): The Library name error is not announced, and focus stays on Save
- **Criteria:** WCAG 3.3.1 Error Identification, 4.1.3 Status Messages. Nielsen 9. Same class as F2.
- **Reproduce:**
  1. In Library, clear "Scenario name".
  2. Activate "Save current experiment".
- **Evidence:**
  - The text "Give the scenario a name of 1 to 80 characters." appears under the field.
  - `document.activeElement` stays on the Save button.
  - The live region still holds the previous message ("Earth mass applied…") (`panels.json` library.emptyNameFocus and emptyNameLive).
  - The mass editor and the Nova form both handle this correctly.
- **Cost:** a screen-reader user presses Save and hears nothing. They cannot tell a save from a refusal.
- **Fix:** in `save()` on `!scenario.ok`, focus the name input and call `deps.sim.announce("Not saved. " + message)`. Do the same in `exportCurrent`. Add an e2e assertion next to the F2 ones.

### N4 (3, major): "Empty space" is a dead end with wrong status text
- **Criteria:** Nielsen 1 (visibility of system status), 2 (match the real world), 9 (recovery). DESIGN_SYSTEM.md "Empty and error states use the recovery paths". EDUCATION.md labelling.
- **Reproduce:**
  1. Load "Empty space" from Starting system.
  2. Confirm the dialog.
- **Evidence (`31-empty-space.png`, `panels.json` presetKeyboard):**
  - The inspector says "Bodies appear once the engine loads." and "Values appear here once the simulation has loaded." The engine is loaded, and the system is empty by design.
  - The mode bar still claims "Idealized circular orbits [Idealized]" and "Synthetic starting phases". The confirm dialog said "Starts from idealized circular orbits with synthetic phases".
  - "Center: Sun" is pressed with no Sun. Play is enabled with nothing to simulate.
  - No control on the page can add a body, because the builder UI (TASK-0030) is not integrated. The only exit is another preset.
- **Cost:** a learner who picks the third option reaches a blank screen whose text implies a loading fault.
- **Fix:**
  - Until the builder ships, hide the Empty space option (`presets.filter`), or show an honest empty state: "This system is empty. Adding stars and planets arrives with the builder. Load Inner System or Solar System to explore." with a button for each.
  - Give the preset its own mode-bar line ("Empty system, no bodies") and dialog copy.
  - Disable Play with the reason "Nothing to simulate yet". Hide "Center: Sun" when there is no origin body.

### N5 (2, minor): Dismissing the merge notice drops focus to body
- **Criteria:** WCAG 2.4.3 Focus Order. Same class as F1.
- **Reproduce:**
  1. Inject a `merged` event (`panels.mjs` merge step calls the worker `onmessage` with `{survivor: "Venus", absorbed: "Mercury"}`).
  2. Focus "Dismiss the merge notice" and press Enter.
- **Evidence:** `activeElement` is BODY afterwards. The notice itself works: it is announced once ("Venus absorbed Mercury at day 12.5."), the selection moves to the survivor, and axe is clean (`35-merge-notice.png`).
- **Fix:** in `onDismiss`, focus `#play-button`, or `#body-heading` if the selection changed. Add an `activeElement !== body` e2e assertion.

### N6 (2, minor): Play/Pause moves 21 px down when the run starts
- **Criteria:** Fitts's law, spatial stability. Nielsen 4. The vertical half of F9.
- **Reproduce:** at 1440×900, note Play at y=736, press it, and read Pause's position.
- **Evidence:**
  - Pause is at y=757 (`misc.json` playShift).
  - A click on the top 8 px of where Play was did not pause: the state stayed RUNNING.
  - Cause: the Reset hint shrinks from two lines ("Restarts this system at day 0…") to one ("Pause to reset."). The flexible canvas absorbs the 21 px and pushes the transport down.
  - The merge notice, inserted above the transport, shifts it again.
- **Cost:** the most frequent target moves between consecutive presses. Mouse users miss Pause.
- **Fix:** reserve the hint's height (`#reset-hint { min-height: 2lh }`, or put both texts in the same grid cell with `visibility`). Give `.transport` a fixed block size, or place the merge notice after the transport.

### N7 (2, minor): Disclosures have no open or closed signifier
- **Criteria:** Norman, signifiers. Nielsen 1 and 6.
- **Evidence:**
  - "Compare all bodies", "Advanced diagnostics" and Learn's "Advanced" render as plain bold text (`01-ready-1440.png`).
  - `.compare summary` and `.diagnostics summary` set `display: flex`, which removes Chrome's `::marker` triangle. Nothing replaces it.
  - Screen readers still get the expanded state. Sighted users get no cue that the text opens anything, and the F4 fix is easy to miss.
- **Fix:** add a `summary::before` chevron (▸ rotating to ▾ on `[open]`, `aria-hidden` by being CSS content) to all three, or keep `display: list-item`. Consider "Compare all bodies (5)" so it reads as a control.

### N8 (2, minor): Library and Sound sit about 5,000 px down a single inner scroll
- **Criteria:** Nielsen 6 and 7 (recognition, efficiency). WCAG 2.4.1 is met by landmarks, but there is no visible bypass.
- **Evidence:**
  - At 1440×900 the inspector's `scrollHeight` is 5,861 px against a 859 px viewport, so 6.8 screens (`base.json` inspectorScroll).
  - Library's first control is tab stop 60 of 68, after 20 Learn topic buttons.
  - Nothing on the first screen says saving exists, apart from the restore banner, which appears only after an autosave.
- **Fix:**
  - Add a short section index under "Bodies" with in-page links (Selected body, Learn, Library, Sound), not sticky.
  - Put each Learn topic group in a collapsed `<details>` ("More topics (20)") to cut 20 stops.
  - Consider a "Library…" button in the masthead that scrolls to and focuses `#library-heading`.

### N9 (2, minor): At 320 px the first screen shows no orbit
- **Criteria:** Nielsen 1 and 8. Remainder of F5.
- **Reproduce:** 320×640, touch emulation (`20-320-top.png`).
- **Evidence:**
  - The mode bar, the three stacked presets, body size and the legend fill the first 481 px. The canvas starts at 481 and Play at 941.
  - The bullet separators "·" wrap onto their own lines, one alone on a row.
- **Fix:** at narrow widths, show only "Sandbox" plus the size mode. Put the other model labels in a "Model labels" disclosure. Render presets as the N2 buttons in one wrapping row, or move them below the transport. Draw separators with CSS `gap` and a border, not text "·".

### N10 (1, cosmetic): The current system's name is unreadable while running
- **Criteria:** WCAG 1.4.3 exempts inactive components, but the label carries state. Nielsen 1.
- **Reproduce:** press Play and look at Starting system (`11-running.png`).
- **Evidence:** the checked, disabled "Inner System (idealized)" is #AAB7C9 on #FFC36B, **1.29:1** (`contrast.json` running).
- **Fix:** keep ink text (#080B12) on the checked segment when the fieldset is disabled. Show the disabled state through the dashed edge on unchecked segments only. Or show "Current: Inner System" as plain text.

### N11 (1, cosmetic): The compare table calls catalog masses "Simulated values"
- **Criteria:** EDUCATION.md "Label each displayed value independently".
- **Evidence:**
  - The caption says "Simulated values…" for every column, including Mass. Mass is a starting input (catalog, derived from GM, or user-edited), not a simulated quantity.
  - The 320 px transport summary ("Earth: 29.785 km/s, 1.000 AU") carries no tag.
- **Fix:** tag per column: "Mass (Earth masses), starting input", with Distance, Speed and Period "simulated". Add "simulated" to the transport summary text.

### N12 (1, cosmetic): A stale rate is announced when the rate changes while Play is pending
- **Criteria:** WCAG 4.1.3. Nielsen 1.
- **Reproduce:** at 20 d/s, click Play and immediately choose 1 d/s (under 30 ms, scripted).
- **Evidence:** the region says "Rate set to 1…" and then "Running at 20 simulated days per second." while 1 d/s is checked and in effect (`panels.json` sound_live.raceSaid). Human-speed input announced correctly. Separately, "1 simulated days" is ungrammatical.
- **Fix:** build the "Running at" message from `pendingRate ?? rate`, and pluralise "day".

### N13 (1, cosmetic): The mass label's lower bound disagrees with the × 0.1 chip
- **Evidence:** the label reads "from 5.973e23 to 5.972e25". "× 0.1" fills 5.972e23, which is accepted (`tenth.mjs`). The bound is rounded up for display.
- **Fix:** format the bounds as the chips are formatted (4 significant figures of the exact limit), or say "0.1 to 10 times the catalog mass" first and drop the rounded kg bounds.

### N14 (1, cosmetic): The restore banner appears silently
- **Evidence:** after an edit and a reload, "Your last session was saved automatically… Restore last session / Dismiss" appears above the view. The live region says only "Simulation ready. Paused at day 0.0." (`40-restore-banner.png`).
- **Fix:** append "A previous session can be restored." to the ready announcement when the banner is shown.

### S1 (static, not run): The placement cursor will announce on every arrow repeat
- **Evidence:** `Viewport.tsx` `keys()` calls `setSaid(...)` with a full sentence (cursor, orbit, velocity) on each ArrowKey. That text goes into a second `role="status"` region mounted while placing. Holding an arrow auto-repeats at about 30 Hz, which queues dozens of polite announcements.
- **Fix:** announce on `keyup`, or after 400 ms without a key press. Keep the visible readout live, but not the announced text. Verify by keyboard and screen reader when TASK-0030 lands.

## Not evaluated

- **Screen reader** (VoiceOver or NVDA): not run, so N3, N5, N12 and N14 are inferred from DOM focus and live-region text.
- **Placement and the builder flow:** not reachable in this build. Static read only (S1).
- **Halted state, WebGL context loss, real touch:** not run. Touch was layout emulation only.
- **Other environments:** forced colours, Firefox and Safari, and OS-level text scaling were not run. 200% text was emulated through the root font size.
- **Canvas label contrast:** not measured, because axe cannot see canvas text.
- **Usability study** (protocol step 4): out of scope.
