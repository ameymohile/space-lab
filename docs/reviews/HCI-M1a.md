# HCI evaluation of the integrated M1a build (TASK-0018)

Evaluator: Claude "hci", independent of the UI implementers. Single-evaluator inspection, not a usability test: no participants took part, so nothing here is observed user behavior. Severities are one evaluator's judgement and should be re-rated by the group.

## Setup

- Build: branch review/0018-hci at c6d9d12 (base 49e88e7 plus task assignments; no app code differs). `npm run build` green (tsc + vite 8.4.5, bundle 797 kB, existing chunk-size warning).
- Served by `vite preview` and driven by playwright-core 1.66.1 with installed Google Chrome (channel "chrome", headless) on macOS (Darwin 27.3). axe-core 4.14.1 with wcag2a/2aa/21aa/22aa and best-practice rules.
- Harness and evidence: `/private/tmp/claude-501/s/519490341426/scratchpad/hci-eval/` (`kbd.mjs`, `edit.mjs`, `edit2.mjs`, `resp.mjs`, `misc.mjs`, JSON output alongside, screenshots in `shots/`). Screenshot names below are relative to `shots/`. The scratchpad is temporary. Rerun the scripts to regenerate the evidence.
- Method: DESIGN_SYSTEM.md evaluation protocol steps 1 to 3. Findings are rated against Nielsen's 10 heuristics, Norman's principles (mapping, feedback, signifiers, gulfs of execution and evaluation) and WCAG 2.2 AA, on Nielsen's 0 to 4 severity scale.

## Observed results by protocol step

**Step 1, keyboard only (1440×900).** All passed.
- Ready in about 0.3 s. The page starts paused at day 0.
- Tab order: size radios, guides checkbox, five camera buttons, Play, rate radios, Reset, body radios, then the editors and the diagnostics disclosure. Every stop showed the 3px #97DEFF outline with a 3px ink gap (`kbd.json` tabWalk).
- Mercury was selected with arrow keys from the Earth radio. The heading changed to "Mercury" and the speed read 47.872 km/s. Earth reads 29.785 km/s.
- Enter on Play started the run and focus stayed on the button, now labelled Pause (`05-running.png`). The rate moved to 20 d/s with arrow keys.
- After Pause, the clock and the whole inspector text were identical across 1 s (17.8 days). Switching to True scale left every inspector value unchanged (`07-true-scale.png`).
- Camera zoom and tilt worked from buttons (`08-camera-zoomed.png`). A mouse click on the Mars marker and one on its label both selected Mars.

**Step 2, edit flows.**
- Open, invalid input, Cancel:
  - Opening "Change Earth's mass…" moved focus into the field (`10-mass-editor-open.png`).
  - "lots" gave "Enter a number, for example 6.4e23…". "1e40" gave "Enter a mass from 5.972 × 10²³ to 5.972 × 10²⁵ kg." Re-entering the current mass gave "That is already the current mass…" (`11-mass-invalid.png`, `11b-mass-range.png`). The draft and the run were kept each time.
  - Cancel returned focus to the trigger. The mass and the clock (1.5 days) were unchanged.
- Apply ×2, then add Nova:
  - Applying ×2 restarted at 0.0 days. Mass reads 1.194 × 10²⁵ kg with "Edited starting value", next to the catalog value. The live region said "Earth mass applied. Run restarted at day 0, paused." Reset gained an ellipsis (`12-after-apply.png`).
  - Invalid Nova inputs gave both field errors and focused the first invalid field (`13-nova-errors.png`). A valid Nova was added and selected. A second addition is replaced by an explanation and a "Select Nova" button (`15-nova-second-attempt.png`).
- Remove, then reset:
  - The removal dialog states the day loss (`16-remove-dialog.png`). Escape returned focus to "Remove Nova…". Removing Nova selected Mars and focused its radio. Removing Venus selected Mercury. The Sun's Remove is disabled with "Sun anchors this system and cannot be removed."
  - The reset dialog opens on Cancel (`17-reset-dialog.png`). Confirming restored all five bodies at day 0 and announced it.
- Startup failure (lab.wasm blocked with a network abort): a clear frame message, a Retry button, an announcement and dashed disabled controls (`20-load-failed.png`). Retry recovered to Paused, day 0.
- Refused step: **not reproduced.** Sun mass ×0.1 at 60 d/s ran 240 days without a halt (`19-sun-min-mass-running.png`). The halted panel was not exercised.
- No console errors. axe reported 0 violations after the edits.

