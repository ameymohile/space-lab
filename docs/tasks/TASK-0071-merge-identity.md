# TASK-0071: catalog anchor identity after merges, honest merge reporting (CODEX-0068 M1, M2)
Status: In review

Base: current task/0001-lab. Sole writer: Codex. Branch task/0071-merge-identity, worktree .tools/0071-merge-identity.

## Scope
- M1 (docs/reviews/CODEX-0068.md): crates/simulation-wasm/src/lab.rs assumes entries[0] is the central star (circular speeds in build ~615/849–854, removal guard ~1044, sun_mass ~1297). After a black hole absorbs the Sun, Mercury becomes index 0 and a later edit rebuilds orbits around Mercury's mass. Track the anchor by identity through merges (the survivor of a merge that absorbs the anchor becomes the anchor) and use its mass/state when rebuilding. Keep core ordering intact. Update the removal guard and its UI explanation (apps/web/src/ui/Editors.tsx ~250). Rust test: the reviewer's preset-0 recipe; Earth's speed relative to the remnant after removing Mars must be ~51,588.558 m/s, with Mercury still present. Fails on base.
- M2: batched merges are presented as if the final survivor absorbed every body, and field 1 is the interval end, not a contact time. Keep the ABI's after-call index rule. Change presentation (apps/web/src/sim/abi.ts ~511–519, ui/useSim.ts ~264–266, ui/Merges.tsx list text) so it does not claim direct contact with the final survivor, and labels the time as "by <interval end>". If you think an ABI addition is needed instead (immediate absorber per event), write the proposed contract text in this task file and do NOT implement it; the orchestrator decides. Merges.tsx: keep the notice the same rendered height or shorter (tests/e2e/hci-ui.mjs N5 measures Play's position).
- Update docs/contracts/wasm-v1.md wording for field 1 only if you need to (propose text in this file instead of editing the contract).

