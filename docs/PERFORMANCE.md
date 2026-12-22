# Performance budget (TASK-0051)

Measured numbers only. They come from `tests/e2e/perf.mjs`, which is informational and not a
gate. It drives the production build (`dist/`) in installed Chrome through `vite preview`.
Base is aed584e. After is the TASK-0051 commit.

**Machine:** Apple M4 (`sysctl -n machdep.cpu.brand_string`), Chrome 159.0.8154.113 headless
(playwright-core 1.66.1, channel `chrome`), WebGL `ANGLE (Apple, ANGLE Metal Renderer: Apple M4)`,
Node 24.21.0. Every server is localhost, so network time is close to zero and the load numbers
mostly measure parse, compile and start-up.

**Variance:** main-thread time per second of play changed by 2x between identical runs on
this machine (base runs: 98.7, 101.9, 195.6, 214.2 and 197 ms/s). All metrics moved together, so
the cause is probably CPU scheduling or clock state, not the app. That is why the probe is not a
gate, and why main-thread figures below are given as ranges over runs.

## Budget

| Metric | Budget | Base | After |
|---|---|---|---|
| First-load JS, gzip (app + three chunks) | ≤ 300 KB | 281.6 KB (one chunk) | 281.8 KB (149.8 + 132.1) |
| First snapshot (Play enabled), median of 20 loads | ≤ 250 ms | 129.1 ms | 124.8 ms |
| Play, 16 bodies, trails + all overlays, 60 d/s: long tasks > 50 ms | 0 | 0 | 0 |
| Same: rAF interval p95 / frames > 33 ms | ≤ 17 ms / 0 | 16.8 ms / 0 | 16.8 ms / 0 |
| Plate draw including GPU, 2560×1440 at DPR 2, p95 | ≤ 10 ms | 13.0, 13.3 ms | 8.4, 7.7 ms |
| Heap growth over 2 min of play, after the first 30 s | ≤ 1 MB | 0.0 MB | 0.0 MB |
| WebGL objects and DOM nodes over 2 min of play | constant | constant | constant |
| Live WebGL contexts after 8 route rounds | 1 (the plate) | 25 | 1 |
| Relativity shader per draw, 1688×1266 buffer (lensing / near light, range over runs) | ≤ 1 ms | 0.08–0.13 / 0.10–0.21 ms | 0.09–0.14 / 0.17–0.23 ms |

## What was changed

1. **Plate pixel budget** (`scene/plate.ts`, `PIXEL_BUDGET = 2^22` device px). The plate's
   pixel ratio is now `min(devicePixelRatio, 2, 4096 / longest side, sqrt(2^22 / CSS area))`.
   The last term is new. A full-screen plate at 2560×1440 and DPR 2 used to draw 4096×2242
   (9.18 Mpx, ×4 MSAA). It now draws 2767×1515 (4.19 Mpx, ratio ≈ 1.35). A 1440×900 window gives
   a plate of 1088×520 CSS px, which stays at the device ratio (budget ratio 2.7), so typical
   windows are unchanged. The choice: lines and labels on a plate this large stay sharp at
   about 1.35×, and the GPU fill and MSAA resolve cost drop by half. Relativity (`min(DPR, 2)`)
   and the star map (`min(DPR, 2)`) keep their caps because the relativity shaders cost at most
   0.23 ms per draw at 1688×1266.
2. **WebGL contexts released on route change** (`relativity/lensRenderer.ts`,
   `relativity/speedRenderer.ts`, `stars/StarMap.tsx`, `scene/plate.ts`). `dispose()` now calls
   `renderer.forceContextLoss()` when the canvas has left the document. Before the change, 8
   rounds of `#/relativity → #/stars → #/` left 25 contexts created and 0 released. After it,
   24 of the 25 are released and only the plate's remains, because App stays mounted. A
   StrictMode remount keeps the canvas in the document, so its context is kept as before.
3. **three in its own chunk** (`vite.config.ts`, rolldown `codeSplitting` group). This was
   kept because the first load improved slightly and consistently: in 20 loads each, the median
   first snapshot went from 129.1 to 124.8 ms, FCP from 88 to 80 ms and the load event from
   44.9 to 38.0 ms. Two earlier sets of 5 loads each gave 124.0 / 120.1 ms for one chunk and
   115.4 / 108.1 ms for two. JS + wasm transfer went from 289,190 to 289,702 bytes. Releases
   that change only app code can now leave the 540 KB three chunk cached.

## Measurements

### Bundle (raw / gzip -9 / brotli q11, bytes)

| Chunk | Base | After |
|---|---|---|
| index (app + React) | 1,010,183 / 281,609 / 235,748 | 468,929 / 149,770 / 128,562 |
| three | (in index) | 540,624 / 132,076 / 108,712 |
| RelativityPage (lazy) | 38,558 / 13,291 / 11,841 | 38,658 / 13,335 / 11,870 |
| StarsPage (lazy) | 21,833 / 8,144 / 7,300 | 21,892 / 8,184 / 7,331 |
| index.css | 26,863 / 5,894 / 5,264 | same |
| workers | 18,422 + 3,906 raw | same |
| lab.wasm | 163,988 raw | same |

