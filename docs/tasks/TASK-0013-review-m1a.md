# TASK-0013 Independent review of the integrated M1a slice
In review. Owner: **Codex** reviewer (independent; it implemented none of 0004–0007). Reports to the Claude orchestrator. Branch review/0013-m1a, worktree .tools/0013-review, base cf37ab0.
**Scope.** Everything merged into task/0001-lab: crates/simulation-wasm, apps/web/src/{App.tsx,main.tsx,ui/,sim/,scene/}, scripts/, tests/e2e/, vite.config.ts and the contracts in docs/contracts/.
**Allowed paths.** docs/reviews/M1a.md and this file ONLY. Do not edit implementation code (findings go back to the owners).
## Method
- [x] Run `node scripts/check.mjs` and record the output.
- [x] Review for correctness against the contracts (wasm-v1 incl. v1.1/v1.2, worker-v1 incl. v1.1), scientific labelling honesty, error handling, security (CSP, untrusted input, resource bounds), accessibility (DESIGN_SYSTEM), performance (per-frame allocation, worker message rate), and maintainability.
- [x] Report every finding as: severity (Blocker/High/Medium/Low/Info), file:line, evidence, impact, recommended fix. Mark which ones you confirmed by running something.

## Review result, 2026-12-22

**Request changes.** [Independent review](../reviews/M1a.md) for Claude Code. No Blockers, 3 High, 6 Medium, 3 Low and 1 Info. All three High findings were reproduced with controlled browser timing or fault injection.

- Codex was the sole reviewer and writer for this task. Changed only `docs/reviews/M1a.md` and `docs/tasks/TASK-0013-review-m1a.md`. No implementation, shared status, contract or dependency changes.
- Reviewed the assigned integration base. `git status -sb` showed a clean `review/0013-m1a`. `git log -6 --oneline` and `git diff --stat cf37ab0 HEAD` showed only this assignment on top of `cf37ab0` at `1b2d3c0`. The checked-in status predates those merges. Used the committed sources and the dated orchestrator handoff.
- `git log -1 --oneline task/0001-lab` later showed `febb297`. `git diff cf37ab0 task/0001-lab -- apps/web/src/{App.tsx,ui/{useSim.ts,Editors.tsx,Readout.tsx},sim} crates/simulation-wasm/src` showed Learn and field-help additions only in those paths. The High findings still apply by inspection. The later integration build was not run here.
- Treated v1.2 as an explicit M1b dependency per TASK-0011. The M1a gates do not certify preset behavior. No screen reader, physical touch, full contrast audit, heap profile, ignored millennium test or fresh external data verification. Timing probes reproduce event order, not prevalence.
- Claude Code should route findings 1–3 to the UI and runtime owners, coordinate the remaining fixes and request independent retest on the combined revision. Rerun all gates and the delayed-message and error cases before acceptance.

## Gate commands and output

Ran in the assigned worktree with Node v24.21.0 and cargo 1.100.1 (from `node --version` and `cargo --version`).

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
node scripts/check.mjs
```

First run exited 1. Vite selected the parent checkout's temporary directory and the sandbox denied the write.

```text
Space Lab checks in /Users/amey/Documents/Projects/space-lab/.tools/0013-review
Rust toolchain: /Users/amey/Documents/Projects/space-lab/.tools
PASS    cargo fmt --check [0.1s]
PASS    cargo clippy (deny warnings) [0.4s]
PASS    cargo test [3.4s]
PASS    tsc typecheck [0.1s]
PASS    biome check [0.0s]
PASS    worker runtime (mock ABI) [0.1s]
PASS    build lab.wasm [0.6s]
PASS    abi.ts against lab.wasm [0.1s]
FAIL    vite build [0.1s]
    | failed to load config from /Users/amey/Documents/Projects/space-lab/.tools/0013-review/vite.config.ts
    | error during build:
    |   Error: EPERM: operation not permitted, open '/Users/amey/Documents/Projects/space-lab/node_modules/.vite-temp/vite.config.ts.timestamp-1797922724457-7b7de6c676ead8.mjs'
    |     errno: -1,
    |     code: 'EPERM',
    |     syscall: 'open',
    |     path: '/Users/amey/Documents/Projects/space-lab/node_modules/.vite-temp/vite.config.ts.timestamp-1797922724457-7b7de6c676ead8.mjs'
    |   }
