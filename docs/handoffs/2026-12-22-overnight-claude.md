# Handoff: overnight session (Claude Code orchestrator), 2026-12-22

## State
- Integration branch `task/0001-lab` (not pushed; `main` untouched). Gates at 32ae176: 18/18 with `node scripts/check.mjs --require-browser`.
- Integrated tonight: TASK-0002 to TASK-0052 and TASK-0056 (see docs/tasks/ and git log). Experiences: Solar system lab (#/), Black hole lab (#/relativity), Life of a star (#/stars-life), Nearby stars (#/stars).
- Reviews: M1a (Codex), HCI-M1a, HCI-M1b, STATE-M1c (Claude). All High findings fixed and regression-tested.

## Running at the time of writing
- TASK-0051 performance, TASK-0057/0058 galaxy collisions (#/galaxies), TASK-0059 wormholes (hypothetical).
- 06:08: Codex cross-reviews TASK-0053 (science/Rust), 0054 (worker/UI), 0055 (experiences/catalogue). Launch with `.tools/logs/run-codex.sh <id> <worktree> <taskfile>` after creating review worktrees.

## Decisions taken overnight (see contracts and ADRs)
- ADR-0003: relativity formulas in Rust; shader mirrors gate-checked against lab.wasm.
- Generated stars use zero-age and Hurley 2000 relations at Z = 0.02; the Sun uses observed values; black hole luminosity is NaN ("no starlight").
- Runs containing a merge are not saveable (scenario-v2 known limit).
- Fast time: honest "requested vs achieving" reporting; 1 Myr/s is not reached with short-period bodies.
- Nearby stars: 42/53 rows Gaia DR3-verified; spectral types and masses come from the Wikipedia index (labelled).

## Known open items
- Focus after an experiment that cancelled a placement goes to the placement trigger (prefer the result heading).
- LabsNav duplicates the ROUTES patterns from main.tsx; consolidate.
- "Center: Sun" label shows with no Sun (scene).
- No real screen reader, Safari or Firefox testing yet; SIMBAD and RECONS were unreachable.