### Main route: 16 bodies, trails, reference circles, habitable zone, Roche, Lagrange, 60 d/s

This setup loads the Solar System, adds circular-orbit bodies up to the 16-body cap
(`MAX_BODIES`), turns every overlay on and plays at the top rate (60 d/s). Window: 10 s after 2 s
of warm-up.

| | 1440×900 DPR 1 (plate 1088×520) | 2560×1440 DPR 2 |
|---|---|---|
| Plate drawing buffer | 1088×520 base and after | 4096×2242 → 2767×1515 |
| Draws per second | 30.3 (the snapshot rate) | 30.3 |
| rAF fps / p95 / max | 60 / 16.8 / 16.8 ms | 60 / 16.8 / 16.8 ms |
| Long tasks > 50 ms | 0 | 0 |
| Main thread, ms per s (runs) | base 98.7–214.2, after 86.3–211.5 | base 108.4–199.5, after 103.5–198.2 |
| Plate draw incl. GPU p50 / p95 (2 runs each) | base 3.6–3.8 / 4.6–4.8, after 3.7–3.8 / 4.8 ms | base 8.7–8.8 / 13.0–13.3, after 6.5–6.6 / 7.7–8.4 ms |

"Plate draw incl. GPU" runs from the colour clear that starts a plate frame to the label
overlay's `clearRect` right after `renderer.render`. At that point a 1-pixel `readPixels` waits
for the GPU. The figure includes a fixed synchronous-readback cost, so compare differences, not
absolute values. At the 1440×900 size there is no main-thread difference; the variance note
above explains the spread. In a CPU profile (8 s of play, unminified build), React reconciliation
and commit for the panels (`updateProperties`, `commitHostUpdate`; ui/ and App.tsx) cost more
than the plate. Inside `plate.draw`, the largest self-time line is the `canvas.clientWidth` read,
which forces layout after React's DOM commit. `arc()` (16 × 257 points) took 15 ms in 8 s and
`Ribbon.update` 13 ms. GC took 12–15 ms in 8 s.

### Memory: 2 min of play at 60 d/s, 16 bodies, everything on (GC forced before each sample)

| | Base | After |
|---|---|---|
| JS heap at start → 30 s → 60 s → 90 s → 120 s | 8.4 → 9.3 → 9.2 → 9.3 → 9.3 MB | 8.7 → 9.3 → 9.2 → 9.3 → 9.3 MB |
| DOM nodes start / end | 1669 / 1669 | 1671 / 1671 |
| JS listeners start / end | 460 / 365 | 365 / 365 |
| Live GL objects (create − delete): buffers, textures, VAOs, programs | 203, 5, 51, 10 at start and end | same |

No leak was found in play. Geometries, materials and textures stay balanced, and the trail
buffers are preallocated (`trails.ts`).

### #/relativity (rendered on demand, no animation loop)

| | 1440×900 DPR 1 | 2560×1440 DPR 2 |
|---|---|---|
| Canvas buffer | 844×633 | 1688×1266 (DPR cap 2) |
| Lensing shader per draw, range over 3–4 runs (base / after) | 0.05–0.09 / 0.05–0.07 ms | 0.08–0.13 / 0.09–0.14 ms |
| Near-light-speed shader per draw (base / after) | 0.05–0.11 / 0.07–0.08 ms | 0.10–0.21 / 0.17–0.23 ms |
| Main-thread task per slider key (base / after) | 0.9 / 0.6 ms | 0.8 / 0.7 ms |

Shader cost comes from re-issuing the bound full-screen draw 20 times, synced with `readPixels`,
minus a zero-draw sync. The shader code did not change, and alternating base/after runs overlap,
so the differences are noise.

### #/stars (rendered on demand)

| | Base | After |
|---|---|---|
| First WebGL frame after navigation | 427.6 ms (1 run) | 380.4, 400.2 ms (2 runs) |
| Main-thread task per arrow key / per drag move | 0.4 / 1.2 ms | 0.6 / 0.8 ms |
| Draws for 60 drag moves | 59 | 59 |

The catalogue fetch (`nearby-stars.json`) starts about 387 ms after navigation, about 311 ms
after the StarsPage chunk has arrived (76 ms). A hypothesis, not verified: React's Suspense
reveal throttle (about 300 ms) delays mounting StarsPage, and the fetch starts in its effect.
Both main.tsx and StarsPage.tsx are outside TASK-0051.

## Reproduce

```
npm run build
node tests/e2e/perf.mjs                 # all sections at 1440×900 (about 4 min with 2 min of memory)
node tests/e2e/perf.mjs play --big      # play at 2560×1440, deviceScaleFactor 2
node tests/e2e/perf.mjs load --loads=20
```

