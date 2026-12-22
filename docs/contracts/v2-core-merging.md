# Core v2 addition: collision merging (owner: orchestrator; implemented by TASK-0015)
Additive only. Every v1 API and behaviour stays unchanged.
```rust
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Merge { pub survivor: usize, pub absorbed: usize } // indices *before* removal
System::step_merging(&mut self) -> Result<Vec<Merge>, Error>
```
- It behaves like `step()`, except that contact or an unresolved *approach* between a pair merges them perfectly inelastically, instead of returning `CloseEncounter`. The merged body conserves mass and linear momentum exactly and takes the mass-weighted position. Its radius is (r₁³ + r₂³)^(1/3), which assumes equal density; document this. The survivor is the more massive body (the lower index on a tie). The absorbed body is removed and the remaining order is preserved. Spin and internal angular momentum are not modelled, so orbital L is **not** conserved across a merge, and energy is dissipated. Record both in SCIENCE.md.
- After merging, the step is retried from the merged state. A bounded number of merges per step (≤ N−2) is allowed before giving up. The run must keep ≥ 2 bodies. A merge that would leave 1 body returns `Ok` with the merge applied, and every later step returns `InvalidInput` (document this), or choose a better rule and justify it.
- Fast *receding* pairs that trip the drift guard still return `CloseEncounter`. Merging is only for approaches (relative radial velocity < 0) or actual contact.
- Atomic: on Err the state is unchanged.
