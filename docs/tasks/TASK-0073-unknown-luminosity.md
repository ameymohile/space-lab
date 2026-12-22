# TASK-0073: fail visibly when a star's luminosity is unknown (CLAUDE-0069 M1)
Base: fafaf1d (task/0001-lab). Sole writer: Codex. Branch task/0073-unknown-luminosity, worktree .tools/0073-unknown-luminosity. Do not touch apps/web/src/ui/Library.tsx or useSim.ts autosave code (TASK-0072 is editing them).

## Decision (orchestrator)
A merged or generated star outside the luminosity model (e.g. > 100 M☉) has no luminosity, and today silently drops out of the flux sum: a planet 20 au from a 160 M☉ merger reads 15.86 K. Rule: if any star in the system other than a black hole (kind 4, luminosity NaN by design) has a non-finite luminosity, lab_derived fields 4 (T_eq) and 5 (HZ classification) are NaN for every body. Black holes still contribute nothing and do not trigger NaN.

## Scope
- crates/simulation-wasm (derived fields) + Rust test with the reviewer's 80+80 M☉ recipe (fails on base).
- docs/contracts/wasm-v1.md: proposed clarification text in this task file (orchestrator pastes).
- UI: the inspector/Learn already show NaN as unavailable? Verify; if a NaN T_eq renders as "NaN K" or similar, render "Unknown: a star here is outside the luminosity model" and add an e2e check.
- docs/DATA_SOURCES.md, apps/web/src/education/thermal.ts: state the rule.

## Done when
Tests fail on base, pass after; build-wasm and full gate pass; one commit; no push.