**Step 3, narrow, zoom, motion.** All passed.
- 320×640 (mobile, touch emulation): no horizontal overflow. Targets are at least 44 px under coarse pointer. The order is one scroll flow (`30-320-top.png`, `31-320-part*.png`). axe reported 0.
- 200% browser zoom (640 CSS px): no overflow, and tab order matches reading order (`32-zoom200-top.png`).
- 200% text only (root font-size 200% at 1440): no overflow (`34-text200-1440.png`).
- prefers-reduced-motion: no autoplay, no animations, no CSS transitions. The canvas is pixel-identical across 0.8 s while paused (also without reduced motion).
- Live region: only discrete messages (ready, paused at day N, rate, edit results). It is quiet during playback.

## Findings (severity-ranked)

### F1 (3, major): Keyboard focus is dropped to `<body>` after Apply, Add Nova, Reset confirm and Retry
- Heuristic: WCAG 2.4.3 Focus Order. Protocol step 3 "no focus loss". Nielsen 1, visibility of system status (for screen reader users).
- Evidence:
  - `document.activeElement` was BODY right after "Apply and restart", both by mouse (`edit.json` focusAfterApply) and keyboard only (`misc.mjs` kbdApplyFocus).
  - It was also BODY after "Add Nova and restart" (focusAfterNova), after "Reset and restart" in the dialog (afterReset.focus) and after Retry on the load-failure screen (focusAfterRetry).
- Causes (from source):
  - MassEditor calls `trigger.current?.focus()` in a microtask before React has re-mounted the trigger.
  - The reset dialog's opener (transport Reset) is disabled while the edit is pending, so `focus()` is a no-op.
  - The Nova form and the Retry button unmount.
- Cost: Chrome's sequential-focus starting point lets a sighted Tab user recover, but a screen reader's virtual cursor is reset to the top of the page after every successful edit. These are the most consequential actions in the lab.
- Fix: after any accepted edit, move focus to a stable target once the `pending` state clears. In a `useEffect` keyed on the edit result, focus the selected body's heading (`h2.body-name` with `tabIndex={-1}`) or the re-enabled trigger. Do not focus inside the click handler. For Reset, focus Play or the heading. For Retry, focus Play once ready. Add an e2e assertion that `activeElement !== body` after each edit.

### F2 (3, major): Field validation errors are not announced
- Heuristic: WCAG 4.1.3 Status Messages and 3.3.1 Error Identification. Nielsen 9, help users recognize, diagnose and recover from errors.
- Evidence:
  - `.field-error` has no role or live region (`edit2` errAttrs: role null, live null, not inside a live region).
  - On an invalid submit, focus is moved to the field, which already has focus, so no re-announcement occurs. The page live region still read "Paused at day 1.5." after the error (`edit.json` liveAfterErr).
  - The visual is fine (`11-mass-invalid.png`). This affects the mass editor and the Nova form.
- Cost: a screen reader user presses Enter and hears nothing. They cannot tell whether the edit was applied, refused or ignored.
- Fix: send the error text through the existing single live region (`announce("Not applied. " + message)`), consistent with worker refusals. Or give each error `role="alert"` and clear and re-set it on resubmission. Keep `aria-describedby` for later reading.

### F3 (2, minor): The editing half of the task is below the fold, inside a separately scrolling inspector
- Heuristic: Nielsen 6, recognition rather than recall. Norman, discoverability and signifiers. design.md "let the selected body's inspector lead into an experiment".
- Evidence:
  - At 1440×900 the first screen shows the picker and four readouts. "Starting mass", "Remove" and "Add a planet" all sit under seven readout blocks in an inner scroll container (`02-ready-1440.png` against `12-after-apply.png`).
  - Nothing on the first screen signals that starting conditions can be changed.
- Cost: assumption to test. A first-time learner may treat the lab as view-only and never reach the "change a starting condition" goal.
- Fix: put a one-line entry point directly under the body heading, such as "Change Earth's starting mass…" linking to or opening the editor. Or move the editors above Position and Velocity and collapse the two vector readouts into a "Position and velocity vectors" disclosure, as already done for diagnostics.