SKIPPED e2e smoke (Chrome) [0.0s] (prerequisite did not pass: vite-build)

8 passed, 1 failed, 1 skipped
```

Rerun with a worktree-local ignored temporary directory and permission for localhost and headless Chrome exited 0.

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
mkdir -p node_modules/.vite-temp && node scripts/check.mjs
```

```text
Space Lab checks in /Users/amey/Documents/Projects/space-lab/.tools/0013-review
Rust toolchain: /Users/amey/Documents/Projects/space-lab/.tools
PASS    cargo fmt --check [0.1s]
PASS    cargo clippy (deny warnings) [0.1s]
PASS    cargo test [2.5s]
PASS    tsc typecheck [0.1s]
PASS    biome check [0.1s]
PASS    worker runtime (mock ABI) [0.1s]
PASS    build lab.wasm [0.1s]
PASS    abi.ts against lab.wasm [0.1s]
PASS    vite build [0.2s]
PASS    e2e smoke (Chrome) [3.1s]

10 passed, 0 failed, 0 skipped
```

## Focused probes

Each command below exited 0. They log observations, so exit 0 means the probe completed even when it demonstrated a defect. Browser probes used local Chrome 159.0.8154.113. The injected worker wrappers exist only in the test page.

### Probe 1

The export list had no preset or epoch functions. Earth ×2 rounded to 1.9992738316664609 Earth masses. Nova stayed at 6371008.4 m after an eightfold increase. Both malformed snapshots passed. Both boundary inputs became 2. Parser times were 5.16, 19.08, 74.61 and 316.76 ms.

