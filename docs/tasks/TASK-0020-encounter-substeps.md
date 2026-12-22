# TASK-0020 Resolve close encounters with substeps before merging
In review. Sole writer: Claude Code physics contributor (fresh start after the Codex attempt hit a usage limit with no output). Orchestrator: Claude Code. Branch task/0020-substeps, worktree .tools/0020-substeps, base 4c84b1b.
**Problem.** TASK-0015's step_merging merges whenever the conservative guard trips on an approach, so near misses get merged (see its open issues). Fixed h = 3600 s also halts or merges whenever any pair gets tight. That is scientifically wrong and will be common in the M2 builder.
**Allowed:** crates/simulation-core/**, docs/SCIENCE.md, docs/contracts/v2-core-merging.md (propose edits in a marked "Proposed v2.1" section), this file.
## Acceptance
- [x] Inside one external step of h, when a guard trips, recursively subdivide that step (symmetric velocity-Verlet substeps, bisecting to depth ≤ 12, i.e. h/4096) until the guards pass. Merge **only** on actual surface contact detected at substep resolution (or at max depth with a closing contact predicted within the substep, documented). Keep atomicity, determinism and fixed external time. Expose the substep count and minimum substep through a lightweight `StepStats` from an additive method (for example `step_merging_stats`), and keep the existing methods source-compatible.
- [x] Document that variable substepping breaks strict symplecticity during encounters (time-reversible only if the subdivision is symmetric), and quantify the energy error in a test.
- [x] Tests: a near miss (periapsis just outside the radii sum) does **not** merge and conserves energy within a stated bound; a true graze merges; a Moon-like satellite around an Earth with h = 3600 s that previously tripped the local-phase guard (e.g. a 10× tighter orbit) now runs through substeps; a performance bound on the worst-case substeps per step; existing tests still pass; and the inner-system run takes no substeps (no cost in the common case).
- [x] Pass fmt, clippy -D warnings, cargo test --workspace, and the release ignored tests.

## Changes and decisions
- `crates/simulation-core/src/lib.rs` adds `MAX_SUBSTEP_DEPTH = 12`, `StepStats { substeps, min_substep_s }`, `System::step_substepped()` and `System::with_substeps()`. The private kick, drift and guard helpers now take dt explicitly. `step()`, `step_merging()` and `new()` run the same arithmetic as before.
- **Separate method instead of changing `step_merging()`.** The existing merging tests require v2 behaviour, for example merging a head-on pair that would only touch after the interval and rejecting fast receding pairs. Substepping therefore lives in a new method. The v2.1 proposal is in docs/contracts/v2-core-merging.md.
- **Algorithm.** Each tree node tries one Verlet step of its length. A failed guard bisects it into two ordered children, down to h/4096. The guards are the v1 local phase and fractional travel limits at dt, plus an exact segment test for contact along the straight drift, which replaces the conservative gap guard. A merge needs overlap at a substep start or a touching drift path at full depth. It then retries the same substep. At full depth, an unresolved pair without contact is `CloseEncounter`. A lone remnant drifts to the end of h. Everything works on a clone, so errors are atomic.
- **Constructor.** The v1 constructor applies the phase guard at h, so a tight Moon at h = 3600 s could not even be constructed. `with_substeps()` applies it at h/4096 instead.
- `crates/simulation-core/tests/substeps.rs` (8 tests): near misses at 1.01 and 1.001 radii sums (no merge, energy budget, L to roundoff, and the contrast that `step_merging()` merges them at step 16); grazes at 0.999 and 0.9 merge only at h/4096 and conserve mass, momentum and volume; a tight Moon runs in four exact 900 s substeps, bit-identical to `step()` at 900 s; the worst case is exactly 4096 substeps; an unresolved periapsis at h/4096 rolls back; the remnant drifts to the end of the interval; a cascade at substep resolution; and a fast receding pair is resolved. `tests/inner_system.rs` adds one test: a year of the inner system takes one substep per interval and matches `step()` exactly. No existing test changed. Only the import line in that file did.
- `docs/SCIENCE.md` adds "Encounter substepping": the algorithm, the loss of symplecticity and reversibility, measured energy errors, k² threshold scaling and cost.

## Verification
Environment as in AGENTS/TASK-0015, rustc 1.100.1, aarch64-apple-darwin.

| Command | Observed result |
|---|---|
| `cargo fmt --all --check` | Exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | Exit 0, no warnings |
| `cargo test --workspace` | 45 passed, 0 failed, 1 ignored (core: 11 dynamics, 2 inner system + 1 ignored, 8 merging, 8 substeps; adapter: 2 + 14) |
| `cargo test -p simulation-core --release -- --ignored --nocapture` | Millennium regression passed in 1.48 s. Final δ +6.803170e-12, slope +8.672110e-14 per millennium (unchanged). |
| `cargo build -p simulation-core --release --target wasm32-unknown-unknown` | Exit 0 |

Measured (release): near miss peak \|ΔE/E₀\| 4.6e-3, 8.0e-4 after the encounter, 48 substeps per step at most. Tight Moon 8.2e-6 over ten revolutions. Worst case 0.56 ms per interval for 2 bodies and 6.4 ms for 16 bodies.

## Limitations and next steps
- The encounter energy error (about 5e-3 of E₀ at peak, 8e-4 net) is set by the v1 0.1 guard thresholds. A tolerance parameter would reduce it as k², with roughly 1/k more substeps. That needs an orchestrator decision.
- The bisection criterion is not symmetric, so encounters are neither symplectic nor reversible. Documented.
- Merge location error is up to one finest drift (dt|w|, about 10 km here). No continuous impact time is solved.
- The adapter, worker and UI do not use `step_substepped` yet. The worker must budget for up to 4096 substeps (6.4 ms at N = 16) per interval.