### F4 (2, minor): Comparing two bodies requires holding a number in memory
- Heuristic: Nielsen 6, recognition rather than recall. Protocol step 1 task "compare speed with Earth".
- Evidence: the inspector shows one body. Answering "which planet moves fastest" means selecting Mercury (47.872 km/s), remembering it, selecting Earth (29.785 km/s), and repeating for each body (`03b-inspector-mercury.png`).
- Cost: extra steps and memory load on the central learning question. With five bodies the comparison takes up to 10 selections.
- Fix: add a compact all-bodies table (name, speed, distance from the Sun) as a text alternative, sortable or a plain `<table>`, either in a disclosure under the picker or below the transport. It also serves screen reader users better than repeated selection.

### F5 (2, minor): At 320 px the clock and the selected body's values cannot be seen together
- Heuristic: Nielsen 1, visibility of system status. Norman, gulf of evaluation.
- Evidence:
  - In one scroll flow, Play and the clock sit around 220 CSS px into the second screen. The body picker and Speed sit about 450 to 1000 px further down (`31-320-part1.png`, `31-320-part2.png`).
  - The mode bar, size toggle and legend take about 330 of the first 640 CSS px before any orbit is visible (`30-320-top.png`).
- Cost: a phone user who presses Play cannot watch the values change. They must scroll and lose the transport.
- Fix: at narrow widths, show the selected name and speed in a one-line summary inside the transport ("Earth · 29.785 km/s"), not live-announced. Collapse the four mode labels into one line with a "Model labels" disclosure (keep "Sandbox" and the size mode visible). Do not make the transport sticky, because design.md forbids sticky elements covering focus.

### F6 (2, minor): At 200% text the view legend covers the bodies, and canvas text does not scale
- Heuristic: WCAG 1.4.4 Resize Text, 1.4.10 Reflow (overlap). Gestalt figure and ground.
- Evidence:
  - With 200% root text at 1440, the legend box grows to about 420×160 px over the orbital view and hides Mercury and part of the Sun (`34-text200-1440.png`).
  - Canvas labels (Sun, Mars, Venus) and the "Tilt 50°" camera text stayed at the original size while the rest of the UI doubled.
- Cost: a low-vision user who enlarges text loses the bodies they were trying to see. Canvas labels stay small.
- Fix: place the legend in flow below the canvas, next to `.frame-caption`, instead of as an overlay. Or cap its width and make it a collapsible "Legend". Size canvas labels from the computed root font size (read `getComputedStyle(document.documentElement).fontSize` on resize) and make the tilt text a DOM label.

### F7 (2, minor): The inline mass editor ignores Escape and loses its draft when the selection changes
- Heuristic: Nielsen 3, user control and freedom. design.md "Preserve a draft independently of live values" and "Escape dismisses".
- Evidence:
  - With the editor open and "1e25" typed, Escape left it open (`resp.json` massEditorOpenAfterEsc: 1).
  - Selecting Mars and then Earth closed it and dropped the draft (massEditorOpenAfterSwitch: 0). The cause is `key={\`mass-${body.name}\`}` on MassEditor.
- Cost: a learner who checks another body's mass mid-edit has to retype. Keyboard users have no quick cancel.
- Fix: handle Escape on the form as Cancel. Keep drafts in a per-body map lifted into App (or keyed state outside the remounting component) so that returning to Earth restores the open editor and the draft. Discard drafts on a successful edit or a reset.

### F8 (1, cosmetic): Tilt buttons have an ambiguous mapping
- Heuristic: Norman, natural mapping.
- Evidence: "Decrease tilt" shows ⌃ (an up chevron) and makes the plane more face-on. "Tilt 50°" never says what 0° means (`08-camera-zoomed.png`).
- Fix: label the extremes in words ("Flatter" and "Face-on", or "Tilt toward top-down"). Or show "Tilt 50° from top-down" and use glyphs that match the motion of the plane's near edge.

### F9 (1, cosmetic): The Reset button shifts sideways when its hint changes
- Heuristic: Fitts and spatial stability, Nielsen 4 consistency.
- Evidence: Reset sits at x=824 when paused ("Restarts at day 0 with catalog masses.") and x=880 when running ("Pause to reset."), because the right-aligned block resizes (`02-ready-1440.png` against `05-running.png`).
- Fix: give `.transport-reset` a fixed min-width, or left-align the button above the hint.

