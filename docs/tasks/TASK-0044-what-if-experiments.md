# TASK-0044 "What if?" guided experiments (brief v1 Learning)
Assigned. Owner: Claude "whatif". Branch task/0044-what-if, worktree .tools/0044-what-if, base 10a422e.
**Allowed:** apps/web/src/sim/** (worker-v1.6 replaceStar; TASK-0043 adds the wasm export in parallel, so merge task/0043-replace-star when it lands), apps/web/src/ui/Experiments.tsx (new), apps/web/src/ui/useSim.ts (the replaceStar edit plus history), apps/web/src/ui/replay.ts, apps/web/src/persistence/scenario.ts (the replaceStar edit), App.tsx (mounting only, a few lines), apps/web/src/education/** (one entry per experiment), styles.css (a marked block), tests/e2e/experiments.mjs plus one call line in smoke.mjs, worker and persistence unit tests, this file. TASK-0045 is editing other ui/ files and App.tsx for accessibility fixes; keep your App.tsx edits minimal.
## The experiments (brief): each is a card with a question, a prediction prompt ("What do you think will happen?" with 2–3 radio choices, not graded harshly), a "Run experiment" button that loads the right preset and applies the edits through the normal edit paths (so they are undoable by Reset, saved in history and replayable), then an explanation of what happened with the science and its limits.
1. Replace the Sun with an equal-mass black hole: orbits unchanged, heat gone (show Earth's T_eq dropping to "no luminous star").
2. Double Jupiter's mass.
3. Remove Jupiter.
4. Add a rogue planet: a Jupiter-mass body on a hyperbolic path through the inner system (addBody plus setState with v > escape). It notes that real rogue-planet flybys are rare (cite a source via the web-fetch agent or state "illustrative").
## Acceptance
- [ ] All four run end to end in e2e, with the observable checks (e.g. after the black-hole swap Earth's a is unchanged within 1e-3 after N days, and T_eq is no longer shown). Keyboard-first, axe clean.
- [ ] `node scripts/check.mjs --require-browser` passes.
