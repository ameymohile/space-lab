# TASK-0044 "What if?" guided experiments (brief v1 Learning)
Done (awaiting review). Owner: Claude "whatif". Branch task/0044-what-if, worktree .tools/0044-what-if, base 10a422e.
**Allowed:** apps/web/src/sim/** (worker-v1.6 replaceStar; TASK-0043 adds the wasm export in parallel, so merge task/0043-replace-star when it lands), apps/web/src/ui/Experiments.tsx (new), apps/web/src/ui/useSim.ts (the replaceStar edit plus history), apps/web/src/ui/replay.ts, apps/web/src/persistence/scenario.ts (the replaceStar edit), App.tsx (mounting only, a few lines), apps/web/src/education/** (one entry per experiment), styles.css (a marked block), tests/e2e/experiments.mjs plus one call line in smoke.mjs, worker and persistence unit tests, this file. TASK-0045 is editing other ui/ files and App.tsx for accessibility fixes; keep your App.tsx edits minimal.
## The experiments (brief): each is a card with a question, a prediction prompt ("What do you think will happen?" with 2–3 radio choices, not graded harshly), a "Run experiment" button that loads the right preset and applies the edits through the normal edit paths (so they are undoable by Reset, saved in history and replayable), then an explanation of what happened with the science and its limits.
1. Replace the Sun with an equal-mass black hole: orbits unchanged, heat gone (show Earth's T_eq dropping to "no luminous star").
2. Double Jupiter's mass.
3. Remove Jupiter.
4. Add a rogue planet: a Jupiter-mass body on a hyperbolic path through the inner system (addBody plus setState with v > escape). It notes that real rogue-planet flybys are rare (cite a source via the web-fetch agent or state "illustrative").
## Acceptance
- [x] All four run end to end in e2e, with the observable checks (e.g. after the black-hole swap Earth's a is unchanged within 1e-3 after N days, and T_eq is no longer shown). Keyboard-first, axe clean.
- [x] `node scripts/check.mjs --require-browser` passes (14 passed, 0 failed, 0 skipped, 2026-12-22).

## Result (2026-12-22)
Merged task/0043-replace-star (3bde43a) and rebuilt lab.wasm.
- **Sim:** `replaceStar` in protocol.ts, worker.ts and abi.ts (`lab_replace_star` is now a required export). A refusal gives a reason: not a star, outside the new kind's mass limits, or an unknown kind.
- **UI:** useSim `replaceStar` (EditKind, history record, announcement). replay.ts replays it. scenario.ts adds the v2 edit `{ type: "replaceStar", name, kind }`. The parser renames the star to "<name> (black hole)" for kind 5, makes it a builder star (so it can host a companion), keeps the "Sun must stay" rule on the renamed body, and refuses non-stars and name clashes.
- **ui/Experiments.tsx:** four cards, each a native `<details>`. A card has the question, a 3-choice prediction fieldset (optional, with gentle feedback) and Run experiment. The run loads the preset, then applies the normal quiet edits. It asks first through ConfirmDialog when the run is customized or past day 0. While it runs it holds App's `building` gate. Afterwards it selects the relevant body, moves focus to "What happened" and announces once. The result shows measured "Now" values (live while playing) beside "Before the change" values, labelled Simulated, and then the education entry: its classification, beginner text, and a details block with the science, limits and sources.
- **The four experiments:**
  1. Horizons preset, replaceStar(Sun, 5).
  2. Horizons preset, setMass(Jupiter, 2×).
  3. Horizons preset, removeBody(Jupiter).
  4. Inner System (idealized) preset, addBody(Jupiter template) and setState at Sun + (−5, 2, 0) au with +30 km/s. That is about 1.65 v_esc, e ≈ 1.9 and perihelion ≈ 1.4 au. The real engine gives 1.397 au. This uses the Inner System because setState is refused under Horizons. The path is stated as illustrative. The rarity claim cites Mamajek et al. 2015, which gives ~0.1 flybys within 0.25 pc per Myr and Scholz's star at 52 kAU. Rogue planets cite NASA Science's Exoplanets page, and Jupiter's shield role cites Horner & Jones 2008. A web-fetch agent verified all three URLs on 2026-12-22.
- **Education:** education/experiments.ts adds one `hypothetical` entry per experiment, and sources.ts adds three sources.
- **Tests:**
  - worker-unit: mock `lab_replace_star`, plus 3 tests.
  - abi-wasm on the real engine, 3 tests. A year after the black-hole swap, Earth's a matches the unreplaced run within 1e-12. Double and remove Jupiter run a year without halting. The rogue stays unbound and passes 1.2–1.6 au from the Sun.
  - persistence-unit: replaceStar codec.
  - e2e tests/e2e/experiments.mjs: 7 steps, keyboard-first, called from smoke.mjs. After N simulated days (about 94 in the gate run), Earth's a is compared with an unreplaced run of exactly the same number of hours, computed in Node from the same lab.wasm. Tolerance is 1e-9; the measured difference was 0. T_eq shows "None: no luminous star", and the readout says "No luminous star in this system." The run then saves and replays (loadPreset, replaceStar). Double Jupiter's mass is exactly 2× catalog. Remove Jupiter is followed by Reset, which restores it. The rogue's v/v_esc is 1.65 at the start; it recedes past 2 au and stays unbound with no merge. axe finds no serious or critical violations, and there are no console errors.
- **Tolerance note:** Earth's osculating a in the Horizons preset varies by up to 1.75e-3 from its t = 0 value over 400 days, because of the Moon. So "a unchanged within 1e-3" is checked against the unreplaced run at the same time, not against day 0.

## Open issues
- ui/Library.tsx gained one line (`replaceStar: d.sim.replaceStar` in its ReplayOps). The file is outside the allowed list, but typecheck needs it. TASK-0045 may touch nearby lines.
- docs/contracts/scenario-v2.md does not yet describe the replaceStar parser rules: the kind-5 rename, that the renamed body is a builder star, that the renamed Sun still cannot be removed, and the name-clash refusal. The orchestrator owns that contract.
- The library's `canLoad` does not include App's `building` flag. This predates this task and also applies to the builder. A library load started during an experiment's few-millisecond edit chain would interleave.
