# TASK-0006 Accessible application shell
Implemented, awaiting review and integration with TASK-0007. Owner: Claude Code contributor "ui" (application platform lead role, frontend). Supervisor: Claude orchestrator. Branch task/0006-ui, worktree .tools/0006-ui, base 7076e90.

**Value.** A learner can pick a body without the canvas, play, pause and change rate, read its values as text, edit a mass, add or remove Nova, recover from errors, and reset.
**Read.** docs/DESIGN_SYSTEM.md (the binding spec for layout, tokens, states, keyboard, copy), docs/contracts/worker-v1.md, apps/web/src/sim/protocol.ts, apps/web/src/model.ts, apps/web/src/scene/Viewport.tsx (use as-is, do not edit).
**Allowed paths.** apps/web/index.html, apps/web/src/main.tsx, apps/web/src/App.tsx, apps/web/src/ui/**, apps/web/src/styles.css, this file.
**Excluded.** apps/web/src/sim/* (TASK-0007 writes worker.ts and client.ts), scene/, Rust, package.json, vite config.

## Interface you consume (TASK-0007 implements it in sim/client.ts)
```ts
export function createSimClient(onEvent: (e: WorkerEvent) => void): { send(cmd: Command): void; dispose(): void };
```
Write your own `ui/useSim.ts` hook on top of it: state machine loading → paused ↔ running, halted, load-failed. Edits get a pending state keyed by id. Until client.ts lands, typecheck against a local `declare` or a tiny stub inside ui/ that you delete before you finish. Do not create sim/client.ts.

## Acceptance
- [x] Layout per DESIGN_SYSTEM: a large viewport with mode labels (Sandbox · Idealized circular orbits · synthetic starting phases · size mode), the transport directly below (Play/Pause names the next action, elapsed simulated days, rate radio group from RATES_DAYS_PER_S, reset kept apart), and a right inspector (named body picker as native radio/list, heading with the selected name, every value with unit and frame, position and velocity as text, an "Advanced diagnostics" disclosure with the three drifts and their definitions). Toggles for true scale vs enhanced markers and for reference circles. Single-column flow under ~900px.
- [x] Mass editor: draft held separately from live values, limits read from `ready.limits` × catalog mass and shown in the label, inline associated error, "Apply and restart" that discloses the loss of elapsed time, Cancel. Add Nova (orbit in AU and mass in Earth masses, with limits) and explain the one-planet limit. Remove with a confirmation. Selection stays valid after removal. Edits are disabled with an explanation while running.
- [x] Error and empty states: loading announces progress; load failure has Retry; halted shows the message and a Reset action; missing values show "—", never 0.
- [x] Classification labels: catalog masses are "Derived from JPL GM and G" (review M1a #6, approved), radii "Measured (JPL/NASA)", Nova is "Generated", positions and velocities are "Simulated", and scale mode is "Visual exaggeration".
- [x] Accessibility: native controls, visible 3px focus, 24px minimum targets (44 for primary), reduced motion respected, one polite live region for discrete changes only, tokens exactly from DESIGN_SYSTEM. No new dependencies.
- [x] Pass `npx tsc -p tsconfig.json` and `npx biome check apps/web/src` for your files. Report what you could not verify in a browser.

## Result (contributor "ui", 2026-12-22)

### Modified files
- `apps/web/index.html`: lang, viewport meta, title, the requested CSP, and an empty `data:` icon so the browser does not request /favicon.ico
- `apps/web/src/main.tsx`: StrictMode root
- `apps/web/src/App.tsx`: layout, selection, view toggles, halted and load-failed states, reset confirmation, the single live region
- `apps/web/src/styles.css`: tokens and layout
- `apps/web/src/ui/useSim.ts`: worker state machine and edit correlation
- `apps/web/src/ui/format.ts`: units and Intl formatting, AU constant, draft parsing
- `apps/web/src/ui/bits.tsx`: `Sci` (scientific notation with screen-reader text), `Tag`, `ConfirmDialog` (native `<dialog>`)
- `apps/web/src/ui/Transport.tsx`: Play/Pause, clock, rate group, separated reset
- `apps/web/src/ui/Readout.tsx`: body facts and the Advanced diagnostics disclosure
- `apps/web/src/ui/Editors.tsx`: `MassEditor`, `RemoveBody`, `NovaPanel`
- Nothing under `sim/`, `scene/`, Rust, package.json or the vite config. The temporary `sim/client.ts` stub I used for typechecking and smoke tests was deleted before committing.

### Component structure
`App` contains the masthead, then `main.stage` with the mode bar (labels plus size and reference-circle toggles), the viewport frame (`Viewport`, or a loading or load-failed panel), the caption, the halted panel, and `Transport`. Next comes `aside.inspector`, holding the body picker (native radios), the name heading, `Readout`, `MassEditor`, `RemoveBody`, `NovaPanel` and `Diagnostics`. The reset `ConfirmDialog` and the polite live region follow. The `useSim()` state machine runs loading → paused ↔ running, with halted and load-failed branches. `pending` holds a single edit keyed by its correlation id. Each edit returns a `Promise<EditResult>` that resolves when the matching `edit` reply arrives.

### Decisions and HCI rationale
- **Play/Pause is optimistic.** Worker v1 does not promise a snapshot after `pause`, so the UI moves to paused as soon as the user acts. A late `running: true` snapshot never overrides a Pause the user already sent, and a `running: false` snapshot always means paused. This gives immediate feedback (Nielsen #1) and prevents flicker.
- **One edit at a time.** While an edit is pending, all other edits and Play are disabled with the text "Applying the previous change…". This prevents duplicate actions, as the spec requires during loading.
- **Edits are allowed while halted as well as paused.** The worker is paused in both states. The halted panel explains that either Reset or changing a starting value recovers the run, which gives more than one recovery path (Nielsen #9).
- **Selection is tracked by name, not index**, so it survives removals and additions. Removing the selected body selects the body before it and moves focus to that body's radio, because the trigger button no longer exists. Adding Nova selects Nova so the user sees the result of the action (Norman feedback).
- **The mass draft is e-notation in kg, with preset buttons** (×0.1, ×0.5, Catalog, ×2, ×10). The presets are bounded choices that need no e-notation knowledge (recognition over recall). The label states the limits in kg and as a multiple of the catalog mass. A typed value that matches the 4-digit catalog draft maps back to the exact catalog mass. Values within 0.05 % of a limit snap to the limit, so a user who types the rounded limit shown in the label is not rejected. Submitting the unchanged current value gives an inline error and changes nothing.
- **Nova's mass in Earth masses comes from Earth's `catalogMassKg` in the snapshot.** If Earth is absent, the form is replaced by an explanation and the way back (Reset). Limits come from `ready.limits`.
- **Reset asks for confirmation only after a change has been accepted** (`customized`). Its label then ends with an ellipsis. Restarting an unmodified run costs only elapsed time, and the hint says so.
- **One polite live region (`aria-atomic`) for discrete events only**: ready, play/pause, rate, edit outcomes, halt and load failure. Changing numbers stay out of it. A trailing NBSP alternates so that an identical message is announced again.
- **Scientific notation** is shown visually as `3.301 × 10²³` and read to screen readers as "3.301 times ten to the 23", because Unicode superscripts are read unreliably.
- **Frames and classifications are visible text tags**, never colour alone. Catalog mass and radius are "Measured (JPL/NASA)". Edited mass is "Edited starting value", shown with the catalog value. Nova is "Generated". Position, velocity, speed and current distance are "Simulated". The starting orbit radius is "Idealized" (a catalog semi-major axis used as a circle). Enhanced markers are "Visual exaggeration". Drifts are "Numerical check".
- The heliocentric distance is computed center to center from the Sun body's position. Speed, position and velocity are in the barycentric inertial frame, and each value is labelled with that frame.
- The default selection is Earth, the most familiar reference. If Earth is absent, the selection falls back to index 0.

### Deviations from DESIGN_SYSTEM
- `.confirm::backdrop` uses ink at 80 % alpha. A modal backdrop is the one place translucency serves a function: it shows the context the dialog belongs to. The dialog itself is opaque.
- Default (non-touch) control height is 32px, which meets the 24px minimum. The primary action and Play are 44px. Under `(pointer: coarse)` every control is 44px.
- `scene/scene.css` (not mine) uses `#0d131f` and `#263449`, which are not tokens. I left them for TASK-0004.

### Commands and results (run from the worktree root)
- `npx tsc -p tsconfig.json` with the temporary stub: exit 0, no output.
- `npx tsc -p tsconfig.json` without the stub (as committed): 2 errors, both caused by the missing module: `TS2307 Cannot find module '../sim/client'` and the follow-on `TS7006` in useSim.ts. It is expected to pass once TASK-0007 lands `sim/client.ts`.
- `npx biome check apps/web/src` (stub removed): "Checked 16 files", 0 errors, 3 warnings, all `lint/style/noDescendingSpecificity` in styles.css (`.btn:disabled`, `.btn-primary:disabled`, `.confirm-actions .btn`). They have no effect because the disabled and `:hover:enabled` selectors cannot match at the same time.
- `npx vite build apps/web --outDir <scratchpad>`: built 31 modules. There is a chunk-size warning (792 kB, mostly Three).
- Headless Chrome smoke test (playwright-core with the installed Chrome, axe-core 4.14.1) against `vite preview` of that build, using a **fake** in-page client that emitted synthetic ready, snapshot, edit and halted events. The fake had the TASK-0007 signature, used made-up orbital motion, and has been deleted. Result: 35/35 checks passed. The checks covered: the loading text; ready → paused with an announcement; exactly one `aria-live`; picking Mercury with the keyboard; the speed readout format; Play naming the next action; edits disabled while running, with an explanation; the clock stopping on Pause; an out-of-range mass giving `aria-invalid` with the limits in the message and the run left intact; Cancel returning focus to the trigger; applying ×2 resetting to day 0 with the "Edited starting value" tag and an announcement; adding Nova (selected, Generated, one-planet text shown); Escape closing the removal dialog with focus returned; removing Nova selecting Mars with focus on its radio; the reset confirmation; a 3px focus outline; no visible target under 24px; no console or CSP errors; no horizontal overflow at 320px; **0 axe violations** (wcag2a/aa, wcag21aa, wcag22aa, best-practice; desktop, diagnostics open); the load-failure Retry; and the halted panel with Reset, with Play disabled.

### Not verified
- Integration with the real worker and Wasm (TASK-0007 has not landed). In particular, whether `pause` produces a snapshot, the real `halted` and `edit` message text, and real limits.
- Screen readers (VoiceOver/NVDA): what is actually announced, including the `Sci` text.
- 200 % text zoom, Windows forced colours, touch devices, pinch zoom, and Safari and Firefox. Only headless Chrome was used.
- Reduced motion beyond confirming the CSS rule exists. The shell has no transitions. Camera easing belongs to scene/.
- Composited contrast measured in the browser, beyond axe's color-contrast rule, which passed.

## Remediation of the M1a reviews (2026-12-22)
The base is task/0001-lab, merged at ab805b1 and again after the TASK-0007 client fixes and the HCI review.

| Finding | Disposition |
|---|---|
| M1a #1 (High), edit reaches the wrong body | Fixed. `useSim` keeps an edit pending after `edit ok` (`acked`) and completes it only when the next snapshot is installed. That one reducer step commits indices, the halt clear, `customized` and the announcement together. Promises resolve after the dispatch. App sets selection, drafts and focus in a layout effect before paint. A body picked while a removal is pending is kept; the fallback applies only when the removed body is still selected. Failed edits resolve immediately. |
| M1a #2 (High), paused UI with a running worker | Fixed. A pending `transport` ("play"/"pause") holds until a snapshot's `running` flag matches. Phase always follows the worker's `running`. While waiting, the button reads "Starting…"/"Pausing…", stays focusable with `aria-disabled`, and ignores presses. Editors and Reset are disabled while a transport action is pending. Pause announces the confirmed elapsed day. The displayed rate is `pendingRate ?? confirmedRate`. |
| M1a #3 (High, UI side) | Fixed. A fatal `halted`/`load` moves to load-failed and settles every waiter with a failure. After that, any event other than `ready` is ignored (in both the hook and the reducer), so a queued snapshot cannot replace the failure. When data is retained, a persistent panel offers Retry above the transport (exactly one Retry in either branch). Readings get "Stale" on the heading and the clock. `ready` clears `customized`, pending and transport state. A synchronous `createSimClient` throw becomes a load failure. |
| M1a #4 (Nova radius) | Deferred to the adapter, as instructed. The copy no longer promises a fixed radius for generated planets: the readout says "Set when Nova was added" and the mass note omits the radius sentence for Nova. |
| M1a #5, rounding changes the experiment | Fixed. A preset keeps its exact value (`draft.exact`) until the user types. There is no catalog or range snapping. Limits display min rounded up and max rounded down, so a displayed limit is always accepted. Nova inputs are validated in AU and Earth masses with a 1e-12 relative tolerance, which covers conversion roundoff only, then clamped onto the exact limit. 2.0001 AU is rejected. |
| M1a #6, catalog mass labelled as measured | Fixed: "Derived from JPL GM and G", and the edited value's catalog comparison says the same. Radius stays "Measured (JPL/NASA)". |
| M1a #7, parser backtracking | Fixed. The regex is `^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$`. Only the ends are trimmed; embedded spaces are rejected. Input is limited to 32 characters by `maxLength` and checked in the parser. Rejecting 1,000,000 digits followed by "x" took about 0.001 ms in Node (no timing threshold in tests). |
| M1a #8 and HCI F1, focus lost | Fixed. After the rebuilt snapshot: Apply focuses `#mass-trigger`, Add focuses Nova's radio, Remove focuses the newly selected radio, and Reset focuses the body heading (`tabIndex=-1`). Retry focuses Play once the engine is paused. Cancel and Escape focus the trigger. |
| M1a #11 and HCI F14, 320 px at 200 % | Fixed. Labels, tags, toggles, clock and buttons wrap with `min-width: 0`. The rate group becomes a 2×2 grid at ≤900 px. The e2e asserts scroll width ≤ 320. |
| HCI F2, errors not announced | Fixed. Validation errors go through the single live region as "Not applied. …". Worker refusals already did. |
| HCI F3, editors below the fold | Fixed. A "Change starting conditions" section (mass trigger, Remove, a link to Add a planet) sits directly under the body heading, above the readouts. |
| HCI F7, Escape and draft loss | Fixed. Escape cancels. Drafts live in App per body name, survive selection changes, and are discarded after a completed edit or reset. |
| HCI F12, unexplained disabled states | Fixed. Play, rate and Reset show reasons while loading, after a failure and when halted. The stray dashes, the duplicated frame sentence and the caption without a canvas are gone. |
| HCI F13, amber "Sandbox" | Fixed. Shown in the text token, uppercase and tracked. |
| HCI F9, Reset shifts | Mitigated with `min-width: 22ch` on its hint. |
| Also | The frame caption now distinguishes starting circles from the renderer's simulated trails. (Correction: this edit did not apply in 668c370; it landed in the preset UI commit.) |

New regression tests are in `tests/e2e/ui-state.mjs`, called from `tests/e2e/smoke.mjs`. They use the reviewer's Worker-subclass delay injection, which preserves event order. They cover: a delayed removal followed by an edit with an intervening selection (index and exact mass sent, Venus changes, Earth does not, focus lands on the trigger); delayed add and reset (controls disabled until the snapshot, focus on Nova's radio and then the heading); Play/Pause/Play at 250 ms; a paused rate change immediately followed by Play; a startup 404 then Retry; a post-load fatal error (one Retry, stale marking, recovery); a mid-edit fatal error (settled, then Retry, then the edit applies); exact preset values, out-of-range rejection with no command sent, announced errors, maxlength, Escape, and draft persistence; and 320 px at 200 %.

Commands: `npm run check -- --require-browser` gave 11 passed, 0 failed, 0 skipped. The e2e smoke lists 15 PASS steps (the original 6 plus the 9 new ones). Biome reports 4 warnings, all `noDescendingSpecificity` in styles.css, each harmless (the disabled and `:hover:enabled` selectors cannot match together). The earlier run, before the selection fix, failed the delayed-removal test, which is how the "keep a mid-pending selection" bug surfaced.

Not verified: screen readers, real touch hardware, Safari and Firefox, Windows forced colours.

## Preset UI, worker-v1.2 (2026-12-22)
Built after the orchestrator's go-ahead, on task/0001-lab with v1.2 merged.
- **Picker.** The mode bar has a "Starting system" radio group built from `ready.presets`; the names come from lab.wasm. A choice opens a confirmation that describes the source (Horizons vectors at the epoch date with system masses, or idealized circles with synthetic phases) and the loss of elapsed time and custom changes. "Load and restart" sends the `loadPreset` edit. The radio follows `snapshot.preset`, so it changes only after the rebuilt snapshot arrives (same pending rules as other edits). Focus then moves to the body heading. The group is disabled, with the edit gate's reason, while running or pending. Reset restores the current preset, and a freshly loaded preset counts as not customized.
- **Epoch-aware labels.** For an epoch preset the mode bar reads "Initial state: JPL Horizons DE441 vectors at 2026-01-01 TDB [Observed (JPL Horizons)] · After day 0: Newtonian point masses [Simulated]". For idealized starts it reads "Idealized circular orbits [Idealized] · Synthetic starting phases, no calendar date". The masthead shows the preset name.
- **TDB date.** Under the elapsed days the clock shows "Date 2026-01-01 00:00 TDB", computed as epoch + elapsed by calendar arithmetic on TDB (no UTC conversion, so it is labelled TDB). Idealized starts say "No calendar date (synthetic starting phases)".
- **Readout.** Under an epoch preset, the reference-orbit row becomes "Starting distance from the Sun [Observed (JPL Horizons)]: at the epoch, from JPL Horizons state vectors". Mars, Jupiter, Saturn, Uranus, Neptune and Pluto get a "System mass" tag with "the total for X and its moons, placed at X's center" (per DATA_SOURCES.md). Nova's radius reads "From Earth's bulk density, so it changes with Nova's mass".
- **Mass editor.** The note before applying under an epoch preset says the observed starting positions and velocities are kept and not recalculated. System bodies add that the edit scales the planet and its moons together. For Nova it says the radius follows Earth's density and changes with the mass. Idealized starts keep the circular-rebuild sentence.
- **Nova panel.** Under an epoch preset it says Nova starts on an idealized circular orbit around the Sun in the reference plane, not from observations. It mentions the density radius rule in both presets.
- **e2e** (`tests/e2e/ui-state.mjs`): load the Solar System, check that 11 bodies are listed (Pluto included), the date shows "2026-01-01 00:00 TDB", the epoch label is shown, focus is on the heading, and Jupiter carries the System mass tag. Then play for 1 s and confirm the date advanced, pause, and reset: still 11 bodies, day 0.0, and the date back at the epoch.
- Not verified: screen reader reading of the date and the tags; the Horizons view at 320 px with 200 % text (the 320 test runs on the default preset, with both preset names in the picker).