## Panel render cost (TASK-0062)

Same machine, Chrome and setup as above (main route, 16 bodies, every overlay, 60 d/s, 1440×900
at DPR 1, 10 s window). Base is 76007ca; after is the TASK-0062 commit. `perf.mjs` itself needed
one fix: TASK-0047 renamed the rate label "60 d/s" to "60 days/s", so the probe could no longer
start play.

**Method.** Both builds were kept side by side and run alternately (base, after, base, ...), so
slow phases of the machine hit both. Two sets: 6 + 6 runs while other work ran on the machine,
then 5 + 5 runs with nothing else running. The second set is the one reported; the first agrees.

| Main thread during play, ms per s (median of 5; runs) | Base | After |
|---|---|---|
| Task (all main-thread work) | **146.3** (161.5, 124.6, 184.3, 120.2, 146.3) | **88.7** (78.8, 110.5, 88.7, 83.8, 123.2) |
| Script | 90.9 | 47.8 |
| Layout | 16.0 | 10.5 |
| Long tasks > 50 ms / rAF p95 / draws per s | 0 / 16.7 ms / 30.3 | 0 / 16.7 ms / 30.3 |

The first, busier set: task median 134.1 → 82.3 ms/s, script 83.5 → 44.1. In each of the 5
alternating rounds, the after run was lower than the base run beside it. The reduction, about 40%
of main-thread time, is larger than the variance between neighbouring runs. Frame pacing was
already at 60 fps and stays there.

**What the profile showed.** A CDP CPU profile of 8 s of play on an unminified build, plus a
MutationObserver that counts DOM changes by inspector section. Base had about 42,500 DOM mutation
records in 8 s (about 175 per snapshot), and most of them changed nothing on screen. React 19
re-applies the `name` and `type` attributes of every `<input>` it re-renders (`updateInput`),
whether or not they changed. Every snapshot re-rendered about 45 inputs: the 16 body radios, 11
rate radios, 12 experiment prediction radios, the Body size and reference circle controls, the
Sound and Library inputs and the Nova form. Each re-render cost three attribute writes, and the
resulting style invalidation is then paid in the plate's `clientWidth` read (forced layout). In
the profile, `updateProperties` (61 ms in 8 s) was the largest React cost, and component render
time was led by Compare (9.3 ms, closed), Learn (6.7 ms) and Transport.

**What changed** (`App.tsx`, `ui/`):
- The snapshot goes into a context (`ui/snapshotContext.ts`). Only leaves that show live values
  read it: the experiment observations (`Observations`) and the sonifier feed (`SoundFeed`, which
  renders nothing). The panels around them are memoised.
- Memoised, with stable props: Experiments and each card (a stable `getSim()` getter replaces the
  per-render `sim` object, and a gate without the day count), Sound, Learn (compared on the fields
  that choose its entry), Tour, LabsNav (wrapped in App), the rate radios (`RateOptions`), the
  body picker (`BodyPicker` takes names; the list keeps its identity while names are unchanged),
  Body size and reference circles, the starting-system buttons, the section index, `Tag` and
  `Sci`.
- Compare builds its table only while open. The sort order lives in the parent, so it survives
  closing and reopening.
- Library and the Nova form keep re-rendering, since they show values that change, but their
  inputs are `StableInput` (a memoised `<input>`) with stable handlers.
- In App, `gate` is memoised, `select` reads the bodies through a ref, `[]` for no bodies is one
  constant, and the confirm dialogs read the day count only while open.

After the change, 8 s of play has about 6,100 mutation records. Almost all of them are readout
text, and 2,200 come from the view's own overlay checkboxes (`scene/Viewport`, outside this task,
noted for TASK-0063). `tests/e2e/ui-perf.mjs` now fails if 2 s of play re-renders any inspector,
mode bar or rate input. Base had 7,442 such attribute writes in 2 s with the default system.

Still re-rendered with every snapshot, because they show live values: Transport (clock, rate
achieved), Readout, DerivedFacts, Diagnostics, Graphs (it samples 4 times a second), Builder's
"Bodies you added" list, and the mass editor's loss text. The Build forms, mass editor and star
age inputs re-render while open during a run. They are closed by default, and the run must be
paused to use them.

**Page scroll at wide widths.** This was a bug, not a design choice. The inspector is a scroll
container but was not positioned, so its `.sr-only` text (`position: absolute`) was laid out
against the page, below the inspector's scrolled content. That alone gave the document a
scrollHeight of 4687–4813 px at 1440×900. `.inspector { position: relative }` fixes it: 900 px at
1440×900. At wide widths the page now scrolls only when the stage cannot fit (the plate keeps
its 320 px minimum, for example 1277 px at 1024×768), which is intended. Below 900 px the panels
stack in one scroll flow, as before.

Reproduce: `node tests/e2e/perf.mjs play` against each build (five times each, alternating).

