# Space Lab

A free, local, scientifically grounded solar-system simulator for exploration, experiments and learning. A Rust core owns the SI state and dynamics. It is compiled to WebAssembly and runs in a dedicated module Web Worker, so physics stays off the UI thread. A React 19 + TypeScript UI issues commands and renders copies of the state with Three.js. Nothing is fetched from external services at runtime. There are no accounts and no tracking.

The original design brief is in [docs/design.md](docs/design.md). For orientation, start at [docs/INDEX.md](docs/INDEX.md). The interfaces are in [docs/contracts/](docs/contracts/).

## Prerequisites
- Node 24 (the minimum is `>=22.18`, which strips TypeScript types natively; the browser-free tests rely on that).
- A Rust toolchain with `rustfmt`, `clippy` and the `wasm32-unknown-unknown` target.
- Google Chrome, used only by the end-to-end smoke test via `playwright-core` (`channel: "chrome"`). No browser is downloaded.

### Repo-local toolchain in `.tools/`
The Rust toolchain can live inside the repository (gitignored) instead of on `PATH`:
```
.tools/rustup/   # RUSTUP_HOME
.tools/cargo/    # CARGO_HOME, with cargo/bin/cargo
```
`scripts/check.mjs` and `scripts/build-wasm.mjs` walk up from their own directory to find `.tools/cargo/bin/cargo`, then set `RUSTUP_HOME`, `CARGO_HOME` and `PATH` for the child processes. This works from the main checkout and from task worktrees under `.tools/`. If no `.tools` toolchain exists, they use `cargo` on `PATH`. To use it by hand:
```sh
export RUSTUP_HOME="$PWD/.tools/rustup" CARGO_HOME="$PWD/.tools/cargo" PATH="$PWD/.tools/cargo/bin:$PATH"
```

## Commands
```sh
npm ci                 # install the pinned dependencies
npm run check          # every gate, in order, with PASS / FAIL / SKIPPED per gate
npm run build:wasm     # cargo build simulation-wasm (release, wasm32) -> apps/web/public/lab.wasm
npm run dev            # build lab.wasm, then the Vite dev server (http://127.0.0.1:47120)
npm run build          # lab.wasm, then tsc, then vite build -> dist/
npm run preview        # serve dist/ (http://127.0.0.1:47121)
npm run typecheck      # tsc -p tsconfig.json
npm run lint           # biome check .
npm run test:rust      # cargo test --workspace (through check.mjs, so the .tools toolchain is used)
npm run test:worker    # worker runtime against a mock ABI, then abi.ts against the real lab.wasm
npm run test:e2e       # Chrome smoke test against dist/ via vite preview
```
`node scripts/check.mjs --only=fmt,clippy` runs a subset of gates. The gate ids are `fmt`, `clippy`, `cargo-test`, `tsc`, `biome`, `worker-unit`, `build-wasm`, `abi-wasm`, `vite-build` and `e2e`. A gate whose prerequisite failed is reported as SKIPPED with the reason. The tests that need `lab.wasm`, `dist/` or Chrome print `SKIPPED: <reason>` and exit 0 when it is missing. `check` exits non-zero if any gate failed. `node scripts/check.mjs --require-browser` (also enabled by `CI=true` or `SPACE_LAB_REQUIRE_BROWSER=1`) makes the browser run mandatory. In that mode a missing Chrome or `dist/` FAILS instead of skipping. Use it in CI and for milestone integration. An installed Chrome that fails to launch is always a FAIL. `CHROME_PATH` overrides the Chrome executable.

## Runtime layout
- `apps/web/src/sim/abi.ts`: typed wrapper over the `lab.wasm` exports ([wasm-v1](docs/contracts/wasm-v1.md)). It maps status codes to protocol failure codes with English messages, builds fresh snapshots, and holds the tick planner.
- `apps/web/src/sim/worker.ts`: the worker ([worker-v1](docs/contracts/worker-v1.md)). Every 33 ms it runs a bounded tick of at most `min(maxStepsPerCall, 2000)` fixed 3600 s steps, and carries the fractional remainder to the next tick. The frame rate never changes the step size. Edits are accepted only while paused. On a step failure it stops at the last valid state.
- `apps/web/src/sim/client.ts`: `createSimClient(onEvent)` → `{ send, dispose }`. This is the UI's only handle on the worker.

## Content Security Policy
`apps/web/index.html` must allow Wasm compilation and same-origin module workers. These directives are required:
```
script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'
```
`connect-src 'self'` covers the worker's `fetch` of `/lab.wasm`. No `unsafe-eval` is needed.

## Continuous integration
`.github/workflows/ci.yml` runs `npm ci` and `npm run check` on Ubuntu with Node 24 and rustup (plus the wasm32 target). The file is kept locally only, because this repository is not pushed or published.
