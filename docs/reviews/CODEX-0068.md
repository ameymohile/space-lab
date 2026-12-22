# TASK-0070 Part A · Compact merges

**Request changes.** Both [CODEX-SECOND](CODEX-SECOND-M1c.md) radius findings are closed. A lighter black hole now correctly survives the Sun, exposing a rebuild that silently uses Mercury as the central mass. A separate reporting problem makes the collision history depend on how the worker batches steps.

Codex reviewed `fc362cd` against parent `fa5fe07` for Claude Code. The integrated core and adapter at `5977a98` match `fc362cd`. References to `lab.rs` are in `crates/simulation-wasm/src`. The [task record](../tasks/TASK-0070-cross-review.md) gives the commands for the probes below.

## High

None found.

## Medium

### M1. Removing Mars after a merger rebuilds Earth's orbit using Mercury's mass

`lab.rs:1359–1376` removes the absorbed Sun, preserving order. Mercury moves to index 0. On the next edit, `build` at lines 849–854 takes `entries[0].mass_kg` for all circular speeds at line 615. The same assumption protects Mercury from removal at line 1044 and appears in `sun_mass` at line 1297. The black hole still has the correct mass, kind and radius.

In preset 0, double the Sun's mass, add a stationary kind-5 star at x = 7×10⁸ m, set it to 1 M☉, advance one 3600 s interval and remove Mars. Every call returns OK. The black hole has moved from index 5 to 4, then 3. Earth's new speed relative to it is **53.026 m/s**, matching √(G(Mercury + Earth)/a) to roundoff. Using the 3 M☉ remnant gives **51,588.558 m/s**. The parent retained the Sun and gave 51,588.558 m/s. The faulty index assumption predates this patch. The lighter survivor rule newly exposes this case.

Track the catalog anchor by identity through each merge and use the remnant's initial state and mass when rebuilding circular orbits. Keep core ordering intact. Apply the same identity to removal guards and the explanation in `apps/web/src/ui/Editors.tsx:250`. Test a post-merge edit with Mercury still present.

### M2. Batched events attribute an earlier collision to the final survivor

In Empty space add two Sun-like stars at x = 0 and 1.24×10⁹ m with vx = 0 and −2×10⁵ m/s, then a black hole at −1.45×10⁹ m with vx = 3×10⁶ m/s. At h = 120 s, two separate `lab_step(1)` calls report Star 1 absorbing Star 2, then Star 3 absorbing Star 1. One `lab_step(2)` credits **both** to Star 3, including the event at 120 s when Star 1 still existed. Final mass, radius and momentum drift agree. One 240 s interval also lists the absorbed names in order, both at 240 s.

This is an existing reporting issue. `lab.rs:1383–1404` correctly follows the ABI's **after-call** index rule. But `apps/web/src/sim/abi.ts:511–519` and `ui/useSim.ts:264–266` present that final descendant as the direct absorber. Field 1 is the end of the enclosing interval (`lab.rs:1331,1374`), despite [wasm-v1](../contracts/wasm-v1.md#v14-encounters-accepted-2026-12-22-implemented-after-task-0021-by-the-same-owner) describing a merge time. Keep the final index for lookup. Report the absorbed body and interval end without asserting direct contact with the final survivor, or expose the immediate survivor separately. Test the same step sequence with both call boundaries.

## Low

### L1. The two contracts leave the compact rule ambiguous

[Core v2](../contracts/v2-core-merging.md) still gives the heavier-body and volume rules unconditionally. Run the native control below with the lighter second body flagged. It survives and takes 2GM/c². Document the opt-in flag, default false, and the compact exception for both methods.

[Wasm v1, line 189](../contracts/wasm-v1.md) overstates step-size independence. The M2 comet at h = 3600 s merges, while h = 60 s returns ENCOUNTER with zero merges. The minimum substep changes with h. Limit the guarantee to the **radius at a given merged mass**. The implementation correctly refuses unresolved approaches.

## Confirmed

