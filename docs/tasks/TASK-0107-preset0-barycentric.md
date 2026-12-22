# TASK-0107: placements land on target under preset 0 (TASK-0103 open issue 1)
Base: 7994951. Sole writer: Claude "bary". Branch task/0107-preset0-barycentric, worktree .tools/0107-preset0-barycentric.
- Preset 0 ("Idealized solar system") stores non-barycentric initial states, so after addBody the rebuild shifts frames and a following setState lands ≈1.1e9 m off. Make placement exact under every preset: either rebuild makes stored states barycentric for all presets (check contracts: core v2, wasm-v1, determinism/golden tests, saved scenarios must replay to the same physics) or expose the needed offset through an existing path. Prefer the smallest change that keeps existing golden/replay outputs identical, or document and update them with justification.
- Test: Rust unit test plus the state-fixes.mjs/builder test of a canvas placement under preset 0 landing within tolerance of the picked point relative to its host. Show it failing before.
Files: crates/simulation-core/**, crates/simulation-wasm/** (no new exports unless a contract amendment is written in this file and flagged), apps/web/public/lab.wasm (rebuild via the project's wasm build script), tests, this file. Not App.tsx/Transport/Compare/builderFlow/fieldHelp (TASK-0106) nor Library/replay/persistence (TASK-0108). Full gate; one commit; no push.

## Outcome (Claude "bary")
### Root cause
`set_state` and `add_star` stored the caller's coordinates directly as `Initial::Fixed`. Callers only ever see the barycentric snapshot frame (wasm-v1 "origin at the initial barycenter"). Empty space stores the barycentric states after every rebuild, so there the two frames coincide. Preset 0 keeps its catalog bodies as `Initial::Circular` about the Sun at the stored origin (heliocentric), so its stored frame is offset from the snapshot frame by the current barycentre: ≈5.3e8 m with a Jupiter added at 5.2 au (the earlier ≈1.1e9 m probe had a different layout). A snapshot-frame point written there landed off by that offset.

### Change (crates/simulation-wasm/src/lab.rs only, no ABI change)
- The barycentre sum `build` already did is pulled into `fn barycenter` (same summation order, so `build` gives the same bits).
- New private `Lab::to_stored_frame`: adds the current barycentre position and velocity to a snapshot-frame state. It is the identity under Empty space (and under fewer than 2 bodies), so Empty-space outputs and replays are unchanged bit for bit. `set_state` and `add_star` call it.
- Why not make preset 0 store barycentric states the way Empty space does: that would turn its circular orbits into fixed states, so `set_mass` would stop recomputing circular velocities, breaking wasm-v1 `lab_set_mass` and every preset-0 golden/replay. This change only touches the two exports that take positions.
- Contract: no new export and no signature change. It enforces the documented frame. **Flagged for the orchestrator** (contracts are not in my file list): a one-line wasm-v1 clarification would help, "positions and velocities passed to `lab_set_state` and `lab_add_star` are in the current snapshot frame, under every preset".

### Changed outputs (justification)
- Preset 0 (and preset 1 for `addStar`): a saved log containing `setState` or `addStar` now replays to the state the user picked in view, not one shifted by the barycentre offset. Replay is still deterministic, but such old saves start up to ~1e9 m (≈0.004–0.007 au) from where they started before. That earlier start was the bug. Empty-space saves, preset-0 saves without those edits, and every golden fixture (day30, encounters, Horizons) are unchanged. `cargo test --workspace` passes with no fixture updated.
- The "rogue planet" experiment (preset 0, setState 5 au/2 au from the Sun) now starts where it says it does: closest approach is 1.399 au against 1.397 au before (abi-wasm prints both, measured with the base wasm built from HEAD in scratch). The tested band of 1.2–1.6 au still holds.
- `set_state` under Horizons is still INVALID. A replaced catalog Sun under preset 0 is still the circular-orbit anchor, so moving it carries the catalog planets with it, as before.

### Tests (both failed before the fix)
- `crates/simulation-wasm/tests/builder.rs::preset0_placement_lands_on_target`: preset 0 plus Jupiter 1. `set_state` lands at the picked point relative to every other body (<1e-3 m, <1e-9 m/s), and a read-back write is a no-op. `add_star` in view lands on target too. Before: `body 0 axis 0: off by 546931625.236084 m`.
- `tests/e2e/state-fixes.mjs` "TASK-0107: under preset 0 a canvas placement lands …": real wasm, worker, reducer and `placeBody` under preset 0. Jupiter 1 is relative to the Sun within 1 m / 1e-6 m/s, Earth keeps its geometry, and the saved log replays to the same state. Before: `Jupiter 1 x0 off by 525887454.82037354 m`. After: 14/14 pass.

### Gate
`node scripts/check.mjs --require-browser`: 23 passed, 0 failed, 0 skipped. That covers cargo fmt, clippy -D warnings, cargo test, tsc, biome, abi.ts against lab.wasm (rogue 1.399 au), STATE-M1c regressions 14/14, vite build and e2e smoke in Chrome (185 s). lab.wasm was rebuilt with `node scripts/build-wasm.mjs` (gitignored). No push.

### Open issues
1. Flagged contract clarification for wasm-v1 (above): coordinates passed to `lab_set_state` and `lab_add_star` are snapshot-frame under every preset. Orchestrator owns docs/contracts.
2. None in the engine for star placement: `addStar` is a single rebuild, and its re-centring moves every body together, so a canvas star lands exactly at the picked point relative to the others under every preset (asserted in the Rust test). Only the frame origin moves, as in Empty space.