**View overlay checkboxes (TASK-0066).** The three overlay checkboxes in `scene/Viewport` were the
last inputs re-rendered by every snapshot. They are now `OverlayChecks`, memoised on their three
flags with one stable handler (a ref to the newest `toggle`). Attribute writes on inputs during
2 s of play at 60 days/s, default system, 1440×900, 3 runs each: before 540, 549, 540 (all of
them on these checkboxes: 360 `name` + 180 `type` in the ui-perf run); after 0, 0, 0. ui-perf's
"no input re-renders during play" assertion now counts the view's inputs too and fails on the
old Viewport.

## Experience pages (TASK-0088)

Probe: `tests/e2e/perf-experiences.mjs` (informational, not a gate). It serves one or more builds
with `vite preview` and alternates them run by run (A B, B A, ...). Same machine as above: Apple
M4, Chrome 159.0.8154.113 headless (ANGLE Metal), Node 24.21.0, 1440×900 at DPR 1. **Load:**
about 9 agents shared the Mac. The 1-minute load average was 3.8–13.2 (median 7.0, 10 cores)
during the timing runs and 2.5–6.3 (median 3.5) during the memory, churn and formatter runs.
Main-thread figures move by up to 2× between neighbouring runs, so compare medians and the
paired runs, not single values. Base is 56a237a; after is the TASK-0088 commit.

What each column means:
- **First-load JS:** gzip -9 of every `.js` file the page fetched on a cold load of the route
  (not counting workers), from the build's own files.
- **Ready:** time from navigation until no loading message ("Loading…", "Starting…",
  "Computing…", "Calculating…", "Preparing…") is shown, a control can be used, and a WebGL route
  has drawn. Polled every frame, so ±16 ms.
- **Interaction:** 5 s of the route's own activity. Galaxies: Play (it renders as fast as
  frames arrive, 60/s). The others: a slider driven by arrow keys at 20 keys/s
  (relativity: Observer distance; Kerr: Spin a*; Life of a star: Initial mass; wormhole:
  Observer distance), and the star map by arrow keys.
- **GPU frame:** from a frame's colour clear to the end of that task, with a 1-pixel readPixels
  that waits for the GPU. It includes script that runs after the draw in the same task, so it is
  an upper bound.

### Load and interaction, median of 5 (base → after)

| Route | First-load JS gzip | Ready ms | Main thread ms/s (runs) | Script ms/s | Draws/s | Long tasks | GPU frame p50 / p95 ms |
|---|---|---|---|---|---|---|---|
| #/relativity | 314.1 → 314.1 KB | 455 → 494 | 60.0 → 59.9 (B 65, 60, 57, 64, 57; A 55, 114, 59, 65, 60) | 25.2 → 25.0 | 18 | 0 → 0 | 1.4 / 1.6 → 1.3 / 1.8 |
| #/relativity Kerr | 314.1 → 314.1 KB | 472 → 484 | 84.1 → 81.3 | 41.4 → 39.8 | 0 (SVG) | 0 → 0 | — |
| #/stars-life | 309.4 → 309.4 KB | 385 → 400 | 136.6 → 150.0 (B 202, 128, 137, 182, 115; A 203, 132, 150, 191, 133) | 89.0 → 94.7 | 0 (SVG) | 0 → 0 | — |
| #/stars | 305.1 → 305.1 KB | 398 → 406 | 22.0 → 23.8 | 11.2 → 12.7 | 18 | 0 → 0 | 2.0 / 2.7 → 2.0 / 2.6 |
| #/galaxies (playing) | 309.6 → 309.7 KB | 440 → 425 | **117.1 → 78.8** (B 197, 96, 124, 117, 95; A 77, 76, 92, 85, 79) | **68.8 → 35.4** | 60 | 0 → 0 | 1.6 / 2.2 → 1.6 / 2.0 |
| #/wormhole | 309.3 → 309.3 KB | 419 → 446 | 49.6 → 52.2 | 22.4 → 22.9 | 18 | 0 → 0 | 1.2 / 1.8 → 1.3 / 1.9 |

Only the galaxy page's code changed in a way that runs on these paths. Its main-thread time
fell in each of the 5 alternating pairs and script time halved. The other rows run identical
code in both builds (only chunk file names differ), so their differences are the noise of this
machine: for example relativity Ready ranged 427–465 ms in one build and 450–555 ms in the
other. rAF p95 was 16.7–16.8 ms and no frame took over 33 ms on any route in either build. FCP
was 56–80 ms everywhere. No route had a long task while loading.

**Where first-load JS goes.** Every experience route downloads the whole index chunk (173.7 KB
gzip: React plus the solar-system lab, App and its panels) and the three chunk (133.8 KB) before
its own chunk (about 10 KB) and the shared relativity/parts chunk (3.1 KB). That is 307.5 of the
305–314 KB. main.tsx imports App statically, so Vite can only put it in the entry chunk, and
three comes with it. #/stars-life uses neither App nor three. See the findings below.

