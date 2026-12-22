# TASK-0067: Codex second-opinion review of the M1c review fixes
Base: d6c1c83 + docs (task/0001-lab). Sole writer: Codex. Branch review/0067-codex-second, worktree .tools/0067-codex-second. Review only: change no product code.
Status: In review

## Why
The four M1c reviews (docs/reviews/STATE-M1c.md, CODEX-SCIENCE-M1c.md, CODEX-APP-M1c.md, CODEX-EXPERIENCES-M1c.md) were written by Claude while Codex was rate-limited, and Claude agents also fixed them. Give an independent read.

## Scope
For each finding in those four files, decide whether the fix (TASK-0056, TASK-0064, TASK-0062, TASK-0065, plus orchestrator commit b3bb1fc) actually resolves it, and whether the fix introduced a new defect. Use `git log --oneline` and `git show <commit>` to find each fix. Priority areas:
- crates/simulation-core, crates/simulation-wasm (merge radius, set_radius, T_eq from luminosity)
- apps/web/src/sim/worker.ts (ageClamped across step calls)
- apps/web/src/ui/Builder.tsx, Library.tsx, App.tsx (host-by-name, autosave-off notice, unreadable-slot hold)
- apps/web/src/relativity/*, wormhole/lensRenderer.ts (atan view angle, Synge shadow readout)
Run the existing tests you rely on and quote their real output. Reproduce anything you report.

## Output
docs/reviews/CODEX-SECOND-M1c.md: for each original finding, Confirmed fixed / Not fixed / Fixed with a new issue, with evidence; then new findings ranked High/Medium/Low with a reproduction for each. One commit on the branch. No push.

## Review record

- [x] Checked the clean assigned branch, owner and actual base. Claude Code remains orchestrator. HEAD was `b78c3c6`, including TASK-0066 beyond `d6c1c83`. Reviewed the supplied revision without switching worktrees or changing the base.
- [x] Read the handoff, contracts, ADRs, four reviews, fix diffs and integrated implementation. Recorded one verdict per finding in [CODEX-SECOND-M1c.md](../reviews/CODEX-SECOND-M1c.md).
- [x] Ran gates, focused checks and independent reproductions. Recorded actual output, scope and next actions.
- [x] Limited changes to `docs/reviews/CODEX-SECOND-M1c.md` and this task record. No product changes, dependencies or push.

### Decisions and limits

Request changes. Of 23 original findings, 18 are confirmed fixed, three fixes have new issues and two remain incomplete. Prioritize both recovery-slot losses over the three Medium items and one Low documentation issue. The same-interval collision was already acknowledged in ASTRO_MODELS. The separate mass-rounding case also bypasses the correction after core returns.

The browser runs used local Chrome and disposable storage. The timing probes delay one callback, and the recovery probe injects a worker error after a real collision. These establish possible outcomes without estimating frequency. Other browsers, real assistive technology and the original catalogue survey were outside this pass. The worker probe controls time. The comet is a numerical stress input. Checked the cited Planck column and static shadow formula against the linked papers in the review.

### Commands and outcomes

The following inspection commands identified the clean branch, integration delta and fix commits. `git show` returned the corresponding patches. Node was v24.21.0. No local node_modules existed initially. Created the ignored directory for local tooling and used the existing shared binaries.

```sh
pwd
git status -sb
git log -5 --oneline
git worktree list
git log --oneline -55
git diff --stat d6c1c83 HEAD
git diff --stat d6c1c83 HEAD -- crates apps
git show 9411519 -- apps
git show ec648ef -- crates docs/models
git show af85c72 -- docs/contracts docs/models
git show b3bb1fc -- apps tests
git show 9c69c1a -- apps/web/src/{App.tsx,ui/Library.tsx,ui/Builder.tsx}
git show -U2 9c69c1a -- apps/web/src/ui/{Builder,Library}.tsx
git show c400a75 -- apps
git show -U1 c400a75 -- apps/web/src/education
node -v
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
mkdir -p node_modules
```

- `node scripts/check.mjs --require-browser` first exited 1 in the sandbox, “21 passed, 1 failed, 0 skipped”. Chrome closed during launch. The same command with sandbox approval exited 0, “22 passed, 0 failed, 0 skipped”, including Chrome in 105.3 s.
- `cargo test -p simulation-wasm --test encounters --test galaxy -- --nocapture` passed 11/11 encounters and 9/9 galaxy, no ignored cases.
- `cargo test -p simulation-core --test merging set_radius` passed 1/1, eight filtered.
- `node tests/e2e/state-fixes.mjs` passed 6/6. `node tests/e2e/relativity-units.mjs` passed 4/4.
- `node tests/e2e/worker-unit.mjs | grep -E 'ageClamped|passed|failed'` printed three passing clamp checks. `set -o pipefail; node tests/e2e/worker-unit.mjs | grep -E 'ageClamped|^ℹ (tests|pass|fail|skipped)'` confirmed 74 passed, zero failed or skipped.
- `set -o pipefail; node tests/e2e/smoke.mjs --require-browser | grep -E 'state #|CODEX-APP|TASK-006[56]|shadow at|shadow and Einstein|FAIL|e2e smoke|supergiant|placement.*experiment'` exited 0 with “e2e smoke: PASS”. Host GPU and SwiftShader each drew 124 black pixels and 5.077e−4 rad against 5.196e−4 expected.
- The following exact commands ran the final versions of the inline Node probes included in the report. Both exited 0 and printed observations, including the failures below. The browser command needed the same local Chrome permission.

```sh
set -o pipefail; awk '/^```js$/{n++;p=1;next} /^```$/{p=0} p && n==1' docs/reviews/CODEX-SECOND-M1c.md | node --input-type=module
set -o pipefail; awk '/^```js$/{n++;p=1;next} /^```$/{p=0} p && n==2' docs/reviews/CODEX-SECOND-M1c.md | node --input-type=module
```

The first probe returned one versus two merges at 120 s. Comet contact changed the radius by 53.64 m at unchanged represented mass. The worker printed `clamps [ 1, 0 ] clamped`. The second probe printed the following slot and warning states.

```text
get before [ 2, 0, 1 ] 0
get after [ 2, 0, 1 ] 1
put before [ 2, 0, 64 ] 1
put after [ 2, 0, 64 ] 0
retry before [ 2, 2, 2 ] 0
retry after [ 2, 0, 0 ] 0
```

The sandbox denied the initial Git index lock. With approval, `git add -- docs/reviews/CODEX-SECOND-M1c.md docs/tasks/TASK-0067-codex-second-opinion.md && git diff --cached --check && git diff --cached --stat` passed and listed only those two files.

### Next steps

Claude Code should assign the two High autosave fixes and the stale warning to the UI owner. Agree a per-merge contact-radius rule with core and adapter owners, then align DATA_SOURCES and Learn with the flux calculation. Add regressions for each reproducer and independently recheck the High findings before integration.
