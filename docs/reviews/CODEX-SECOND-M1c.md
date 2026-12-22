# M1c second opinion (TASK-0067)

**Request changes.** Two paths can overwrite the recovery slot without permission. A black hole can still absorb a planet hundreds of thousands of kilometres outside contact. The existing suite passed. The extra probes below reproduce these failures.

Codex reviewed `review/0067-codex-second` at `b78c3c6` for Claude Code. The assigned checkout includes TASK-0066 beyond the named base `d6c1c83`. The only intervening product diff is in `scene/Viewport.tsx`. The browser checks include the newer SwiftShader test. No product or test files changed.

## Original findings

The verdicts cover the named behaviour and closely related regressions. Of 23 findings, 18 are confirmed fixed, three fixes have a new issue and two remain open. Paths below are relative to `apps/web/src` for UI code and `crates` for Rust.

### [STATE](STATE-M1c.md) · TASK-0056 · `9411519`

| ID | Verdict | Evidence |
|---|---|---|
| 1 | Confirmed fixed | `ui/useSim.ts` passes the rebuilt snapshot preset into `nextRecipe` on reset and load. The real engine replay matched preset 1. The browser exported preset 1 with just the Jupiter edit after Reset. |
| 2 | Fixed with a new issue | The reducer sets `recipe.merged` independently of the notice. A subsequent edit preserves it. Save and Export are disabled, and `current()` and the autosave effect also refuse the run. The engine test exercises a real merge. Clearing the flag on Retry can destroy the pre-merge autosave (H2). |
| 3 | Confirmed fixed | `App.tsx` resolves the name for preview mass and again against `latestSnapshot()` on commit. Removing Mercury cancelled the Moon placement, restored focus and sent no add. The engine test resolved Earth after the index changed. |
| 4 | Confirmed fixed | `ui/Library.tsx` holds the partial revision after a replay failure. The step-3 refusal in `state-fixes-ui.mjs` preserved the Mercury removal across reload, excluding the partial Mars removal. The test's later edit follows a reload. |
| 5 | Confirmed fixed | `runLoad` invokes `beforeLoad` before announcing. The browser observed `Placement of Moon cancelled. Loading “Moved”, 2 steps.` and no pause instruction or placement command. |
| 6 | Confirmed fixed | `persistence/scenario.ts` guards the suffix with `endsWith`. The real engine and parser accepted two kind-5 replacements followed by an edit using the single suffix. |
| 7 | Confirmed fixed | After file read, `loadBlockedNow()` checks current replay and edit gates, including `!building`. With IndexedDB unavailable and Play active, the browser saw a pause reason and no new preset load. |

### [SCIENCE](CODEX-SCIENCE-M1c.md) · TASK-0064 · `ec648ef`, `af85c72`