### Memory after 60 s of interaction, and leaks over route round trips

60 s of the same interaction, GC forced before each sample (1 run per build):

| Route | JS heap start → 60 s | DOM nodes | Live GL objects (create − delete) |
|---|---|---|---|
| relativity / Kerr | 5.8 → 6.4 / 5.6 → 6.0 MB, both builds | constant | constant |
| stars-life | 4.9 → 5.4 MB, both builds | constant | none (no WebGL) |
| stars | 5.9 → 6.2 MB, both builds | constant | constant |
| galaxies | base 5.5 → 6.4, after 5.4 → 6.3 MB | 470 → 472 (Play/Pause swap) | constant |
| wormhole | 5.3 → 5.9 MB, both builds | constant | constant |

Route round trips (route → #/ → route, after one warm-up round, 2 runs per build, identical):

| Route | Live WebGL contexts, before → after 5 rounds | Heap | DOM / listeners / workers |
|---|---|---|---|
| #/galaxies | base **3 → 8**; after 2 → 2 | +0.9 MB both | constant |
| #/wormhole | base **3 → 8**; after 2 → 2 | +1.0 MB both | constant |
| relativity, stars-life, stars | unchanged (3, 1, 2) | +0.8 to +1.2 MB | constant |

The galaxy and wormhole views never released their WebGL context, so each visit left one
alive. Chrome caps the live contexts per page (16 in current versions) and then drops the
oldest with a "too many active WebGL contexts" warning; the oldest can be the solar-system plate. The heap growth is the same on every
route and in both builds. It levels off: 15 rounds gave +1.1 MB (stars-life) and +1.3 MB
(galaxies), against +0.9 MB for 5, so it is warm-up (caches and compiled code), not a leak.
Workers: one engine worker per visit, terminated on leave. The only workers left are the current
page's and the solar-system lab's.

### What changed

1. **WebGL contexts released on route change** (`galaxy/GalaxyView.tsx`,
   `wormhole/lensRenderer.ts`): `dispose()` calls `renderer.forceContextLoss()` when the canvas
   has left the document, as TASK-0051 did for the plate, the relativity renderers and the star
   map.
2. **Galaxy playback re-renders less** (`galaxy/GalaxyPage.tsx`): the settings section (5
   sliders with exact fields, presets) and the Learn more section are memoised, and `set` is a
   stable callback, so a playback frame re-renders only the view, the transport and the summary.
   The reduced-motion hook reads one cached `MediaQueryList` instead of calling `matchMedia` on
   every render. Main thread 117 → 79 ms/s and script 69 → 35 ms/s while playing.
3. **Galaxy view copies each frame once** (`galaxy/GalaxyView.tsx`): a camera move redraws
   without copying the 2 × 2000 positions again, and the points skip frustum culling, which
   also removes a bounding-sphere pass over every particle per frame. Both disks are always drawn
   whole.

### Findings outside this task's files (reported, not changed)

- **`fmt()` in `relativity/units.ts` (TASK-0082) is the largest script cost on every
  experience page.** Its fixed-point branch calls `Number.prototype.toLocaleString("en-US",
  {...})`, which builds a new `Intl.NumberFormat` on each call (about 11 µs in Node, 20000 calls
  218 ms against 7 ms for a cached formatter). In CPU profiles of unminified builds it was the top
  JS self-time on #/stars-life (334 ms in 6 s of slider input), #/galaxies (138 ms in 6 s of
  play), Kerr (114 ms) and #/wormhole (54 ms). Fix: one module-level
  `const FIXED = new Intl.NumberFormat("en-US", { maximumFractionDigits: 10 })` and
  `FIXED.format(Number(x.toPrecision(sig)))`. The output is identical (0 differences in 200000
  random values). Measured with that patch in a scratch build (not committed), 5 alternating
  runs each, script ms/s base → patched: stars-life 93.3 → 42.1, Kerr 45.4 → 11.9, galaxies (base
  page) 58.8 → 32.7, relativity 27.0 → 19.1, wormhole 34.5 → 23.8. Main thread: stars-life 142 →
  104, Kerr 91 → 38 ms/s.
- **App and three on every experience route** (`main.tsx`, not owned by any running task). A
  lazy `App` (`lazy(() => import("./App"))`, mounted only once `#/` has been seen, as now) would
  take the solar-system lab and three out of the first load of the experience routes. three would
  then load with the routes that draw with it. #/stars-life would load React and its own chunks
  only. Estimate, not measured: from the source map, react-dom is about half of the index
  chunk's source. (Done in TASK-0091; measured below.)
- **#/relativity and #/stars** have no context or worker leaks and no long tasks. The star map
  draws on demand at 18 draws/s for 20 keys/s.

### Reproduce

