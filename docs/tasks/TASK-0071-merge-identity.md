# TASK-0071: catalog anchor identity after merges, honest merge reporting (CODEX-0068 M1, M2)
Base: current task/0001-lab. Sole writer: Codex. Branch task/0071-merge-identity, worktree .tools/0071-merge-identity.

## Scope
- M1 (docs/reviews/CODEX-0068.md): crates/simulation-wasm/src/lab.rs assumes entries[0] is the central star (circular speeds in build ~615/849–854, removal guard ~1044, sun_mass ~1297). After a black hole absorbs the Sun, Mercury becomes index 0 and a later edit rebuilds orbits around Mercury's mass. Track the anchor by identity through merges (the survivor of a merge that absorbs the anchor becomes the anchor) and use its mass/state when rebuilding. Keep core ordering intact. Update the removal guard and its UI explanation (apps/web/src/ui/Editors.tsx ~250). Rust test: the reviewer's preset-0 recipe; Earth's speed relative to the remnant after removing Mars must be ~51,588.558 m/s, with Mercury still present. Fails on base.
- M2: batched merges are presented as if the final survivor absorbed every body, and field 1 is the interval end, not a contact time. Keep the ABI's after-call index rule. Change presentation (apps/web/src/sim/abi.ts ~511–519, ui/useSim.ts ~264–266, ui/Merges.tsx list text) so it does not claim direct contact with the final survivor, and labels the time as "by <interval end>". If you think an ABI addition is needed instead (immediate absorber per event), write the proposed contract text in this task file and do NOT implement it; the orchestrator decides. Merges.tsx: keep the notice the same rendered height or shorter (tests/e2e/hci-ui.mjs N5 measures Play's position).
- Update docs/contracts/wasm-v1.md wording for field 1 only if you need to (propose text in this file instead of editing the contract).

## Files
crates/simulation-wasm/**, apps/web/src/sim/abi.ts, apps/web/src/ui/useSim.ts, apps/web/src/ui/Merges.tsx, apps/web/src/ui/Editors.tsx, tests (Rust and tests/e2e/*), docs/models/ASTRO_MODELS.md, this task file.

## Done when
New tests fail on base and pass after (recorded). `node scripts/build-wasm.mjs` and full `node scripts/check.mjs --require-browser` pass. Note: the smoke test uses the repo-root dist/. One commit; no push. Append a status line for M1/M2 to docs/reviews/CODEX-0068.md.
