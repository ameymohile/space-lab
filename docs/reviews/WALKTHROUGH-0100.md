# First-time learner walkthrough (TASK-0100)

Evaluator: Claude "walk". I implemented nothing reviewed here and changed no product code. One evaluator played three personas in turn: a curious 14-year-old, an undergraduate physics student and a teacher preparing a lesson. In each role I worked from the on-screen text only. I opened the source afterwards, and only to explain problems I had already hit. **This is not a test with real participants.** Times are my estimates of how long a person in that role would take. They come from the number of screens, reads and retries each task needed, and the automation's wall time is not a measure of anything. The ranks are one evaluator's judgement.

## Setup

- **Build:** branch `review/0100-walkthrough` at `b7c8535` (base 527cff3 plus task files), worktree `.tools/0100-walkthrough`. The root `vite build` passed. I used `lab.wasm` from `apps/web/public`.
- **Driver:** `vite preview` on port 47199. Installed Chrome 159 ran headless with a remote-debugging port, so one browser session (its IndexedDB, autosave and run state) lasted through the whole walkthrough. Every step was a small playwright-core script connected over CDP (`c.mjs` and `s.mjs`). Viewport 1440×900, plus 1280×720, 1024×768 and 390×844 for the classroom check.
- **Evidence:** screenshots are in `/private/tmp/claude-501/s/519490341426/scratchpad/0100/shots/`, and the names below refer to that folder. The scratchpad is temporary.
- **Console:** no console errors, page errors or native dialogs on any page during the session.

## Results by persona and task

| # | Persona | Task | Outcome | Est. time | Main friction |
|---|---|---|---|---|---|
| 1 | 14-year-old | First open and tour | Success | 3 min | The first screen is dense with expert labels (M6). The 6-step tour is clear and short. |
| 2 | 14-year-old | Build a binary star with a planet, check habitability | Partial | 8 min | The build itself was easy. Then the inspector described the stars as "Nova" (H1). There is no "orbit both stars" option, and the default put Earth on a 1 au orbit inside a 1 au binary, so it was thrown out within 600 days with no notice (M2). Fit all left Star 2 hidden under the controls (M1). |
| 3 | 14-year-old | Make two bodies collide and understand what happened | Failed by dragging; succeeded by keyboard | 12 min | Three drag attempts gave near misses (drag sets an offset from the circular speed, and a fall into the Sun needs about 330 px of drag). One attempt dropped onto an existing body and got a contradictory message (M3). Shift+Down ×10 finally worked. The merge notice said only "Jupiter 1 merged by 3708000 s." (H3). |
| 4 | 14-year-old | Save, reload, restore | Success | 2 min | The restore banner after reload is clear. Library Load works and its confirmation spells out the consequences. Elapsed time is not kept, and the app says so. |
| 5 | 14-year-old | Run a galaxy collision | Success, but missed the moment | 3 min | The pass happens about 3 s after Play with no speed control. In the Milky Way–Andromeda preset both galaxies leave the frame (M5). "Step 50 Myr" saved it. "kpc" and "Myr" are not explained. |
| 6 | 14-year-old | Explore the wormhole | Partial | 3 min | The skies look good and "Hypothetical" is impossible to miss. A heading says "Through the throat", but the closest you can get is 3 b₀, so you never go through (L2). |
| 7 | Student | Compare a spinning and a non-spinning black hole | Success | 4 min | A strong section. The dashed non-spinning outline makes the comparison immediate, and the summary sentence states the numbers. One grammar slip (L1). |
| 8 | Student | Find the nearest stars and Sirius | Success | 1.5 min | Proxima heads the table. Sirius A (8.709 ly, A1V, −1.46) is one click away and carries full provenance. There is no search box, the Sun's label is hidden at the default view, and Alpha Centauri A has no V magnitude (L3). |
| 9 | Student | Check the collision physics | Partial | 4 min | Learn → "Collisions and merging" is accurate. Diagnostics show momentum drift 2×10⁻¹², but energy drift reads 9.97×10⁻¹ under "small values mean…", with no mention of the merge (M7). |
| 10 | Student | Read the help on a number | Success | 0.5 min | "Help about eccentricity" gives a one-line, correct explanation, as the brief asks. |
| 11 | Teacher | Use Learn to answer a question | Success | 2 min | "Collisions and merging" and "Habitable zone" are classroom-ready, with limitations and sources. Learn exists only in the solar lab. |
| 12 | Teacher | Prepare the "Sun → black hole" What-if lesson | Partial | 4 min | Predict → run works, but the verdict "Your prediction matches the physics" appears at day 0, before Play (M4). In that run every planet's "Distance from the Sun" shows "—" (H2). |
| 13 | Teacher | Export a scenario for students | Success | 1 min | `My-experiment.json` downloaded. It is a clean, readable recipe. |
| 14 | Teacher | Switch labs and come back | Success | 1 min | The run paused on leaving and was kept intact (day 30.2, paused). The "Build this star in the Lab" link misdescribes where it goes (M9). Coming back gives no visible "paused while you were away" note (L4). |
| 15 | Teacher | Check projector and laptop sizes | Problem | 2 min | At 1280×720 the simulation view is about 320 px tall, and the legend and control bars cover most of it (M1). At 390 px it reflows well. |