```
npm run build
node tests/e2e/perf-experiences.mjs                       # load + act, 5 runs, dist/
node tests/e2e/perf-experiences.mjs load,act --dists=/tmp/base,dist   # A/B, interleaved
node tests/e2e/perf-experiences.mjs memory,churn --runs=1 [--rounds=15]
```

## Route splitting (TASK-0091)

`App` (the solar system lab) is now a lazy chunk like the experience pages: `routes.ts` gives
`SOLAR` a `Page` and `preload`, and `main.tsx` renders `<SOLAR.Page />` inside the same hidden
wrapper and error boundary as before. The entry chunk now holds React, `main.tsx`, `routes.ts`
and the error boundary only.

**React 19's Suspense throttle.** Making `App` lazy on its own moved Play-enabled on #/ from about
130 ms to about 430 ms, although every chunk had arrived by 46 ms. React 19 keeps a Suspense
fallback up for at least 300 ms once it has been shown (`FALLBACK_THROTTLE_MS`). The experience
routes already paid this: their 386–453 ms Ready times in the base were mostly the throttle. So
`main.tsx` now awaits the first route's chunk (`preload()`) before the first render. A page whose
chunk has loaded renders its component directly and never suspends; a page opened later by
navigation still goes through `React.lazy` and its fallback, as before. Each mounted page keeps the
component type it started with, so the hidden `App` is never remounted. If the preload fails, the
render retries the import and the error boundary shows the failure.

Probe: `node tests/e2e/perf-experiences.mjs load --dists=<base>,<after> --runs=5
--routes=solar,relativity,kerr,stars-life,stars,galaxies,wormhole`. `solar` (#/, ready when an input
is usable, no loading message is shown and the plate has drawn) is new and opt-in. The probe's
loading-message test now stops at a line break: before, the lab's "Starting system" legend, plus
later text ending in "…", read as a loading message and #/ never became ready. Base is 5a44eb8
(dd1efc7 adds only the task file); after is the TASK-0091 commit. Same machine as above, Chrome
159.0.8154.113 headless, 1440×900, DPR 1. Builds alternated run by run (A B, B A, ...). The
1-minute load average was 2.0 at the start and 3.0 at the end (10 cores).

### First load per route, median of 5 (base → after)

| Route | First-load JS gzip | Ready ms (runs, after) | Base runs |
|---|---|---|---|
| #/ (solar system lab) | 300.5 → 302.3 KB | 125.9 → 125.7 (125.7, 115.8, 129.8, 116.2, 125.8) | 157.2, 118.5, 125.9, 131.3, 122.2 |
| #/relativity | 323.1 → 252.6 KB | **452.8 → 130.1** (127.0, 131.7, 130.1, 137.0, 121.4) | 452.8, 468.3, 454.7, 450.0, 452.4 |
| #/relativity Kerr | 323.1 → 252.6 KB | **444.2 → 136.1** (123.9, 151.2, 147.1, 131.3, 136.1) | 460.8, 434.8, 444.2, 450.1, 437.9 |
| #/stars-life | **313.1 → 112.8 KB** | **386.5 → 86.2** (80.3, 87.2, 87.7, 86.2, 75.0) | 393.3, 386.5, 384.7, 385.2, 404.5 |
| #/stars | 314.0 → 213.5 KB | **409.8 → 89.9** (93.0, 89.0, 83.2, 89.9, 91.3) | 411.3, 391.1, 407.7, 409.8, 418.7 |
| #/galaxies | 313.4 → 242.4 KB | **419.2 → 91.1** (91.1, 100.3, 109.0, 86.9, 89.6) | 419.2, 419.9, 421.7, 415.0, 415.1 |
| #/wormhole | 313.0 → 242.0 KB | **419.8 → 97.6** (101.1, 101.3, 87.0, 96.7, 97.6) | 403.5, 421.4, 436.7, 419.8, 417.5 |

Every after run was faster than every base run on each experience route. No route had a long task
while loading except #/ (one, 54–59 ms, in both builds: the lab's start-up). First-load JS is the
sum of gzip -9 of each fetched file, so splitting adds a little per-file overhead: #/ is 1.8 KB
larger and now just over the 300 KB budget line above (302.3 KB; Play-enabled is unchanged).
The base experience figures are 4 KB above TASK-0088's because the shared `fmt()` formatter
(5a44eb8) landed since.

Chunks (gzip -9 KB) after: entry `index` 63.3, `jsx-runtime` 4.6 and `react-dom` 1.4 (React,
split out by Rolldown), `App` 72.3 (+ `App` CSS 2.1, the plate's `scene.css`, which no experience
page uses), `education` 30.1 (the education barrel, used by App and four pages), `three` 129.3,
`relativity` 3.3, `LabsNav` 0.8, `blackbody` 0.5, pages unchanged. #/stars-life loads neither
`App` nor `three`; #/stars, #/galaxies, #/wormhole and #/relativity load `three` but not `App`.
#/ loads no page chunk. `tests/e2e/smoke.mjs` now checks both (and that
`dist/third-party-licenses.md` names react, react-dom, scheduler and three with their MIT text and
is served by `vite preview`, SECURITY-0087 L3).

