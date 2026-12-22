# TASK-0007 Simulation runtime and verification gates
In review. Owner: Claude Code contributor "runtime" (application platform lead role, infrastructure and QA). Supervisor: Claude orchestrator. Branch task/0007-runtime, worktree .tools/0007-runtime, base 7076e90.

**Value.** One command reproduces every check. The worker keeps physics off the UI thread with bounded work.
**Read.** docs/contracts/wasm-v1.md, docs/contracts/worker-v1.md, apps/web/src/sim/protocol.ts, apps/web/src/model.ts.
**Allowed paths.** apps/web/src/sim/worker.ts, apps/web/src/sim/client.ts, apps/web/src/sim/abi.ts (optional typed ABI wrapper), vite.config.ts, package.json (scripts only; no new dependencies without orchestrator approval), scripts/check.mjs, tests/e2e/**, .github/workflows/ci.yml (local file only, never push), README.md, biome.json (migrate the deprecated `recommended` field), this file.
**Excluded.** Rust crates (TASK-0005 writes crates/simulation-wasm and scripts/build-wasm.mjs, which you only call), UI, scene.

## Acceptance
- [x] worker.ts implements worker-v1 exactly: fetch and instantiate lab.wasm, a typed wrapper over the exports, status → FailureCode with clear English messages, a bounded tick loop with a fractional-step accumulator, edits only while paused, snapshots as fresh objects (catalogMassKg from field 9, NaN → null, generated = name is Nova or catalog NaN), and `halted` on failure. No unbounded loops.
- [x] client.ts exports `createSimClient(onEvent)` returning { send, dispose } (see TASK-0006), using `new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })`.
- [x] vite.config.ts with root apps/web, publicDir apps/web/public, build outDir dist at repo root, worker format es. A CSP meta tag is TASK-0006's index.html, but document the required directives (`script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self'`) in README.
- [x] package.json scripts: build:wasm (node scripts/build-wasm.mjs), dev, build (wasm, then tsc, then vite build), typecheck, lint, test:rust, test:e2e, check (scripts/check.mjs runs fmt-check, clippy, cargo tests, tsc, biome, and the build in sequence, printing PASS/FAIL/SKIPPED per gate, and exits non-zero on failure).
- [x] tests/e2e/smoke.mjs using playwright-core with `channel: "chrome"` against `vite preview`: the page loads, no console errors, a "ready" state, select Mercury through the named picker by keyboard, play for 1s, the elapsed days increase, pause, and the elapsed days stop. Run axe-core on the page and report violations. Write it against roles and labels (heading with the body name, a button named Play/Pause, a radio group labelled for bodies). It will only fully pass after integration with TASK-0006, which is expected. Make it skip cleanly with a clear message if dist/ or Chrome is missing.
- [x] A worker unit check that runs without a browser, e.g. a node script that loads lab.wasm and drives the abi.ts wrapper: reset, step 24, set an invalid mass and confirm it is rejected and unchanged. It is allowed to SKIP if lab.wasm is not built yet.
- [x] README.md: purpose, prerequisites, exact verified commands, and the toolchain in .tools.
- [x] Run tsc and biome on your files. Report actual results.

## Checklist (2026-12-22)
- [x] worker.ts: fetches and instantiates lab.wasm (no imports), has a typed wrapper, maps status → FailureCode with English messages, runs a bounded 33 ms tick with a fractional accumulator, accepts edits only while paused, sends fresh snapshots, and sends `halted` on failure.
- [x] client.ts: `createSimClient(onEvent)` → `{ send, dispose }` via `new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })`.
- [x] Added vite.config.ts, the npm scripts, scripts/check.mjs, tests/e2e/{worker-unit,abi-wasm,smoke}.mjs, README.md and .github/workflows/ci.yml (local only). Migrated biome.json.
- [x] Orchestrator decisions implemented and tested: (1) `pause` stops the timer and immediately sends exactly one snapshot with running:false; (2) a halted run counts as paused, so edits are accepted, and a successful edit clears the halt and sends a fresh t = 0 snapshot.
- [x] tsc and biome on my files: PASS.

## Files
apps/web/src/sim/abi.ts, apps/web/src/sim/worker.ts, apps/web/src/sim/client.ts, vite.config.ts, package.json (scripts only), biome.json, scripts/check.mjs, tests/e2e/ts-hooks.mjs, tests/e2e/worker-unit.mjs, tests/e2e/abi-wasm.mjs, tests/e2e/smoke.mjs, .github/workflows/ci.yml, README.md, this file.

## Decisions
- **Worker typing.** worker.ts declares a local `WorkerScope` type (postMessage, onmessage, location) instead of using `/// <reference lib="webworker" />`. The single tsconfig program already loads lib "dom", and lib "webworker" declares `self`, `onmessage` and other globals in conflicting ways. A separate worker tsconfig would need a file outside my allowed paths. Strict settings are unchanged. Everything else the worker uses (fetch, WebAssembly, MessageEvent, setInterval, performance) is typed by lib dom.
- **Testable runtime.** worker.ts exports `createRuntime(deps)` (load, post, now, setInterval, clearInterval). It attaches to `self` only when `WorkerGlobalScope` exists, so Node can drive the real runtime with a fake clock. abi.ts and worker.ts use only erasable TypeScript, so Node 24 runs them directly. tests/e2e/ts-hooks.mjs resolves extensionless relative imports (`./abi`) to `.ts`.
- **Tick plan** (`planTick` in abi.ts):
  - `due = carry + rate·86400/stepS·dt`, `steps = min(floor(due), min(maxStepsPerCall, 2000))`, `carry = due − floor(due)`.
  - A capped tick drops the whole-step backlog. The run then falls behind wall clock and never catches up in bursts.
  - dt is clamped to [0, 250] ms, so a throttled tab cannot queue a burst.
  - Every step is `stepS` long (from `lab_limit(6)`). Each tick makes exactly one `lab_step` call, and nothing loops over time.
- **Failure handling.**
  - When a step returns ENCOUNTER or NUMERICAL, the worker stops the timer, sends the last valid snapshot with `running:false`, then sends `halted`.
  - Play while halted re-sends `halted` without starting the timer. Edits are accepted while halted, and a successful edit clears the halt.
  - A Wasm trap (a thrown RuntimeError) drops the instance and sends `halted` with code `load`, so the UI's Retry reloads the engine.
  - If the worker script fails to start, client.ts reports `halted`/`load`, and the next `init` replaces the worker.
  - A repeated `init` after success re-sends `ready` and a snapshot without reloading.
  - A snapshot with non-finite values halts the run with code `numerical`.
- **JS-side validation** rejects only values that cannot cross the ABI meaningfully: a non-integer or negative index, NaN, or ±∞. All range limits stay in Rust.
- **biome.json.** I migrated `recommended` to `preset` (`biome migrate`) and scoped `files.includes` to code (apps/web, scripts, tests, vite.config.ts, biome.json). Biome 2.6 formats Markdown and wanted to reflow 23 docs, and tsconfig.json is outside my paths.
- **check.mjs** runs every gate in order. A gate whose prerequisite failed is reported as SKIPPED with the reason, rather than run against stale artifacts. The prerequisites are:
  - abi-wasm needs build-wasm.
  - vite-build needs tsc.
  - e2e needs build-wasm and vite-build.

  A missing build-wasm.mjs counts as FAIL, not SKIPPED, because the build cannot be complete without it.
- **e2e strictness.** The smoke test fails on any console error, on any serious or critical axe violation, and on any failed step. Moderate and minor axe findings are printed. For the body picker it accepts either a `radiogroup` or a `group` named "Bodies" (a native fieldset with a legend). It reads elapsed days from the "N simulated days" text.

## Commands and results (run 2026-12-22)
In this worktree (the branch alone):
- `npx tsc -p tsconfig.json`: PASS (exit 0).
- `npx biome check .`: PASS ("Checked 17 files … No fixes applied").
- `node tests/e2e/worker-unit.mjs`: PASS, 16/16 tests (mock ABI, fake clock).
- `node tests/e2e/abi-wasm.mjs`: PASS, 9/9 tests. It ran against lab.wasm copied from .tools/0005-adapter/apps/web/public/lab.wasm (51,095 bytes, the merged adapter). Covered:
  - NOT_READY before reset (v1.1 #4)
  - limits and the default system
  - step 24 = 86 400 s
  - an invalid mass is rejected and the state stays deep-equal unchanged
  - a valid mass rebuilds at t = 0
  - step 20 001 is INVALID, and step 0 is OK (v1.1 #5)
  - Nova is generated, one at a time, removable and re-addable (v1.1 #2)
- `npm run test:e2e`: SKIPPED (dist/index.html not found).
- `npm run test:rust`: PASS (cargo test).
- `node scripts/check.mjs`: exit 1. Results per gate:
  - PASS: fmt, clippy, cargo test, tsc, biome, worker-unit
  - FAIL: build-wasm (scripts/build-wasm.mjs is not on this branch)
  - SKIPPED: abi-wasm (prerequisite build-wasm)
  - FAIL: vite build (`[UNRESOLVED_ENTRY] Cannot resolve entry module apps/web/index.html`; index.html comes from TASK-0006)
  - SKIPPED: e2e (prerequisites)

  Both failures are expected for this branch alone.

Integration dry run in a scratch copy, not on any branch. The copy combined `git archive task/0001-lab` (eb1ea59), my files, and the uncommitted TASK-0006 draft from .tools/0006-ui (index.html, App.tsx, main.tsx, styles.css, ui/). It ran with the .tools toolchain on PATH:
- `node scripts/check.mjs`: **10 passed, 0 failed, 0 skipped** (fmt, clippy, cargo test, tsc, biome, worker-unit, build-wasm, abi-wasm, vite build, e2e).
- e2e steps that passed:
  - the page loads and reaches ready
  - Mercury is selected with ArrowDown in the "Bodies" group, and its heading is shown
  - elapsed days go from 0 to 1 after 1 s of play and stay unchanged after pause
  - axe reports 0 violations
  - there are no console errors

  The UI draft's CSP (`script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'`) was active.
- An earlier dry run against a previous UI draft failed only the "no console errors" step, because /favicon.ico returned 404. The UI draft has since added `<link rel="icon" href="data:,">`.
- Dev server (`vite`) probe in Chrome: the worker loads and Play becomes enabled, with 0 console errors.
- The dry run came before the last test additions (the pause-snapshot and edit-after-halt assertions, now part of the 16 above). worker.ts was not changed after the dry run.

## Limitations
- `tsc -p tsconfig.json` does not cover vite.config.ts, because tsconfig's include is apps/web/src only and @types/node is not installed. Vite loads the file and Biome lints it.
- The e2e test depends on the visible text "N simulated days" and on the "Bodies" legend. If TASK-0006 changes that copy, the selectors must follow.
- Two paths were not exercised: the "Chrome missing" SKIP (every machine available has Chrome) and the CI workflow (nothing is pushed).
- e2e does not yet cover the rate radios, Nova or mass editing. worker-unit.mjs covers them at the worker level.

## Next steps
- Orchestrator: merge task/0007-runtime with task/0001-lab and TASK-0006, then run `npm run check` in the integrated tree. The scratch dry run predicts 10/10 PASS.
- Extend smoke.mjs with a rate change and an edit-while-running rejection once the UI copy is final.

## Review M1a remediation (2026-12-22)
I synced with `git merge task/0001-lab` (a fast-forward to fdd3c49), then fixed the TASK-0007 findings from docs/reviews/M1a.md. The protocol types are unchanged.

- **High 3 (runtime side), fixed.** Changes in client.ts:
  - A synchronous `new Worker` failure is caught. It is reported on a microtask, never during `createSimClient`.
  - `error` and `messageerror` are fatal. The handler terminates the instance and reports once. Before `halted`, every edit still awaiting its reply is settled as `{type:"edit", ok:false, code:"load"}`. Then it emits `{type:"halted", code:"load"}`.
  - Events from a failed or disposed instance are ignored.
  - Until Retry, commands are dropped and edits are settled the same way. The next `init` creates a new worker.
  - Tests: construction failure, a post-load crash with an outstanding edit, a late event from a dead worker, Retry, `messageerror`, dispose. All use a fake Worker.
- **Medium 9, fixed.** Changes in abi.ts and worker.ts:
  - `lab.snapshot()` returns null unless the body count is between 2 and 16. The count is checked before any `lab_body` read or allocation.
  - `isValidSnapshot` also requires finite drifts, positive finite masses and radii, elapsed ≥ 0, and a catalog mass that is null or positive finite.
  - The worker keeps the last good snapshot. An invalid state while running stops the run, re-sends the last good state as paused, then sends `halted`/`numerical`.
  - The post-edit snapshot is validated before success is reported. If it is invalid, the worker sends `edit` with `numerical`, then `halted`, and no snapshot. Play is refused until a valid reset.
  - Tests: counts 0, 1, 17, 100 000 and 2³²−1 make zero body reads; NaN or ∞ drift, ∞ or negative catalog, and NaN catalog → null; an invalid state mid-run; an invalid post-edit state.
- **Low 10, fixed.**
  - On `setRate` while running, the steps due at the old rate are added to the fractional carry up to the command time (`accrue`), and the new rate applies afterwards. The per-tick cap still applies at the next tick.
  - Running rate changes send no immediate snapshot. The next tick sends one, so a tick produces at most one snapshot, and a tick with zero due steps sends none.
  - Paused `setRate` is always acknowledged with one snapshot, even for the current rate, so the UI can serialize on it.
  - Tests: the review's case (1→60 at 32 ms, tick at 33 ms) now gives 2 steps instead of 47; coalescing; paused acknowledgement.
- **Low 12, fixed.** smoke.mjs separates the two cases:
  - A missing Chrome executable or `dist/` is SKIPPED, or FAILS under `--require-browser` / `SPACE_LAB_REQUIRE_BROWSER=1`.
  - A Chrome that is installed but fails to launch is always a FAIL.
  - check.mjs passes `--require-browser` when run with that flag or with `CI=true`, and prints which mode is active. The CI workflow therefore requires the browser.

### Commands and results
- `npm run check` in this worktree: **11 passed, 0 failed, 0 skipped**. The gates were fmt, clippy, cargo test, tsc, biome, worker runtime, sonification, build lab.wasm, abi.ts against lab.wasm, vite build and e2e smoke in Chrome.
- `node tests/e2e/worker-unit.mjs`: 27/27 pass (16 earlier tests + 11 new).
- `node scripts/check.mjs --require-browser --only=e2e`: PASS (exit 0).
- `CHROME_PATH=/usr/bin/false node tests/e2e/smoke.mjs`: "FAIL launch Google Chrome" (exit 1).
- `CHROME_PATH=/nonexistent/chrome node tests/e2e/smoke.mjs`: SKIPPED (exit 0). The same with `--require-browser` FAILS (exit 1).
- `CI=true CHROME_PATH=/nonexistent/chrome node scripts/check.mjs --only=e2e`: 1 failed. Without `CI`: 1 skipped.

### Notes
- The 2–16 body bound follows core contract v1. If the v2 merging rule ever lets a run end with one body, the bound and the message must be revisited.
- biome reports 3 `noDescendingSpecificity` warnings in apps/web/src/styles.css (TASK-0006). They are warnings, not errors.

## worker-v1.2 presets (2026-12-22)
I merged task/0001-lab (merge commit ce385fe, which includes 6108799 and 4d3cf0b) and rebuilt lab.wasm (53,937 bytes).
- **Types.**
  - protocol.ts: new `Preset` type (`{ id, name, epochJdTdb: number | null }`), `ready.presets`, and the `loadPreset` command (`{ type, id, preset }`).
  - model.ts (authorized edit): `Snapshot.preset` and `Snapshot.epochJdTdb`.
- **abi.ts.**
  - New exports in `LabExports` and the export check: `lab_preset_count`, `lab_preset_name_ptr`/`len`, `lab_load_preset` and `lab_epoch_jd_tdb`.
  - `loadPreset(id)` maps INVALID to "That starting system does not exist. The run is unchanged."
  - `listPresets()` loads each preset once to read its epoch (NaN → null), then reloads preset 0, as the contract requires. It caps the count at 16 and throws a readable error if a preset fails to build or reports a non-finite epoch.
  - The wrapper tracks the current preset, because it is the only caller of `lab_load_preset`. It fills `snapshot.preset` and `snapshot.epochJdTdb`, and the validator checks both.
  - String reads from Wasm memory are bounds-checked.
- **worker.ts.**
  - init calls `listPresets()` after reset. `ready` carries the presets, including on a repeated init.
  - `loadPreset` follows the edit rules: it is refused while running, accepted while paused or halted, and replies `edit` followed by a t = 0 snapshot.
- **Tests.**
  - worker-unit (33/33, 6 new):
    - `ready` lists presets and epochs; the load order is [0, 1, 0]; the run starts on preset 0.
    - `loadPreset` behaves as an edit.
    - An unknown, fractional or negative preset is rejected and the run is unchanged.
    - `reset` restores the current preset after a removal and a run.
    - `loadPreset` works after a halt.
    - A preset that fails to build at init gives `halted`/`load`.
  - abi-wasm against the rebuilt lab.wasm (13/13, 4 new):
    - The presets are listed. Preset 1 is "Solar System (JPL Horizons)" with epoch 2461041.5.
    - Loading preset 1 gives 11 named bodies at t = 0, all with catalog masses, and the epoch is fixed while stepping.
    - Switching is atomic: an unknown id leaves the snapshot deep-equal unchanged.
    - After removing Pluto and stepping, `reset` gives a snapshot deep-equal to a freshly loaded preset 1. `loadPreset(0)` returns the idealized system with a null epoch.
- **Result.** `node scripts/check.mjs --require-browser`: 11 passed, 0 failed, 0 skipped.
- **Not in scope.** The UI (TASK-0006) does not yet send `loadPreset` or show epochs. tsc passes because nothing in the UI constructs a `Snapshot`.
