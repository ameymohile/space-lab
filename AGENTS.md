# Space Lab
Build a free, local scientific simulator for exploration, experiments and learning. Keep the original design brief in docs/design.md intact. No accounts, trackers, unlicensed assets, runtime service dependencies, publishing, spending or public deployment. Preserve user work. No destructive Git commands.

## Start here
Read docs/INDEX.md, docs/STATUS.md, the latest handoff, assigned task, contracts and relevant decision records. Check git status -sb, git log and actual source before relying on notes. Resolve discrepancies with the orchestrator. CLAUDE.md imports this file. Private history is never required.

## Boundaries
Rust owns SI f64 state and dynamics. Only its adapter talks to Wasm. A dedicated browser worker advances bounded steps. React issues commands and Three consumes copies. Never let render rate or visual exaggeration change scientific state. Label measurements, theory, numerical approximations, generated data, hypotheses and art separately. Record provenance and tolerances before claiming accuracy. Preserve immutable catalog inputs. Fail visibly on invalid state. Provide keyboard and textual alternatives from day one.

## Work
One orchestrator owns global status, contracts, scope and integration. Record task, base and sole writer first. Use task branches and separate worktrees for parallel edits. No recursive delegation without assignment. Request changes to shared interfaces. Update only your task and assigned files. Run focused checks and report actual evidence, limitations and next action. Independent review reports directly to orchestrator. Resolve blockers and high findings, rerun integration gates, update status and handoff before completion. See docs/COLLABORATION.md.