## Findings

### High

**H1. Bodies made with Build get Nova's text, and the Earth-mass unit disappears.**
- **Seen:** I added a Sun-like star and a red dwarf in Empty space. The star's inspector said *"Radius: From Earth's bulk density, so it changes with Nova's mass"* and *"Starting orbit radius 0.0000 AU. Chosen when Nova was added"*, and it showed mass as "— Earth masses". The "Add a planet" panel then said *"Nova is already in the system. Remove it to add a different one. [Select Nova]"*, but the system had no Nova. The same panel says *"This lab keeps to one added planet"*, while Build had just let me add three bodies. In Compare all bodies, the Mass column is "—" for every row, Earth 1 included. A 14-year-old reads this as the app not knowing what it made.
- **Screens:** `p1-07-companion-form.png`, `p1-10-earth-added.png`, `p1-15-compare.png`.
- **Cause:** `ui/Readout.tsx:88` and `:106` choose the text on `body.generated`, which builder bodies share with Nova. `earthKg` is null unless some body is named exactly "Earth" (`Readout.tsx:42`, `ui/Compare.tsx:32`). Earth 1 is not, and neither is a star system. `ui/Editors.tsx:375` treats any generated body as Nova.
- **Fix:** take radius and orbit text from the body's template (for example "Zero-age fit (Tout 1996)" for stars, "Template radius" for archetypes) and keep the Nova text for Nova alone. Use the IAU nominal Earth mass as a constant, not a body lookup. For stars show M☉, not Earth masses. Retire or hide the Nova editor now that Build exists, or at least drop the "one added planet" sentence and make `hasNova` check for Nova itself.

**H2. "Distance from the Sun" breaks whenever no body is named exactly "Sun", including in the flagship black-hole experiment.**
- **Seen:** after "Replace the Sun with a black hole of the same mass", every planet's inspector shows "Distance from the Sun now: — AU". Compare all bodies says *"— not applicable, the Sun is the reference"* on every row. This is the lesson where students most want to check that distances did not change. In builder systems the same rows appear with no Sun at all.
- **Screens:** `p3-05-bh-experiment-run.png`, `p1-15-compare.png`.
- **Cause:** `ui/Readout.tsx:37` uses `bodies.find((b) => b.name === "Sun")`, and the Compare `bodyRow` does the same. The replaced star is named "Sun (black hole)".
- **Fix:** measure from the anchor body (`anchorName` in `useSim`) or the body's host, and put that name in the label ("Distance from Sun (black hole)", "Distance from Star 1"). Hide the row only when no host exists.

**H3. The merge notice does not say what hit what, and it gives the time in raw seconds.**
- **Seen:** *"A merge happened in this run. Jupiter 1 merged by 3708000 s."* The 14-year-old cannot tell that Jupiter fell into the Sun, and the clock beside it reads "45.4 simulated days". The general rule ("the heavier body survives…") sits underneath in expert language. The notice also takes over the area between the view and the transport, so the view shrinks to about half its height (`p1-26-merge.png`).
- **Cause:** `ui/useSim.ts:323–329` `mergeText` ignores `Merge.survivor`, although the field exists in `sim/protocol.ts:46`. It falls back to seconds whenever the step end is not a multiple of 0.1 day, which is the usual case with substeps.
- **Fix:** write *"Day 42.9: Jupiter 1 hit the Sun and merged into it. The Sun now has 1.001 M☉."* Always show days (or a date), keep the seconds for Advanced, put the general rule behind "Why?", and overlay the notice on the view instead of pushing the layout.

### Medium