| ID | Verdict | Evidence |
|---|---|---|
| H1 | Fixed with a new issue | `simulation-wasm/src/lab.rs` sums bolometric flux using luminosities. The native tests match the independent expression within 1e−12 relative after a mass edit and a merger. Wasm also matches for the doubled Horizons Sun (513.691 K) and kind-4 replacement (509.390 K). The old instructions now disagree with the result (L1). |
| M1 | Not fixed | The 11-solar-mass test passes through a rebuild, and invalid `System::set_radius` calls leave the system unchanged. Correction still happens too late for another contact in the interval (M1) and can be skipped entirely (M2). |
| L1 | Confirmed fixed | Both `stellar/stages.ts` and `ASTRO_MODELS.md` attribute 13.787 ± 0.020 Gyr to the final +BAO column, verified against the age row in [Planck VI, Table 2](https://arxiv.org/pdf/1807.06209v4#page=16). |
| L2 | Confirmed fixed | `Orbit::f_max` returns π below 1 + 1e−12. `near_parabolic_bound_orbit_builds` constructs all five cases including 1 − 5e−13. This checks acceptance, not a new orbital accuracy bound. |
| L3 | Confirmed fixed | (a) The wormhole model points to ABI v1.12. (b) v1.9 gives NaN for black-hole luminosity. (c,d) The final review clarification explicitly adds post-lifetime field 5 and supersedes largest acceleration with the Hill rule. Those last two corrections are at the end of the contract. |

### [APP](CODEX-APP-M1c.md) · TASK-0062 · `9c69c1a`, `b3bb1fc`

| ID | Verdict | Evidence |
|---|---|---|
| 1 | Confirmed fixed | `ui/Builder.tsx` stores explicit host names. The browser sent index 2 for Earth after removing Mercury. Removed Mars and a removed companion host both produced a field error without sending an add. |
| 2 | Fixed with a new issue | Edit 65 triggers a visible, announced reason and keeps 64 edits in storage. The normal test waits for the previous save first. An older completion can erase the new notice (M3). |
| 3 | Confirmed fixed | `sim/worker.ts` samples every merge-bearing call, retaining reset over clamp until the tick ends. A real 33 ms tick at 100 yr/s with two Sun-like stars 2e10 m apart, a distant third and the first aged to 90% produced `clamps [ 1, 0 ] clamped`. The mock regression also passed. |
| 4 | Not fixed | Once the warning appears, the normal browser test protects version 3 through an edit until explicit opt-in. Startup still permits the first edit to overwrite it before that warning (H1). |

### [EXPERIENCES](CODEX-EXPERIENCES-M1c.md) · TASK-0065 · `c400a75`

| ID | Verdict | Evidence |
|---|---|---|
| H1 | Confirmed fixed | `wormhole/lensRenderer.ts` takes the two-argument atan for both ray and beacon. At 10⁴ throat radii the pixel test distinguishes the beacon, warm inner sky and cool outer sky. |
| M1 | Confirmed fixed | `stellar/stages.ts` gives about 13–24 Myr for code 3. At Z = 0.02 the Wasm probe returned 24.244, 17.743 and 12.612 Myr at 10.01, 12 and 14.99 solar masses. |
| L1 | Confirmed fixed | `relativity/lensRenderer.ts` also uses atan for both angles. The host and SwiftShader pixel checks compare the far shadow with the thin-lens diameter at 10⁴ Schwarzschild radii, within 10%. |
| L2 | Confirmed fixed | Rounding each shader operation with `Math.fround` gave relative γ errors 4.46e−7, 6.50e−6 and 6.39e−6 against Wasm at β = 0.99, 0.998 and 0.999. Both revised descriptions match. |
| L3 | Confirmed fixed | `Lensing.tsx` matches the clock reply to mass and distance. `units.ts` uses the static rate in [Perlick and Tsupko, eq. 6](https://arxiv.org/pdf/2105.07101#page=5). At 10 r_s the readout uses a 14.27° radius, the labelled thin-lens image 15.06°. The UI displays diameter. |
| L4 | Confirmed fixed | `education/nearby.ts:18` restricts the claim to indexed systems. The disclosure title matches `stars/StarsPage.tsx:372`. |
| L5 | Confirmed fixed | `education/relativity.ts:126` drops the unsupported 8.28 kpc distance. The mass and radius remain. |

The separate ADR-0003 coverage gap is closed for the three named helpers. The four `relativity-units` tests exercise the shadow, interpolation and tails, Einstein ring and field of view. The TS checks do not establish full pixel-by-pixel GLSL parity.

## Findings for the orchestrator

Browser output below shows `[version, preset, edit count]` followed by the number of persistent autosave-off notices. The probes use disposable data. The timing tests force an ordering and do not estimate its frequency.

### High

**H1. An edit can erase an unreadable autosave during startup (APP 4).** `ui/Library.tsx:128–155,205–222` enables writes when the manual list returns, before the separate slot read settles. In browser case `get`, seed version 3, delay the slot read's completion callback, remove Mercury, then release it. The slot already held `[2, 0, 1]` before release. The notice then claimed the old session was kept. No replacement button was clicked. Gate writes on a completed, successful slot check or explicit replacement permission. Keep the gate closed on read errors. Test an edit while the read is pending.

**H2. Retry after a collision replaces the last recoverable recipe with defaults (STATE 2).** `ui/useSim.ts:306–314` keeps the revision on engine startup, but clears `merged`. That flag is now an effect dependency in `ui/Library.tsx:205–230`. In case `retry`, load two red dwarfs 3e9 m apart in Empty space, play to collision, dispatch a worker error and click Retry. The slot changed from `[2, 2, 2]` to `[2, 0, 0]` without an edit. Startup does not offer that empty default. The manual seed remains intact. Track a dirty successful edit separately from eligibility, or reset the autosave revision to zero on a fresh engine. Assert the slot survives Retry and the next deliberate edit saves.

### Medium

**M1. Core retries with an inflated black-hole radius (SCIENCE M1, known limitation reproduced).** `simulation-core/src/lib.rs:203–223,277–301` uses the volume sum for the rest of the interval. `simulation-wasm/src/lab.rs:1309–1344` can only correct it after all events. In the first Wasm case, the hole absorbs a Sun-like star. At the same elapsed 120 s, two 60 s intervals leave Earth 496,323,811 m from the hole, far beyond the roughly 6.4 million metre contact separation. One 120 s interval reports **two merges** and removes Earth. The model notes acknowledge this timing gap. Request a core contract change to resolve the survivor's contact radius inside each tentative merge, before retry, preserving atomic rollback and the existing default rule.

**M2. A rounded-away mass increment skips the radius reset (SCIENCE M1).** The `entry.mass_kg != body.mass_kg` guard in `simulation-wasm/src/lab.rs:1330–1343` is not a merge detector. In the second Wasm case a default comet at x = 5e7 m with vx = −6e7 m/s hits a 10-solar-mass hole in one default interval. Status 0, one merge. Adding 3.2e14 kg leaves the represented mass at 1.9884098713165338e31 kg, yet the radius grows from 29532.500770188402 to 29586.142124764912 m. This is an ABI stress case, not a realistic comet orbit. Apply the radius rule on each merge regardless of mass equality. Cover both live and rebuilt radii. The core change in M1 can address both.

**M3. A late successful save hides the current limit warning (APP 2).** `ui/Library.tsx:213–225` clears any recipe warning when any previous write resolves. In browser case `put`, load 64 mass edits, hold the autosave completion, remove Mercury and wait for the warning. Release the earlier completion. The notice count drops from 1 to 0 while storage still holds 64 edits and the run has 65. Clear only the warning belonging to the successful revision, or ignore stale completions with a generation check.

### Low

**L1. The published temperature calculation omits the radiating radius distinction (SCIENCE H1).** `docs/DATA_SOURCES.md:250,260` still points to the radius helper and omits the black-hole exception. `education/thermal.ts:15–18` gives a valid single-star formula for a radiating radius but does not distinguish that from the displayed contact radius. Double the preset-0 Sun's mass. Substituting body radius and effective temperature gives 401.429 K for Earth, while field 4 and luminosity give 509.390 K. Document the flux sum and distinguish the photospheric radius from the contact radius in Learn. Update the merge note with the resolution of M1 and M2.

## Selected output from this checkout

From `cargo test`, the Node regression suites, the Chrome smoke run and the successful gate rerun, respectively.

```text
Sun x 0.5: T_eq = 112.55020221279817 K, from L 112.55020221279818 K
Sun x 2: T_eq = 509.3895895206769 K, from L 509.3895895206769 K
merged: d = 2.0044107708402183 au, T_eq = 359.7967762881186 K, from L 359.7967762881186 K
r_s(11 M_sun) = 32485.75084720724 m, radius 32485.75084720724
test near_parabolic_bound_orbit_builds ... ok
test set_radius_changes_one_radius_or_nothing ... ok

✔ #6 black hole replaced by a black hole: parser and engine agree (review t5) (48.96525ms)
✔ shadow radius: thin lens asin(b_c/D) and exact static observer (Synge 1966) (0.511458ms)
✔ v1.5: ageClamped survives later step calls in the same tick (CODEX-APP-M1c #3) (0.447333ms)

  shadow at 1e4 r_s (ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)): 124 black px of 1266 rows, drawn 5.077e-4 rad, want 5.196e-4
  shadow at 1e4 r_s (ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)): 124 black px of 1266 rows, drawn 5.077e-4 rad, want 5.196e-4
PASS TASK-0066: same shadow under SwiftShader (strict float32)
PASS state #2: a merge disables Save, Export and autosave until Reset
PASS state #4: a failed restore does not overwrite the last session
PASS TASK-0065: at the farthest observer (1e4 b₀) the view is not one flat colour
PASS CODEX-APP-M1c #4: an autosave from a newer version is kept
PASS CODEX-APP-M1c #2: autosave past 64 changes says it is off
e2e smoke: PASS

PASS    e2e smoke (Chrome) [105.3s]
22 passed, 0 failed, 0 skipped
```

## Reproducible probes

Run the two commands in the [task record](../tasks/TASK-0067-codex-second-opinion.md) after building. The first block uses the compiled ABI and the worker runtime. The second uses a fresh Chrome context per case and local Vite preview. It delays only the app's handling of one transaction completion in each timing case. The Retry case uses real dynamics and injects only the worker failure. The controls in the existing browser suite exercise normal ordering.

### Wasm and worker

```js
import {readFileSync} from "node:fs";
const {instance:{exports:w}}=await WebAssembly.instantiate(readFileSync("apps/web/public/lab.wasm"));
const ok=n=>{if(n)throw Error("status "+n)};
// Same elapsed time, different outer intervals.
for (const h of [60,120]) {
  ok(w.lab_load_preset(2)); ok(w.lab_add_star(5,0,0,0,0)); ok(w.lab_add_star(1,6.19e8,0,-1e5,0));
  ok(w.lab_add_body(2,0,1e11,NaN)); ok(w.lab_set_state(2,-7.6e8,0,0,2e6,0,0));
  ok(w.lab_set_step_s(h)); ok(w.lab_step(120/h));
  console.log(h,w.lab_elapsed_s(),w.lab_merge_count(),w.lab_body_count(),w.lab_body(0,1),
    w.lab_body(0,2)-w.lab_body(1,2));
}

// Mass increment below half an ulp.
ok(w.lab_load_preset(2));ok(w.lab_add_star(5,0,0,0,0));ok(w.lab_add_body(17,0,1e11,NaN));
ok(w.lab_set_state(1,5e7,0,0,-6e7,0,0));
console.log(w.lab_step_s(),w.lab_body(1,0),w.lab_body(0,0),w.lab_body(0,1));
console.log(w.lab_step(1),w.lab_merge_count(),w.lab_body(0,0),w.lab_body(0,1));

// Compare field 4 with the two formulas, then check lifetimes and float32 rounding.
for (const preset of [0,1,2]) {
  ok(w.lab_load_preset(preset));
  if(preset===2) {
    ok(w.lab_add_star(1,0,0,0,0));
    ok(w.lab_add_body(2,0,149597870700,NaN));
  }
  ok(w.lab_set_mass(0,2*w.lab_body(0,0)));
  if(preset===2) ok(w.lab_replace_star(0,4));
  const i=preset===2?1:3;
  const d=Math.hypot(...[2,3,4].map(k=>w.lab_body(0,k)-w.lab_body(i,k)));
  const a=1-w.lab_derived(i,9);
  console.log("preset, field4, from L, from R",preset,w.lab_derived(i,4),
    (w.lab_derived(0,6)*a/(16*Math.PI*5.670374419e-8*d*d))**.25,
    w.lab_derived(0,7)*Math.sqrt(w.lab_body(0,1)/d)*(a/4)**.25);
}
for(const m of [10,10.01,12,14.99,15]){
  const kg=m*(1.3271244004127942e20/6.67430e-11);
  console.log(m,w.astro_end_state(kg),w.astro_ms(kg,.02,0,4)/31557600e6);
}
for(const beta of [.99,.998,.999]){
  const f=Math.fround,b=f(beta),gamma=f(1/f(Math.sqrt(f(f(1-b)*f(1+b)))));
  console.log(beta,Math.abs(gamma/w.rel_lorentz(beta)-1));
}

// Intercept the real ABI calls in one 33 ms worker tick.
import "./tests/e2e/ts-hooks.mjs";
const {createRuntime}=await import("./apps/web/src/sim/worker.ts");
let now=0,calls=[];
const r=createRuntime({
  load:async()=>({...w,lab_step:n=>{
    const code=w.lab_step(n);
    calls.push(w.lab_star_age_clamped());
    return code;
  }}),
  now:()=>now,setInterval:()=>1,clearInterval:()=>{},
  post:e=>{
    if(e.type==="halted"||e.ok===false) throw Error(e.message);
    if(e.type==="merged") console.log("clamps",calls,e.ageClamped);
  }
});
await r.handle({type:"init"});
await r.handle({type:"loadPreset",id:1,preset:2});
for (const [i,x] of [0,2e10,1e14].entries())
  await r.handle({type:"addStar",id:i+2,kind:1,positionM:[x,0,0],velocityMS:[0,0,0]});
await r.handle({type:"setStarAge",id:5,index:0,ageS:.9*w.lab_body(0,14)});
await r.handle({type:"setRate",daysPerS:36525});
await r.handle({type:"play"});
now=33;
r.tick();
```

### Browser

```js
import {chromium} from "playwright-core";
import {preview} from "vite";
const server=await preview({preview:{port:0,open:false}});
const browser=await chromium.launch({channel:"chrome",headless:true});
try {
  for (const mode of ["get","put","retry"]) {
    const p=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:"reduce"});
    p.setDefaultTimeout(15000);
    const button=name=>p.getByRole("button",{name});
    await p.goto(server.resolvedUrls.local[0]+"#/stars");
    await p.evaluate(async mode=>{
      const db=await new Promise(resolve=>{
        const r=indexedDB.open("space-lab",1);
        r.onupgradeneeded=()=>r.result.createObjectStore("scenarios",{keyPath:"id",autoIncrement:true});
        r.onsuccess=()=>resolve(r.result);
      });
      const edits=Array.from({length:64},()=>({type:"setMass",name:"Earth",massKg:6e24}));
      const scenario={schema:"space-lab/scenario",name:"Demo",preset:0,edits,
        createdAt:"2026-01-01T00:00:00Z",version:mode==="get"?3:2,appVersion:"test"};
      if(mode==="retry"){
        scenario.preset=2;
        scenario.edits=[0,3e9].map(x=>({type:"addStar",kind:0,positionM:[x,0,0],velocityMS:[0,0,0]}));
      }
      await new Promise(resolve=>{
        const tx=db.transaction("scenarios","readwrite");
        tx.objectStore("scenarios").put({id:mode==="get"?"autosave":1,scenario});
        tx.oncomplete=resolve;
      });
      const proto=IDBObjectStore.prototype, get=proto.get;
      window.slot=()=>new Promise(resolve=>{
        const r=get.call(db.transaction("scenarios").objectStore("scenarios"),"autosave");
        r.onsuccess=()=>resolve([r.result?.scenario.version,r.result?.scenario.preset,r.result?.scenario.edits.length]);
      });
      // Delay delivery to the app, leaving the underlying transaction intact.
      if(mode!=="retry"){
        const original=proto[mode];
        proto[mode]=function(...args){
          const r=original.apply(this,args);
          if((mode==="get"?args[0]:args[0].id)==="autosave"){
            proto[mode]=original;
            const tx=this.transaction;
            tx.addEventListener("complete",e=>{
              e.stopImmediatePropagation();
              window.release=()=>tx.oncomplete(e);
            },{capture:true});
          }
          return r;
        };
      }
      window.Worker=class extends Worker{
        set onmessage(fn){window.fail=()=>this.dispatchEvent(new Event("error"));super.onmessage=fn;}
      };
      location.hash="#/";
    },mode);
    await p.locator("#play-button:enabled").waitFor();
    if(mode!=="get") await button("Load Demo").click();
    if(mode==="retry"){
      await p.locator("#body-Star-2").waitFor();
      await p.locator("#play-button").click();
      await p.locator(".library").getByText(/This run includes a collision/).waitFor();
    } else {
      await p.waitForFunction(()=>!!window.release);
      await p.locator("#body-Mercury").check();
      await button(/^Remove Mercury…/).click();
      await button(/Remove Mercury and restart/).click();
      await p.locator("#body-Mercury").waitFor({state:"detached"});
    }
    const notice=p.locator(".lib-autosave-off");
    if(mode==="put") await notice.waitFor();
    const report=async stage=>{
      await p.waitForTimeout(400);
      console.log(mode,stage,await p.evaluate(()=>slot()),await notice.count());
    };
    await report("before");
    if(mode==="retry"){
      await p.evaluate(()=>fail());
      await button(/^Retry$/).first().click();
      await p.locator("#play-button:enabled").waitFor();
    } else await p.evaluate(()=>release());
    await report("after");
    await p.close();
  }
} finally {await browser.close();await server.close();}
```

2026-12-22 · [TASK-0069](../tasks/TASK-0069-autosave-safety.md) · In review. H1, H2 and M3 passed all four new Chrome regressions after failing on base. L1 updates Learn and DATA_SOURCES. All 22 gates passed. M1 and M2 remain with TASK-0068.