**Cost moved, not removed:** the first visit to #/ from an experience page now fetches `App`
(and `three` if not loaded) and shows "Loading the solar system lab…" for at least 300 ms (the
throttle), as the experience pages already did when opened from #/. Not measured; a later task
could preload a lab's chunk on hover or focus of its link in `LabsNav`.

Not done: the education barrel (30.1 KB) loads in full on #/ and every page but #/stars. Splitting
it means changing `education/index.ts` imports, outside this task's files.

## Lab switching and the education split (TASK-0099)

**Preload on intent.** Each LabsNav link starts loading its lab's chunk (`routes.ts`
`preload()`, now on every `Lab`) on `pointerenter`, `focus` and `touchstart`. By the click the
chunk has usually arrived, so `page()` renders the component directly and React's Suspense
fallback (held for at least 300 ms once shown) never appears. A failed preload is swallowed;
the click's render retries the import and the page's error boundary shows the failure, as before.
A click with no hover, focus or touch first (a script's `element.click()`) still pays the
throttle.

**Education split.** The education barrel (30.1 KB gzip) loaded in full with #/ and four pages.
Now the app imports narrower modules: the solar system lab `education/lab.ts` (bodies, orbits,
model, stars, planets, thermal, simulation, experiments: every topic its Learn panel, builder,
graphs and experiments can open), each page a `*Entries.ts` lookup over its own entries
(`relativityEntries`, `stellarEntries`, `galaxyEntries`, `wormholeEntries`), FieldHelp
`fieldHelp.ts`. The "Stellar ageing" entry, shown by both the lab and Life of a star, moved
verbatim into `stellarAgeing.ts` and stays first in `stars`. `education/index.ts` is still the
whole catalog, for tests; its `entries`, `fieldHelp` and every lookup result are byte-identical to
the base (JSON of the base and new catalog compared with `cmp`). `education-unit.mjs` now checks
each id a UI file uses (`getEntry("…")`, Learn's `TOPICS`, Experiments' `entryId`) in the module
that file imports, so a page cannot silently lose a Learn more entry.
`vite.config.ts` unchanged: Rolldown puts each page's entries in its chunk, and the shared
`sources` (2.8 KB) and `stellarAgeing` (1.0 KB) in their own.

Probe: `perf-experiences.mjs` has a new `nav` section: a cold #/, then the route's LabsNav link
(**to**), and a cold route, then the link to #/ (**back**); ms from the click until the target's
title is set, no loading message shows, one of its controls is visible and usable, and a WebGL
target has drawn since the click. `--nav=hover` (default) hovers the link for 150 ms first, as a
pointer does; `--nav=click` calls `element.click()` with no hover or focus. Base is 527cff3 (built
from b7c8535, which adds only task files); after is the TASK-0099 commit. Same machine (Apple M4,
Chrome 159.0.8154.113 headless, 1440×900, DPR 1), builds alternated run by run, 5 runs. The
1-minute load average was 3.6 at the start, 5.2 after the load runs, 5.9 after the hover runs and
6.6 after the click runs (10 cores, shared with other agents).

### First visit through LabsNav, median of 5 (base → after)

| Route | to, hover 150 ms | back to #/, hover | to, click only | back, click only |
|---|---|---|---|---|
| #/relativity | **392.6 → 103.0** | **395.3 → 83.5** | 392.5 → 398.9 | 388.0 → 392.1 |
| #/stars-life | **336.7 → 48.3** | **381.5 → 98.9** | 340.7 → 345.0 | 394.7 → 389.6 |
| #/stars | **337.3 → 52.6** | **387.4 → 79.5** | 348.6 → 348.4 | 399.1 → 405.1 |
| #/galaxies | **345.5 → 58.2** | **364.9 → 84.7** | 345.5 → 344.3 | 383.2 → 383.2 |
| #/wormhole | **359.0 → 73.9** | **384.9 → 96.1** | 356.5 → 362.1 | 396.0 → 391.3 |

Hover runs, after: relativity to 92.9, 103.0, 92.5, 106.9, 106.6 (base 375.0–409.2); back 64.5–102.4
(base 380.2–412.7). Every hovered after run was faster than every base run, in both directions,
on every route. Click-only runs are unchanged, as expected: nothing announces the click.

### First load per route, median of 5 (base → after)

| Route | First-load JS gzip | Ready ms, 5 runs | Ready ms, 7 more runs (load ≈ 6) |
|---|---|---|---|
| #/ (solar system lab) | **303.4 → 294.8 KB** | 143.5 → 143.8 | 212.0 → 207.7 |
| #/relativity (and Kerr) | 254.2 → 228.2 KB | 129.1 → 152.2 (Kerr 150.6 → 151.3) | 239.3 → 235.3 (Kerr 234.9 → 232.0) |
| #/stars-life | 113.1 → 88.0 KB | 77.4 → 81.7 | 120.3 → 129.3 |
| #/stars | 213.7 → 213.8 KB | 89.5 → 94.7 | — |
| #/galaxies | 242.7 → 217.1 KB | 93.8 → 101.7 | 154.4 → 155.3 |
| #/wormhole | 242.3 → 214.6 KB | 102.4 → 107.4 | 168.7 → 162.5 |

#/ is back under the TASK-0051 300 KB line (294.8 KB; it was 302.3 at TASK-0091 and 303.4 at
this base). Ready times did not change beyond the machine's noise: the 5-run relativity median
moved +23 ms with overlapping ranges (after 139.1–170.3, base 128.3–164.5) and −4 ms in the
second set of 7; one long task on #/ in both builds (the lab's start-up), none elsewhere.
#/stars imports no education module and is unchanged.

