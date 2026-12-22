# TASK-0070: cross-review of TASK-0068 and TASK-0069
Base: 388c046 (task/0001-lab). Review only; change no product code.
- Part A (Codex, branch review/0070a-codex, worktree .tools/0070a-codex): review TASK-0068 (core compact merges, commit fc362cd; contract text in docs/contracts/wasm-v1.md lab_merge bullet and the review-clarifications line). Check momentum/mass conservation, atomic rollback on refused steps, flag bookkeeping across removals/rebuilds/set_step_s/replace_star/edits, ordering of multiple merges in one interval, and whether CODEX-SECOND M1/M2 are really closed. Output docs/reviews/CODEX-0068.md.
- Part B (Claude, branch review/0070b-claude, worktree .tools/0070b-claude): review TASK-0069 (autosave safety, commit cf78760). Check the H1/H2/M3 gating logic for remaining races (slot read error, replace click during a pending write, Retry then load, multiple tabs are out of scope), the new tests' ability to fail, and the L1 docs against lab_derived field 4. Output docs/reviews/CLAUDE-0069.md.
Each: findings High/Medium/Low with reproduction, plus "confirmed" items with evidence. One commit; no push.

## Part A

**Status** In review

Codex is the sole writer of this Part A section and [CODEX-0068.md](../reviews/CODEX-0068.md) on `review/0070a-codex`. Claude Code owns integration. Part B is separate.

- [x] Verified the assigned checkout, [status](../STATUS.md), handoff, contracts, prior findings, patch and integrated code. Base `388c046` to checkout `5977a98` adds only this task. No core or adapter changes since `fc362cd`.
- [x] Checked mass, three-axis momentum, compact survivor selection, tie breaking, ordering, rollback, removal, rebuild, replacement in both directions, edits and step changes.
- [x] Reproduced CODEX-SECOND M1 and M2 on parent `fa5fe07` and verified both fixes in compiled Wasm. Recorded evidence, reproducers and proposed fixes in the report.
- [x] Changed only `docs/reviews/CODEX-0068.md` and `docs/tasks/TASK-0070-cross-review.md`. No product changes, dependencies or push.

### Decision and next steps

Request changes. No High findings. Two Medium findings cover the catalog rebuild using Mercury's mass after the Sun is absorbed and the UI crediting the final survivor for earlier collisions. One Low finding covers the missing core exception and the scope of step-size independence. Claude Code should assign anchor tracking and a post-merge edit regression to the adapter owner, reconcile event wording with the UI owner, update the contracts and rerun integration gates.

### Commands and results

The checkout was clean on `review/0070a-codex` at `5977a98`. The following commands established the revisions and scope.

```sh
pwd
git status -sb
git log -5 --oneline
git show --stat fc362cd
git diff --stat 388c046..HEAD
git diff --stat fc362cd..HEAD -- crates/simulation-{wasm,core}
git show fc362cd -- crates/*/src docs/models
git log -1 --oneline fc362cd^
```

The native suites passed 137 tests, with 0 failures and 2 ignored long runs. The Wasm build wrote 201569 bytes. All six selected gates passed with zero failures or skips. The last command built the parent from an unmodified archive under this worktree's ignored `target/` directory. Run that command once in a fresh worktree.

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
cargo test --offline --locked -p simulation-core -p simulation-wasm && node scripts/build-wasm.mjs
node scripts/check.mjs --only=fmt,clippy,worker-unit,build-wasm,abi-wasm,state-fixes
mkdir target/part-a-before && git archive fc362cd^ Cargo.toml Cargo.lock crates | tar -x -C target/part-a-before && cargo build --offline --locked --manifest-path target/part-a-before/Cargo.toml --target-dir target/part-a-before/target -p simulation-wasm --release --target wasm32-unknown-unknown
```

These exact commands ran the final report probes. All exited 0. The probes print the open findings as observations. A successful exit means the assertions passed.

```sh
set -eo pipefail
rustc --edition=2021 --crate-name simulation_core --crate-type rlib crates/simulation-core/src/lib.rs -o target/libsimulation_core.rlib
awk '/^```js$/{p=1;next} /^```$/{p=0} p' docs/reviews/CODEX-0068.md | node --input-type=module - before
awk '/^```js$/{p=1;next} /^```$/{p=0} p' docs/reviews/CODEX-0068.md | node --input-type=module -
awk '/^```rust$/{p=1;next} /^```$/{p=0} p' docs/reviews/CODEX-0068.md | rustc --edition=2021 --extern simulation_core=target/libsimulation_core.rlib -o target/review68 - && target/review68
```

- Parent and current Wasm reproduced one versus two mergers becoming one in both M1 runs, and the M2 radius growth disappearing. The preset-0 rebuild changed Earth's speed from 51588.558 to 53.026 m/s. The event probe changed the first reported survivor from Star 1 to Star 3 when batching. The native probe printed “Both rollback cases, both controls and compact tie passed”.
- During exploration a replacement control assumed a 30-day step would be refused even after restoring the larger ordinary star. That assertion failed (OK). The final probe checks refusal only in the compact setup. The first combined parent run also assumed the offset-Earth case would be refused. The parent instead merged Earth and returned OK. The final probe prints that control and checks rollback on the fixed build.

### Limits

Focused native and compiled ABI review. UI wording was traced in source. No browser run or full integration suite. The comet probes stress numerical guards. They do not validate relativistic trajectories.
