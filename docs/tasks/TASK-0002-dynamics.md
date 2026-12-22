# TASK-0002 Verified motion
Assigned to Codex physics lead, task/0002-dynamics, assignment commit. Only crates/simulation-core and docs/SCIENCE.md plus this file. Depend on v1, exclude initial data and ABI. Provide trustworthy motion for M1a.
- [ ] Document equations, assumptions, failure modes, cited sources and justified analytical tolerances.
- [ ] Implement v1 pairwise velocity Verlet. Check finite states, close encounters and atomic failure.
- [ ] Test circular, elliptical, period, force, escape, invariants, barycenter, convergence and invalid input. Pass cargo fmt, test and clippy with warnings denied.
