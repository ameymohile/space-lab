# Inner system interaction guide

M1a design recommendation. The hypotheses below need observation in the running product. The contrast calculations apply to the proposed solid colors only.

## Who and what

Assume a first-time learner at a desktop wants to see which planet moves fastest, then change a starting condition and explain the result. A returning student wants precise values and repeatable comparisons. Both must be able to use touch, keyboard or a screen reader without tracking a moving dot.

The primary object is one body in a simulated run. Selection and camera belong to the view. Only an explicit restart with new starting conditions changes the model. The worker drives simulated time. Its first good snapshot transitions loading to paused. Play and Pause switch running and paused. On solver failure, stop at the last valid snapshot and explain how to restart. Show a retry action if no snapshot arrived. Never report missing values as zero.

## Workflow decision

| Entry point | Main interaction | Tradeoff |
| --- | --- | --- |
| Explorer | Pick a body in a populated scene | Immediate context, but tiny bodies need an equivalent named picker |
| Builder | Create bodies from a palette on an empty plane | Supports deliberate setup, requires orbital knowledge before first motion |
| Experiment | Predict, vary a number, then compare runs | Scaffolds a lesson, constrains open exploration |

Start with the explorer in a **paused sandbox**. Let the selected body's inspector lead into an experiment. This gives a learner a baseline before editing. Avoid a grid of equally weighted cards that separates the clock, orbit and active body.

## Composition and behavior

- Give most space to one inclined orbital view. Keep **Sandbox**, **Idealized orbits** and the current size mode visible. Distinguish generated starting positions from measured input parameters. Use a reticle and a name for selection. Label lines by meaning, such as sampled history or initial reference circles. A geometric guide must never imply a measured trajectory.
- Place time controls beside elapsed simulated days directly below the view. Like a media transport, the button names the next action, and text gives current state. Express playback rate in simulated days per real second. Keep speed, timestep and camera zoom independent. Separate reset from frequent playback targets to prevent slips.
- Group the named picker and body facts in a slim right inspector. Repeat the selected name as a heading. Pair every value with its unit, frame where applicable and accessible meaning. Make position and velocity available as text so the experiment still works with graphics unavailable. Hide advanced diagnostics behind a disclosure, keeping model and scale labels visible.
- Keep mass editing next to its body. Explain fixed radius and any velocity recalculation before applying. Preserve a draft independently of live values. Use bounded choices or state valid limits in the field label. Invalid input retains the draft, shows an associated correction and leaves the run intact. Explicit actions such as “Apply and restart” disclose loss of elapsed time. Give additions a generated label and explain the one-planet limit. Provide cancel or undo and confirm disposal of custom settings. Restore a valid selection when removing the selected body.
- At narrow widths, place the view, playback and inspector in one scroll flow with wrapping controls. Keep focus order consistent with reading order. Avoid sticky elements covering focused controls. Preserve pinch zoom and page scroll on touch screens.

This applies [Nielsen's visibility, recognition, control and error prevention heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/). Norman's mapping and feedback link the selected name and reticle to one inspector. Gestalt proximity keeps related controls together. Hick and Hyman's choice-time model motivates a small set of rates, without predicting novice search times. [Fitts's law](https://www.yorku.ca/mack/hci1992.html) motivates large, stationary alternatives to moving targets.

## Tokens and states

Use ink `#080B12` behind the scene and opaque `#111824` behind controls. Reserve amber for the primary action and selection. Use dark ink on filled amber. Keep instrument labels clear of bright stars, planet surfaces and glows with an opaque backing.

| Role | sRGB | Contrast on ink | On surface |
| --- | --- | ---: | ---: |
| Text | #F5F1E8 | 17.46 | 15.79 |
| Secondary text | #AAB7C9 | 9.68 | 8.75 |
| Accent | #FFC36B | 12.44 | 11.25 |
| Focus | #97DEFF | 13.32 | 12.04 |
| Control edge | #697B91 | 4.54 | 4.10 |
| Error message | #FFA69D | 10.49 | 9.49 |

Calculated with linear sRGB relative luminance and (lighter + 0.05) / (darker + 0.05). Compare before rounding. Require 4.5 for normal text and 3 for essential graphics and control edges. Never use the edge token for text. Check actual composited colors again in the browser. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) is the target.

- Use a local serif for body names, system sans for controls and tabular figures for changing readings. Suggested sizes are 2rem for the name, 1rem for prose, 0.875rem for controls. Use a 4px rhythm with 8px within groups, 16px between rows and 24px between sections.
- Aim for 44px activation squares on touch. Keep authored targets at least 24 CSS px in each dimension. A tiny true-scale planet needs an [equivalent control](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) on the same page. Provide buttons or presets for every drag or wheel operation.
- Use native labelled controls and visible names for unfamiliar icons. Default controls have defined edges. Hover emphasizes the edge. Keyboard focus adds a 3px outline with a 3px dark gap. Active states invert fill and text. Persistent choices have a check, text or shape and programmatic state. Show unavailable actions with an explanation. During loading prevent duplicate actions and announce progress. Empty and error states use the recovery paths above.
- Tab follows document order. Preserve native Enter, Space and arrow behavior. Escape dismisses a dialog and focus returns to its trigger. Announce discrete changes and errors once, keeping continuously changing numbers outside live regions. Start still. Remove decorative transitions and camera easing under reduced motion. Playback remains user initiated and pausable.

## Evaluation protocol

1. Inspect a fresh build with keyboard only. Pick Mercury without using the canvas, compare speed with Earth, play, change rate and pause. Verify the clock stops, focus remains visible and the readouts agree with the selected body. Switch size mode and confirm paused values stay fixed.
2. Change mass, cancel and check the original run. Apply a change, verify the updated baseline at zero, add a planet, try a second addition, then restore defaults. Test startup failure and a refused step. No stale state may appear as a successful edit.
3. Repeat at 320 CSS px, 200% text, reduced motion and with a screen reader. Check wrapping, labels, contrast, no focus loss, quiet live regions and reachable recovery. Record build, platform, task, failure evidence, impact, severity and correction. Track unrun checks separately.
4. For a later usability study, ask participants to explain which planet is moving faster, change one initial property and recover the original system without hints. Record unaided completion, errors and whether they confuse enhanced radii or synthetic phases with observations. Report observed behavior separately from interpretation.