<details>
<summary>Exact command</summary>

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { createLab, isFiniteSnapshot } from './apps/web/src/sim/abi.ts'
import { parseDecimal, draftText, snapToBounds } from './apps/web/src/ui/format.ts'
const {instance:{exports:x}}=await WebAssembly.instantiate(readFileSync('dist/lab.wasm'))
console.log(Object.keys(x))
const l=createLab(x)
l.reset()
const s=l.snapshot(), m=s.bodies[3].massKg
console.log(m,2*m,draftText(2*m),Number(draftText(2*m))/m)
console.log(l.addPlanet(149597870700,m),x.lab_body(5,1),l.setMass(5,8*m),x.lab_body(5,1),2*s.bodies[3].radiusM)
console.log(isFiniteSnapshot({...s,energyDrift:NaN}),isFiniteSnapshot({...s,bodies:[{...s.bodies[0],catalogMassKg:Infinity}]}))
console.log(snapToBounds(2.0001,0.3,2),snapToBounds(1.9999,0.3,2))
for(const n of [2000,4000,8000,16000]){
 const t=performance.now()
 console.log(n,parseDecimal('1'.repeat(n)+'x'),performance.now()-t)
}
JS
```

</details>

### Probe 2

Initial 404 recovered to paused day 0.0. Width was 320 then 401 px. Earth ×2 sent 1.194e25 kg. Focus went to BODY after Apply and Add. Paused time advanced 0.9 to 1.5 days. A worker error with queued events left Halted and zero Retry buttons. Development reached paused day 0.0.

<details>
<summary>Exact command</summary>

```sh
node --input-type=module <<'JS'
import { preview, createServer } from 'vite'
import { chromium } from 'playwright-core'
const server=await preview({preview:{port:0}})
const browser=await chromium.launch({channel:'chrome'})
let dev
try {
 console.log(browser.version())
 const p=await browser.newPage({viewport:{width:320,height:640},reducedMotion:'reduce'})
 p.setDefaultTimeout(5000)
 await p.addInitScript(()=>{
   window.Worker=class extends Worker {
     constructor(...a){super(...a); window.w=this}
     set onmessage(fn){super.onmessage=e=>setTimeout(()=>fn(e),250)}
     postMessage(cmd){window.sent=cmd;super.postMessage(cmd)}
   }
 })
 const btn=name=>p.getByRole('button',{name})
 const get=s=>p.locator(s)
 const wait=ms=>p.waitForTimeout(ms)
 const state=()=>p.evaluate(()=>[document.querySelector('.clock').innerText,document.querySelector('.btn-play').innerText,document.querySelector('.btn-play').disabled])
 await p.route('**/lab.wasm',r=>r.fulfill({status:404}),{times:1})
 await p.goto(server.resolvedUrls.local[0])
 await btn(/^Retry$/).click()
 await get('.btn-play:enabled').waitFor()
 console.log('retry',await state())
 const layout=()=>p.evaluate(()=>[document.documentElement.scrollWidth,...['.plate-legend','.plate-tools'].map(s=>{const r=document.querySelector(s)?.getBoundingClientRect();return r&&[r.left,r.top,r.right,r.bottom]})])
 console.log('320',await layout())
 await p.evaluate(()=>document.documentElement.style.fontSize='200%')
 console.log('320 doubled',await layout())
 await p.evaluate(()=>document.documentElement.style.fontSize='')
 await p.setViewportSize({width:1280,height:800})
 await btn(/Change Earth/).click()
 await btn(/^× 2$/).click()
 await btn(/Apply and/).click()
 console.log('sent',await p.evaluate(()=>sent))
 await btn(/Change Earth/).waitFor()
 await wait(150)
 console.log('focus after apply',await p.evaluate(()=>document.activeElement.tagName))
 await btn(/Add Nova/).click()
 await get('#body-Nova').waitFor()
 console.log('focus after add',await p.evaluate(()=>document.activeElement.tagName))
 await get('.transport-reset button').click()
 await btn(/Reset and restart/).click()
 await get('#body-Nova').waitFor({state:'detached'})
 await get('.btn-play').click()
 await wait(450)
 await get('.btn-play').click()
 await get('.btn-play').click()
 await wait(700)
 console.log('resumed',await state())
 await wait(600)
 console.log('later',await state())
 await p.evaluate(()=>{w.terminate();w.dispatchEvent(new Event('error'))})
 await wait(400)
 console.log('fatal',await state(),await btn(/^Retry$/).count())
 dev=await createServer({server:{port:0},cacheDir:process.cwd()+'/node_modules/.vite'})
 await dev.listen()
 const q=await browser.newPage()
 q.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,200))})
 await q.goto(dev.resolvedUrls.local[0])
 await q.waitForTimeout(1500)
 console.log('dev',await q.locator('.clock').allInnerTexts())
} finally {await browser.close();await server.close();await dev?.close()}
JS
```

</details>

### Probe 3

The first orbit tested, 0.37 AU, returned status 2 after 14327 committed steps, or 596.9583333333334 simulated days.

<details>
<summary>Exact command</summary>

```sh
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
const {instance:{exports:x}}=await WebAssembly.instantiate(readFileSync('dist/lab.wasm'))
for(let i=370;i<410;i++){
 x.lab_reset()
 x.lab_add_planet(i*149597870.7,x.lab_limit(5))
 if(x.lab_step(20000)===2){console.log(i/1000,x.lab_steps_taken(),x.lab_elapsed_s()/86400);break}
}
JS
```

</details>

### Probe 4

The mode labels reached x = 400.609375 px. Focus went from the input to BODY after Apply and to BODY after Add. The run halted at display day 597.0 after 302 running messages over 9931.8 ms. Reset recovered to paused day 0.0. Injecting an error then showed Not loaded with no Retry and two hints referring to Retry.

<details>
<summary>Exact command</summary>

```sh
node --input-type=module <<'JS'
import { preview } from 'vite'
import { chromium } from 'playwright-core'
const s=await preview({preview:{port:0}})
const b=await chromium.launch({channel:'chrome'})
try {
 const p=await b.newPage({viewport:{width:320,height:640},reducedMotion:'reduce'})
 await p.addInitScript(()=>{
   window.Worker=class extends Worker {
     constructor(...a){super(...a);window.w=this;window.t=[]
       this.addEventListener('message',e=>{if(e.data.running)t.push(performance.now())})}
   }
 })
 await p.goto(s.resolvedUrls.local[0])
 const get=q=>p.locator(q), press=async q=>{await get(q).focus();await p.keyboard.press('Enter')}
 const focus=()=>p.evaluate(()=>[document.activeElement.tagName,document.activeElement.id])
 await get('.btn-play:enabled').waitFor()
 await p.evaluate(()=>document.documentElement.style.fontSize='200%')
 console.log(await p.evaluate(()=>[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>320).map(e=>[e.className,e.getBoundingClientRect().right]).slice(0,16)))
 await p.evaluate(()=>document.documentElement.style.fontSize='')
 await press('.editor:first-of-type button')
 console.log('open',await focus())
 await press('.presets button:nth-last-child(2)')
 await press('.editor:first-of-type [type=submit]')
 await get('.editor:first-of-type button[aria-expanded]').waitFor()
 console.log('applied',await focus())
 await press('.transport-reset button')
 await press('dialog[open] .btn-danger')
 await get('.transport-reset button:not(:disabled)').waitFor()
 await get('.nova input').first().fill('0.37')
 await get('.nova input').last().fill('10')
 await press('.nova [type=submit]')
 await get('#body-Nova').waitFor()
 console.log('added',await focus())
 await get('[name=rate][value="60"]').focus()
 await p.keyboard.press('Space')
 await press('.btn-play')
 await get('.halted').waitFor({timeout:25000})
 console.log(await get('.halted').innerText(),await p.evaluate(()=>[t.length,t.at(-1)-t[0]]))
 await press('.halted button')
 await press('dialog[open] .btn-danger')
 await get('.btn-play:enabled').waitFor()
 console.log('reset',await get('.clock').innerText())
 await p.evaluate(()=>{w.terminate();w.dispatchEvent(new Event('error'))})
 await p.waitForTimeout(250)
 console.log(await get('.clock').innerText(),await p.getByRole('button',{name:'Retry',exact:true}).count(),await get('.gate').allInnerTexts())
} finally {await b.close();await s.close()}
JS
```

</details>

### Probe 5

Editing Venus sent index 2 with 9.735e24 kg after Mercury removal. Venus stayed at 4.867e24 kg on screen. Earth changed to 9.735e24 kg.

<details>
<summary>Exact command</summary>

```sh
node --input-type=module <<'JS'
import { preview } from 'vite'
import { chromium } from 'playwright-core'
const server=await preview({preview:{port:0}})
const b=await chromium.launch({channel:'chrome'})
try{
 const p=await b.newPage()
 p.setDefaultTimeout(5000)
 await p.addInitScript(()=>{
   window.Worker=class extends Worker {
     set onmessage(fn){
       let delay=false
       super.onmessage=e=>{
         if(delay)setTimeout(()=>fn(e),2000)
         else fn(e)
         if(e.data.type==='edit'&&e.data.ok)delay=true
       }
     }
     postMessage(c){window.last=c;super.postMessage(c)}
   }
 })
 await p.goto(server.resolvedUrls.local[0])
 const click=name=>p.getByRole('button',{name}).click()
 await p.locator('#body-Mercury').check()
 await click(/^Remove Mercury…/)
 await click(/Remove Mercury and restart/)
 await p.locator('#body-Venus').check()
 await click(/Change Venus/)
 await click(/^× 2$/)
 await click(/Apply and restart/)
 console.log(await p.evaluate(()=>[last,document.querySelector('.body-name').innerText]))
 await p.waitForTimeout(2400)
 const mass=()=>p.locator('.fact dd').first().innerText()
 console.log('Venus',await mass())
 await p.locator('#body-Earth').check()
 console.log('Earth',await mass())
}finally{await b.close();await server.close()}
JS
```

</details>

### Probe 6

The first 33 ms tick reported 169200 simulated seconds after a rate change at 32 ms.

<details>
<summary>Exact command</summary>

```sh
node --input-type=module <<'JS'
import './tests/e2e/ts-hooks.mjs'
import {readFileSync} from 'node:fs'
const {createRuntime}=await import('./apps/web/src/sim/worker.ts')
const {instance:{exports:x}}=await WebAssembly.instantiate(readFileSync('dist/lab.wasm'))
let now=0
const rt=createRuntime({load:async()=>x,post:e=>console.log(e.type,e.rate,e.snapshot?.elapsedS),now:()=>now,setInterval:()=>1,clearInterval:()=>{}})
await rt.handle({type:'init'})
await rt.handle({type:'play'})
now=32
await rt.handle({type:'setRate',daysPerS:60})
now=33
rt.tick()
JS
```

</details>