**M1. At common screen sizes the floating controls cover the simulation view, and Fit all can put bodies underneath them.** At 1280×720 the canvas is about 320 px tall. The legend covers the inner planets, and the zoom, centre and overlay bars cover the bottom third (`p3-06-viewport-1280x720.png`). At 1440×900, Fit all in a fresh binary left Star 2 under the control bars, and the scale did not change after a second click (`p1-11-binary-fit-all.png`, `p1-37-fitall-after-companion.png`). **Fix:** collapse the legend by default after the first visit (a "Legend" toggle). Put the control bars outside the canvas, or let them auto-hide, below about 800 px of height. Pass the occluded insets into `fitAll`/`fitInner` (`scene/scale.ts:256`) as padding.

**M2. A binary gives no help with planets: there is no circumbinary host, and nothing warns that an orbit is unstable.** "Orbits" lists only Star 1 and Star 2. The default orbit was 1 au around the currently selected star (Star 2), which equals the binary separation. Earth was ejected, and only the inspector's "Unbound" row hinted at it (`p1-09-planet-form.png`, `p1-14-zoomed-out.png`). **Fix:** add a "Both stars (circumbinary)" host centred on the barycentre, with a suggested minimum radius (about 3–4× the separation, after Holman & Wiegert 1999, labelled as a rule of thumb). Warn when an orbit around one star is wider than about a third of the separation. Announce "Earth 1 is no longer bound to any star" when it happens.

**M3. Placing on top of an existing body is half applied, and the message contradicts itself.** *"Jupiter 2 was added on a circular orbit 0.806 au from Sun, but the placed velocity was not applied. These starting conditions put two bodies too close together. The run is unchanged."* The run did change: Jupiter 2 appeared on a circular orbit (`p1-25-after-collision.png`). **Cause:** `ui/builderFlow.ts:145` adds the body first and only then sets the velocity. The second half of the message comes from `sim/abi.ts:274`. **Fix:** check the position against existing bodies before `addBody`, or roll the add back. The message should read: "Not placed: that point is inside Jupiter 1. Pick a spot further away."