| Check | Evidence |
|---|---|
| CODEX-SECOND M1 | Before, one 120 s step consumed Earth and two 60 s steps spared it. Now each run has one merger, rₛ = 32,485.750847 m and Earth at 496,323,811.12494 versus 496,323,811.12492 m. Core sets the radius before retrying the same substep (`simulation-core/src/lib.rs:248–250,309–338`). |
| CODEX-SECOND M2 | The original two-body comet case leaves the represented mass at 1.9884098713165338×10³¹ kg. The parent increased rₛ from 29,532.500770 to 29,586.142125 m. The new radius stays bit-identical live and after adding another star. The copy at `lab.rs:1352` is outside the mass comparison. |
| Conservation and order | The 240 s cascade removes indices 1 then 0, leaving 2.3860918455798405×10³¹ kg and rₛ = 35,439.000924 m. Normalized momentum drift is 5.94×10⁻¹⁷. Both native controls check all three momentum components within 10⁻¹³ kg m/s. Equal compact masses keep index 0. The Rust suites also cover unequal compact pairs and unflagged volume sums. |
| Atomic refusal | Both core methods discard a tentative compact merge when a third body trips the receding guard. Bodies and flags match the original. Moving Earth to y = 10⁸ m in the M1 scene yields ENCOUNTER at 3600 s with all 15 body fields and names unchanged, zero elapsed time, steps and events. Retrying at h = 60 s commits 3600 s and one merge. |
| Rebuilds and edits | Removing a lower index, converting a star to a hole, editing mass and state, refusing 30 days and running at 3600 or 60 s all preserve the lighter survivor, field 12, NaN age and NaN luminosity. Replacing it back with kind 1 restores the ordinary mass rule despite its retained name suffix. Both construction paths call `compact_system` (`lab.rs:396–404,878,942`). |

## Reproduction

The Wasm probe prints events as [absorbed, final survivor, interval end in seconds, former slot]. The parent run stops after the catalog comparison. The comet is a numerical stress case.

```js
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const old = process.argv[2]==="before";
const path = old ? "target/part-a-before/target/wasm32-unknown-unknown/release/simulation_wasm.wasm"
                 : "apps/web/public/lab.wasm";
const {instance:{exports:w}} = await WebAssembly.instantiate(readFileSync(path));
const ok = code => assert.equal(code,0);
const b = w.lab_body;
const name = (i,fn="lab_name") => new TextDecoder().decode(new Uint8Array(w.memory.buffer,w[fn+"_ptr"](i),w[fn+"_len"](i)));
const events = () => Array.from({length:w.lab_merge_count()},(_,i)=>[name(i,"lab_merge_name"),name(w.lab_merge(i,0)),w.lab_merge(i,1),w.lab_merge(i,2)]);
const star = (k,x,v=0) => ok(w.lab_add_star(k,x,0,v,0));
const sun = w.lab_star_kind_default(5)/10;
const G = 6.67430e-11;
const rs = m => 2*G*m/299792458**2;

// Original M1 and a nearby refused step.
function setup(y) {
  ok(w.lab_load_preset(2)); star(5,0); star(1,6.19e8,-1e5);
  ok(w.lab_add_body(2,0,1e11,NaN)); ok(w.lab_set_state(2,-7.6e8,y,0,2e6,0,0));
}
for (const h of [60,120]) {
  setup(0); ok(w.lab_set_step_s(h)); ok(w.lab_step(120/h));
  if (old && h===120) { console.log("M1 before",h,events()); continue; }
  assert.equal(w.lab_body_count(),2); assert.equal(w.lab_merge_count(),1);
  assert.equal(b(0,1),rs(b(0,0)));
  console.log("M1",h,w.lab_elapsed_s(),name(1),b(0,2)-b(1,2),b(0,1));
}
setup(1e8);
const state = () => Array.from({length:w.lab_body_count()},(_,i)=>
  [name(i),...Array.from({length:15},(_,j)=>b(i,j))]);
const before = state();
const status = w.lab_step(1);
if (old) {
  console.log("offset Earth before",status,events());
} else {
  assert.equal(status,2);
  assert.deepEqual(state(),before);
  assert.deepEqual([w.lab_elapsed_s(),w.lab_steps_taken(),w.lab_merge_count()],[0,0,0]);
  ok(w.lab_set_step_s(60)); ok(w.lab_step(60));
  assert.equal(b(0,1),rs(b(0,0)));
  console.log("retry",w.lab_elapsed_s(),events());
}

// Original M2, then rebuild and a finer step control.
for (const h of [3600,60]) {
  ok(w.lab_load_preset(2)); star(5,0); ok(w.lab_add_body(17,0,1e11,NaN));
  ok(w.lab_set_state(1,5e7,0,0,-6e7,0,0)); ok(w.lab_set_step_s(h));
  const mass=b(0,0), r=b(0,1);
  const code=w.lab_step(3600/h);
  console.log("M2",h,code,events(),b(0,0),b(0,1));
  if (old) { console.log("initial radius",r); continue; }
  assert.deepEqual([b(0,0),b(0,1)],[mass,r]);
  if (h===3600) {
    ok(code); assert.equal(w.lab_merge_count(),1);
    star(1,1e13);
    assert.equal(b(0,1),rs(mass));
  }
}

// Preset 0 rebuild after the Sun meets a lighter black hole.
ok(w.lab_load_preset(0));
ok(w.lab_set_mass(0,2*sun));
star(5,7e8);
ok(w.lab_set_mass(5,sun));
ok(w.lab_step(1));
console.log(events());
ok(w.lab_remove_body(old?4:3)); // Mars
const earth = old?3:2, anchor = old?0:3;
const v = Math.hypot(b(earth,5)-b(anchor,5),b(earth,6)-b(anchor,6));
const speed = i => Math.sqrt(G*(b(i,0)+b(earth,0))/b(earth,8));
console.log(name(0),name(earth),name(anchor),b(anchor,1),v,speed(0),speed(anchor),w.lab_remove_body(0));
if (old) process.exit(0);

// Shift indices, change type in both directions and edit mass and state.
for (const [keep,h] of [[true,3600],[true,60],[false,3600]]) {
  ok(w.lab_load_preset(2)); star(1,0); star(3,1e12); star(1,2e12);
  ok(w.lab_remove_body(0)); ok(w.lab_replace_star(1,5));
  if (!keep) ok(w.lab_replace_star(1,1));
  ok(w.lab_set_mass(0,20*sun)); ok(w.lab_set_mass(1,2*sun));
  ok(w.lab_set_state(1,b(0,2)+b(0,1)+b(1,1)+1e7,0,0,b(0,5)-1e6,0,0));
  const expected = name(keep?1:0), total = b(0,0)+b(1,0);
  if (keep) assert.equal(w.lab_set_step_s(2592000),2);
  assert.equal(w.lab_step_s(),3600);
  if (h===60) ok(w.lab_set_step_s(h));
  ok(w.lab_step(1));
  assert.equal(w.lab_body_count(),1);
  assert.deepEqual([name(0),b(0,0),b(0,10),b(0,12)],[expected,total,keep?4:0,1]);
  if (keep) assert.deepEqual([b(0,1),b(0,13),w.lab_derived(0,6)],[rs(total),NaN,NaN]);
  console.log("replacement",keep,events(),b(0,1));
}

// Chained events. Compare a single interval, a batch and separate calls.
for (const [h,count] of [[240,1],[120,2],[120,1]]) {
  ok(w.lab_load_preset(2));
  star(1,0); star(1,1.24e9,-2e5); star(5,-1.45e9,3e6);
  ok(w.lab_set_step_s(h));
  ok(w.lab_step(count));
  if (h*count===120) { console.log("first",events()); ok(w.lab_step(1)); }
  console.log(h,events(),b(0,0),b(0,1),w.lab_momentum_drift());
  assert.equal(b(0,1),rs(b(0,0)));
}
```

