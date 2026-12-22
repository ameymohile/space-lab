# Core v2 addition: collision merging (owner: orchestrator; implemented by TASK-0015)
Additive only. Every v1 API and behaviour stays unchanged.
```rust
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Merge { pub survivor: usize, pub absorbed: usize } // indices *before* removal
System::step_merging(&mut self) -> Result<Vec<Merge>, Error>
```
- It behaves like `step()`, except that contact or an unresolved *approach* between a pair merges them perfectly inelastically, instead of returning `CloseEncounter`. The merged body conserves mass and linear momentum exactly and takes the mass-weighted position. Its radius is (r₁³ + r₂³)^(1/3), which assumes equal density; document this. The survivor is the more massive body (the lower index on a tie). Compact exception (TASK-0068): `System::set_compact(i, bool)` is an opt-in per-body flag, default false for every body; `System::compact()` reads it. If exactly one body of the pair is compact it survives whatever the masses; if both are, the mass rule applies. A compact survivor's radius is 2GM/c² at the merged mass (C = `C_M_S`), set inside the merge, instead of the volume sum; the absorbed body's flag is removed with it. This applies to both merging step methods. The absorbed body is removed and the remaining order is preserved. Spin and internal angular momentum are not modelled, so orbital L is **not** conserved across a merge, and energy is dissipated. Record both in SCIENCE.md.
- After merging, the step is retried from the merged state. A bounded number of merges per step (≤ N−2) is allowed before giving up. The run must keep ≥ 2 bodies. A merge that would leave 1 body returns `Ok` with the merge applied, and every later step returns `InvalidInput` (document this), or choose a better rule and justify it.
- Fast *receding* pairs that trip the drift guard still return `CloseEncounter`. Merging is only for approaches (relative radial velocity < 0) or actual contact.
- Atomic: on Err the state is unchanged.

## v2.1 (accepted 2026-12-22 by orchestrator): encounter substepping (TASK-0020, pending orchestrator approval)
Additive only. `step()`, `step_merging()` and `new()` keep their v1 and v2 behaviour.
```rust
pub const MAX_SUBSTEP_DEPTH: u32 = 12;
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepStats { pub substeps: u32, pub min_substep_s: f64 }
System::with_substeps(bodies: Vec<Body>, step_s: f64) -> Result<Self, Error> // phase guard at h/4096
System::step_substepped(&mut self) -> Result<(Vec<Merge>, StepStats), Error>
```
- Advances exactly h. Wherever a guard trips it recursively bisects the interval into velocity Verlet substeps, down to h/4096. Contact uses the exact straight drift path in place of the gap guard.
- Merges only on contact at substep resolution: overlap at a substep start, or a touching drift path at h/4096. It then retries that substep. A pair still unresolved at h/4096 returns `CloseEncounter`. A lone remnant drifts to the end of the interval, and later steps return `InvalidInput`. It is atomic.
- `StepStats.substeps == 1` and the result equals `step()` whenever h passes the guards.
- Adapter follow-up: expose `step_substepped` and its stats, and budget at most 4096 substeps (8191 trials) per interval in the worker.
