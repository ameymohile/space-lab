# TASK-0007 Simulation runtime and verification gates
Assigned. Owner: Claude Code contributor "runtime" (application platform lead role, infrastructure and QA). Supervisor: Claude orchestrator. Branch task/0007-runtime, worktree .tools/0007-runtime, base 7076e90.

**Value.** One command reproduces every check. The worker keeps physics off the UI thread with bounded work.
**Read.** docs/contracts/wasm-v1.md, docs/contracts/worker-v1.md, apps/web/src/sim/protocol.ts, apps/web/src/model.ts.
**Allowed paths.** apps/web/src/sim/worker.ts, apps/web/src/sim/client.ts, apps/web/src/sim/abi.ts (optional typed ABI wrapper), vite.config.ts, package.json (scripts only; no new dependencies without orchestrator approval), scripts/check.mjs, tests/e2e/**, .github/workflows/ci.yml (local file only, never push), README.md, biome.json (migrate the deprecated `recommended` field), this file.
**Excluded.** Rust crates (TASK-0005 writes crates/simulation-wasm and scripts/build-wasm.mjs, which you only call), UI, scene.

## Acceptance
- [ ] worker.ts implements worker-v1 exactly: fetch and instantiate lab.wasm, a typed wrapper over the exports, status → FailureCode with clear English messages, a bounded tick loop with a fractional-step accumulator, edits only while paused, snapshots as fresh objects (catalogMassKg from field 9, NaN → null, generated = name is Nova or catalog NaN), and `halted` on failure. No unbounded loops.
- [ ] client.ts exports `createSimClient(onEvent)` returning { send, dispose } (see TASK-0006), using `new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })`.
- [ ] vite.config.ts with root apps/web, publicDir apps/web/public, build outDir dist at repo root, worker format es. A CSP meta tag is TASK-0006's index.html, but document the required directives (`script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self'`) in README.
- [ ] package.json scripts: build:wasm (node scripts/build-wasm.mjs), dev, build (wasm, then tsc, then vite build), typecheck, lint, test:rust, test:e2e, check (scripts/check.mjs runs fmt-check, clippy, cargo tests, tsc, biome, and the build in sequence, printing PASS/FAIL/SKIPPED per gate, and exits non-zero on failure).
- [ ] tests/e2e/smoke.mjs using playwright-core with `channel: "chrome"` against `vite preview`: the page loads, no console errors, a "ready" state, select Mercury through the named picker by keyboard, play for 1s, the elapsed days increase, pause, and the elapsed days stop. Run axe-core on the page and report violations. Write it against roles and labels (heading with the body name, a button named Play/Pause, a radio group labelled for bodies). It will only fully pass after integration with TASK-0006, which is expected. Make it skip cleanly with a clear message if dist/ or Chrome is missing.
- [ ] A worker unit check that runs without a browser, e.g. a node script that loads lab.wasm and drives the abi.ts wrapper: reset, step 24, set an invalid mass and confirm it is rejected and unchanged. It is allowed to SKIP if lab.wasm is not built yet.
- [ ] README.md: purpose, prerequisites, exact verified commands, and the toolchain in .tools.
- [ ] Run tsc and biome on your files. Report actual results.