The native probe uses synthetic SI inputs and forces contact before the first kick to isolate rollback.

```rust
use simulation_core::{Body, Error, System, Merge, G, C_M_S};
fn main() {
    let body = |mass_kg,x,v| Body {mass_kg, radius_m:1.,position_m:[x,0.,0.],velocity_m_s:v};
    for split in [false,true] {
        for fast in [false,true] {
            let mut s = System::new(vec![
                body(4.,0.,[1.,2.,3.]), body(2.,3.,[-1.,-4.,6.]),
                body(1.,100.,[if fast {1e6} else {0.},0.,0.])
            ],1.).unwrap();
            s.set_compact(1,true).unwrap();
            s.set_radius(0,2.).unwrap(); // first pair touches before the receding guard
            let before = s.clone();
            let result = if split {s.step_substepped().map(|r|r.0)} else {s.step_merging()};
            if fast {
                assert_eq!(result,Err(Error::CloseEncounter));
                assert_eq!(s.bodies(),before.bodies());
                assert_eq!(s.compact(),before.compact());
            } else {
                assert_eq!(result.unwrap(),[Merge{survivor:1,absorbed:0}]);
                assert_eq!(s.compact(),[true,false]);
                assert_eq!(s.bodies()[0].mass_kg,6.);
                assert_eq!(s.bodies()[0].radius_m,2.*G*6./(C_M_S*C_M_S));
                for (p,q) in s.momentum().into_iter().zip(before.momentum()) {
                    assert!((p-q).abs()<1e-13);
                }
            }
        }
    }
    let mut tie = System::new(vec![body(2.,0.,[0.;3]),body(2.,3.,[0.;3])],1.).unwrap();
    for i in 0..2 { tie.set_compact(i,true).unwrap(); }
    tie.set_radius(0,2.).unwrap();
    assert_eq!(tie.step_substepped().unwrap().0,[Merge{survivor:0,absorbed:1}]);
    println!("Both rollback cases, both controls and compact tie passed");
}
```

**2026-12-22 · [TASK-0071](../tasks/TASK-0071-merge-identity.md) in review.** M1 rebuilds at 51,588.558 m/s and protects the remnant. M2 notices and announcements give the same interval bounds across batches. All 22 gates passed. Graph annotations still need a separate fix.
