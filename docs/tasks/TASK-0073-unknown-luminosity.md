# TASK-0073: fail visibly when a star's luminosity is unknown (CLAUDE-0069 M1)
Status: In review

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

## Implementation and review checklist

- [x] `crates/simulation-wasm/src/lab.rs` checks for missing or non-finite stellar luminosity in `Lab::lights` before either diagnostic can use a partial set. Only body kind 0 requires light. Both callers already exclude stars and black holes as targets, so the iterator no longer needs the target index.
- [x] `crates/simulation-wasm/tests/builder.rs` reproduces CLAUDE-0069 M1 at the B-type upper mass limit, checks both fields on every remaining body, then removes the remnant and checks recovery. The existing black-hole test covers both mixed and dark systems.
- [x] `apps/web/src/ui/Readout.tsx` explains both missing values. The worker already maps NaN to null. With just the Rust fix the inspector incorrectly blamed proximity and the temperature range of the HZ fit. Learn shows explanatory text rather than live values.
- [x] `tests/e2e/derived.mjs` imports a v2 scenario into Chrome, runs the real collision and checks the selected planet before and after it. The browser recipe uses 1.59 × 10³² kg per star, slightly below 80 M☉. The native regression uses exactly 80 M☉ each.
- [x] `docs/DATA_SOURCES.md` and `apps/web/src/education/thermal.ts` describe the rule and black-hole exception. This task file records the evidence and contract proposal.
- [x] Built Wasm and ran all gates with Chrome required.

## Proposed wasm-v1.3 clarification for Claude Code

> If any star (`lab_body` field 10 = 0) has a non-finite luminosity (`lab_derived` field 6), `lab_derived` fields 4 (equilibrium temperature) and 5 (habitable-zone status) return NaN for every body. A black hole (`lab_body` field 10 = 4) has NaN luminosity by design, contributes no starlight and does not trigger this rule. If no luminous star remains, both fields are NaN.

## Commands and results

Ran from the assigned worktree. `git diff --stat fafaf1d HEAD` at starting HEAD `41cd51a` showed only this task file differed from the assigned base.

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
mkdir -p node_modules/.vite-temp
```

The local Vite temp directory was created successfully.

| Command | Result |
|---|---|
| `node scripts/check.mjs --only=build-wasm,vite-build` | Passed 2/2 on base and again after the Rust fix alone. |
| `cargo test -p simulation-wasm --test builder unknown_merger_luminosity` | Base failed as expected (exit 101), body 2 had T_eq = 15.860294473817659 K and HZ = 1. Fixed version passed 1/1 with 10 filtered out. |
| `cargo test -p simulation-wasm --test builder` | Passed 11/11 after the fix. |
| `cargo fmt --all --check` | Initially flagged wrapping in `Lab::lights`. Passed after `rustfmt --edition 2021 crates/simulation-wasm/src/lab.rs`. |
| `../../node_modules/.bin/biome format --write tests/e2e/derived.mjs` | Formatted one file. |
| `node scripts/build-wasm.mjs` | Built and copied lab.wasm (204460 bytes). |
| `node scripts/check.mjs --require-browser` | 22 passed, 0 failed, 0 skipped. Chrome smoke passed in 110.5 s. |
| `git diff --check` | Passed. |

### Focused Chrome regression

The first test draft timed out matching the generated planet’s exact radio label. With the recipe selecting Earth 1, this command failed on base (16 K), failed with the Rust fix alone (“too close to a star”), then passed with the inspector fix.

```sh
node --input-type=module <<'JS'
import { runDerivedTests } from "./tests/e2e/derived.mjs";
import { chromium } from "playwright-core";
import { preview } from "vite";
const server = await preview({ preview: { port: 0 } });
try {
  const browser = await chromium.launch({channel:"chrome", headless:true});
  try {
    await runDerivedTests({browser, url: server.resolvedUrls.local[0], step: async (name, test) => {
      if (name.startsWith("TASK-0073")) { await test(); console.log("PASS", name); }
    }});
  } finally { await browser.close(); }
} finally { await server.close(); }
JS
```

## Limitations and next steps

- The system-wide rule only affects fields 4 and 5. Per-star `lab_hz_edges` still reports edges for individual stars with valid inputs. No dynamics, ABI layout or worker protocol changes.
- Browser coverage is headless Chrome. No Safari or Firefox run.
- Claude Code owns review, the contract edit above and integration. No push.