Chunks (gzip -9 KB), base → after: `education` 30.1 → removed; `App` 73.2 → 90.8 (now holds the
lab's 45 of the 59 entries); `RelativityPage` 20.6 → 24.6, `StellarPage` 9.4 → 10.4, `GalaxyPage`
9.6 → 11.2, `WormholePage` 9.3 → 11.5 (each with its own entries); new `sources` 2.8 (every
page with entries and #/) and `stellarAgeing` 1.0 (#/ and #/stars-life).

```
node tests/e2e/perf-experiences.mjs nav --dists=<base>,dist --runs=5 \
  --routes=relativity,stars-life,stars,galaxies,wormhole [--nav=click]
node tests/e2e/perf-experiences.mjs load --dists=<base>,dist --runs=5 \
  --routes=solar,relativity,kerr,stars-life,stars,galaxies,wormhole
```

## Click-only lab switching (TASK-0105)

**Hold the click.** TASK-0099's preload needs a hover, focus or touch before the click. A click
without one (a script's `element.click()`, some assistive-technology activation paths) mounted the
page before its chunk arrived and showed React's Suspense fallback for at least 300 ms. Now
`LabsNav` cancels such a click when the lab's chunk has not loaded (`routes.ts` `ready()`), starts
the load, and changes the hash once it arrives, or after `NAV_HOLD_MS` (1 s) at most, when the
fallback shows as before. A failed load changes the hash at once, so the page's error boundary
shows the failure. Clicks with a modifier key, and clicks on a lab already loaded, keep the link's
default. The old page stays while the chunk loads; focus moves to the new page's h1 and the change
is announced on arrival, as for any navigation. A later click or a Back press during the hold wins.
`nav.mjs` checks that a click-only switch shows no fallback (fails on the base) and that a chunk
slowed to 3 s changes the hash after about 1 s (measured 1012 ms) with the fallback then shown.

Base is 7104c69 (built from 1e601f0, which adds only task files); after is the TASK-0105 build.
Same probe and machine as TASK-0099 (Apple M4, Chrome 159.0.8154.113 headless, 1440×900),
builds alternated run by run, 5 runs, all six routes. 1-minute load average 3.69 → 4.11 over the
click runs and 3.86 → 4.01 over the hover runs (10 cores, shared with four other agents).

### First visit through LabsNav, median of 5 (base → after), ms

| Route | to, click only | back to #/, click only | to, hover 150 ms | back, hover |
|---|---|---|---|---|
| #/relativity | **395.6 → 67.2** | **386.6 → 66.0** | 92.6 → 92.7 | 77.5 → 77.1 |
| #/relativity (Kerr) | **399.5 → 68.3** | **386.1 → 67.9** | 92.7 → 92.7 | 81.0 → 80.3 |
| #/stars-life | **342.9 → 20.3** | **391.4 → 76.3** | 67.9 → 50.2 | 98.9 → 99.2 |
| #/stars | **362.0 → 34.8** | **396.3 → 84.2** | 61.2 → 61.5 | 74.7 → 76.3 |
| #/galaxies | **353.0 → 34.4** | **385.3 → 68.9** | 58.0 → 57.6 | 93.4 → 91.9 |
| #/wormhole | **368.2 → 49.5** | **393.8 → 70.0** | 75.3 → 74.3 | 97.0 → 96.9 |

Click-only ranges, after (base): to 18.6–82.5 (338.7–400.4), back 61.6–94.4 (362.4–400.3): every
after run was faster than every base run, on every route, in both directions. Hover runs are
unchanged (the chunk has loaded by the click, so the link keeps its default). First-load JS gzip
-9: `LabsNav` 0.85 → 1.00 KB and `App` +0.1 KB, so #/ grows by about 0.25 KB (294.8 → about
295.1 KB, under the 300 KB line); other chunks unchanged.

```
node tests/e2e/perf-experiences.mjs nav --nav=click --runs=5 --dists=<base>,dist
node tests/e2e/perf-experiences.mjs nav --nav=hover --runs=5 --dists=<base>,dist
```