### F10 (1, cosmetic): The rate shows 5 d/s before load and 1 d/s after
- Heuristic: Nielsen 4, consistency.
- Evidence: the loading and load-failed screens show "5 d/s" checked (`20-load-failed.png`). After the first snapshot the worker's rate, 1 d/s, is shown (`02-ready-1440.png`). The cause is `initialState.rate = 5` in useSim.
- Fix: initialize to the worker default (1), or render no checked rate until `ready`.

### F11 (1, cosmetic): Arrow keys in the two-column body grid move linearly, not spatially
- Heuristic: Norman, mapping.
- Evidence: the picker is a 2-column grid (Sun and Mercury / Venus and Earth / Mars). From Earth, ArrowUp went to Venus (left), not Mercury (above) (`kbd.json`). This is native radio behavior.
- Fix: lay the picker out as a single column (5 rows fit), or in orbital order left to right in one row on wide screens, so that the arrow direction matches the visual order.

### F12 (1, cosmetic): Unavailable states without an explanation, plus stray dashes
- Heuristic: DESIGN_SYSTEM.md "Show unavailable actions with an explanation". Nielsen 8, minimalist design.
- Evidence:
  - On load failure, Play and Reset are disabled with no reason. Reset still says "Restarts at day 0 with catalog masses."
  - The inspector shows a lone "—" under Bodies and "loaded. —" in the hint.
  - The frame message repeats itself ("did not load" / "could not be loaded").
  - The caption "Lines are starting reference circles…" is shown when no lines are drawn (`20-load-failed.png`).
- Fix: use the existing gate reasons for Play and Reset while loading or after a failure. Drop the stray dashes and the duplicated sentence. Hide the caption with the canvas.

### F13 (1, cosmetic): Amber is used for the "Sandbox" label
- Heuristic: DESIGN_SYSTEM.md tokens ("Reserve amber for the primary action and selection").
- Evidence: "Sandbox" is #FFC36B, 600 weight, in the mode bar on every screen (`02-ready-1440.png`).
- Cost: it weakens amber as the selection signal (the Earth label and orbit, the picker border).
- Fix: use the text or secondary-text token with a "Mode" prefix or an outlined tag, like the other labels.

### F14 (1, cosmetic): The rate control wraps unevenly at 320 px
- Evidence: "60 d/s" drops to its own row with a stray left divider (`31-320-part1.png`).
- Fix: use a 2×2 grid at narrow widths, or shorten the labels to "1", "5", "20", "60" under the visible legend "simulated days per real second".

## What works (keep)

- axe: 0 violations at 1440, at 320 and after the edit flows.
- Focus ring: matches the token at every tab stop.
- Media-style transport: the button names the next action and the text gives the state. Paused values are frozen. Size mode never changes values.
- Provenance tags: carried by text, never by color alone.
- Mass errors: keep both the draft and the run. Editors are gated while running, and the reason is stated.
- Dialogs: confirmation dialogs disclose lost simulated days, open on Cancel, and Escape returns focus to the opener.
- Startup failure: has a working Retry.
- Reduced motion: no motion and no autoplay.
- Camera: fully operable from buttons, with no wheel or drag hijacking.
- Picking: works on the marker and on the label.

## Not evaluated (unrun checks)

- **Screen reader** (VoiceOver or NVDA): not run, because there is no assistive-technology automation in this harness. F1 and F2 are inferred from DOM focus and live-region state, not heard. The `Sci` sr-only text, the reading of legends and fieldsets, and dialog announcement still need a manual pass.
- **Real touch**: not run. Touch was emulated (`hasTouch`, `isMobile`) for layout only. Tap slop, pinch zoom and page scroll over the canvas, and picking tiny true-scale bodies by finger are untested.
- **Halted (refused-step) state and its recovery panel**: could not be provoked from the UI within the allowed parameter ranges. It needs a test hook or a worker fault injection.
- **Canvas label contrast** over stars and planet glow: inspected visually (legible with a halo), not measured. axe cannot see canvas text.
- **Forced colors or Windows High Contrast**, Firefox and Safari, and a real 200% zoom with OS font scaling (approximated by viewport and root font-size emulation) were not run.
- **WebGL context loss and the "Retry 3D view" path**: not exercised.
- **Usability study** (protocol step 4): out of scope. Whether learners confuse enhanced radii or synthetic phases with observations is an open assumption.