## Files
crates/simulation-wasm/**, apps/web/src/sim/abi.ts, apps/web/src/ui/useSim.ts, apps/web/src/ui/Merges.tsx, apps/web/src/ui/Editors.tsx, tests (Rust and tests/e2e/*), docs/models/ASTRO_MODELS.md, this task file.

## Done when
New tests fail on base and pass after (recorded). `node scripts/build-wasm.mjs` and full `node scripts/check.mjs --require-browser` pass. Note: the smoke test uses the repo-root dist/. One commit; no push. Append a status line for M1/M2 to docs/reviews/CODEX-0068.md.

## Contributor record

Base commit `111b666` on `task/0071-merge-identity`. Codex was the sole writer.

- [x] M1. Transfer the anchor flag during each committed merge. Keep core order, survivor identity and the survivor's configured t = 0 state. Resolve circular positions and velocities relative to that state before recentering. Follow the same identity for host guides and removal.
- [x] M1 UI. Follow the anchor name through ordered merge events, renames and rebuilds. Mark the paused UI copy for the editor. Empty space has no protected body or two-body minimum. Rust enforces the rule independently.
- [x] M2. Keep the after-call survivor for lookup and selection. Use the absorbed name and interval end in both the list and live announcement. Show days when exact to a tenth, otherwise seconds. No ABI or worker schema changes.
- [x] Reproduce the findings on base and verify the fixes against native Rust, built Wasm and the worker.
- [x] Run the full browser-required gates and append the review status.

### Files changed

- `crates/simulation-wasm/src/lab.rs` and `crates/simulation-wasm/tests/encounters.rs` cover anchor transfer, motion, removal and star-relative distances.
- `apps/web/src/sim/abi.ts` and `apps/web/src/ui/{useSim.ts,Editors.tsx,Merges.tsx}` handle removal explanations, identity and merge notices.
- `tests/e2e/{abi-wasm,derived,hci-ui,state-fixes}.mjs` cover the cascade, announcement, visible notice and editor state.
- `docs/models/ASTRO_MODELS.md`, `docs/reviews/CODEX-0068.md` and this task record document the changes.

### Verification

Commands ran from this worktree with the following environment.

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
```

1. Before implementation, `node scripts/build-wasm.mjs` wrote 201,569 bytes. `cargo test -p simulation-wasm --test encounters catalog_anchor` failed both new tests. Earth's rebuilt speed was 53.025898806708575 m/s and moving the anchor changed Earth's relative position. `node tests/e2e/abi-wasm.mjs` passed 26/27 and credited both contacts to Star 3 at day 0.0. `node tests/e2e/state-fixes.mjs` passed 6/7 with no protected remnant.
2. After implementation, `cargo fmt -p simulation-wasm` succeeded and `cargo test -p simulation-wasm --test encounters catalog_anchor` passed 2/2. `node scripts/build-wasm.mjs` wrote 204,280 bytes. `../../node_modules/.bin/biome check --write apps/web/src/ui/{Editors.tsx,Merges.tsx,useSim.ts} apps/web/src/sim/abi.ts tests/e2e/{abi-wasm,derived,hci-ui,state-fixes}.mjs` formatted four files and left one existing useMathMinMax warning at abi-wasm.mjs:337. `node tests/e2e/abi-wasm.mjs` passed 27/27. Split and batched 120 s steps gave identical notices at 120 and 240 s. A single 240 s step put both bounds at 240 s.
3. The first post-fix `node tests/e2e/state-fixes.mjs` passed 6/7. One 33 ms tick at 1 day/s was too short to advance one interval. The first `node scripts/check.mjs --require-browser` passed 19, failed this test and Vite (EPERM creating a temporary config in the shared node_modules), and skipped Chrome. After two ticks and an explicit merge assertion, `node tests/e2e/state-fixes.mjs` passed 7/7.
4. Rechecked the final JS regressions against the base in an ignored directory. Build succeeded (201,569 bytes). State tests passed 6/7 and ABI tests passed 26/27. Only the new cases failed, for the same reasons as above.

```sh
mkdir -p target/0071-base
git archive 111b666 Cargo.toml Cargo.lock crates apps/web/src scripts/build-wasm.mjs tests/e2e package.json | tar -x -C target/0071-base
cp tests/e2e/{state-fixes,abi-wasm}.mjs target/0071-base/tests/e2e/
cd target/0071-base
node scripts/build-wasm.mjs
node tests/e2e/state-fixes.mjs
node tests/e2e/abi-wasm.mjs
```

5. From the worktree root, this probe against the production build reported the Sun merged by 3600 s, survivor Star 1. After removing Mars the order was Mercury, Venus, Earth, Star 1. Earth's speed relative to Star 1 was 51588.55804607829 m/s, within 0.001 m/s of the review value.

```sh
node --input-type=module <<'JS'
import "./tests/e2e/ts-hooks.mjs";
import { readFileSync } from "node:fs";
import { asLabExports, createLab } from "./apps/web/src/sim/abi.ts";
import assert from "node:assert/strict";
const { instance } = await WebAssembly.instantiate(readFileSync("dist/lab.wasm"));
const lab = createLab(asLabExports(instance.exports));
const sun = lab.listBuilder().starKinds[5].defaultKg / 10;
assert.ok(lab.loadPreset(0).ok);
assert.ok(lab.setMass(0,2*sun).ok);
assert.ok(lab.addStar(5,[7e8,0,0],[0,0,0]).ok);
assert.ok(lab.setMass(5,sun).ok);
console.log(lab.step(1));
assert.ok(lab.removeBody(3).ok);
const b = lab.snapshot().bodies;
console.log(b.map(o=>o.name), Math.hypot(...b[2].velocityMS.map((v,i)=>v-b[3].velocityMS[i])));
JS
```

6. `mkdir -p node_modules/.vite-temp` created a worktree-local Vite temp directory. `node scripts/check.mjs --require-browser` ran with browser permissions and passed 22/22, zero failures and skips, including Chrome smoke against root `dist/` (108.1 s) and N5's Play position check. `git diff --check` passed.

### Limitations and next steps

- Claude Code owns the contract. Proposed wording for `lab_merge(i, 1)` in wasm-v1.4 is “Simulated seconds at the end of the external step containing this merge. All contacts within that step share this upper bound.” Field 0 remains the after-call index. No immediate absorber export is needed for the notice.
- The worker does not send an anchor flag. The editor relies on ordered merge events before the corresponding snapshot and order-preserving replacement. The real worker regression covers the rename, removal, reset and Empty space transitions.
- `apps/web/src/ui/Graphs.tsx:215` still describes the after-call survivor as the direct absorber in graph notes and CSV. That file is outside this assignment. Claude Code should route the graph annotation through `mergeText(m)` and review the contract wording before integration.