**M4. The What-if gives the answer before you run it.** "What happened: *Your prediction matches the physics*", and the full explanation, appear at day 0, straight after "Run experiment" and before Play (`p3-04-bh-experiment-start.png`). That undercuts "Predict, run, then compare." **Fix:** hold the verdict and explanation back until the run has covered a meaningful span (for example one Earth orbit, or the rogue planet's closest approach), or until the learner presses "Compare with my prediction".

**M5. A galaxy collision is over before you notice, and the camera does not follow it.** The first pericentre arrives about 3 s after Play at a fixed rate. In the Milky Way–Andromeda preset, Centre 1 leaves the frame by 1.1 Gyr (`p1-31-galaxy-mid.png`). The default prograde preset stays in view and shows clear tails when stepped (`p1-34-galaxy-tails.png`). **Fix:** add a rate control (or automatic slow motion within ±200 Myr of pericentre) and a camera that tracks the centre of mass and widens as the separation grows.

**M6. The first screen talks to experts, not to a 14-year-old.** The mode bar and legend say "Synthetic starting phases", "T_eff (blackbody, CIE 1931)", "Kopparapu et al. 2014 conservative habitable zone (estimate); schematic", "Barycentric inertial frame" and "Osculating". "M☉", "kpc" and "Myr" are never explained where they appear. The labels are accurate and the brief wants them, but nothing gives the plain version first (`p1-01-first-open.png`). **Fix:** start each label with plain words and keep the technical label in its Help ("Green band: where liquid water could exist (estimate)"; "Planets start at made-up positions on their orbits"). Give the mode bar and legend the same Help pattern the inspector fields already have. Expand M☉, kpc and Myr on first use on each page.

**M7. Energy drift after a merge looks like a broken integrator.** Advanced diagnostics showed energy drift 9.972×10⁻¹ under *"Small values mean the integrator is conserving what exact Newtonian gravity conserves"*. A student takes that as a failure. Only the Learn topic explains that merges remove energy. **Fix:** after a merge, measure drift from the last merge, or show "Includes a merge on day 42.9 (merges remove energy; see Collisions)".

**M8. A collision run cannot be saved or undone.** The Library says *"This run includes a collision. A saved recipe can't reproduce it yet"*, and undo and redo turn off. A teacher cannot hand out the collision they prepared. **Fix:** replay is deterministic from the recipe, so save the recipe with a note that it contains a collision and check on load that the merge happens again. Or save a snapshot alongside the recipe.

**M9. "Build this star in the Lab" says something different from what it does.** The text says it "Opens the inner solar system lab". It is a plain `#/` link, so it returns to whatever run is loaded (for me, the black-hole Solar System), and the mass has to be typed in again by hand (`p3-09-build-this-star.png`). **Fix:** pass the mass in the hash and open Build → Add a star with that mass filled in, or change the text to "Back to the lab (your current run)".

### Low

- **L1.** Kerr summary: *"6.9% narrower and the same height than the non-spinning shadow"* should read "…and the same height as…".
- **L2.** Wormhole: the observer distance cannot go below 3 b₀, so "Through the throat" never takes you through. Add a scripted fly-through (which would also show the other sky filling the view), or retitle the section.
- **L3.** Nearby stars: the "Sun" label (`stars/StarMap.tsx:629`) loses the label-collision contest at the default view, so a learner cannot find home (`p2-04-sirius.png`). There is no search box. Alpha Centauri A shows "— not listed" for V magnitude, although it is about 0.01.
- **L4.** Coming back to the lab after it auto-paused gives no visible note. A stale "Loaded “My binary star”…" line stays in the Library long after the load.
- **L5.** "Default 5.972e24 kg (1 Earth masses)" should be singular.
- **L6.** The placement panel's "Place here / Cancel" buttons are clipped by the overlay bar at 1440×900 (`p1-21-place-mode.png`).
- **L7.** Builder systems still show "No calendar date (synthetic starting phases)" under the clock, and a builder-added Earth is tagged "Generated" in the Bodies list, although its form says "Measured (JPL/NASA)".
- **L8.** The placement preview at 0 km/s says *"escapes (parabola, e 1.000, periapsis 0.000 au); periapsis inside Sun"* (`p1-27-keyboard-zero-v.png`). A body at rest falls straight in. `scene/Viewport.tsx:112` should treat v ≈ 0 as "falls straight in". When the periapsis is inside the host, lead with "Hits Sun in about N days".

## What works well

- **Tour:** six short steps that point at the real controls, with Back/Next/End and Escape. It ends by pointing at the other labs (`p1-02-tour-*.png`).
- **Preserving work:** the restore banner after reload, the Library with Load/Duplicate/Rename/Export, and JSON export all worked first time. Every destructive action opens a dialog that says exactly what is lost ("The current 201.7 simulated days are discarded…"). Undo labels name the edit.
- **Honest labelling:** Observed, Simulated, Idealized, Generated, Hypothetical and Art tags appear everywhere and are correct. Equilibrium temperature states its assumptions and says "Not a surface temperature". The habitable-zone status says which star it is judged against and "Not a sign of water or life".
- **Help:** each inspector number has a one-line Help, as the brief asks.
- **Black hole lab:** the Kerr comparison against the dashed Schwarzschild outline, the plain "How to read this" box and the ray-traced image with a measured text description are the strongest teaching on the site. The tides table (stellar black hole vs Sgr A*) answers the question a student actually asks.
- **Nearby stars:** a sortable 53-row table with uncertainties and a per-star provenance line ("Checked against the Gaia DR3 archive…"). Selecting a star updates the map and a full details card.
- **Galaxies:** clear tidal tails, and an upfront statement that this model never merges, with the reason (no halos, no dynamical friction).
- **What-if experiments:** the predict-then-run structure and the before/after values are good lesson material. M4 is about timing only.
- **Switching labs:** the run auto-pauses and is kept exactly. Back and forward work.
- **Robustness:** no console errors over about 40 scripted steps across all six pages. The layout reflows well at 390 px.

## Verdict

**Not ready for an unaided first-time 14-year-old. Usable for an undergraduate. Usable for a teacher with preparation, on the experience pages first.**

The experience pages (Black hole, Nearby stars, Life of a star, Galaxies, Wormholes) are accurate and honest, and they mostly explain themselves. The solar system lab is where a newcomer is likely to start, and it is where they fail. Builder bodies are described as "Nova" with missing units (H1). Distances vanish in the headline black-hole experiment (H2). Collisions are hard to cause and the notice explaining them is unreadable (H3). The view is buried under controls on ordinary laptop screens (M1).

Before the first test with real learners, fix H1–H3 and M1, then M2 and M4. Each is local: text, a name lookup, one message function, and fit padding. None needs a change to a contract or to the physics.
