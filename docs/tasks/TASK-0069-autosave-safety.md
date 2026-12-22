# TASK-0069: autosave safety and temperature docs (CODEX-SECOND-M1c H1, H2, M3, L1)
Status: In review

Base: 28ec575 (task/0001-lab). Sole writer: Codex. Branch task/0069-autosave-safety, worktree .tools/0069-autosave-safety.

## Scope
Fix the four findings in docs/reviews/CODEX-SECOND-M1c.md that are not about the merge rule (M1/M2 belong to TASK-0068, running in parallel; do not touch crates/**):
- H1: no autosave write until the slot check has completed successfully, or the learner has clicked "Let autosave replace it". Keep the gate closed if the read fails. Test an edit while the slot read is still pending.
- H2: Retry after a worker failure must not overwrite the recovery slot with defaults. Track "dirty since a successful edit" separately from "eligible to save", or reset the autosave revision on a fresh engine. Assert the slot survives Retry and the next deliberate edit saves.
- M3: a stale autosave completion must not clear the warning for a newer revision (generation check or revision-matched clearing).
- L1: docs/DATA_SOURCES.md and education/thermal.ts / Learn text: document the flux sum from luminosity, the black-hole exception (luminosity NaN, no T_eq contribution), and distinguish the photospheric (radiating) radius from the contact radius.

## Files
apps/web/src/ui/Library.tsx, apps/web/src/ui/useSim.ts, apps/web/src/persistence/** only if unavoidable (say why), apps/web/src/education/thermal.ts and Learn text files, docs/DATA_SOURCES.md, tests/e2e/review-app-fixes.mjs (or a new tests/e2e/autosave-safety.mjs registered in tests/e2e/smoke.mjs), this task file. Ask (write it in the task file) before anything else.

## Done when
Each new test fails on base and passes after (record both). Full `node scripts/check.mjs --require-browser` passes. Evidence in this file; one commit; not pushed. Then append a status line to docs/reviews/CODEX-SECOND-M1c.md for H1/H2/M3/L1.

## Changes and decisions

- [x] H1. `apps/web/src/ui/Library.tsx` enables writes for the store whose slot read succeeded. A pending or aborted read cannot authorize a write. A failed read leaves a persistent explanation. For an invalid recipe, explicit replacement permission holds the current revision until the next edit. A cancelled startup check cannot grant permission. No persistence or schema changes.
- [x] H2. `apps/web/src/ui/useSim.ts` starts the new engine at revision zero. Library drops the old failed-replay hold at zero so it cannot match a new edit. A deliberate Reset or preset load still increments the revision.
- [x] M3. Library invalidates an autosave's callbacks when its effect is cleaned up. This protects newer notices while letting an already issued transaction commit.
- [x] L1. `docs/DATA_SOURCES.md`, `apps/web/src/education/thermal.ts` and `apps/web/src/education/experiments.ts` explain the flux sum, radiating versus contact radius, and unavailable black-hole luminosity. The encounter note describes the rule specified by TASK-0068.
- [x] `tests/e2e/review-app-fixes.mjs` adds four cases to the existing smoke runner. The delayed cases intercept delivery of a real IndexedDB transaction's completion. Retry uses a real merger and an injected worker error. The existing normal-order tests still run.

## Commands and results

`git status -sb` started clean on `task/0069-autosave-safety`. `git log -4 --oneline` showed HEAD `39647c1`. `git diff --stat 28ec575 HEAD` showed only the assignment file, so the initial build used the requested base product. `node -v` returned v24.21.0.

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
node scripts/check.mjs --only=build-wasm,vite-build
mkdir -p node_modules/.vite-temp
node scripts/check.mjs --only=build-wasm,vite-build
node --check tests/e2e/review-app-fixes.mjs
../../node_modules/.bin/biome check --write tests/e2e/review-app-fixes.mjs
```

The first build passed Wasm and failed Vite with EPERM on the parent checkout's temporary path. Automatic review rejected an escalated retry due to the risk of writing there. With the local temporary directory, the sandboxed build passed 2/2. Test syntax passed and Biome formatted one file.

### Focused browser command

```sh
node --input-type=module <<'JS'
import { chromium } from "playwright-core";
import { preview } from "vite";
import { runReviewAppFixTests } from "./tests/e2e/review-app-fixes.mjs";
const browser = await chromium.launch({channel:"chrome",headless:true});
const server = await preview({preview:{port:0,open:false}});
try {
  await runReviewAppFixTests({browser,url:server.resolvedUrls.local[0],step:async(name,fn)=>{
    if(!name.startsWith("TASK-0069")) return;
    try {await fn();console.log("PASS",name)}
    catch(e){console.error("FAIL",name,e.message);process.exitCode=1}
  }});
} finally {await browser.close();await server.close()}
JS
```

The sandboxed Chrome launch aborted (SIGABRT). With local browser permission the command exited 1 on the base build and 0 on both subsequent builds. Each row ran in an isolated browser context.

| Case | Base failure | Final build |
|---|---|---|
| H1 pending read | wrote before reading the slot | PASS, version 3 remained before and after release |
| H1 aborted read | wrote after read failure | PASS, prior recipe preserved and storage failure visible |
| H2 Retry | Retry overwrote the slot | PASS, identical two-star save through Retry, then preset 0 with Mercury removed |
| M3 delayed write | edit 64 cleared the warning for edit 65 | PASS, notice stayed, 64 edits stored, Reset cleared the notice |

`node scripts/check.mjs --only=tsc,biome,vite-build` passed 3/3 on the first fix. `node scripts/check.mjs --only=tsc,biome,education-unit,state-fixes,vite-build` passed 5/5 after the final UI and Learn edits.

### Wasm equation check

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const {instance:{exports:w}} = await WebAssembly.instantiate(readFileSync("apps/web/public/lab.wasm"));
const check = (...stars) => {
  const F = stars.reduce((sum,j) => {
    const d = Math.hypot(...[2,3,4].map(k => w.lab_body(3,k)-w.lab_body(j,k)));
    return sum+w.lab_derived(j,6)/(4*Math.PI*d*d);
  },0);
  const predicted = ((1-w.lab_derived(3,9))*F/(4*5.670374419e-8))**0.25;
  const actual = w.lab_derived(3,4);
  console.log(stars,actual,predicted);
  assert(Math.abs(actual/predicted-1)<1e-12);
};
assert.equal(w.lab_load_preset(0),0);
assert.equal(w.lab_set_mass(0,2*w.lab_body(0,0)),0);
check(0);
assert.equal(w.lab_add_star(1,1e12,0,0,0),0);
check(0,5);
assert.equal(w.lab_replace_star(0,5),0);
assert(Number.isNaN(w.lab_derived(0,6)));
check(5);
assert.equal(w.lab_replace_star(5,5),0);
assert(Number.isNaN(w.lab_derived(3,4)));
JS
```

Exit 0. Field 4 and the flux calculation matched within 1e−12 relative for the doubled Sun (509.3895895206769 K), two stars (509.5384297132455 K) and one star plus a black hole (94.19550697972747 K). Black-hole luminosity and the estimate with no luminous stars were NaN.

### Full suite and scope

- [x] `node scripts/check.mjs --require-browser` with the exported toolchain and local Chrome permission exited 0. **22 passed, 0 failed, 0 skipped**. Chrome smoke passed in 110.7 s.
- [x] Appended the H1/H2/M3/L1 status to `docs/reviews/CODEX-SECOND-M1c.md` as requested. `git diff --check` passed.

The sandbox blocked the worktree index lock on the first staging attempt. The same command with permission passed and listed only the eight assigned files.

```sh
git add -- apps/web/src/ui/Library.tsx apps/web/src/ui/useSim.ts apps/web/src/education/thermal.ts apps/web/src/education/experiments.ts docs/DATA_SOURCES.md tests/e2e/review-app-fixes.mjs docs/reviews/CODEX-SECOND-M1c.md docs/tasks/TASK-0069-autosave-safety.md && git diff --cached --check && git diff --cached --stat
```

## Limitations and next steps

The tests force transaction ordering in Chrome. They do not measure race frequency or cover Safari, Firefox or concurrent edits from multiple tabs. A storage read failure requires a fresh startup check before autosave can resume. No Rust code or dependencies changed. The TASK-0068 merge rule is specified in its task and is outside this checkout's implementation and verification. Claude Code should independently recheck H1 and H2 and run the combined gates with TASK-0068 before integration.
